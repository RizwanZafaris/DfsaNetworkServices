use super::*;
use axum::{
    body::{to_bytes, Body},
    http::{HeaderMap, Request as HttpRequest},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use tower::ServiceExt;

fn fresh() -> Db {
    let db = store::open(":memory:").unwrap();
    monitor::init(&db.lock().unwrap()).unwrap();
    db
}
fn enable(db: &Db, p: &str, op: &str, env: &str) -> Route {
    let mut c = db.lock().unwrap();
    let mut r = read(&c, p, op).unwrap();
    r.enabled = true;
    r.environment = env.to_owned();
    store::save(&mut c, r).unwrap()
}
fn request(r: &Route, scenario: &str) -> Test {
    Test {
        provider: r.provider.clone(),
        operation: r.operation.clone(),
        version: r.version,
        request_id: trace(),
        values: Default::default(),
        scenario: scenario.into(),
    }
}
#[test]
fn routes_are_unique_and_off() {
    let db = fresh();
    let c = db.lock().unwrap();
    let mut names = std::collections::HashSet::new();
    for p in catalog::providers() {
        for o in p.ops {
            assert!(names.insert((p.id, o.id)));
            assert!(!read(&c, p.id, o.id).unwrap().enabled);
            assert_eq!(adapters::preview(p.id, o, "USD")["method"], o.method)
        }
    }
    assert!(names.len() >= 24);
    assert!(read(&c, "mpgs", "card.issue").is_err());
    assert!(read(&c, "mastercard", "card.issue").is_err());
    assert!(read(&c, "zand", "fx.execute").is_err())
}
#[test]
fn rejects_production_bad_data_and_stale_edits() {
    let db = fresh();
    let mut c = db.lock().unwrap();
    let mut r = read(&c, "zand", "account.create").unwrap();
    for env in ["production", "live", ""] {
        r.environment = env.into();
        assert!(store::save(&mut c, r.clone()).is_err())
    }
    r.environment = "simulation".into();
    r.unit = "XXX".into();
    assert!(store::save(&mut c, r.clone()).is_err());
    r.unit = "EUR".into();
    r.timeout = 0;
    assert!(store::save(&mut c, r.clone()).is_err());
    r.timeout = 10;
    assert_eq!(store::save(&mut c, r.clone()).unwrap().version, 1);
    assert!(store::save(&mut c, r).is_err());
    assert_eq!(store::logs(&c, i64::MAX).unwrap().len(), 1);
}
#[tokio::test]
async fn all_mapped_operations_and_failure_scenarios() {
    let db = fresh();
    for p in catalog::providers() {
        for o in p.ops {
            let r = enable(&db, p.id, o.id, "simulation");
            for sc in ["success", "timeout", "denied", "duplicate"] {
                let out = execute(State(db.clone()), Json(request(&r, sc)))
                    .await
                    .unwrap();
                assert_eq!(out["result"], adapters::simulation(o, sc).0);
                assert_eq!(out["environment"], "simulation")
            }
            assert_eq!(
                execute(State(db.clone()), Json(request(&r, "signature")))
                    .await
                    .is_ok(),
                o.method == "EVENT"
            );
        }
    }
}
#[tokio::test]
async fn no_network_fallback() {
    let db = fresh();
    let disabled = read(&db.lock().unwrap(), "zand", "account.create").unwrap();
    assert_eq!(
        execute(State(db.clone()), Json(request(&disabled, "success")))
            .await
            .unwrap()["result"],
        "Blocked"
    );
    for sc in ["success", "sandbox"] {
        let r = enable(&db, "zand", "account.create", "sandbox");
        let result = execute(State(db.clone()), Json(request(&r, sc)))
            .await
            .unwrap();
        assert_eq!(result["result"], "Blocked")
    }
    let r = enable(&db, "zand", "account.create", "simulation");
    assert_eq!(
        execute(State(db), Json(request(&r, "sandbox")))
            .await
            .unwrap()["result"],
        "Blocked"
    );
}
#[tokio::test]
async fn replay_preserves_reference_and_conflicting_reuse_fails() {
    let db = fresh();
    let r = enable(&db, "zand", "payment.domestic", "simulation");
    let q = request(&r, "timeout");
    let id = q.request_id.clone();
    let first = execute(State(db.clone()), Json(q)).await.unwrap();
    assert_eq!(first["result"], "Unknown");
    let mut q = request(&r, "timeout");
    q.request_id = id.clone();
    let second = execute(State(db.clone()), Json(q)).await.unwrap();
    assert_eq!(first["trace"], second["trace"]);
    assert_eq!(second["result"], "Duplicate");
    let mut q = request(&r, "success");
    q.request_id = id;
    assert_eq!(execute(State(db), Json(q)).await.unwrap_err().0, 409)
}
fn signed(db: &Db, s: &str) -> Api {
    let mut headers = HeaderMap::new();
    let mut mac = Hmac::<Sha256>::new_from_slice(b"test-only").unwrap();
    mac.update(s.as_bytes());
    headers.insert(
        "webhook-signature",
        STANDARD
            .encode(mac.finalize().into_bytes())
            .parse()
            .unwrap(),
    );
    receiver::accept(db, headers, s.to_owned().into(), Some("test-only"))
}
#[test]
fn callback_persists_once_and_rejects_tampering() {
    let db = fresh();
    let e=json!({"event_id":"private-event-ref","kind":"INCOMING_DOMESTIC_TRANSACTION_STATUS","synthetic":true}).to_string();
    assert_eq!(
        receiver::accept(&db, HeaderMap::new(), e.clone().into(), Some("test-only"))
            .unwrap_err()
            .0,
        401
    );
    assert_eq!(signed(&db, &e).unwrap_err().0, 403);
    enable(&db, "zand", "credit.domestic", "sandbox");
    assert_eq!(signed(&db, &e).unwrap()["result"], "Received");
    assert_eq!(signed(&db, &e).unwrap()["result"], "Duplicate");
    assert_eq!(signed(&db, &format!("{e} ")).unwrap_err().0, 409);
    assert_eq!(signed(&db, &e.replace("true", "false")).unwrap_err().0, 400);
    let c = db.lock().unwrap();
    assert_eq!(
        c.query_row("SELECT count(*) FROM inbox", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        1
    );
    assert!(!json!(store::logs(&c, i64::MAX).unwrap())
        .to_string()
        .contains("private-event-ref"));
    assert!(c.execute("DELETE FROM logs", []).is_err())
}
#[test]
fn monitoring_excludes_simulations() {
    let db = fresh();
    enable(&db, "stripe", "card.accept", "simulation");
    let c = db.lock().unwrap();
    let v = monitor::summary(&c, "stripe").unwrap();
    assert_eq!(v["history"], json!([]));
    assert!(v["p95"].is_null());
    for (out, ms) in [
        ("Healthy", 25),
        ("Healthy", 52),
        ("Failed", 6000),
        ("Failed", 6000),
        ("Failed", 6000),
    ] {
        c.execute("INSERT INTO probes(provider,ts,outcome,ms,trace) VALUES('stripe','2026-01-01',?,?,'demo')",rusqlite::params![out,ms]).unwrap();
    }
    let v = monitor::summary(&c, "stripe").unwrap();
    assert_eq!(v["p95"], 52);
    assert_eq!(v["successful"], 2);
    assert_eq!(v["streak"], 3)
}
#[tokio::test]
async fn console_is_local_and_contains_no_production_api() {
    let app = router(fresh());
    for (host, origin, expected) in [
        ("localhost", "http://localhost", 200),
        ("other.invalid", "http://other.invalid", 403),
        ("localhost", "https://other.invalid", 403),
    ] {
        let req = HttpRequest::builder()
            .uri("/v1/console")
            .header("Host", host)
            .header("Origin", origin)
            .body(Body::empty())
            .unwrap();
        let r = app.clone().oneshot(req).await.unwrap();
        assert_eq!(r.status(), expected);
        if expected == 200 {
            let b = to_bytes(r.into_body(), 1024 * 1024).await.unwrap();
            assert_eq!(
                serde_json::from_slice::<Value>(&b).unwrap()["providers"]
                    .as_array()
                    .unwrap()
                    .len(),
                7
            )
        }
    }
}
#[test]
fn persisted_routes_survive_restart() {
    let f = std::env::temp_dir().join(format!("vault-test-{}.sqlite", trace()));
    let p = f.to_str().unwrap();
    {
        let db = store::open(p).unwrap();
        enable(&db, "zand", "account.create", "simulation");
    }
    {
        let db = store::open(p).unwrap();
        let c = db.lock().unwrap();
        assert!(read(&c, "zand", "account.create").unwrap().enabled);
        assert_eq!(store::logs(&c, i64::MAX).unwrap().len(), 1)
    }
    std::fs::remove_file(f).unwrap();
}

#[test]
fn schedules_are_separate_and_fail_closed() {
    let db = fresh();
    let mut c = db.lock().unwrap();
    assert!(monitor::configure(&mut c, "unknown", 60).is_err());
    assert!(monitor::configure(&mut c, "zand", 1).is_err());
    monitor::configure(&mut c, "zand", 300).unwrap();
    monitor::configure(&mut c, "stripe", 60).unwrap();
    assert_eq!(monitor::summary(&c, "zand").unwrap()["interval"], 300);
    assert_eq!(monitor::summary(&c, "stripe").unwrap()["interval"], 60);
    monitor::configure(&mut c, "stripe", 0).unwrap();
    assert_eq!(monitor::summary(&c, "stripe").unwrap()["interval"], 0);
}

#[tokio::test]
async fn editable_parameters_are_mapped_redacted_and_bound_to_revision() {
    let db = fresh();
    let r = enable(&db, "zand", "account.create", "simulation");
    let mut body = request(&r, "success");
    let id = body.request_id.clone();
    body.values
        .insert("/AccountName".into(), "Sample Co 77".into());
    body.values
        .insert("/Profile/Type".into(), "Individual".into());
    let Json(reply) = execute(State(db.clone()), Json(body)).await.unwrap();
    assert_eq!(reply["request"]["data"]["AccountName"], "Sample Co 77");
    assert_eq!(reply["request"]["data"]["Profile"]["Type"], "Individual");
    let mut conflict = request(&r, "success");
    conflict.request_id = id;
    conflict
        .values
        .insert("/AccountName".into(), "Another Co".into());
    assert_eq!(
        execute(State(db.clone()), Json(conflict))
            .await
            .unwrap_err()
            .0,
        StatusCode::CONFLICT
    );
    let mut c = db.lock().unwrap();
    assert!(!store::logs(&c, i64::MAX)
        .unwrap()
        .iter()
        .any(|row| row.to_string().contains("Sample Co")));
    assert_eq!(
        store::last_test(&c, &r).unwrap().unwrap()["trace"],
        reply["trace"]
    );
    let changed = store::save(&mut c, r).unwrap();
    assert_eq!(store::last_test(&c, &changed).unwrap(), None);
}
#[test]
fn parameter_types_and_boundaries() {
    let build = |p: &str, id: &str, field: &str, val: &str| {
        let o = catalog::find(p, id).unwrap();
        parameters::apply(
            o,
            adapters::preview(p, o, "AED"),
            &[(field.to_string(), val.to_string())].into(),
        )
    };
    for (p, o, k, v) in [
        ("zand", "account.create", "/AccountName", " "),
        ("zand", "account.create", "/Profile/Type", "Other"),
        ("zand", "access.login", "/password", "secret"),
        ("zand", "account.list", "/toDate", "2020-12-01"),
        ("zand", "account.list", "/fromDate", "2026-02-30"),
        ("zand", "fx.indicative", "/to", "AED"),
        ("zand", "account.read", "path.accountIdentifier", "test/no"),
        ("stripe", "card.accept", "/amount", "0"),
        ("stripe", "card.accept", "/currency", "unknown"),
        ("mpgs", "card.accept", "/order/amount", "0.0001"),
        ("stripe", "card.accept", "/payment_method", "sample"),
    ] {
        assert!(build(p, o, k, v).is_err(), "{o} accepted {k}");
    }
    assert_eq!(
        build("stripe", "card.accept", "/amount", "4200").unwrap()["data"]["amount"],
        4200
    );
    assert_eq!(
        build("stripe", "card.accept", "/currency", "GBP").unwrap()["data"]["currency"],
        "gbp"
    );
    assert_eq!(
        build("zand", "account.read", "path.accountIdentifier", "A12").unwrap()["path"],
        "/v2/accounts/A12"
    );
}
#[test]
fn uptime_excludes_gaps_and_uses_a_rolling_day() {
    let db = fresh();
    let c = db.lock().unwrap();
    let now = chrono::Utc::now();
    for (ago, status) in [
        (86500, "Healthy"),
        (1800, "Healthy"),
        (150, "Failed"),
        (50, "Healthy"),
    ] {
        c.execute(
            "INSERT INTO probes(provider,ts,outcome,ms,trace) VALUES('zand',?,?,23,'demo')",
            rusqlite::params![(now - chrono::Duration::seconds(ago)).to_rfc3339(), status],
        )
        .unwrap();
    }
    let d = monitor::day_window(&c, "zand", now.timestamp_millis()).unwrap();
    assert_eq!(d["checks"], 3);
    assert_eq!(d["successful"], 2);
    assert_eq!(d["up_ms"], 550000);
    assert_eq!(d["observed_ms"], 650000);
}

#[tokio::test]
async fn preview_does_not_enable_a_route_or_count_as_a_test() {
    let db = fresh();
    for p in catalog::providers() {
        for op in p.ops {
            let input = Preview {
                provider: p.id.into(),
                operation: op.id.into(),
                values: Default::default(),
                version: 0,
            };
            let Json(reply) = preview(State(db.clone()), Json(input)).await.unwrap();
            assert_eq!(reply["result"], "Validated");
            let c = db.lock().unwrap();
            let r = read(&c, p.id, op.id).unwrap();
            assert!(!r.enabled);
            assert_eq!(store::last_test(&c, &r).unwrap(), None);
            assert_eq!(reply["request"], adapters::preview(p.id, op, &r.unit));
        }
    }
}
