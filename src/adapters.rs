//! Adapter-level translation. All examples are synthetic. Private material is never returned.
use crate::catalog::Operation;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::Sha256;

pub fn verify_callback(raw: &[u8], sig: &str, key: &[u8]) -> bool {
    if key.is_empty() {
        return false;
    }
    let Ok(bytes) = STANDARD.decode(sig) else {
        return false;
    };
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(key) else {
        return false;
    };
    mac.update(raw);
    mac.verify_slice(&bytes).is_ok()
}

pub fn preview(id: &str, op: Operation, unit: &str) -> Value {
    let path = op
        .path
        .replace("{accountIdentifier}", "sample-account")
        .replace("{id}", "test-ref")
        .replace("{merchant}", "TEST-MERCHANT")
        .replace("{order}", "sample-order");
    let amount = 12345;
    let ccy = unit.to_ascii_lowercase();
    let body = match (id, op.id) {
        ("zand", "account.create") => {
            json!({"ParentAccountId":"demo-parent","AccountName":"Demo Trading","Reference":"VLT-DEMO-01","Profile":{"Type":"Business","IdentifierDocuments":"[synthetic fixture]"}})
        }
        ("zand", "account.profile") => {
            json!({"Profile":{"Type":"Business","IdentifierDocuments":"[synthetic fixture]"}})
        }
        ("zand", "account.update" | "account.close") => {
            json!({"Account":"[approved account instruction]"})
        }
        ("zand", "account.list" | "statement.read") => {
            json!({"fromDate":"2026-12-01","toDate":"2026-12-02"})
        }
        ("zand", "fx.indicative") => json!({"from":unit,"to":if unit=="USD"{"AED"}else{"USD"}}),
        ("zand", "payment.domestic" | "payment.international") => {
            let mut b = json!({"Initiation":{"InstructionIdentification":"VLT-DEMO-01","InstructedAmount":{"Amount":"123.45","Currency":unit}}});
            if op.id == "payment.international" {
                b["Risk"] = json!("[approved risk data]")
            }
            b
        }
        ("zand", "access.login") => {
            json!({"username":"[service reference]","password":"[withheld]"})
        }
        ("zand", _) if op.method == "EVENT" => {
            json!({"event":op.path,"reference":"VLT-DEMO-01","synthetic":true})
        }
        ("stripe", "card.accept") => {
            json!({"amount":amount,"currency":ccy,"payment_method":"[token]","confirm":false})
        }
        ("checkout", "card.accept") => {
            json!({"amount":amount,"currency":unit,"source":{"type":"token","token":"[token]"},"capture":false})
        }
        ("adyen", "card.methods") => {
            json!({"merchantAccount":"demo-merchant","amount":{"value":amount,"currency":unit}})
        }
        ("adyen", "card.accept") => {
            json!({"amount":{"value":amount,"currency":unit},"merchantAccount":"demo-merchant","reference":"VLT-DEMO-01","paymentMethod":{"type":"scheme","storedPaymentMethodId":"[token]"}})
        }
        ("mpgs", "card.accept") => {
            json!({"apiOperation":"AUTHORIZE","order":{"amount":"123.45","currency":unit},"sourceOfFunds":{"type":"CARD","token":"[token]"}})
        }
        ("cybersource", "card.accept") => {
            json!({"clientReferenceInformation":{"code":"VLT-DEMO-01"},"processingInformation":{"capture":false},"orderInformation":{"amountDetails":{"totalAmount":"123.45","currency":unit}},"paymentInformation":{"paymentInstrument":{"id":"[token]"}}})
        }
        ("stripe", "card.issue") => {
            json!({"cardholder":"demo-cardholder","currency":ccy,"type":"virtual","status":"inactive"})
        }
        ("checkout", "card.issue") => {
            json!({"cardholder_id":"demo-cardholder","type":"virtual","issuing_program_id":"demo-programme"})
        }
        ("adyen", "card.issue") => {
            json!({"balanceAccountId":"demo-account","type":"card","card":{"formFactor":"virtual"}})
        }
        _ => json!({}),
    };
    json!({"method":op.method,"path":path,"data":body,"direction":if op.method=="EVENT"{"Inbound"}else{"Outbound"}})
}

pub fn simulation(op: Operation, scenario: &str) -> (&'static str, &'static str) {
    match scenario {
        "timeout" if matches!(op.method, "GET" | "EVENT") => (
            "Timed out",
            "No result received. Check the trace before retrying.",
        ),
        "timeout" => (
            "Unknown",
            "The write outcome is unknown. Reconcile before any repeat.",
        ),
        "denied" => (
            "Rejected",
            "The provider rejected the request. Review the configuration.",
        ),
        "duplicate" => (
            "Duplicate",
            "The existing reference was recognised. No second dispatch.",
        ),
        "signature" => (
            "Rejected",
            "The callback signature check failed. No event forwarded.",
        ),
        "success" if op.method == "EVENT" => (
            "Received",
            "The event would go to Payment Services. Settlement is unconfirmed.",
        ),
        "success" if op.method == "GET" => (
            "Read",
            "A synthetic response was mapped. No balance changed.",
        ),
        "success" => (
            "Accepted",
            "Synthetic acknowledgement only. No settlement or activation.",
        ),
        _ => ("Blocked", "Unsupported scenario."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_callback_bytes() {
        let mut mac = Hmac::<Sha256>::new_from_slice(b"synthetic").unwrap();
        mac.update(b"{}");
        let sig = STANDARD.encode(mac.finalize().into_bytes());
        assert!(verify_callback(b"{}", &sig, b"synthetic"));
        assert!(!verify_callback(b"{ }", &sig, b"synthetic"));
        assert!(!verify_callback(b"{}", &sig, b"other"));
        assert!(!verify_callback(b"{}", "invalid!", b""));
    }
}
