//! Typed sandbox-only read commands. An administrator supplies the test token out of band.
//! The production origin and all writes are excluded.
use crate::store::Route;
use reqwest::{Client, RequestBuilder, Url};
use serde_json::Value;

pub fn base(input: &str) -> Option<Url> {
    let u = Url::parse(input).ok()?;
    if u.username() != ""
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || u.path() != "/"
    {
        return None;
    }
    match (u.scheme(), u.host_str(), u.port()) {
        ("http", Some("127.0.0.1"), Some(_)) | ("https", Some("api.uat.zand.ae"), None) => Some(u),
        _ => None,
    }
}
pub struct BankRead {
    base: Url,
    token: String,
    account: Option<String>,
    dates: Option<(String, String)>,
}
fn dates() -> Option<(String, String)> {
    let parse =
        |n: &str| chrono::NaiveDate::parse_from_str(&std::env::var(n).ok()?, "%Y-%m-%d").ok();
    let a = parse("NETWORK_ZAND_TEST_FROM")?;
    let b = parse("NETWORK_ZAND_TEST_TO")?;
    ((0..=30).contains(&(b - a).num_days())).then(|| (a.to_string(), b.to_string()))
}
pub fn profile(r: &Route) -> Option<BankRead> {
    let base = base(&std::env::var("NETWORK_ZAND_TEST_ORIGIN").ok()?)?;
    let token = std::env::var("NETWORK_ZAND_TEST_TOKEN")
        .ok()
        .filter(|s| !s.is_empty() && !s.chars().any(char::is_whitespace))?;
    let account = match r.operation.as_str() {
        "account.read" | "statement.read" => {
            Some(crate::transport::field("NETWORK_ZAND_TEST_ACCOUNT")?)
        }
        "fx.indicative" => None,
        _ => return None,
    };
    let dates = if r.operation == "statement.read" {
        Some(dates()?)
    } else {
        None
    };
    if r.transport == "mTLS" && base.scheme() != "https" {
        return None;
    }
    Some(BankRead {
        base,
        token,
        account,
        dates,
    })
}
pub fn pair(unit: &str) -> (&str, &str) {
    (unit, if unit == "USD" { "AED" } else { "USD" })
}
impl BankRead {
    pub fn request(self, client: &Client, r: &Route) -> Option<(RequestBuilder, Option<String>)> {
        let path = match (r.operation.as_str(), self.account.as_deref()) {
            ("fx.indicative", _) => "/v2/payments/fx-rate".to_string(),
            ("account.read", Some(id)) => format!("/v2/accounts/{id}"),
            ("statement.read", Some(id)) => format!("/v2/transactions/{id}"),
            _ => return None,
        };
        let mut url = self.base.join(&path).ok()?;
        if let Some((a, b)) = self.dates {
            url.query_pairs_mut()
                .append_pair("fromDate", &a)
                .append_pair("toDate", &b);
        } else if r.operation == "fx.indicative" {
            let (from, to) = pair(&r.unit);
            url.query_pairs_mut()
                .append_pair("from", from)
                .append_pair("to", to);
        }
        Some((client.get(url).bearer_auth(self.token), self.account))
    }
}
pub fn verify(r: &Route, v: &Value, expected: Option<&str>) -> bool {
    let valid_rate = |key: &str| {
        v[key]
            .as_str()
            .and_then(|x| x.parse::<f64>().ok())
            .is_some_and(|x| x.is_finite() && x > 0.0)
    };
    match r.operation.as_str() {
        "fx.indicative" => {
            let (from, to) = pair(&r.unit);
            v["From"] == from && v["To"] == to && valid_rate("BuyRate") && valid_rate("SellRate")
        }
        "account.read" => {
            expected.is_some()
                && v["Account"]["AccountId"].as_str() == expected
                && v["Account"]["Currency"] == r.unit
        }
        "statement.read" => {
            expected.is_some()
                && v["StatementInfo"]["AccountId"].as_str() == expected
                && v["StatementRecords"].is_array()
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn origin_restriction() {
        for bad in [
            "https://example.org/",
            "http://example.org/",
            "http://localhost:3000/",
            "https://example.org@api.uat.zand.ae/",
            "https://api.uat.zand.ae/foo",
        ] {
            assert!(base(bad).is_none())
        }
        assert!(base("http://127.0.0.1:3456").is_some())
    }
    #[tokio::test]
    async fn round_trip_fx_read() {
        use axum::{extract::Query, http::HeaderMap, routing::get, Json, Router};
        let app=Router::new().route("/v2/payments/fx-rate",get(|h:HeaderMap,Query(params):Query<std::collections::HashMap<String,String>>| async move {
       assert_eq!(h["authorization"],"Bearer synthetic");
       Json(json!({"From":params["from"],"To":params["to"],"BuyRate":"1.00","SellRate":"1.02"}))
    }));
        let Ok(listener) = tokio::net::TcpListener::bind("127.0.0.1:0").await else {
            panic!("test needs local loopback")
        };
        let base = base(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let r = Route {
            provider: "zand".into(),
            operation: "fx.indicative".into(),
            enabled: true,
            unit: "USD".into(),
            environment: "sandbox".into(),
            transport: "TLS".into(),
            timeout: 5,
            version: 1,
        };
        let read = BankRead {
            base,
            token: "synthetic".into(),
            account: None,
            dates: None,
        };
        let client = Client::builder().no_proxy().build().unwrap();
        let (req, expected) = read.request(&client, &r).unwrap();
        let mut v = req.send().await.unwrap().json::<Value>().await.unwrap();
        assert!(verify(&r, &v, expected.as_deref()));
        v["From"] = json!("AED");
        assert!(!verify(&r, &v, None));
        server.abort()
    }
}
