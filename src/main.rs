mod adapters;
mod bank;
mod catalog;
mod monitor;
mod parameters;
use sha2::{Digest, Sha256};
mod receiver;
mod store;
mod transport;

use axum::{
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{Html, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Instant;
use store::{log, read, trace, Db, Route};
type Api = std::result::Result<Json<Value>, (StatusCode, Json<Value>)>;
fn problem(msg: &'static str) -> (StatusCode, Json<Value>) {
    let code = match msg {
        "Storage unavailable" | "Audit store unavailable" => StatusCode::SERVICE_UNAVAILABLE,
        "Request identifier conflict" | "Route changed. Reload before saving." => {
            StatusCode::CONFLICT
        }
        _ => StatusCode::BAD_REQUEST,
    };
    (code, Json(json!({"error":msg})))
}
fn db_error<T>(_: T) -> (StatusCode, Json<Value>) {
    problem("Storage unavailable")
}
fn router(db: Db) -> Router {
    Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../web/index.html")) }),
        )
        .route(
            "/app.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")],
                    include_str!("../web/app.js"),
                )
            }),
        )
        .route(
            "/style.css",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/css")],
                    include_str!("../web/style.css"),
                )
            }),
        )
        .route("/favicon.ico", get(|| async { StatusCode::NO_CONTENT }))
        .route("/health", get(health))
        .route("/v1/console", get(console))
        .route("/v1/routes", post(save))
        .route("/v1/tests", post(execute))
        .route("/v1/previews", post(preview))
        .route("/v1/logs", get(logs))
        .route("/v1/monitor/{provider}", post(probe))
        .route("/v1/monitor/{provider}/schedule", post(schedule))
        .route("/v1/callbacks/zand", post(receiver::receive))
        .layer(DefaultBodyLimit::max(64 * 1024))
        .layer(middleware::from_fn(local_only))
        .with_state(db)
}

async fn local_only(req: Request, next: Next) -> Response {
    let h = req.headers();
    let host = h
        .get(header::HOST)
        .and_then(|x| x.to_str().ok())
        .unwrap_or("");
    let ok = host
        .parse::<axum::http::uri::Authority>()
        .is_ok_and(|a| matches!(a.host(), "localhost" | "127.0.0.1") && !host.contains('@'));
    let same = h
        .get(header::ORIGIN)
        .is_none_or(|x| x.as_bytes() == format!("http://{host}").as_bytes());
    if !ok
        || !same
        || h.get("sec-fetch-site").is_some_and(|s| s == "cross-site")
        || (req.method() == "POST"
            && req.uri().path() != "/v1/callbacks/zand"
            && h.get("x-vault-console").is_none_or(|s| s != "local"))
    {
        return Response::builder()
            .status(StatusCode::FORBIDDEN)
            .body("Local access only".into())
            .unwrap();
    }
    let mut response = next.run(req).await;
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    headers.insert(header::CONTENT_SECURITY_POLICY,"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'".parse().unwrap());
    headers.insert("x-content-type-options", "nosniff".parse().unwrap());
    response
}
async fn health(State(db): State<Db>) -> Api {
    db.lock()
        .map_err(db_error)?
        .query_row("SELECT count(*) FROM routes", [], |r| r.get::<_, i64>(0))
        .map_err(db_error)?;
    Ok(Json(
        json!({"service":"Network Services","status":"ready","production":false}),
    ))
}
async fn console(State(db): State<Db>) -> Api {
    let c = db.lock().map_err(db_error)?;
    let mut list = vec![];
    for p in catalog::providers() {
        let mut routes = vec![];
        for op in &p.ops {
            let r = read(&c, p.id, op.id).map_err(problem)?;
            let example = adapters::preview(p.id, *op, &r.unit);
            routes.push(
                json!({"config":r,"op":op,"preview":example,"fields":parameters::fields(*op,&example),"last":store::last_test(&c,&r).map_err(db_error)?,"connection":transport::support(&r)}),
            );
        }
        list.push(json!({"id":p.id,"name":p.name,"auth":p.auth,"kind":p.kind,"evidence":p.evidence,"routes":routes,"monitor":monitor::summary(&c,p.id).map_err(db_error)?}));
    }
    Ok(Json(
        json!({"providers":list,"logs":store::logs(&c,i64::MAX).map_err(db_error)?,"interval":monitor::interval(),"receiver":receiver::configured(),"units":store::UNITS}),
    ))
}
async fn save(State(db): State<Db>, Json(route): Json<Route>) -> Api {
    let mut c = db.lock().map_err(db_error)?;
    Ok(Json(json!(store::save(&mut c, route).map_err(problem)?)))
}
#[derive(Deserialize)]
struct Page {
    before: Option<i64>,
}
async fn logs(State(db): State<Db>, Query(q): Query<Page>) -> Api {
    let c = db.lock().map_err(db_error)?;
    Ok(Json(json!(
        store::logs(&c, q.before.unwrap_or(i64::MAX)).map_err(db_error)?
    )))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Schedule {
    seconds: u64,
}
async fn schedule(
    State(db): State<Db>,
    Path(id): Path<String>,
    Json(input): Json<Schedule>,
) -> Api {
    let mut c = db.lock().map_err(db_error)?;
    monitor::configure(&mut c, &id, input.seconds).map_err(problem)?;
    Ok(Json(json!({"saved":true})))
}
async fn probe(State(db): State<Db>, Path(id): Path<String>) -> Api {
    Ok(Json(monitor::probe(db, &id).await.map_err(problem)?))
}
// Validate the public example mapping without reserving a dispatch or mutating the route.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Preview {
    provider: String,
    operation: String,
    version: i64,
    values: parameters::Values,
}
async fn preview(State(db): State<Db>, Json(input): Json<Preview>) -> Api {
    let start = Instant::now();
    let op = catalog::find(&input.provider, &input.operation)
        .ok_or_else(|| problem("Unknown provider or operation"))?;
    let c = db.lock().map_err(db_error)?;
    let mut r = read(&c, &input.provider, &input.operation).map_err(problem)?;
    if r.version != input.version {
        return Err(problem("Route changed. Reload before saving."));
    }
    let request = parameters::apply(
        op,
        adapters::preview(&r.provider, op, &r.unit),
        &input.values,
    )
    .map_err(problem)?;
    let id = trace();
    let ms = start.elapsed().as_millis() as i64;
    let detail = "Sample fields passed local validation. No provider call or route change.";
    r.environment = "simulation".into();
    log(&c, &r, &id, "Validated", detail, ms).map_err(problem)?;
    Ok(Json(
        json!({"trace":id,"result":"Validated","detail":detail,"ms":ms,"environment":"simulation","request":request}),
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Test {
    provider: String,
    operation: String,
    version: i64,
    scenario: String,
    request_id: String,
    #[serde(default)]
    values: parameters::Values,
}
async fn execute(State(db): State<Db>, Json(input): Json<Test>) -> Api {
    let start = Instant::now();
    let op = catalog::find(&input.provider, &input.operation)
        .ok_or_else(|| problem("Unknown provider or operation"))?;
    let sc = input.scenario.as_str();
    if !matches!(
        sc,
        "success" | "timeout" | "denied" | "duplicate" | "signature" | "sandbox"
    ) || (sc == "signature" && op.method != "EVENT")
    {
        return Err(problem("Invalid scenario"));
    }
    let id = trace();
    let (r, request) = {
        let mut c = db.lock().map_err(db_error)?;
        let tx = c.transaction().map_err(db_error)?;
        let r = read(&tx, &input.provider, &input.operation).map_err(problem)?;
        if input.version != r.version {
            return Err(problem("Route changed. Reload before saving."));
        }
        let reason = if !r.enabled {
            Some("Enable the route first.")
        } else if (r.environment == "sandbox") != (sc == "sandbox") {
            Some("Environment mismatch. No fallback.")
        } else if sc == "sandbox" && transport::support(&r) != "Ready" {
            Some("No verified sandbox transport for this operation.")
        } else {
            None
        };
        if let Some(why) = reason {
            log(&tx, &r, &id, "Blocked", why, 0).map_err(problem)?;
            tx.commit().map_err(db_error)?;
            return Ok(Json(json!({"trace":id,"result":"Blocked","detail":why})));
        }
        let request = if sc == "sandbox" {
            if !input.values.is_empty() {
                return Err(problem("Sandbox parameters come from the server profile"));
            }
            Value::Null
        } else {
            parameters::apply(
                op,
                adapters::preview(&r.provider, op, &r.unit),
                &input.values,
            )
            .map_err(problem)?
        };
        let mode = if input.values.is_empty() {
            sc.to_string()
        } else {
            format!("{}:{:x}", sc, Sha256::digest(request.to_string()))
        };
        if let Some(prior) =
            store::reserve(&tx, &r, &input.request_id, &mode, &id).map_err(problem)?
        {
            log(
                &tx,
                &r,
                &prior,
                "Duplicate",
                "Existing request retained. No new dispatch.",
                0,
            )
            .map_err(problem)?;
            tx.commit().map_err(db_error)?;
            return Ok(Json(
                json!({"trace":prior,"result":"Duplicate","detail":"No new dispatch."}),
            ));
        }
        log(
            &tx,
            &r,
            &id,
            "Started",
            if sc == "sandbox" {
                "Sandbox check"
            } else {
                "Local fixture"
            },
            0,
        )
        .map_err(problem)?;
        tx.commit().map_err(db_error)?;
        (r, request)
    };
    let (result, detail) = if sc == "sandbox" {
        transport::check(&r).await
    } else {
        adapters::simulation(op, sc)
    };
    let ms = start.elapsed().as_millis() as i64;
    let c = db.lock().map_err(db_error)?;
    log(&c, &r, &id, result, detail, ms).map_err(problem)?;
    Ok(Json(
        json!({"trace":id,"result":result,"detail":detail,"ms":ms,"environment":r.environment,"request":request}),
    ))
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = std::env::var("NETWORK_STATE_DIR").unwrap_or_else(|_| "state".into());
    std::fs::create_dir_all(&root)?;
    let file = std::path::Path::new(&root).join("network.sqlite");
    let db = store::open(file.to_str().ok_or("Invalid state directory")?)?;
    monitor::init(&*db.lock().map_err(|_| "Database lock failed")?)?;
    let port = std::env::var("NETWORK_PORT")
        .unwrap_or_else(|_| "4871".to_owned())
        .parse::<u16>()?;
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    println!(
        "Network Services · http://{} · test environments only",
        listener.local_addr()?
    );
    tokio::spawn(monitor::watch(db.clone()));
    axum::serve(listener, router(db))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}
#[cfg(test)]
mod tests;
