use crate::catalog::{find, providers};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
pub type Db = Arc<Mutex<Connection>>;
pub type Result<T> = std::result::Result<T, &'static str>;
pub const UNITS: [&str; 4] = ["AED", "USD", "EUR", "GBP"];

#[derive(Clone, Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Route {
    pub provider: String,
    pub operation: String,
    pub enabled: bool,
    pub environment: String,
    pub unit: String,
    pub timeout: u32,
    pub version: i64,
    pub transport: String,
}

pub fn open(path: &str) -> rusqlite::Result<Db> {
    let c = Connection::open(path)?;
    c.execute_batch("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS routes(provider TEXT NOT NULL,operation TEXT NOT NULL,
       enabled INTEGER NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('simulation','sandbox')),
       unit TEXT NOT NULL,timeout INTEGER NOT NULL,version INTEGER NOT NULL,transport TEXT NOT NULL,
       PRIMARY KEY(provider,operation));
    CREATE TABLE IF NOT EXISTS logs(seq INTEGER PRIMARY KEY,ts TEXT NOT NULL,trace TEXT NOT NULL,provider TEXT NOT NULL,
      operation TEXT NOT NULL,environment TEXT NOT NULL,revision INTEGER NOT NULL,result TEXT NOT NULL,
      detail TEXT NOT NULL,ms INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS logs_by_route ON logs(provider,operation,revision,environment,seq);
    CREATE INDEX IF NOT EXISTS logs_by_trace ON logs(trace);
    CREATE TABLE IF NOT EXISTS attempts(token TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,trace TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS inbox(event_hash TEXT PRIMARY KEY,body_hash TEXT NOT NULL,trace TEXT NOT NULL,kind TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS logs_no_update BEFORE UPDATE ON logs BEGIN SELECT RAISE(ABORT,'append only'); END;
    CREATE TRIGGER IF NOT EXISTS logs_no_delete BEFORE DELETE ON logs BEGIN SELECT RAISE(ABORT,'append only'); END;")?;
    for p in providers() {
        for op in p.ops {
            c.execute(
                "INSERT OR IGNORE INTO routes VALUES(?1,?2,0,'simulation','AED',10,0,'TLS')",
                params![p.id, op.id],
            )?;
        }
    }
    Ok(Arc::new(Mutex::new(c)))
}

pub fn read(c: &Connection, p: &str, o: &str) -> Result<Route> {
    if find(p, o).is_none() {
        return Err("Unknown provider or operation");
    }
    c.query_row("SELECT enabled,environment,unit,timeout,version,transport FROM routes WHERE provider=? AND operation=?",
      params![p,o],|r|Ok(Route{provider:p.into(),operation:o.into(),enabled:r.get(0)?,environment:r.get(1)?,unit:r.get(2)?,timeout:r.get(3)?,version:r.get(4)?,transport:r.get(5)?})).map_err(|_|"Route unavailable")
}
pub fn log(
    c: &Connection,
    r: &Route,
    trace: &str,
    result: &str,
    detail: &str,
    ms: i64,
) -> Result<()> {
    c.execute("INSERT INTO logs(ts,trace,provider,operation,environment,revision,result,detail,ms) VALUES(?,?,?,?,?,?,?,?,?)",
      params![chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis,true),trace,r.provider,r.operation,r.environment,r.version,result,detail,ms]).map_err(|_|"Audit store unavailable")?;
    Ok(())
}
pub fn trace() -> String {
    uuid::Uuid::new_v4().to_string()
}
pub fn save(c: &mut Connection, mut r: Route) -> Result<Route> {
    let tx = c.transaction().map_err(|_| "Storage busy")?;
    let old = read(&tx, &r.provider, &r.operation)?;
    if r.version != old.version {
        return Err("Route changed. Reload before saving.");
    }
    if !matches!(r.environment.as_str(), "simulation" | "sandbox")
        || !matches!(r.transport.as_str(), "TLS" | "mTLS")
        || !UNITS.contains(&r.unit.as_str())
        || !(2..=30).contains(&r.timeout)
    {
        return Err("Invalid route settings");
    }
    r.version += 1;
    tx.execute("UPDATE routes SET enabled=?,environment=?,unit=?,timeout=?,version=?,transport=? WHERE provider=? AND operation=?",
      params![r.enabled,r.environment,r.unit,r.timeout,r.version,r.transport,r.provider,r.operation]).map_err(|_|"Save failed")?;
    log(
        &tx,
        &r,
        &trace(),
        "Configured",
        &format!(
            "{} · {} · {} · {}s · operator console",
            if r.enabled { "Enabled" } else { "Disabled" },
            r.unit,
            r.transport,
            r.timeout
        ),
        0,
    )?;
    tx.commit().map_err(|_| "Save failed")?;
    Ok(r)
}
pub fn reserve(
    c: &Connection,
    r: &Route,
    token: &str,
    mode: &str,
    trace: &str,
) -> Result<Option<String>> {
    if uuid::Uuid::parse_str(token).is_err() || token.len() != 36 {
        return Err("Use a unique request identifier");
    }
    let fingerprint = format!("{}:{}:{}:{}", r.provider, r.operation, r.version, mode);
    let old = c
        .query_row(
            "SELECT fingerprint,trace FROM attempts WHERE token=?",
            [token],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(|_| "Cannot verify request")?;
    if let Some((old, reference)) = old {
        if old == fingerprint {
            return Ok(Some(reference));
        }
        return Err("Request identifier conflict");
    }
    c.execute(
        "INSERT INTO attempts VALUES(?,?,?)",
        params![token, fingerprint, trace],
    )
    .map_err(|_| "Request conflict")?;
    Ok(None)
}
pub fn logs(c: &Connection, before: i64) -> rusqlite::Result<Vec<Value>> {
    let mut s=c.prepare("SELECT seq,ts,trace,provider,operation,environment,revision,result,detail,ms FROM logs WHERE seq<? ORDER BY seq DESC LIMIT 200")?;
    let r=s.query_map([before],|r| Ok(json!({"seq":r.get::<_,i64>(0)?,"time":r.get::<_,String>(1)?,"trace":r.get::<_,String>(2)?,"provider":r.get::<_,String>(3)?,"operation":r.get::<_,String>(4)?,"environment":r.get::<_,String>(5)?,"revision":r.get::<_,i64>(6)?,"result":r.get::<_,String>(7)?,"detail":r.get::<_,String>(8)?,"ms":r.get::<_,i64>(9)?})))?;
    r.collect()
}

pub fn last_test(c: &Connection, r: &Route) -> rusqlite::Result<Option<Value>> {
    c.query_row(
        "SELECT ts,result,trace,ms FROM logs l
      WHERE provider=?1 AND operation=?2 AND revision=?3 AND environment=?4
      AND result NOT IN ('Configured','Started','Blocked')
      AND detail != 'Existing request retained. No new dispatch.'
      AND EXISTS (SELECT 1 FROM logs s WHERE s.trace=l.trace AND s.result='Started')
      ORDER BY seq DESC LIMIT 1",
        params![r.provider, r.operation, r.version, r.environment],
        |row| {
            Ok(
                json!({"time":row.get::<_,String>(0)?,"result":row.get::<_,String>(1)?,
        "trace":row.get::<_,String>(2)?,"ms":row.get::<_,i64>(3)?}),
            )
        },
    )
    .optional()
}
