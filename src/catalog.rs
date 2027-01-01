//! Protocol metadata only. Routing policy and operator settings are persisted separately.
use serde::Serialize;
#[derive(Clone, Copy, Serialize, Debug)]
pub struct Operation {
    pub id: &'static str,
    pub label: &'static str,
    pub owner: &'static str,
    pub method: &'static str,
    pub path: &'static str,
    pub group: &'static str,
}
#[derive(Serialize)]
pub struct Provider {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    pub auth: &'static str,
    pub evidence: &'static str,
    pub ops: Vec<Operation>,
}
fn op(
    id: &'static str,
    label: &'static str,
    owner: &'static str,
    method: &'static str,
    path: &'static str,
    group: &'static str,
) -> Operation {
    Operation {
        id,
        label,
        owner,
        method,
        path,
        group,
    }
}
pub fn providers() -> Vec<Provider> {
    let accounts = "Account Enablement";
    let payments = "Payment Services";
    let mut result = vec![Provider {
        id: "zand",
        name: "Zand Bank",
        kind: "Banking",
        auth: "Bearer and signed payloads",
        evidence: "Local v2 mock and captured account documentation. Bank UAT contract pending.",
        ops: vec![
            op(
                "account.create",
                "Issue virtual IBAN",
                accounts,
                "POST",
                "/v2/accounts",
                "Accounts",
            ),
            op(
                "account.list",
                "Find issued account",
                accounts,
                "GET",
                "/v2/accounts/{accountIdentifier}/list",
                "Accounts",
            ),
            op(
                "account.read",
                "Read account and balance",
                accounts,
                "GET",
                "/v2/accounts/{accountIdentifier}",
                "Accounts",
            ),
            op(
                "account.update",
                "Set credit and debit locks",
                accounts,
                "PUT",
                "/v2/accounts/{accountIdentifier}",
                "Accounts",
            ),
            op(
                "account.profile",
                "Change account profile",
                accounts,
                "PATCH",
                "/v2/accounts/{accountIdentifier}/profile",
                "Accounts",
            ),
            op(
                "account.close",
                "Close account",
                accounts,
                "POST",
                "/v2/accounts/{accountIdentifier}/close",
                "Accounts",
            ),
            op(
                "payment.domestic",
                "Domestic transfer",
                payments,
                "POST",
                "/v2/payments/domestic",
                "Payments",
            ),
            op(
                "payment.international",
                "International transfer",
                payments,
                "POST",
                "/v2/payments/international",
                "Payments",
            ),
            op(
                "fx.indicative",
                "Indicative FX rate",
                "Treasury",
                "GET",
                "/v2/payments/fx-rate",
                "Treasury",
            ),
            op(
                "statement.read",
                "Read statement",
                "Reconciliation",
                "GET",
                "/v2/transactions/{accountIdentifier}",
                "Reconciliation",
            ),
            op(
                "credit.domestic",
                "Domestic credit received",
                payments,
                "EVENT",
                "INCOMING_DOMESTIC_TRANSACTION_STATUS",
                "Callbacks",
            ),
            op(
                "credit.international",
                "International credit received",
                payments,
                "EVENT",
                "INCOMING_INTERNATIONAL_TRANSACTION_STATUS",
                "Callbacks",
            ),
            op(
                "access.login",
                "Obtain access token",
                "Network Services",
                "POST",
                "/v2/auth/login",
                "Session",
            ),
        ],
    }];
    for (id, name, auth, method, path, issue, lookup) in [
        (
            "stripe",
            "Stripe",
            "Test secret reference",
            "POST",
            "/v1/payment_intents",
            "/v1/issuing/cards",
            "/v1/payment_intents/{id}",
        ),
        (
            "checkout",
            "Checkout.com",
            "Sandbox key and account prefix",
            "POST",
            "/payments",
            "/issuing/cards",
            "/payments/{id}",
        ),
        (
            "adyen",
            "Adyen",
            "Test API key and merchant account",
            "POST",
            "/v71/payments",
            "/bcl/v2/paymentInstruments",
            "",
        ),
        (
            "mpgs",
            "Mastercard Gateway",
            "Test merchant authentication",
            "PUT",
            "/api/rest/version/100/merchant/{merchant}/order/{order}/transaction/{id}",
            "",
            "/api/rest/version/100/merchant/{merchant}/order/{order}/transaction/{id}",
        ),
        (
            "cybersource",
            "Visa Cybersource",
            "Merchant signing profile",
            "POST",
            "/pts/v2/payments",
            "",
            "/tss/v2/transactions/{id}",
        ),
    ] {
        let mut ops = vec![op(
            "card.accept",
            "Start card payment",
            payments,
            method,
            path,
            "Acceptance",
        )];
        if id == "adyen" {
            ops.push(op(
                "card.methods",
                "List payment methods",
                payments,
                "POST",
                "/v72/paymentMethods",
                "Acceptance",
            ))
        }
        if !lookup.is_empty() {
            ops.push(op(
                "card.status",
                "Retrieve payment",
                payments,
                "GET",
                lookup,
                "Acceptance",
            ))
        }
        if !issue.is_empty() {
            ops.push(op(
                "card.issue",
                "Issue virtual card",
                "Card Issuance",
                "POST",
                issue,
                "Issuing",
            ))
        }
        result.push(Provider {
            id,
            name,
            kind: "Card gateway",
            auth,
            evidence: "Public reference mapping. Test merchant and product entitlement required.",
            ops,
        })
    }
    result.push(Provider {
        id: "mastercard",
        name: "Mastercard Issuing",
        kind: "Issuer",
        auth: "Awaiting issuer profile",
        evidence: "Issuer processor and programme contract required. No endpoint assumed.",
        ops: vec![],
    });
    result
}
pub fn find(provider: &str, operation: &str) -> Option<Operation> {
    providers()
        .into_iter()
        .find(|p| p.id == provider)?
        .ops
        .into_iter()
        .find(|o| o.id == operation)
}
