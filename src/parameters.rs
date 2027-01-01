//! Public, editable simulation inputs. Profile credentials and destination URLs are never parameters.
use crate::{
    catalog::Operation,
    store::{Result, UNITS},
};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
pub type Values = BTreeMap<String, String>;

#[derive(Serialize)]
pub struct Field {
    key: String,
    label: &'static str,
    kind: &'static str,
    initial: String,
    options: Vec<&'static str>,
}

pub fn fields(op: Operation, preview: &Value) -> Vec<Field> {
    let mut out = Vec::new();
    for (key, label, initial) in [
        ("accountIdentifier", "Account ID", "sample-account"),
        ("merchant", "Merchant ID", "TEST-MERCHANT"),
        ("order", "Order ID", "sample-order"),
        ("id", "Payment ID", "test-ref"),
    ] {
        if op.path.contains(&format!("{{{key}}}")) {
            out.push(Field {
                key: format!("path.{key}"),
                label,
                kind: "identifier",
                initial: initial.into(),
                options: vec![],
            });
        }
    }
    for (key, label, kind) in [
        ("/AccountName", "Account name", "text"),
        ("/ParentAccountId", "Parent account ID", "identifier"),
        ("/Reference", "Reference", "identifier"),
        ("/Profile/Type", "Profile type", "profile"),
        ("/fromDate", "From date", "date"),
        ("/toDate", "To date", "date"),
        ("/from", "From currency", "currency"),
        ("/to", "To currency", "currency"),
        (
            "/Initiation/InstructionIdentification",
            "Instruction ID",
            "identifier",
        ),
        ("/Initiation/InstructedAmount/Amount", "Amount", "amount"),
        (
            "/Initiation/InstructedAmount/Currency",
            "Currency",
            "currency",
        ),
        ("/reference", "Reference", "identifier"),
        (
            "/clientReferenceInformation/code",
            "Reference",
            "identifier",
        ),
        ("/amount", "Amount in minor units", "integer"),
        ("/amount/value", "Amount in minor units", "integer"),
        ("/amount/currency", "Currency", "currency"),
        ("/currency", "Currency", "currency"),
        ("/order/amount", "Amount", "amount"),
        ("/order/currency", "Currency", "currency"),
        (
            "/orderInformation/amountDetails/totalAmount",
            "Amount",
            "amount",
        ),
        (
            "/orderInformation/amountDetails/currency",
            "Currency",
            "currency",
        ),
        ("/cardholder", "Cardholder ID", "identifier"),
        ("/cardholder_id", "Cardholder ID", "identifier"),
        ("/issuing_program_id", "Programme ID", "identifier"),
        ("/balanceAccountId", "Balance account ID", "identifier"),
        ("/merchantAccount", "Merchant account", "identifier"),
    ] {
        let Some(v) = preview["data"].pointer(key) else {
            continue;
        };
        if !v.is_string() && !v.is_u64() {
            continue;
        }
        let mut initial = v
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| v.to_string());
        if kind == "currency" {
            initial.make_ascii_uppercase();
        }
        let options = match kind {
            "currency" => UNITS.to_vec(),
            "profile" => vec!["Business", "Individual"],
            _ => vec![],
        };
        out.push(Field {
            key: key.to_string(),
            label,
            kind,
            initial,
            options,
        });
    }
    out
}
fn valid(field: &Field, v: &str) -> bool {
    if v.is_empty() || v.trim() != v || v.chars().count() > 80 || v.chars().any(char::is_control) {
        return false;
    }
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    match field.kind {
        "text" => true,
        "identifier" => v
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')),
        "date" => {
            v.len() == 10
                && chrono::NaiveDate::parse_from_str(v, "%Y-%m-%d")
                    .is_ok_and(|d| d.to_string() == v)
        }
        "integer" => v.len() <= 12 && digits(v) && !v.starts_with('0'),
        "amount" => {
            let (whole, fraction) = v
                .split_once('.')
                .map(|(a, b)| (a, Some(b)))
                .unwrap_or((v, None));
            whole.len() <= 12
                && digits(whole)
                && fraction.is_none_or(|f| f.len() <= 2 && digits(f))
                && v.bytes().any(|b| b.is_ascii_digit() && b != b'0')
        }
        _ => field.options.contains(&v),
    }
}
pub fn apply(op: Operation, mut preview: Value, values: &Values) -> Result<Value> {
    let schema = fields(op, &preview);
    if values
        .keys()
        .any(|key| !schema.iter().any(|f| f.key == *key))
    {
        return Err("Unknown test parameter");
    }
    let mut path = op.path.to_owned();
    for f in schema {
        let v = values.get(&f.key).unwrap_or(&f.initial);
        if !valid(&f, v) {
            return Err("Invalid test parameter");
        }
        if let Some(k) = f.key.strip_prefix("path.") {
            path = path.replace(&format!("{{{k}}}"), v);
        } else {
            let dest = preview["data"]
                .pointer_mut(&f.key)
                .ok_or("Unknown test parameter")?;
            *dest = if f.kind == "integer" {
                json!(v.parse::<u64>().map_err(|_| "Invalid amount")?)
            } else if f.kind == "currency"
                && dest.as_str().is_some_and(|s| s == s.to_ascii_lowercase())
            {
                json!(v.to_ascii_lowercase())
            } else {
                json!(v)
            };
        }
    }
    preview["path"] = json!(path);
    let b = &preview["data"];
    if b["fromDate"].as_str() > b["toDate"].as_str() {
        return Err("End date precedes start date");
    }
    if op.id == "fx.indicative" && b["from"] == b["to"] {
        return Err("Choose different currencies");
    }
    Ok(preview)
}
