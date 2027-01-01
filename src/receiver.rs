//! Local sandbox ingress. Accept only the test envelope until the subscribed schema is confirmed.
use crate::{adapters, catalog, db_error, problem, store, Api};
use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};

fn secret() -> Option<String> {
    std::env::var("NETWORK_ZAND_SANDBOX_CALLBACK_SECRET")
        .ok()
        .filter(|s| s.len() >= 32)
}
pub fn configured() -> bool {
    secret().is_some()
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Event {
    event_id: String,
    kind: String,
    synthetic: bool,
}
pub async fn receive(State(db): State<store::Db>, h: HeaderMap, body: Bytes) -> Api {
    accept(&db, h, body, secret().as_deref())
}
pub fn accept(db: &store::Db, h: HeaderMap, body: Bytes, key: Option<&str>) -> Api {
    let id = store::trace();
    let mut conn = db.lock().map_err(db_error)?;
    let tx = conn.transaction().map_err(db_error)?;
    let mut r = store::Route {
        provider: "zand".into(),
        operation: "callback.verify".into(),
        environment: "sandbox".into(),
        enabled: false,
        version: 0,
        unit: String::new(),
        timeout: 0,
        transport: "TLS".into(),
    };
    let reject = |msg: &'static str, status: StatusCode| (status, Json(json!({"error":msg})));
    let mut sig = h.get_all("webhook-signature").iter();
    let verified = sig
        .next()
        .and_then(|s| s.to_str().ok())
        .zip(key)
        .is_some_and(|(s, k)| adapters::verify_callback(&body, s, k.as_bytes()))
        && sig.next().is_none();
    if !verified {
        store::log(
            &tx,
            &r,
            &id,
            "Rejected",
            "No valid signature on sandbox event",
            0,
        )
        .map_err(problem)?;
        tx.commit().map_err(db_error)?;
        return Err(reject(
            "Callback unavailable or unverified",
            StatusCode::UNAUTHORIZED,
        ));
    }
    let parsed = serde_json::from_slice::<Event>(&body)
        .ok()
        .filter(|e| e.synthetic && (1..=96).contains(&e.event_id.len()) && e.event_id.is_ascii());
    let event = parsed.and_then(|e| {
        let op = catalog::providers()
            .into_iter()
            .find(|p| p.id == "zand")?
            .ops
            .into_iter()
            .find(|o| o.method == "EVENT" && o.path == e.kind)?;
        Some((e, op))
    });
    let Some((e, op)) = event else {
        store::log(
            &tx,
            &r,
            &id,
            "Rejected",
            "Invalid synthetic callback envelope",
            0,
        )
        .map_err(problem)?;
        tx.commit().map_err(db_error)?;
        return Err(problem("Unsupported callback"));
    };
    r = store::read(&tx, "zand", op.id).map_err(problem)?;
    if !r.enabled || r.environment != "sandbox" || r.transport != "TLS" {
        r.environment = "sandbox".into();
        store::log(&tx, &r, &id, "Blocked", "Callback route unavailable", 0).map_err(problem)?;
        tx.commit().map_err(db_error)?;
        return Err(reject("Callback route unavailable", StatusCode::FORBIDDEN));
    }
    let evt = format!("{:x}", Sha256::digest(e.event_id.as_bytes()));
    let hash = format!("{:x}", Sha256::digest(&body));
    let prior = tx
        .query_row(
            "SELECT body_hash,trace FROM inbox WHERE event_hash=?",
            [&evt],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    let (result, reference) = match prior {
        Some((old, reference)) if old == hash => ("Duplicate", reference),
        Some((_, reference)) => ("Conflict", reference),
        None => {
            tx.execute(
                "INSERT INTO inbox VALUES(?,?,?,?)",
                params![evt, hash, id, op.id],
            )
            .map_err(db_error)?;
            ("Received", id)
        }
    };
    store::log(
        &tx,
        &r,
        &reference,
        result,
        "Synthetic inbox only. No funds posted.",
        0,
    )
    .map_err(problem)?;
    tx.commit().map_err(db_error)?;
    if result == "Conflict" {
        return Err(reject("Event conflict", StatusCode::CONFLICT));
    }
    Ok(Json(
        json!({"trace":reference,"result":result,"processed":false,"owner":op.owner}),
    ))
}
