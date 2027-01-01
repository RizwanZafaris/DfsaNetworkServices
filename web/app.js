"use strict";
const root = document.querySelector("#app"),
  $ = (s) => document.querySelector(s);
const paths = {
  home: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  bank: "M2 9h20L12 3 2 9ZM5 12v6m5-6v6m4-6v6m5-6v6M2 21h20",
  routes:
    "M3 6h11l-3-3m3 3-3 3M21 18H10l3-3m-3 3 3 3M4 16a2 2 0 1 0 0 4 2 2 0 1 0 0-4M20 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4",
  play: "M6 4 20 12 6 20Z",
  heart: "M2 12h5l3-8 4 16 3-8h5",
  logs: "M6 3h13v18H6zM3 7h5m-5 5h5m-5 5h5M11 8h5m-5 4h5m-5 4h3",
  lock: "M6 10h12v11H6zM8 10V7a4 4 0 1 1 8 0v3M12 14v3",
  chev: "m9 6 6 6-6 6",
  right: "M4 12h16m-6-6 6 6-6 6",
  refresh: "M20 11a8 8 0 1 0-2 6m2-12v6h-6",
  shield: "M12 2 3 6v6c0 5 6 9 9 10 3-1 9-5 9-10V6zM8 12l3 3 5-6",
  ok: "m5 12 4 4 10-10",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5M12 7v.4",
  config:
    "M3 6h9m4 0h5M3 12h4m4 0h10M3 18h11m4 0h3M12 4h4v4h-4zM7 10h4v4H7zM14 16h4v4h-4z",
  down: "M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4",
  chain:
    "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1m2 7a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
};
const menu = {
  home: "Overview",
  routes: "API routes",
  play: "Test console",
  heart: "Monitoring",
  logs: "Activity logs",
  lock: "Security",
};
const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const offline = !!window.VAULT_SAMPLE;
let data,
  view = "home",
  bank = "zand",
  op = "account.create",
  filter = "all",
  logBank = "all",
  logState = "all",
  search = "",
  traceId = "",
  result = null,
  tab = "request",
  toastTimer,
  pending = false,
  dirty = false;
const getBank = (id) => data.providers.find((p) => p.id === id),
  current = () => getBank(bank),
  route = () => current().routes.find((r) => r.op.id === op);
const time = (s) =>
  new Date(s).toLocaleString("en-GB", {
    timeZone: "Asia/Dubai",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
const tag = (s, c = "") =>
  `<span class="tag ${c}"><span class="dot"></span>${esc(s)}</span>`;
const severity = (s) =>
  ["Received", "Read", "Healthy", "Acknowledged", "Accepted"].includes(s)
    ? "good"
    : [
          "Failed",
          "Conflict",
          "Timed out",
          "Rejected",
          "Unavailable",
          "Connection failed",
          "Denied",
        ].includes(s)
      ? "bad"
      : ["Blocked", "Unknown", "Duplicate"].includes(s)
        ? "warning"
        : "info";
const btn = (a, l, i, c = "", off = false) =>
  `<button class="${c}" data-action="${a}" ${off ? "disabled" : ""}>${i ? icon(i) : ""}${l}</button>`;
const select = (id, arr, sel, label) =>
  `<select id="${id}" aria-label="${esc(label)}">${arr
    .map((v) => {
      let [k, n] = Array.isArray(v) ? v : [v, v];
      return `<option value="${esc(k)}" ${sel === k ? "selected" : ""}>${esc(n)}</option>`;
    })
    .join("")}</select>`;
const field = (l, id, choices, sel) =>
  `<label>${l}${select(id, choices, sel, l)}</label>`;
const dl = (arr) =>
  `<dl>${arr.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>`;
const note = (t, s, warning = false) =>
  `<div class="notice ${warning ? "warn" : ""}">${icon(warning ? "info" : "shield")}<div><b>${esc(t)}</b>${esc(s)}</div></div>`;
const empty = (t, s, k = "logs") =>
  `<div class="empty"><div class="glyph">${icon(k)}</div><h3>${esc(t)}</h3><p>${esc(s)}</p></div>`;
const header = (t, s, a = "") =>
  `<div class="spread"><div><h1>${t}</h1><p>${s}</p></div><div class="actions">${a}</div></div>`;
const stat = (k, t, v, s) =>
  `<div class="stat"><div class="statline">${icon(k)}${t}</div><div class="big">${v}</div><small>${esc(s)}</small></div>`;
const provider = (p) =>
  `<div class="provider"><span class="logo ${p.id}">${["mpgs", "mastercard"].includes(p.id) ? '<span class="cardsymbol"></span>' : { stripe: "s", checkout: "C", zand: "Z", adyen: "A", cybersource: "V" }[p.id]}</span><div>${esc(p.name)}<small>${p.kind}</small></div></div>`;
const choices = () => data.providers.map((p) => [p.id, p.name]);
const pickProvider = () => select("bank", choices(), bank, "Provider");
const picker = () =>
  `<div class="half">${field("Provider", "bank", choices(), bank)}${field(
    "Operation",
    "op",
    current().routes.map((r) => [r.op.id, r.op.label]),
    op,
  )}</div>`;
function state(p) {
  const m = p.monitor,
    last = m.history[0];
  if (!m.configured) return tag("Unconfigured");
  if (!last) return tag("No checks", "info");
  if (Date.now() - Date.parse(last.time) > Math.max(m.interval * 2, 300) * 1000)
    return tag("Stale", "warning");
  return tag(last.result, severity(last.result));
}
function notice(s) {
  clearTimeout(toastTimer);
  $("#toast").textContent = s;
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 3600);
}
function shell(body) {
  root.innerHTML = `<aside><div class="brand"><svg viewBox="0 0 38 29" aria-hidden="true"><path stroke="#15503d" fill="none" stroke-width="4.4" stroke-linejoin="round" stroke-linecap="round" d="M16 24H7C2 24 3 21 5 17L11 7Q15 1 19 9L25 24 33 8"/><path fill="#b07b54" d="M24 13 29 3H37Z"/></svg>Vault<small>Staff</small></div>
    <div class="navgroup"><div class="overline">Network Services</div>${Object.entries(
      menu,
    )
      .map(
        ([k, v]) =>
          `${k === "heart" ? '<div class="overline">Operations</div>' : ""}<button data-action="nav:${k}" class="nav ${view === k ? "on" : ""}" ${view === k ? 'aria-current="page"' : ""}>${icon(k)}${v}</button>`,
      )
      .join("")}</div>
    <div class="foot"><div class="row"><span class="glyph">${icon("lock")}</span><div><strong>Production locked</strong><small>Test environments only</small></div></div></div></aside>
    <div><div class="top"><div class="row crumb">Vault ${icon("chev")} Network Services ${icon("chev")} <b>${menu[view]}</b></div><div class="row">${tag(offline ? "Offline preview" : "Test workspace", "warning")}${btn("refresh", "Refresh", "refresh", "ghost")}<div class="avatar" title="Operator">OP</div></div></div>
    <main id="content" tabindex="-1">${body}</main></div>`;
  document.title = `${menu[view]} · Vault Network Services`;
}
function overview() {
  const ps = data.providers,
    all = ps.flatMap((p) => p.routes),
    enabled = all.filter((r) => r.config.enabled),
    checks = ps.filter((p) => p.monitor.configured),
    recent = data.logs.filter((l) => l.result !== "Started").slice(0, 4);
  const shown = ps.filter((p) => filter === "all" || p.kind === filter);
  return (
    header(
      "Network Services",
      "Configure bank and card connections, test routes and trace responses.",
      btn("nav:routes", "Configure routes", "config") +
        btn("nav:play", "Run a test", "play", "btn-primary"),
    ) +
    `<div class="stats">${stat("bank", "Providers", ps.length, ps.filter((x) => x.routes.length).length + " with mapped operations")}${stat("routes", "Enabled routes", enabled.length + " <span>/ " + all.length + "</span>", enabled.filter((r) => r.config.environment === "sandbox").length + " in sandbox")}${stat("heart", "Health checks", checks.length + " <span>/ " + ps.length + "</span>", "Configured providers")}${stat("lock", "Production", "Locked", "No live dispatch")}</div>
 <div class="grid"><section class="box"><div class="boxhead spread"><div><h2>Provider directory</h2><p>Select a provider to manage its routes.</p></div>${select("filter", [["all", "All providers"], "Banking", "Card gateway", "Issuer"], filter, "Provider type")}</div>
 <div class="tablewrap"><table class="mobilelist"><thead><tr><th>Provider</th><th>Enabled</th><th class="desk">Monitoring</th><th></th></tr></thead><tbody>${shown
   .map((p) => {
     let n = p.routes.filter((r) => r.config.enabled).length;
     return `<tr><td><button class="link" data-action="provider:${p.id}">${provider(p)}</button></td><td>${p.routes.length ? `<strong>${n}</strong> <span class="soft">of ${p.routes.length}</span>` : tag("Contract needed", "warning")}</td><td class="desk">${state(p)}</td><td><button class="ghost icononly" data-action="provider:${p.id}" aria-label="Manage ${p.name}">${icon("chev")}</button></td></tr>`;
   })
   .join("")}</tbody></table></div></section>
 <div class="stack side"><section class="panel hero stack"><div class="row"><div class="overline">Connection guide</div>${icon("chain")}</div><h2>Trace a Zand credit</h2><p>Follow a synthetic callback from the bank adapter to the Payment Services handoff.</p>
 <svg class="signal" viewBox="0 0 320 54" aria-label="Bank to adapter to payment service"><path d="M28 27H290" stroke="#86b49d" stroke-dasharray="4 4"/><g fill="#285745" stroke="#749580"><circle cx="28" cy="27" r="24"/><circle cx="160" cy="27" r="24"/><circle cx="292" cy="27" r="24"/></g>${["bank", "routes", "shield"].map((k, i) => `<path transform="translate(${16 + i * 132},15)" d="${paths[k]}" stroke="#eef8eb" fill="none" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`).join("")}<path d="m93 23 4 4-4 4m132-8 4 4-4 4" stroke="#c2ddb5" fill="none" stroke-width="2"/></svg><div>${btn("guide", "Open callback test", "right")}</div></section>
 <section class="panel stack"><div class="spread"><h2>Recent activity</h2>${btn("nav:logs", "View logs", "right", "ghost")}</div>${recent.length ? recent.map((l) => `<div class="row timeline"><span class="glyph">${icon(l.result === "Configured" ? "config" : "play")}</span><div><strong>${esc(getBank(l.provider)?.name)} · ${esc(l.result)}</strong><small>${esc(l.operation)} · ${esc(l.environment)}</small></div><span class="push muted">${time(l.time).slice(-8)}</span></div>`).join("") + "<small>Times shown in Dubai</small>" : empty("No events yet", "A saved route or a test result will appear here.")}</section></div></div>`
  );
}
function unassigned() {
  return `<section class="panel stack">${pickProvider()}${empty("Issuer contract needed", "Select an issuing processor and confirm its programme and sandbox contract before mapping card operations. Mastercard Gateway handles acceptance.", "lock")}${btn("nav:lock", "Review requirements", "shield")}</section>`;
}
function configure() {
  const p = current(),
    r = route(),
    head = header(
      "API routes",
      "Choose an adapter and configure one operation at a time.",
      pickProvider(),
    );
  if (!r)
    return (
      header("API routes", "Choose an adapter to configure.") + unassigned()
    );
  const c = r.config;
  return (
    head +
    `<div class="grid"><section class="box"><div class="boxhead spread">${provider(p)}${tag(p.routes.length + " routes", "info")}</div>
 <div class="tablewrap"><table class="mobilelist"><thead><tr><th>Operation</th><th class="desk">Owner</th><th>State</th><th></th></tr></thead><tbody>${p.routes.map((x) => `<tr ${op === x.op.id ? 'class="selected"' : ""}><td><button class="link" data-action="op:${x.op.id}"><div>${x.op.label}<small class="mono">${x.op.id}</small></div></button></td><td class="desk">${x.op.owner}</td><td>${x.config.enabled ? tag(x.config.environment === "sandbox" ? "Sandbox" : "Simulation", "good") : tag("Disabled")}</td><td><button class="ghost icononly" data-action="op:${x.op.id}" aria-label="Edit ${x.op.label}">${icon("config")}</button></td></tr>`).join("")}</tbody></table></div></section>
 <section class="panel stack editor" id="editor"><div class="spread"><div class="overline">Route settings</div>${tag("Revision " + c.version)}</div><h2>${r.op.label}</h2><div class="row"><span class="tag info method">${r.op.method}</span><code>${r.op.path}</code></div><hr>
 <label class="toggle"><input type="checkbox" id="enabled" ${c.enabled ? "checked" : ""}>Enable this route</label>
 ${field(
   "Environment",
   "env",
   [
     ["simulation", "Simulation · local only"],
     ["sandbox", "Sandbox · test connection"],
   ],
   c.environment,
 )}
 <div class="half">${field("Currency", "unit", data.units, c.unit)}${field(
   "Timeout",
   "timeout",
   [2, 5, 10, 15, 20, 30].map((n) => [String(n), n + " seconds"]),
   String(c.timeout),
 )}</div>
 ${field(
   "Transport",
   "tls",
   [
     ["TLS", "TLS · server verification"],
     ["mTLS", "Mutual TLS · certificate required"],
   ],
   c.transport,
 )}
 <div id="hint">${hint(c.environment, c.transport, r)}</div>
 <div class="actions">${btn("save", "Save changes", "ok", "btn-primary")}${btn("nav:play", "Test route", "play", "", !c.enabled)}</div><p>${esc(p.evidence)}</p></section></div>`
  );
}
function hint(env, tls, r) {
  if (env === "simulation")
    return note(
      "Simulation only",
      "Uses synthetic data. Nothing leaves this service.",
    );
  const avail =
    tls !== r.config.transport ? "Save to verify profile" : r.connection;
  return note(
    avail,
    avail === "Ready"
      ? bank === "zand" && r.op.method === "EVENT"
        ? "Vault receiver only. No request goes to Zand."
        : "Read-only sandbox test enabled."
      : "You can save this configuration. Dispatch stays blocked until the adapter and test profile are ready.",
    avail !== "Ready",
  );
}
function test() {
  const p = current(),
    r = route(),
    head = header(
      "Test console",
      "Inspect the mapped request and verify the outcome before enabling a connection.",
      btn("nav:routes", "Edit route", "config"),
    );
  if (!r) return head + unassigned();
  const c = r.config,
    sandbox = c.environment === "sandbox",
    opts = sandbox
      ? [
          [
            "sandbox",
            bank === "zand" && r.op.method === "EVENT"
              ? "Test receiver"
              : "Read-only check",
          ],
        ]
      : [
          ["success", "Successful response"],
          ["timeout", "Provider timeout"],
          ["denied", "Rejected request"],
          ["duplicate", "Duplicate request"],
          ...(r.op.method === "EVENT"
            ? [["signature", "Signature mismatch"]]
            : []),
        ];
  return (
    head +
    `<div class="grid"><section class="panel stack"><div class="spread"><h2>Test settings</h2>${tag(c.enabled ? (sandbox ? "Sandbox" : "Simulation") : "Route disabled", c.enabled ? "good" : "warning")}</div>
 ${picker()}<div class="half">${field("Scenario", "scenario", opts, result?.scenario || opts[0][0])}<label>Sample currency<input disabled value="${c.unit}"></label></div>
 ${c.enabled ? hint(c.environment, c.transport, r) : note("Route disabled", "Enable this operation in API routes. You can start in simulation with no credentials.", true)}
 <div class="actions">${c.enabled ? btn("run", sandbox ? "Run sandbox check" : "Run simulation", "play", "btn-primary", sandbox && (r.connection !== "Ready" || offline)) : btn("enable", "Enable simulation", "config", "btn-primary")}${btn("nav:logs", "Activity logs", "logs", "ghost")}</div>
 <hr><div class="spread"><h2>Message inspector</h2><div class="tabs">${["request", "response"].map((k) => btn("tab:" + k, k === "request" ? "Request" : "Response", null, k === tab ? "on" : "")).join("")}</div></div>
 ${tab === "request" ? `<small>Illustrative mapping · sensitive fields withheld</small><pre>${esc(JSON.stringify(r.preview, null, 2))}</pre>` : result ? `<pre>${esc(JSON.stringify(result, null, 2))}</pre>` : empty("No response", "Run a test to inspect its result.", "play")}</section>
 <div class="stack"><section class="panel stack"><div class="spread"><h2>Routing path</h2>${tag("v" + c.version)}</div>${(r.op.method === "EVENT" ? [p.name, "Network Services", r.op.owner] : [r.op.owner, "Network Services", p.name]).map((k, i) => `<div class="row timeline"><span class="glyph">${icon(["bank", "routes", "shield"][i])}</span><div><strong>${esc(k)}</strong><small>${esc(i === 1 ? r.op.group + " adapter" : i === 0 ? "Source" : "Destination")}</small></div></div>`).join("")}<hr>${dl(
   [
     ["Operation", op],
     ["Transport", c.transport],
     ["Timeout", c.timeout + " s"],
   ],
 )}</section>
 <section class="panel stack"><h2>Test result</h2>${result ? `<div>${tag(result.result, severity(result.result))}</div><p>${esc(result.detail)}</p><code>${esc(result.trace)}</code>${btn("trace", "View trace", "logs")}` : empty("Ready for a check", "Results appear here after each run.", "time")}</section></div></div>`
  );
}

function monitor() {
  const p = current(),
    m = p.monitor,
    n = m.history.length,
    last = m.history[0],
    all = data.providers;
  return (
    header(
      "Monitoring",
      "Provider checks are measured separately from the Vault receiver.",
      btn("refresh", "Refresh", "refresh") +
        btn(
          "probe",
          "Check now",
          "heart",
          "btn-primary",
          offline || !m.configured,
        ),
    ) +
    `<div class="grid"><section class="stack"><div class="panel stack"><div class="spread">${provider(p)}${pickProvider()}</div>
 <div class="spread"><h2>Endpoint health</h2>${state(p)}</div><div class="bars" aria-label="Up to 50 actual probes, newest at right">${Array.from(
   { length: 50 },
   (_, i) => {
     const v = m.history[49 - i];
     return `<span class="${v ? (v.result === "Healthy" ? "up" : "down") : ""}" title="${v ? esc(time(v.time) + " · " + v.result) : "No observation"}"></span>`;
   },
 ).join("")}</div>
 <div class="spread muted">Last 50 checks <span>Latest on the right</span></div><hr>
 ${dl([
   ["Last check · Dubai", last ? time(last.time) : "No checks yet"],
   ["Successful probes", n ? `${m.successful} / ${n}` : "No samples"],
   ["Success rate", n ? ((m.successful / n) * 100).toFixed(1) + "%" : "—"],
   ["P95 latency · healthy responses", m.p95 != null ? m.p95 + " ms" : "—"],
   ["Consecutive failures", n ? m.streak : "—"],
   ["Schedule", m.interval ? `Every ${m.interval / 60} min` : "Manual"],
 ])}
 <div class="smallset">${field(
   "Check frequency",
   "interval",
   [
     ["0", "Manual"],
     ["60", "Every minute"],
     ["300", "Every 5 minutes"],
     ["900", "Every 15 minutes"],
     ["3600", "Hourly"],
   ],
   String(m.interval || 0),
 )}${btn("schedule", "Save schedule", "ok")}</div>
 ${m.streak >= 3 ? note("Investigate this endpoint", "Three or more consecutive failures. Check the provider and the network connection.", true) : !m.configured ? note("Health endpoint required", "An operator must register an approved sandbox health URL on the server. Empty bars mean no observations.", true) : note("Read-only endpoint", "Only explicit health checks appear here. A healthy endpoint does not verify a payment.")}</div>
 <section class="box"><div class="boxhead spread"><h2>Probe history</h2><small>Dubai time</small></div>${!n ? empty("No probe history", "Simulation runs are excluded from these results.", "heart") : `<div class="tablewrap"><table><thead><tr><th>Time</th><th>Result</th><th>HTTP</th><th>Latency</th></tr></thead><tbody>${m.history.map((l) => `<tr><td>${time(l.time)}</td><td>${tag(l.result, severity(l.result))}</td><td>${l.code || "—"}</td><td>${l.ms} ms</td></tr>`).join("")}</tbody></table></div>`}</section></section>
 <div class="stack"><section class="panel stack"><h2>Vault services</h2>${dl([
   ["Console API", offline ? "Offline sample" : "Responding"],
   ["Callback verification", data.receiver ? "Key configured" : "Unconfigured"],
   [
     "Test receiver",
     getBank("zand").routes.find((x) => x.op.id === "credit.domestic")
       .connection === "Ready"
       ? "Profile set"
       : "No profile",
   ],
 ])}<p>Receiver acknowledgements only confirm delivery to Vault. They do not prove that a bank processed a payment.</p></section>
 <section class="panel stack"><h2>All providers</h2>${all.map((q) => `<div class="spread"><button class="link" data-action="watch:${q.id}">${esc(q.name)}</button>${state(q)}</div>`).join("")}</section></div></div>`
  );
}
function security() {
  const p = current();
  return (
    header(
      "Security",
      "Inspect test profiles and the controls applied to each connection.",
      pickProvider(),
    ) +
    `<div class="grid"><div class="panel stack">${provider(p)}<hr>${dl([
      ["Authentication", p.auth],
      ["Health URL", p.monitor.configured ? "Configured" : "Unconfigured"],
      ["Production", "Locked"],
      ["Mutual TLS", "Server profile required"],
      ["Credential storage", "Server environment only"],
    ])}
 ${note("No credentials in the console", "Use server-side secret references. Keep passwords, API keys, private keys and customer data out of this workspace.")}
 <h2>Connection profiles</h2>${p.routes.length ? p.routes.map((x) => `<div class="row timeline"><span class="glyph">${icon("shield")}</span><div><strong>${esc(x.op.label)}</strong><small>${x.config.transport} · ${x.connection}</small></div><button data-action="op:${x.op.id}" class="push ghost">Configure</button></div>`).join("") : empty("Pending issuer details", p.evidence, "lock")}</div>
 <div class="stack"><section class="panel stack"><h2>Inbound callbacks</h2>${p.id === "zand" ? `${tag(data.receiver ? "Test key set" : "Key required", data.receiver ? "good" : "warning")}<p>Verify the signature over the original bytes. Only the synthetic event format is accepted. Duplicate events are recorded once and conflicting events are rejected.</p><code>POST /v1/callbacks/zand</code>${btn("guide", "Inspect test flow", "right")}` : note("Awaiting provider setup", "Signed event verification is only implemented for Zand synthetic callbacks.", true)}</section>
 <section class="panel stack"><h2>Access boundary</h2><p>Local operator workspace. No production targets, account activation, financial posting or unrestricted outbound URLs.</p><hr><p>${esc(p.evidence)}</p>${btn("nav:logs", "Review activity", "logs")}</section></div></div>`
  );
}
function selectedLogs() {
  return data.logs.filter(
    (l) =>
      (!traceId || traceId === l.trace) &&
      (logBank === "all" || l.provider === logBank) &&
      (logState === "all" || l.result === logState) &&
      [l.operation, l.trace, l.result, l.provider, l.detail]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
}
function table() {
  const rows = selectedLogs();
  return rows.length
    ? `<div class="tablewrap"><table class="wide"><thead><tr><th>Dubai time</th><th>Operation</th><th>Environment</th><th>Outcome</th><th>Trace</th></tr></thead><tbody>${rows.map((l) => `<tr><td>${time(l.time)}<small>${l.ms} ms · v${l.revision}</small></td><td><strong>${esc(getBank(l.provider)?.name)}</strong><small class="mono">${esc(l.operation)}</small></td><td>${esc(l.environment)}</td><td>${tag(l.result, severity(l.result))}<small>${esc(l.detail)}</small></td><td><button class="link mono" data-action="log:${esc(l.trace)}">${esc(l.trace.slice(0, 8))}</button></td></tr>`).join("")}</tbody></table></div>`
    : empty("No matching activity", "Adjust the filters or run a test first.");
}
function logs() {
  return (
    header(
      "Activity logs",
      "Inspect configuration changes, test results and incoming events in Dubai time.",
      btn("download", "Export filtered JSON", "down"),
    ) +
    `<div class="stack">${traceId ? `<div class="panel spread"><span class="mono">${esc(traceId)}</span>${btn("reset", "Show all activity", "logs")}</div>` : ""}
 <section class="box"><div class="boxhead actions"><input id="search" value="${esc(search)}" placeholder="Search operation or trace" aria-label="Search activity">${select("logBank", [["all", "All providers"], ...choices()], logBank, "Provider filter")}${select("logState", [["all", "All outcomes"], ...Array.from(new Set(data.logs.map((l) => l.result)))], logState, "Status filter")}${btn("reset", "Clear", "refresh", "ghost")}</div><div id="events">${table()}</div></section>
 <small>${data.logs.length} records loaded. Select a trace to follow its events. Exports include loaded records only.</small>${!offline && data.logs.length && data.logs.length % 200 === 0 ? btn("older", "Load earlier events", "down") : ""}</div>`
  );
}
function render() {
  shell(
    {
      home: overview,
      routes: configure,
      play: test,
      heart: monitor,
      logs,
      lock: security,
    }[view](),
  );
}
function changeProvider(id) {
  bank = id;
  op = current().routes[0]?.op.id || "";
  tab = "request";
  result = null;
}
function clearLog() {
  logBank = logState = "all";
  traceId = search = "";
}
async function api(path, body) {
  if (offline) return sample(path, body);
  const res = await fetch("/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Vault-Console": "local" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await res.json();
  if (!res.ok) throw Error(d.error || "Request failed");
  return d;
}
function sample(path, b) {
  const d = window.VAULT_SAMPLE;
  if (path === "console") return d;
  const r = route(),
    reference = crypto.randomUUID();
  function record(out, detail) {
    d.logs.unshift({
      seq: d.logs.length + 1,
      provider: bank,
      operation: op,
      environment: r.config.environment,
      revision: r.config.version,
      time: new Date().toISOString(),
      trace: reference,
      result: out,
      detail,
      ms: 0,
    });
  }
  if (path === "routes") {
    const prior = r.config.unit;
    r.config = { ...b, version: b.version + 1 };
    if (prior !== b.unit) {
      const payload = r.preview.data;
      for (const path of [
        "currency",
        "amount.currency",
        "Initiation.InstructedAmount.Currency",
        "order.currency",
        "orderInformation.amountDetails.currency",
        "from",
      ]) {
        const keys = path.split("."),
          last = keys.pop(),
          obj = keys.reduce((o, k) => o?.[k], payload);
        if (obj?.[last])
          obj[last] = bank === "stripe" ? b.unit.toLowerCase() : b.unit;
      }
      if (op === "fx.indicative") payload.to = b.unit === "USD" ? "AED" : "USD";
    }
    record(
      "Configured",
      b.enabled ? "Enabled in preview" : "Disabled in preview",
    );
    return r.config;
  }
  if (path === "tests" && b.scenario !== "sandbox" && r.config.enabled) {
    const out = {
      success:
        r.op.method === "EVENT"
          ? "Received"
          : r.op.method === "GET"
            ? "Read"
            : "Accepted",
      timeout: "Unknown",
      denied: "Rejected",
      signature: "Rejected",
      duplicate: "Duplicate",
    }[b.scenario];
    const detail = "Offline sample only. No payment or provider call.";
    record("Started", "Preview");
    record(out, detail);
    return { trace: reference, result: out, detail };
  }
  throw Error("Requires the Rust service");
}
async function load() {
  data = await api("console");
  dirty = false;
}
async function action(cmd) {
  const [a, arg] = cmd.split(":");
  if (a === "save" || a === "enable") {
    const c = { ...route().config };
    if (a === "enable") {
      c.enabled = true;
      c.environment = "simulation";
    } else
      Object.assign(c, {
        enabled: $("#enabled").checked,
        environment: $("#env").value,
        unit: $("#unit").value,
        transport: $("#tls").value,
        timeout: Number($("#timeout").value),
      });
    await api("routes", c);
    await load();
    result = null;
    tab = "request";
    notice(
      offline
        ? "Saved for this preview only"
        : "Route saved · revision " + route().config.version,
    );
    render();
    return;
  }
  if (dirty && !confirm("Discard unsaved route changes?")) return;
  dirty = false;
  if (a === "schedule") {
    const seconds = Number($("#interval").value);
    if (offline) current().monitor.interval = seconds;
    else await api("monitor/" + bank + "/schedule", { seconds });
    await load();
    render();
    notice(
      current().monitor.configured
        ? "Schedule saved"
        : "Schedule saved · waiting for an endpoint",
    );
    return;
  }
  if (a === "run") {
    const scenario = $("#scenario").value;
    result = await api("tests", {
      provider: bank,
      operation: op,
      version: route().config.version,
      scenario,
      request_id: crypto.randomUUID(),
    });
    result.scenario = scenario;
    await load();
    tab = "response";
    render();
    notice(
      result.result +
        " · " +
        (offline ? "preview" : route().config.environment),
    );
    return;
  }
  if (a === "download") {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(selectedLogs(), null, 2)], {
        type: "application/json",
      }),
    );
    const el = document.createElement("a");
    el.href = url;
    el.download = "vault-network-activity.json";
    el.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return;
  }
  if (a === "tab") {
    tab = arg;
    render();
    return;
  }
  if (a === "nav") {
    if (view !== arg) {
      result = null;
      tab = "request";
    }
    view = arg;
    if (view === "logs") clearLog();
  }
  if (a === "reset") clearLog();
  if (a === "trace" || a === "log") {
    clearLog();
    traceId = arg || result.trace;
    view = "logs";
  }
  if (a === "guide") {
    changeProvider("zand");
    op = "credit.domestic";
    view = "play";
  }
  if (a === "provider" || a === "watch") {
    changeProvider(arg);
    view = a === "watch" ? "heart" : "routes";
  }
  if (a === "op") {
    op = arg;
    view = "routes";
    result = null;
    tab = "request";
  }
  if (a === "refresh" || a === "probe") {
    result = null;
    tab = "request";
    if (a === "probe") await api("monitor/" + bank, {});
    await load();
    notice("View updated");
  }
  if (a === "older") {
    const more = await api("logs?before=" + data.logs.at(-1).seq);
    data.logs.push(...more);
    if (!more.length) notice("No earlier records");
  }
  render();
  if (
    (a === "op" || a === "provider") &&
    $("#editor") &&
    window.innerWidth <= 1180
  )
    $("#editor").scrollIntoView({ block: "nearest" });
  else if (!["refresh", "older", "op"].includes(a)) window.scrollTo(0, 0);
}
root.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-action]");
  if (!b || pending) return;
  pending = true;
  b.disabled = true;
  root.inert = true;
  try {
    await action(b.dataset.action);
  } catch (err) {
    notice(err.message);
  } finally {
    pending = false;
    b.disabled = false;
    root.inert = false;
  }
});
root.addEventListener("change", (e) => {
  const { id, value } = e.target;
  if (pending) return;
  if (["enabled", "env", "timeout", "tls", "unit"].includes(id)) {
    dirty = true;
    $("#hint").innerHTML = hint($("#env").value, $("#tls").value, route());
    return;
  }
  if (id === "interval") return;
  if (id === "scenario") {
    result = null;
    tab = "request";
    render();
    $("#scenario").value = value;
    return;
  }
  if (id === "bank" || id === "op") {
    if (dirty && !confirm("Discard unsaved route changes?")) {
      e.target.value = bank;
      return;
    }
    dirty = false;
    if (id === "bank") changeProvider(value);
    else {
      op = value;
      result = null;
      tab = "request";
    }
  }
  if (id === "filter") filter = value;
  if (id === "logBank") logBank = value;
  if (id === "logState") logState = value;
  if (id !== "search") render();
});
root.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    search = e.target.value;
    $("#events").innerHTML = table();
  }
});
load()
  .then(render)
  .catch(() => {
    root.innerHTML =
      '<section class="panel"><h2>Service unavailable</h2><p>Open the console from the running Rust service or use the offline preview.</p></section>';
  });
