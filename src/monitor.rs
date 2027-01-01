//! Read-only availability checks. Targets are supplied by the server operator, never by a browser request.
use crate::{
    catalog::providers,
    store::{self, Db, Result},
};
use reqwest::{Client, Url};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
pub fn target(p: &str) -> Option<Url> {
    if !providers().iter().any(|x| x.id == p) {
        return None;
    }
    let v = std::env::var(format!("NETWORK_{}_SANDBOX_HEALTH", p.to_ascii_uppercase())).ok()?;
    approved(&v)
}
fn approved(v: &str) -> Option<Url> {
    let u = Url::parse(v).ok()?;
    if u.scheme() != "https"
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || u.port().is_some()
    {
        return None;
    }
    let h = u.domain()?;
    let labels: Vec<_> = h.split(['.', '-']).collect();
    if !labels
        .iter()
        .any(|s| matches!(*s, "sandbox" | "test" | "uat" | "apitest"))
        || labels
            .iter()
            .any(|s| matches!(*s, "live" | "production" | "prod"))
    {
        return None;
    }
    if !matches!(
        u.path(),
        "/health" | "/healthz" | "/status" | "/ready" | "/readyz"
    ) {
        return None;
    }
    Some(u)
}
pub fn init(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch("CREATE TABLE IF NOT EXISTS probes(seq INTEGER PRIMARY KEY,provider TEXT NOT NULL,ts TEXT NOT NULL,
        outcome TEXT NOT NULL,ms INTEGER NOT NULL,code INTEGER,trace TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS probes_by_time ON probes(provider,julianday(ts));
        CREATE INDEX IF NOT EXISTS probes_provider ON probes(provider,seq);
        CREATE TABLE IF NOT EXISTS schedules(provider TEXT PRIMARY KEY,seconds INTEGER NOT NULL);")?;
    if c.query_row(
        "SELECT count(*) FROM pragma_table_info('probes') WHERE name='fresh_for'",
        [],
        |row| row.get::<_, i64>(0),
    )? == 0
    {
        c.execute_batch("ALTER TABLE probes ADD COLUMN fresh_for INTEGER NOT NULL DEFAULT 300;")?;
    }
    Ok(())
}
// A probe describes the state until the next observation or its freshness limit.
// Time outside the observation intervals is unknown, never implicitly up or down.
pub(crate) fn day_window(c: &Connection, id: &str, now: i64) -> rusqlite::Result<Value> {
    const DAY: i64 = 86_400_000;
    let start = now - DAY;
    let mut q = c.prepare(
        "SELECT ts,outcome,ms,fresh_for FROM probes WHERE provider=?1
      AND julianday(ts) >= julianday(?2,'unixepoch') ORDER BY julianday(ts),seq",
    )?;
    let mut rows = q.query(params![id, (start - 7_200_000) / 1000])?;
    let mut checks = 0;
    let mut times = Vec::new();
    let mut up = 0;
    let mut monitored = 0;
    let mut previous = None;
    let mut close = |prev: Option<(i64, i64, bool)>, end: i64| {
        if let Some((t, limit, healthy)) = prev {
            let elapsed = (end.min(t + limit) - t.max(start)).max(0);
            monitored += elapsed;
            if healthy {
                up += elapsed;
            }
        }
    };
    while let Some(row) = rows.next()? {
        let Ok(stamp) = chrono::DateTime::parse_from_rfc3339(&row.get::<_, String>(0)?) else {
            continue;
        };
        let t = stamp.timestamp_millis();
        if t > now {
            break;
        }
        let healthy = row.get::<_, String>(1)? == "Healthy";
        close(previous, t);
        previous = Some((t, row.get::<_, i64>(3)?.clamp(300, 7200) * 1000, healthy));
        if t >= start {
            checks += 1;
            if healthy {
                times.push(row.get::<_, i64>(2)?);
            }
        }
    }
    close(previous, now);
    times.sort_unstable();
    Ok(
        json!({"checks":checks,"successful":times.len(),"up_ms":up,"observed_ms":monitored,
    "p95":times.get((times.len()*95).div_ceil(100).saturating_sub(1))}),
    )
}
pub fn summary(c: &Connection, id: &str) -> rusqlite::Result<Value> {
    let mut q = c.prepare(
        "SELECT ts,outcome,ms,code,trace,fresh_for FROM probes WHERE provider=? ORDER BY seq DESC LIMIT 50",
    )?;
    let rows=q.query_map([id],|r|Ok(json!({"time":r.get::<_,String>(0)?,"result":r.get::<_,String>(1)?,"ms":r.get::<_,i64>(2)?,"code":r.get::<_,Option<i64>>(3)?,"trace":r.get::<_,String>(4)?,"fresh_for":r.get::<_,i64>(5)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut times: Vec<_> = rows
        .iter()
        .filter(|v| v["result"] == "Healthy")
        .filter_map(|v| v["ms"].as_i64())
        .collect();
    times.sort();
    let failed = rows.iter().take_while(|x| x["result"] != "Healthy").count();
    Ok(
        json!({"day":day_window(c,id,chrono::Utc::now().timestamp_millis())?,"interval":schedule(c,id)?,"configured":target(id).is_some(),"history":rows,"successful":times.len(),"streak":failed,
        "p95":times.get((times.len()*95).div_ceil(100).saturating_sub(1))}),
    )
}
pub async fn probe(db: Db, id: &str) -> Result<Value> {
    let u = target(id).ok_or("No approved sandbox health endpoint configured")?;
    let client = Client::builder()
        .timeout(Duration::from_secs(6))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .https_only(true)
        .build()
        .map_err(|_| "Transport unavailable")?;
    let start = Instant::now();
    let (outcome, code) = match client.get(u).send().await {
        Ok(r) => {
            let n = r.status().as_u16();
            (
                match n {
                    200 | 204 => "Healthy",
                    401 | 403 => "Access denied",
                    429 => "Throttled",
                    300..=399 => "Redirect blocked",
                    _ => "Unavailable",
                },
                Some(n),
            )
        }
        Err(e) if e.is_timeout() => ("Timed out", None),
        Err(_) => ("Connection failed", None),
    };
    let ms = start.elapsed().as_millis() as i64;
    let trace = store::trace();
    let mut c = db.lock().map_err(|_| "Monitor busy")?;
    let tx = c.transaction().map_err(|_| "Monitor busy")?;
    let freshness = (schedule(&tx, id).map_err(|_| "Schedule unavailable")? * 2).max(300);
    tx.execute(
        "INSERT INTO probes(provider,ts,outcome,ms,code,trace,fresh_for) VALUES(?,?,?,?,?,?,?)",
        params![
            id,
            chrono::Utc::now().to_rfc3339(),
            outcome,
            ms,
            code,
            trace,
            freshness
        ],
    )
    .map_err(|_| "Probe storage failed")?;
    let stub = store::Route {
        provider: id.to_owned(),
        operation: "health.read".into(),
        version: 0,
        unit: String::new(),
        enabled: true,
        timeout: 6,
        transport: "TLS".into(),
        environment: "sandbox".into(),
    };
    store::log(
        &tx,
        &stub,
        &trace,
        outcome,
        "Read-only HTTPS health check",
        ms,
    )?;
    tx.commit().map_err(|_| "Probe storage failed")?;
    summary(&c, id).map_err(|_| "Monitor unavailable")
}
pub fn interval() -> u64 {
    std::env::var("NETWORK_MONITOR_SECONDS")
        .ok()
        .and_then(|s| s.parse().ok())
        .filter(|s| matches!(*s, 60 | 300 | 900 | 3600))
        .unwrap_or(0)
}
fn schedule(c: &Connection, id: &str) -> rusqlite::Result<u64> {
    Ok(c.query_row(
        "SELECT seconds FROM schedules WHERE provider=?",
        [id],
        |r| r.get(0),
    )
    .optional()?
    .unwrap_or_else(interval))
}
pub fn configure(c: &mut Connection, id: &str, seconds: u64) -> Result<()> {
    if !matches!(seconds, 0 | 60 | 300 | 900 | 3600) || !providers().iter().any(|p| p.id == id) {
        return Err("Invalid schedule");
    }
    let tx = c.transaction().map_err(|_| "Storage busy")?;
    tx.execute("INSERT INTO schedules VALUES(?,?) ON CONFLICT(provider) DO UPDATE SET seconds=excluded.seconds",params![id,seconds]).map_err(|_|"Schedule unavailable")?;
    let r = store::Route {
        provider: id.to_owned(),
        operation: "health.schedule".into(),
        version: 0,
        unit: String::new(),
        enabled: seconds > 0,
        timeout: 6,
        transport: "TLS".into(),
        environment: "sandbox".into(),
    };
    store::log(
        &tx,
        &r,
        &store::trace(),
        "Configured",
        &format!("Monitor interval in seconds · {seconds}"),
        0,
    )?;
    tx.commit().map_err(|_| "Storage unavailable")?;
    Ok(())
}
pub async fn watch(db: Db) {
    let mut last = std::collections::HashMap::<&str, Instant>::new();
    let mut timer = tokio::time::interval(Duration::from_secs(10));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        timer.tick().await;
        for p in providers() {
            if target(p.id).is_none() {
                continue;
            }
            let seconds = db
                .lock()
                .ok()
                .and_then(|c| schedule(&c, p.id).ok())
                .unwrap_or(0);
            if seconds == 0 {
                last.remove(p.id);
                continue;
            }
            if last
                .get(p.id)
                .is_some_and(|t| t.elapsed().as_secs() < seconds)
            {
                continue;
            }
            last.insert(p.id, Instant::now());
            let copy = db.clone();
            tokio::spawn(async move {
                if probe(copy, p.id).await.is_err() {
                    eprintln!("Unable to store provider health result")
                }
            });
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn health_only() {
        assert!(approved("https://bank.sandbox.example/health").is_some());
        for url in [
            "http://sandbox.example/health",
            "https://prod.sandbox.example/health",
            "https://bank.example/health",
            "https://sandbox.example/payments",
            "https://sandbox.example/health?secret=1",
            "https://sandbox.example:9000/status",
        ] {
            assert!(approved(url).is_none())
        }
    }
}
