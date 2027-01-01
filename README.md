# Network Services

A standalone Rust integration test service with a local operator console. One API catalogue covers banking, payment gateways and separate issuing capabilities. All routes start disabled. Local simulation, sandbox read checks and inbound test receipts have distinct outcomes. There is no production mode.

## Run locally

Use a current stable Rust toolchain with a C compiler for bundled SQLite.

```sh
cargo build --locked
cargo test --locked
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo run --locked
```

Open [the local console](http://127.0.0.1:4871). Under **API routes** select a provider, then an operation. Edit the sample fields and check the mapped request. **Validate sample** checks a disabled route locally. For sandbox routes, choose **Edit sample** to validate without dispatch. Use **Manage configuration** to save the environment, currency, transport and timeout. For a local test, enable simulation and run a scenario. Inspect the response and its activity trace. The schedule selector is in **Monitoring**.

The console binds only to loopback. Use a separate local OS account and a private state directory. Do not expose this operator UI directly to a shared network. It has no staff login or production authorisation. It assumes a trusted local operator. For an isolated server test, run the same binary under an unprivileged account and use an approved private access path. Do not supply live keys, real personal information, card numbers or merchant documents.

The optional browser regression requires Node.js and Playwright with Chromium. After building, run `node tests/console.cjs`. Set `CHROME_BIN` to a local Chrome executable if needed. It starts a fresh temporary console, a loopback-only synthetic receiver and an isolated database. It neither reads nor reuses your runtime provider profiles.

## What works

- The test catalogue and mapping previews are defined in `src/catalog.rs` and `src/adapters.rs`. Adding a provider still requires code. Settings for an existing operation are editable in the UI.
- The service records changes, test attempts and results locally. A route revision prevents stale updates. Reusing an identical request ID returns the recorded trace. A changed request under the same ID is rejected. No automatic write retry is performed.
- Zand test events use an explicit synthetic envelope. They are verified and deduplicated locally. This is not a certified bank event parser, an event broker or a settlement engine.
- Only the listed reads and receiver checks can make outbound requests. A mapped operation is not proof of integration. No real account opening, card issuance, payment, refund, FX execution, settlement or ledger posting is enabled.
- Payment decisions, merchant onboarding, account eligibility, fees, reconciliation matching, TMS, merchant webhooks and the ledger are owned by other services. The display of an owner in the console does not grant or enforce access.

## Local API

| Method and path | Contract |
| --- | --- |
| GET /health | Readiness of local configuration storage |
| GET /v1/console | Provider catalogue, route versions, editable sample fields, latest test per revision, logs and 24-hour probe summaries |
| POST /v1/routes | Submit the full route returned by the console with the current version. Simulation or sandbox only. |
| POST /v1/previews | Submit provider, operation, version and a values map keyed by the field names returned by the console. This validates a sample locally, even for disabled routes. It does not dispatch or count as a route test. |
| POST /v1/tests | Provider, operation, version, scenario and unique request_id (UUID). An optional values map edits simulation parameters. Sandbox checks use only the server profile. The response includes a trace. |
| GET /v1/logs | Up to 200 records, newest first. Use before with the last sequence to continue. |
| POST /v1/monitor/{provider} | Check the registered health endpoint once. |
| POST /v1/monitor/{provider}/schedule | Set seconds to 0, 60, 300, 900 or 3600. Zero means manual. |
| POST /v1/callbacks/zand | Test event only. Verify the webhook-signature over the original bytes, accept a supported event_id and kind with synthetic set to true, store a receipt without the raw body. |

Console mutations require the same-origin operator UI or the local X-Vault-Console header with value local. This is a browser request guard, not user authentication. An identical callback returns its existing trace. Conflicting bytes for an event ID return HTTP 409. No event releases money.

## Runtime configuration

Set runtime values through a protected server profile. Keep secrets outside this repository. The browser never requests a raw credential. These options are disabled when absent.

| Setting | Usage |
| --- | --- |
| NETWORK_PORT, NETWORK_STATE_DIR | Local port and SQLite state directory. Defaults to 4871 and state. |
| NETWORK_MONITOR_SECONDS | Default check interval until the operator sets a schedule. |
| NETWORK_{PROVIDER}_SANDBOX_HEALTH | Administrator-approved HTTPS test health endpoint. Host labels must include sandbox, test, uat or apitest. Only /health, /healthz, /ready, /readyz and /status are accepted. No redirects, credentials or queries. The operator must independently verify the destination. |
| NETWORK_{PROVIDER}_TEST_IDENTITY_FILE | Optional protected PEM identity file for eligible outbound mutual TLS checks. No mutual TLS on the loopback receiver. |
| NETWORK_TEST_RECEIVER | Loopback HTTP synthetic acknowledgement endpoint ending in /test-events. No bank request. |
| NETWORK_ZAND_SANDBOX_CALLBACK_SECRET | Isolated synthetic test signing reference supplied at runtime. Use at least 32 bytes. |
| NETWORK_ZAND_TEST_ORIGIN, NETWORK_ZAND_TEST_TOKEN | Approved Zand UAT origin or an isolated loopback simulator with a dedicated synthetic token. An HTTP simulator is unencrypted and must use dummy credentials only. |
| NETWORK_ZAND_TEST_ACCOUNT, NETWORK_ZAND_TEST_FROM, NETWORK_ZAND_TEST_TO | Test account and ISO dates for account and statement reads. Maximum difference of 30 days. Indicative FX uses the selected sample currency. |
| NETWORK_STRIPE_TEST_KEY, NETWORK_STRIPE_TEST_PAYMENT | Test-only Stripe payment intent lookup. |
| NETWORK_CHECKOUT_SANDBOX_PREFIX, NETWORK_CHECKOUT_SANDBOX_KEY, NETWORK_CHECKOUT_SANDBOX_PAYMENT | Sandbox payment lookup on the provisioned Checkout.com prefix. |
| NETWORK_ADYEN_TEST_KEY, NETWORK_ADYEN_TEST_MERCHANT | List test payment methods. |
| NETWORK_MPGS_TEST_MERCHANT, NETWORK_MPGS_TEST_PASSWORD, NETWORK_MPGS_TEST_ORDER, NETWORK_MPGS_TEST_TRANSACTION | Test gateway transaction lookup for a TEST merchant. Confirm gateway region and API version before configuring. |

Provider IDs are uppercase in environment variable names. Credentials and entitlements must belong to the specific sandbox. Transport checks are unverified against external providers until their test accounts have been provisioned. Cybersource and card issuance have no connected execution path in this build. Mastercard Issuing requires an issuer programme and provider contract. Simulation responses are fixtures. No production URLs or financial requests can be selected in the console.

## Operational limits

Probe success is based on HTTP 200 or 204 from a configured health endpoint. It is not a guarantee of transaction processing. The console shows up to 50 probes. Response time percentiles use successful probes only. A sequence of three failures shows an incident banner. Refresh the view to read new results. External alerts, durable workflow delivery, staff SSO, dual approval, merchant mandates, secret rotation, trusted event sources, automated retention and recovery exercises remain release requirements.
