//! No arbitrary destinations or financial writes. Only explicitly provisioned test profiles.
use crate::store::Route;
use futures_util::StreamExt;
use reqwest::{redirect::Policy, Client, Url};
use serde_json::{json, Value};
use std::time::Duration;

pub(crate) fn field(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| {
        v.len() <= 128
            && !v.is_empty()
            && v.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    })
}
fn receiver() -> Option<Url> {
    let url = Url::parse(&std::env::var("NETWORK_TEST_RECEIVER").ok()?).ok()?;
    (url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.port().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
        && url.path().ends_with("/test-events"))
    .then_some(url)
}
fn stripe() -> Option<(String, String)> {
    let key = field("NETWORK_STRIPE_TEST_KEY")?;
    let id = field("NETWORK_STRIPE_TEST_PAYMENT")?;
    ((key.starts_with("sk_test_") || key.starts_with("rk_test_")) && id.starts_with("pi_"))
        .then_some((key, id))
}
fn checkout() -> Option<(String, String, String)> {
    let prefix = field("NETWORK_CHECKOUT_SANDBOX_PREFIX")?;
    let key = field("NETWORK_CHECKOUT_SANDBOX_KEY")?;
    let id = field("NETWORK_CHECKOUT_SANDBOX_PAYMENT")?;
    (prefix.bytes().all(|b| b.is_ascii_alphanumeric())
        && id.starts_with("pay_")
        && key.starts_with("sk_sbox_"))
    .then_some((prefix, key, id))
}
fn adyen() -> Option<(String, String)> {
    let key = std::env::var("NETWORK_ADYEN_TEST_KEY")
        .ok()
        .filter(|s| !s.is_empty() && !s.chars().any(char::is_control))?;
    Some((key, field("NETWORK_ADYEN_TEST_MERCHANT")?))
}
fn identity(r: &Route) -> Option<reqwest::Identity> {
    let name = format!(
        "NETWORK_{}_TEST_IDENTITY_FILE",
        r.provider.to_ascii_uppercase()
    );
    let path = std::env::var_os(name)?;
    let bytes = std::fs::read(path).ok()?;
    reqwest::Identity::from_pem(&bytes).ok()
}
fn mpgs() -> Option<(String, String, String, String)> {
    let merchant = field("NETWORK_MPGS_TEST_MERCHANT")?;
    let pass = std::env::var("NETWORK_MPGS_TEST_PASSWORD")
        .ok()
        .filter(|v| !v.is_empty() && !v.chars().any(char::is_control))?;
    let order = field("NETWORK_MPGS_TEST_ORDER")?;
    let transaction = field("NETWORK_MPGS_TEST_TRANSACTION")?;
    merchant
        .starts_with("TEST")
        .then_some((merchant, pass, order, transaction))
}
pub fn support(r: &Route) -> &'static str {
    if r.transport != "TLS" && (identity(r).is_none() || r.operation.starts_with("credit.")) {
        return "Certificate profile required";
    }
    let ready = match (r.provider.as_str(), r.operation.as_str()) {
        ("zand", "credit.domestic" | "credit.international") => receiver().is_some(),
        ("zand", "account.read" | "statement.read" | "fx.indicative") => {
            crate::bank::profile(r).is_some()
        }
        ("mpgs", "card.status") => mpgs().is_some(),
        ("stripe", "card.status") => stripe().is_some(),
        ("checkout", "card.status") => checkout().is_some(),
        ("adyen", "card.methods") => adyen().is_some(),
        _ => return "Simulation only",
    };
    if ready {
        "Ready"
    } else {
        "Profile required"
    }
}
pub async fn check(r: &Route) -> (&'static str, &'static str) {
    let block = ("Blocked", "The test profile is unavailable.");
    if !r.enabled || r.environment != "sandbox" || support(r) != "Ready" {
        return block;
    }
    let mut builder = Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(r.timeout.into()));
    if r.transport == "mTLS" {
        let Some(i) = identity(r) else { return block };
        builder = builder.identity(i);
    }
    let Ok(client) = builder.build() else {
        return block;
    };
    let (req, expected) = match (r.provider.as_str(), r.operation.as_str()) {
        ("zand", "credit.domestic" | "credit.international") => {
            let Some(url) = receiver() else { return block };
            (
                client
                    .post(url)
                    .json(&json!({"event":r.operation,"synthetic":true,"test":true})),
                None,
            )
        }
        ("zand", "account.read" | "statement.read" | "fx.indicative") => {
            let Some(req) = crate::bank::profile(r).and_then(|p| p.request(&client, r)) else {
                return block;
            };
            req
        }
        ("mpgs", "card.status") => {
            let Some((merchant, pass, order, id)) = mpgs() else {
                return block;
            };
            let url=format!("https://test-gateway.mastercard.com/api/rest/version/100/merchant/{merchant}/order/{order}/transaction/{id}");
            (
                client
                    .get(url)
                    .basic_auth(format!("merchant.{merchant}"), Some(pass)),
                Some(id),
            )
        }
        ("stripe", "card.status") => {
            let Some((key, id)) = stripe() else {
                return block;
            };
            (
                client
                    .get(format!("https://api.stripe.com/v1/payment_intents/{id}"))
                    .bearer_auth(key),
                Some(id),
            )
        }
        ("checkout", "card.status") => {
            let Some((prefix, key, id)) = checkout() else {
                return block;
            };
            (
                client
                    .get(format!(
                        "https://{prefix}.api.sandbox.checkout.com/payments/{id}"
                    ))
                    .bearer_auth(key),
                Some(id),
            )
        }
        ("adyen", "card.methods") => {
            let Some((key, merchant)) = adyen() else {
                return block;
            };
            (client.post("https://checkout-test.adyen.com/v72/paymentMethods").header("X-API-Key",key).json(&json!({"merchantAccount":merchant,"amount":{"currency":r.unit,"value":12345}})),None)
        }
        _ => return block,
    };
    let response = match req.send().await {
        Ok(v) => v,
        Err(e) if e.is_timeout() => return ("Timed out", "Read-only test timed out."),
        Err(_) => return ("Failed", "Test transport failed."),
    };
    match response.status().as_u16() {
        200 => (),
        401 | 403 => return ("Denied", "Check test access."),
        429 => return ("Throttled", "No automatic repeat."),
        _ => return ("Failed", "Unexpected test response."),
    }
    let mut stream = response.bytes_stream();
    let mut buf = vec![];
    while let Some(chunk) = stream.next().await {
        let Ok(b) = chunk else {
            return ("Failed", "Incomplete response.");
        };
        if buf.len() + b.len() > 262144 {
            return ("Failed", "Response exceeds test limit.");
        }
        buf.extend_from_slice(&b)
    }
    let Ok(v) = serde_json::from_slice::<Value>(&buf) else {
        return ("Failed", "Expected a JSON response.");
    };
    match r.provider.as_str() {
        "zand" if crate::bank::verify(r, &v, expected.as_deref()) => (
            "Read",
            "Sandbox read matched its configured reference. No money moved.",
        ),
        "mpgs"
            if v["transaction"]["id"].as_str() == expected.as_deref()
                && v["merchant"]
                    .as_str()
                    .is_some_and(|x| x.starts_with("TEST")) =>
        {
            ("Read", "Test transaction matched.")
        }
        "zand"
            if r.operation.starts_with("credit.")
                && v["received"] == true
                && v["mode"] == "sandbox"
                && v["processed"] == false =>
        {
            (
                "Acknowledged",
                "Vault synthetic receiver only. No bank call or processing.",
            )
        }
        "stripe" if v["livemode"] == false && v["id"].as_str() == expected.as_deref() => {
            ("Read", "Test payment intent matched.")
        }
        "checkout" if v["id"].as_str() == expected.as_deref() => ("Read", "Test payment matched."),
        "adyen" if v["paymentMethods"].is_array() => ("Read", "Test payment methods returned."),
        _ => ("Failed", "Unexpected result. No state change authorised."),
    }
}
