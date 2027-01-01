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
  [
    "Validated",
    "Received",
    "Read",
    "Healthy",
    "Acknowledged",
    "Accepted",
  ].includes(s)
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

const pct = (good, total) =>
  total ? ((100 * good) / total).toFixed(2).replace(/\.00$/, "") + "%" : "—";
const elapsed = (ms) =>
  ms >= 3600000
    ? (ms / 3600000).toFixed(1) + " h"
    : ms >= 60000
      ? Math.floor(ms / 60000) + " min"
      : Math.floor(ms / 1000) + " s";
function mark(id) {
  const logo = {
    zand: `<svg viewBox="0 0 58 26"><text x="29" y="19" fill="#8fefe9" font-family="Arial, sans-serif" text-anchor="middle" letter-spacing="-1" font-weight="750" font-size="19">zand</text></svg>`,
    stripe: `<svg viewBox="0 0 32 32"><path fill="white" d="M14 10c0-1.1.9-1.5 2.6-1.5 2.5 0 5.2.8 7.5 2V4a20 20 0 0 0-7.5-1.4C10.6 2.6 6.7 5.7 6.7 11c0 8.2 10.8 7 10.8 10.1 0 1.3-1.1 1.8-2.7 1.8-2.4 0-5.5-1-8-2.5v6.8a20 20 0 0 0 8.1 1.7c6.4 0 10.3-3.2 10.3-8.4C25.2 11.9 14 13.4 14 10Z"/></svg>`,
    checkout: `<svg viewBox="0 0 32 32"><path fill="white" d="M3 9 28 2v8L3 17Zm0 9 25 5v8L3 25Z"/><path fill="#96b4ff" d="m3 18 9-2 16 3.5V23Z"/></svg>`,
    adyen: `<svg viewBox="0 0 34 34"><path fill="currentColor" fill-rule="evenodd" d="M6 5h18q5 0 5 5v19H9q-5 0-5-5v-6q0-5 5-5h9v6h-6v4h9V11H6Z"/></svg>`,
    cybersource: `<svg viewBox="0 0 58 26"><text x="28" y="20" fill="#1434cb" text-anchor="middle" font-weight="900" font-style="italic" font-family="Arial,sans-serif" letter-spacing="-1.3" font-size="21">VISA</text></svg>`,
  };
  return `<span aria-hidden="true" class="logo ${id}">${logo[id] || `<svg viewBox="0 0 44 30"><circle fill="#eb001b" cx="15" cy="15" r="13"/><circle fill="#f79e1b" cx="29" cy="15" r="13"/><path fill="#ff5f00" d="M22 4.05a13 13 0 0 1 0 21.9 13 13 0 0 1 0-21.9Z"/></svg>`}</span>`;
}
const provider = (p, caption = p.kind) =>
  `<span class="provider">${mark(p.id)}<span>${esc(p.name)}<small>${esc(caption)}</small></span></span>`;
function probeStatus(p) {
  const m = p.monitor,
    last = m.history[0];
  if (!m.configured) return ["Unconfigured", ""];
  if (!last) return ["No checks", "info"];
  if (
    (offline ? data.captured : Date.now()) - Date.parse(last.time) >
    (last.fresh_for || Math.max(2 * m.interval, 300)) * 1000
  )
    return ["Stale", "warning"];
  return [
    last.result,
    last.result === "Healthy"
      ? "good"
      : last.result === "Throttled"
        ? "warning"
        : "bad",
  ];
}
function state(p) {
  return tag(...probeStatus(p));
}
function strip(p, n) {
  const list = p.monitor.history;
  return `<span class="bars spark" aria-label="Latest ${Math.min(n, list.length)} checks, newest on the right">${Array.from(
    { length: n },
    (_, i) => {
      const h = list[n - i - 1];
      return `<span class="${h ? (h.result === "Healthy" ? "up" : "down") : ""}" title="${h ? esc(time(h.time) + " · " + h.result + " · " + h.ms + " ms") : "No observation"}"></span>`;
    },
  ).join("")}</span>`;
}
function overview() {
  const all = data.providers,
    monitored = all.filter((p) => p.monitor.configured),
    healthy = monitored.filter((p) => probeStatus(p)[1] === "good").length;
  const sum = (k) => monitored.reduce((s, p) => s + p.monitor.day[k], 0);
  const count = sum("checks"),
    good = sum("successful"),
    seen = sum("observed_ms"),
    up = sum("up_ms");
  const rows = all.filter(
    (p) =>
      filter === "all" ||
      (filter === "setup"
        ? !p.monitor.configured
        : filter === "healthy"
          ? probeStatus(p)[1] === "good"
          : p.monitor.configured && probeStatus(p)[1] !== "good"),
  );
  const metric = (label, value, detail) =>
    `<span class="measure"><span class="mobilelabel">${label}</span><strong>${value}</strong><small>${detail}</small></span>`;
  return (
    header(
      "Network overview",
      offline
        ? "Sample endpoint data · No provider connections in this preview."
        : "Sandbox health checks only. Route simulations and callbacks are excluded.",
      btn("nav:routes", "API routes", "routes", "btn-primary"),
    ) +
    `<div class="stats monitorstats">
 ${stat("heart", "Healthy endpoints", monitored.length ? `${healthy}<span> / ${monitored.length}</span>` : "—", `${all.length - monitored.length} unconfigured`)}
 ${stat("ok", "Check success", pct(good, count), `${good.toLocaleString()} of ${count.toLocaleString()} checks`)}
 ${stat("time", "Observed uptime", pct(up, seen), seen ? elapsed(seen) + " across endpoints" : "Awaiting observations")}
 ${stat("shield", "Failed checks", count - good, count ? "In the last 24 hours" : "No checks recorded")}
 </div>
 <section class="box"><div class="boxhead spread"><div class="row wrap"><h2>Endpoint health</h2><span class="period">Last 24 hours</span></div>
 ${select(
   "filter",
   [
     ["all", "All providers"],
     ["healthy", "Healthy"],
     ["attention", "Needs attention"],
     ["setup", "Unconfigured"],
   ],
   filter,
   "Filter endpoint health",
 )}</div>
 <div class="healthline columns"><span>Provider</span><span>Health</span><span>Recent checks</span><span>Success</span><span>Uptime</span><span>P95 latency</span><span>Last check · Dubai</span><span></span></div>
 ${
   rows
     .map((p) => {
       const d = p.monitor.day,
         last = p.monitor.history[0],
         on = p.monitor.configured;
       return `<button class="healthline report" data-action="watch:${p.id}" aria-label="Monitor ${esc(p.name)}">${provider(p, on ? "Sandbox" : p.routes.length ? "No endpoint" : "Issuer pending")}${state(p)}${strip(p, 24)}
    ${metric("Success", on ? pct(d.successful, d.checks) : "—", on && d.checks ? `${d.successful} / ${d.checks}` : "No checks")}
    ${metric("Uptime", on ? pct(d.up_ms, d.observed_ms) : "—", on && d.observed_ms ? elapsed(d.observed_ms) + " observed" : "No coverage")}
    ${metric("P95 latency", on && d.p95 != null ? d.p95 + " ms" : "—", "")}
    ${metric("Last check", last ? time(last.time).slice(-8) : "—", last ? time(last.time).slice(0, 6) : "")}${icon("chev")}</button>`;
     })
     .join("") ||
   empty("No matching endpoints", "Select a different health filter.", "heart")
 }
 <div class="spread wrap legend"><span class="row wrap"><b>Latest 24 checks</b><span><i></i>Healthy</span><span><i></i>Failed</span><span><i></i>No data</span></span><span>Newest on the right</span></div></section>
 <div class="under"><details><summary>How these metrics work</summary><p>Success is the share of successful health checks. Uptime is the share of observed time that was healthy. A reading expires after two scheduled intervals or five minutes, whichever is longer. Gaps are excluded. P95 measures the 95th percentile of successful response times. Each row opens its check history.</p></details>
 <div class="row wrap">${tag(offline ? "Sample data" : "Console online", offline ? "warning" : "good")}${tag("Production locked")}</div></div>`
  );
}
const choices = () => data.providers.map((p) => [p.id, p.name]);
const pickProvider = () => select("bank", choices(), bank, "Provider");
const picker = () =>
  `<div class="half">${field("Provider", "bank", choices(), bank)}${field(
    "Operation",
    "op",
    current().routes.map((r) => [r.op.id, r.op.label]),
    op,
  )}</div>`;
function notice(s) {
  clearTimeout(toastTimer);
  $("#toast").textContent = s;
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 3600);
}
function shell(body) {
  root.innerHTML = `<aside><div class="brand"><svg viewBox="0 0 38 29" aria-hidden="true"><path stroke="#15503d" fill="none" stroke-width="4.4" stroke-linejoin="round" stroke-linecap="round" d="M16 24H7C2 24 3 21 5 17L11 7Q15 1 19 9L25 24 33 8"/><path fill="#b07b54" d="M24 13 29 3H37Z"/></svg>Vault<small>Staff</small><small class="mobile">${offline ? "Sample" : "Beta"}</small></div>
    <div class="navgroup"><div class="overline">Network Services</div>${Object.entries(
      menu,
    )
      .map(
        ([k, v]) =>
          `${k === "heart" ? '<div class="overline">Operations</div>' : ""}<button data-action="nav:${k}" class="nav ${view === k ? "on" : ""}" ${view === k ? 'aria-current="page"' : ""}>${icon(k)}${v}</button>`,
      )
      .join("")}</div>
    <div class="foot"><div class="row"><span class="glyph">${icon("lock")}</span><div><strong>Production locked</strong><small>Test environments only</small></div></div></div></aside>
    <div><div class="top"><div class="row crumb">Vault ${icon("chev")} Network Services ${icon("chev")} <b>${menu[view]}</b></div><div class="row">${tag(offline ? "Offline · Sample data" : "Sandbox · Beta", "warning")}${btn("refresh", "Refresh", "refresh", "ghost")}<div class="avatar" title="Operator">OP</div></div></div>
    <main id="content" tabindex="-1">${body}</main></div>`;
  document.title = `${menu[view]} · Vault Network Services`;
}

let showBank = false,
  group = "all",
  routeState = "all",
  editing = false;
const envName = (c) => (c.environment === "sandbox" ? "Sandbox" : "Simulation");
const capability = (r) =>
  ({
    "account.create": "IBAN generation",
    "account.read": "Balance enquiry",
    "account.list": "Account lookup",
    "account.close": "Account closure",
    "account.update": "Credit & debit controls",
    "account.profile": "Account profile",
    "fx.indicative": "FX rates",
    "statement.read": "Statements",
    "access.login": "Authentication",
    "card.issue": "Card issuance",
    "card.accept": "Card collection",
    "card.methods": "Payment methods",
    "card.status": "Payment tracking",
  })[r.op.id] || (r.op.id.startsWith("credit.") ? "Credit" : "Debit");
function evidence(r) {
  if (!r.last) return tag("Untested");
  const ok = severity(r.last.result) === "good",
    simulated = r.config.environment === "simulation";
  return (
    tag(
      simulated
        ? "Simulated"
        : r.op.method === "EVENT"
          ? "Receiver tested"
          : "Sandbox tested",
      simulated ? "info" : ok ? "good" : "bad",
    ) +
    `<small class="proof ${ok ? "pass" : "attention"}">${esc(r.last.result)} · ${esc(time(r.last.time).slice(0, -3))}</small>`
  );
}
function directory() {
  return (
    header(
      "API routes",
      "Select a provider to see its services, test history and sample requests.",
      tag("Beta workspace", "info") + tag("Production locked"),
    ) +
    `<section class="tiles">${data.providers
      .map((p) => {
        const list = p.routes,
          enabled = list.filter((r) => r.config.enabled),
          caps = [...new Set(list.map(capability))];
        const services =
          p.id === "zand"
            ? ["IBAN generation", "Credit", "Debit", "FX rates", "Statements"]
            : caps.length
              ? caps
              : ["Card issuance"];
        const env = [
          ...new Set(
            (enabled.length ? enabled : list).map((r) => envName(r.config)),
          ),
        ].join(" + ");
        return `<button class="tile" data-action="provider:${p.id}"><span class="spread">${provider(p)}${icon("chev")}</span>
   <span class="chips">${services.map((t) => `<span>${esc(t)}</span>`).join("")}</span>
   <span class="spread wrap cardfoot">${list.length ? `<span><b>${enabled.length}</b> of ${list.length} enabled</span>${tag(env, env.includes("Sandbox") ? "good" : "info")}` : `<span>Contract required</span>${tag("Pending", "warning")}`}</span></button>`;
      })
      .join(
        "",
      )}</section><p class="caption">Service tags describe the API catalogue. Sandbox calls require a verified server profile. Simulations run locally.</p>`
  );
}
function configure() {
  if (!showBank) return directory();
  const p = current(),
    list = p.routes,
    enabled = list.filter((r) => r.config.enabled).length;
  const head = `<div class="subhead">${btn("nav:routes", "All providers", "chev", "ghost back")}<div class="actions">${btn("watch:" + p.id, "Endpoint health", "heart")}${list.length ? btn("nav:play", "Test console", "play", "btn-primary") : ""}</div></div>
 <div class="spread routehero"><div class="row">${mark(p.id)}<div><h1>${esc(p.name)}</h1><p>${list.length ? `${list.length} APIs · ${enabled} enabled · ${list.filter((r) => r.last).length} tested on this revision` : "Card issuance"}</p></div></div>${tag("Production locked")}</div>`;
  if (!list.length) return head + unassigned();
  const routes = list.filter(
    (r) =>
      (group === "all" || r.op.group === group) &&
      (routeState === "all" ||
        (routeState === "enabled" && r.config.enabled) ||
        (routeState === "disabled" && !r.config.enabled) ||
        (routeState === "untested" && !r.last) ||
        (routeState === "tested" && r.last) ||
        routeState === r.config.environment),
  );
  return (
    head +
    `<section class="box"><div class="boxhead spread"><h2>Provider APIs</h2><div class="actions">
 ${select("group", [["all", "All services"], ...new Set(list.map((r) => r.op.group))], group, "Filter by service")}
 ${select(
   "routeState",
   [
     ["all", "All statuses"],
     ["enabled", "Enabled"],
     ["disabled", "Disabled"],
     ["simulation", "Simulation"],
     ["sandbox", "Sandbox"],
     ["tested", "Tested"],
     ["untested", "Untested"],
   ],
   routeState,
   "Filter by status",
 )}</div></div>
 <div class="routeline columns"><span>Operation</span><span>Service</span><span>Status</span><span>Environment</span><span>Last test · Dubai</span><span></span></div>
 ${
   routes
     .map(
       (
         r,
       ) => `<button class="routeline report" data-action="op:${r.op.id}" aria-label="Test ${esc(r.op.label)}">
 <span><strong>${esc(r.op.label)}</strong><small>${esc(r.op.owner)}</small></span><span class="service">${esc(capability(r))}</span>
 <span>${r.config.enabled ? tag("Enabled", "good") : tag("Disabled")}</span>
 <span>${envName(r.config)}<small>${r.config.unit} · ${r.config.timeout}s${r.config.environment === "sandbox" && r.connection !== "Ready" ? (offline ? " · Preview" : " · Blocked") : ""}</small></span>
 <span>${evidence(r)}</span><span class="go">${icon("play")} Test route</span></button>`,
     )
     .join("") ||
   empty("No routes match", "Change the service or status filter.", "routes")
 }
 </section><p class="caption">${esc(p.evidence)} Test history applies to the saved route version.</p>`
  );
}
function unassigned() {
  return `<section class="panel stack">${pickProvider()}${empty("Issuer contract needed", "Select an issuing processor and confirm its programme and sandbox contract before mapping card operations. Mastercard Gateway handles acceptance.", "lock")}${btn("nav:lock", "Review requirements", "shield")}</section>`;
}
function configuration() {
  const r = route(),
    c = r.config,
    p = current();
  return (
    header(
      "Configuration",
      "Save settings for this operation in " +
        (offline ? "the preview." : "the local service."),
      btn("nav:play", "Back to test", "chev", "back"),
    ) +
    `<section class="panel stack editor" id="editor"><div class="spread wrap">${provider(p)}${tag("Revision " + c.version)}</div><h2>${r.op.label}</h2><div class="row"><span class="tag info method">${r.op.method}</span><code>${r.op.path}</code></div><hr>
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
 <div class="actions">${btn("save", "Save changes", "ok", "btn-primary")}${btn("nav:play", "Test route", "play", "", !c.enabled)}</div><p>${esc(p.evidence)}</p></section>`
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

let sampleMode = false,
  values = {},
  scenario = "success";
function resetTest() {
  sampleMode = false;
  values = {};
  scenario = "success";
  result = null;
  tab = "request";
  editing = false;
}
function sampleRequest(r) {
  const message = structuredClone(r.preview);
  let path = r.op.path;
  for (const f of r.fields) {
    const v = values[f.key] ?? f.initial;
    if (f.key.startsWith("path.")) {
      path = path.replace("{" + f.key.slice(5) + "}", () => v);
    } else {
      const parts = f.key.slice(1).split("/"),
        name = parts.pop(),
        parent = parts.reduce((o, k) => o[k], message.data);
      parent[name] =
        f.kind === "integer" && /^[1-9]\d{0,11}$/.test(v)
          ? Number(v)
          : f.kind === "currency" &&
              String(parent[name]) === String(parent[name]).toLowerCase()
            ? v.toLowerCase()
            : v;
    }
  }
  message.path = path;
  return message;
}
function validateValues() {
  const el = $("#params");
  if (!el) return;
  const q = (key) => el.querySelector(`[data-field="${key}"]`);
  for (const node of el.querySelectorAll("[data-field]")) {
    const v = node.value;
    node.setCustomValidity(
      v.trim() !== v
        ? "Remove leading or trailing spaces."
        : node.dataset.kind === "amount" && Number(v) <= 0
          ? "Enter an amount above zero."
          : "",
    );
  }
  if (q("/from") && q("/from").value === q("/to").value)
    q("/to").setCustomValidity("Choose two different currencies.");
  if (q("/fromDate") && q("/fromDate").value > q("/toDate").value)
    q("/toDate").setCustomValidity(
      "Choose an end date on or after the start date.",
    );
}
function param(f, i) {
  const val = values[f.key] ?? f.initial;
  const rules = {
    date: 'type="date"',
    identifier:
      'pattern="[A-Za-z0-9_\\-]+" title="Letters, numbers, hyphens and underscores only"',
    integer:
      'inputmode="numeric" pattern="[1-9][0-9]{0,11}" title="Enter a positive whole number, up to 12 digits"',
    amount:
      'inputmode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" title="Enter a positive amount with up to two decimal places"',
  };
  const attrs = `id="arg${i}" data-field="${esc(f.key)}" data-kind="${esc(f.kind)}" required`;
  return `<label>${esc(f.label)}${f.options.length ? `<select ${attrs}>${f.options.map((s) => `<option ${val === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>` : `<input ${attrs} ${rules[f.kind] || ""} value="${esc(val)}" maxlength="80" autocomplete="off" spellcheck="false">`}</label>`;
}
function inspector() {
  const r = route(),
    sandbox = r.config.environment === "sandbox" && !sampleMode,
    response = tab === "response";
  return `<div class="spread wrap"><h2>${response ? "Test result" : "Sample payload"}</h2><div class="tabs">${["request", "response"].map((k) => btn("tab:" + k, k === "request" ? "Request" : "Response", null, k === tab ? "on" : "")).join("")}</div></div>
 ${response && result ? `<div class="row wrap">${tag(result.result, severity(result.result))}${tag(result.result === "Validated" ? "Sample only" : sandbox ? "Sandbox" : "Simulation", "info")}<small>${result.ms ?? 0} ms</small></div><p>${esc(result.detail)}</p>` : `<p>${response ? "Run the test to see a response." : sandbox ? "Example only. Sandbox checks use the server profile." : "The example updates as you edit. Protected fields stay masked."}</p>`}
 ${response && !result ? empty("Waiting for a test", "Choose a scenario and run it.", "play") : `<pre id="payload">${esc(JSON.stringify(response ? result : sampleRequest(r), null, 2))}</pre>`}
 ${response && result ? btn("trace", "View activity trace", "logs") : ""}`;
}
function test() {
  const r = route(),
    p = current(),
    head = header(
      "Test console",
      "Review the request before running a test.",
      btn("provider:" + p.id, "Back to APIs", "chev", "back"),
    );
  if (!r) return head + unassigned();
  const c = r.config,
    sandbox = c.environment === "sandbox",
    event = r.op.method === "EVENT";
  const opts = sandbox
    ? [["sandbox", event ? "Test receiver" : "Read-only check"]]
    : [
        ["success", "Successful response"],
        ["timeout", "Provider timeout"],
        ["denied", "Rejected request"],
        ["duplicate", "Duplicate request"],
        ...(event ? [["signature", "Signature mismatch"]] : []),
      ];
  if (editing) return configuration();
  const sampleOnly = sandbox && sampleMode;
  const validateButton = btn(
    "validate",
    "Validate sample",
    "ok",
    sampleOnly ? "btn-primary" : "",
  );
  const primary = sampleOnly
    ? validateButton
    : c.enabled
      ? btn(
          "run",
          sandbox
            ? event
              ? "Test receiver"
              : "Run sandbox check"
            : "Run simulation",
          "play",
          "btn-primary",
          sandbox && (offline || r.connection !== "Ready"),
        )
      : sandbox
        ? ""
        : btn("enable", "Enable simulation", "config", "btn-primary") +
          validateButton;
  return (
    head +
    `<section class="panel stack brief">${picker()}<div class="spread wrap"><div class="row wrap">${tag(c.enabled ? "Enabled" : "Disabled", c.enabled ? "good" : "")}${tag(envName(c), "info")}<span>${c.unit} · ${c.timeout}s timeout · ${c.transport} · v${c.version}</span></div>${btn("settings", "Manage configuration", "config", "ghost")}</div></section>
 <div class="workbench"><section class="panel stack"><div class="spread wrap">${provider(p, r.op.label)}<span class="method tag info">${r.op.method}</span></div>
 ${sandbox ? `<div class="tabs">${btn("mode:sample", "Edit sample", null, sampleOnly ? "on" : "")}${btn("mode:sandbox", "Sandbox check", null, sampleOnly ? "" : "on")}</div>` : ""}
 ${sampleOnly ? "" : field("Scenario", "scenario", opts, sandbox ? "sandbox" : scenario)}
 ${
   sandbox && !sampleOnly
     ? hint(c.environment, c.transport, r)
     : `<hr><div class="spread wrap"><h2>Test parameters</h2>${r.fields.length ? btn("defaults", "Reset sample", "refresh", "ghost") : ""}</div>
 ${r.fields.length ? `<form id="params" class="half" autocomplete="off">${r.fields.map(param).join("")}</form><p>Use fictional values only. Changes apply to this test and leave the saved route unchanged.</p>` : note("Protected operation", "This operation uses a fixed sample. Credentials cannot be entered here.")}`
 }
 ${!c.enabled && !sampleOnly ? note("Route disabled", sandbox ? "Manage configuration to enable the saved sandbox profile." : "Enable simulation to run this example locally.", true) : ""}
 <div class="actions">${primary}${btn("nav:logs", "Activity logs", "logs", "ghost")}</div>
 </section><section class="panel stack" id="inspector">${inspector()}</section></div>
 <div class="caption row wrap">${icon("routes")}${(event ? [p.name, "Network Services", r.op.owner] : [r.op.owner, "Network Services", p.name]).map(esc).join(icon("right"))}</div>`
  );
}
function updateInput(node) {
  values[node.dataset.field] = node.value;
  result = null;
  tab = "request";
  validateValues();
  if (!$("#payload") || $("#inspector [data-action=trace]"))
    $("#inspector").innerHTML = inspector();
  else
    $("#payload").textContent = JSON.stringify(sampleRequest(route()), null, 2);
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
      offline
        ? "Sample history for review. No provider is connected."
        : "Provider checks are measured separately from the Vault receiver.",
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
   ["24h observed uptime", pct(m.day.up_ms, m.day.observed_ms)],
   ["24h coverage", elapsed(m.day.observed_ms)],
   ["Successful probes · last 50", n ? `${m.successful} / ${n}` : "No samples"],
   [
     "Success rate · last 50",
     n ? ((m.successful / n) * 100).toFixed(1) + "%" : "—",
   ],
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
 <h2>Connection profiles</h2>${p.routes.length ? p.routes.map((x) => `<div class="row timeline"><span class="glyph">${icon("shield")}</span><div><strong>${esc(x.op.label)}</strong><small>${x.config.transport} · ${x.connection}</small></div><button data-action="manage:${x.op.id}" class="push ghost">Configure</button></div>`).join("") : empty("Pending issuer details", p.evidence, "lock")}</div>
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
  resetTest();
  group = routeState = "all";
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
  if (path === "previews") {
    const detail = "Offline check only. No provider call or route change.";
    record("Validated", detail);
    d.logs[0].environment = "simulation";
    return {
      trace: reference,
      result: "Validated",
      detail,
      request: sampleRequest(r),
      environment: "simulation",
      ms: 0,
    };
  }
  if (path === "routes") {
    const prior = r.config.unit;
    r.last = null;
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
    for (const f of r.fields) {
      if (f.kind === "currency")
        f.initial =
          f.key === "/to" ? (b.unit === "USD" ? "AED" : "USD") : b.unit;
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
      timeout:
        r.op.method === "POST" ||
        r.op.method === "PUT" ||
        r.op.method === "PATCH"
          ? "Unknown"
          : "Timed out",
      denied: "Rejected",
      signature: "Rejected",
      duplicate: "Duplicate",
    }[b.scenario];
    const detail = "Offline sample only. No payment or provider call.";
    record("Started", "Preview");
    record(out, detail);
    r.last = { time: d.logs[0].time, result: out, trace: reference, ms: 0 };
    return {
      trace: reference,
      result: out,
      detail,
      request: sampleRequest(r),
      environment: "simulation",
      ms: 0,
    };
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
    if (a === "save") resetTest();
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
  if (a === "mode") {
    sampleMode = arg === "sample";
    result = null;
    tab = "request";
    values = {};
    render();
    return;
  }
  if (a === "validate") {
    result = await api("previews", {
      provider: bank,
      operation: op,
      version: route().config.version,
      values,
    });
    await load();
    tab = "response";
    render();
    notice("Sample validated locally");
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
      values: scenario === "sandbox" ? {} : values,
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
  if (a === "settings") {
    editing = true;
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (a === "defaults") {
    values = {};
    result = null;
    tab = "request";
    render();
    return;
  }
  if (a === "nav") {
    if (arg === "routes") {
      showBank = false;
      group = routeState = "all";
    }
    if (view !== arg || editing) resetTest();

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
    if (bank !== arg) changeProvider(arg);
    else resetTest();
    showBank = true;
    view = a === "watch" ? "heart" : "routes";
  }
  if (a === "op" || a === "manage") {
    resetTest();
    editing = a === "manage";
    op = arg;
    view = "play";
    result = null;
    tab = "request";
  }
  if (a === "refresh" || a === "probe") {
    result = null;
    tab = "request";
    if (a === "probe") await api("monitor/" + bank, {});
    await load();
    resetTest();
    notice("View updated");
  }
  if (a === "older") {
    const more = await api("logs?before=" + data.logs.at(-1).seq);
    data.logs.push(...more);
    if (!more.length) notice("No earlier records");
  }
  render();
  if (!["refresh", "older"].includes(a)) window.scrollTo(0, 0);
}
root.addEventListener("submit", (e) => e.preventDefault());
root.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-action]");
  if (!b || pending) return;
  if (["validate", "run"].includes(b.dataset.action) && $("#params")) {
    validateValues();
    if (!$("#params").reportValidity()) return;
  }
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
  if (id === "group") group = value;
  if (id === "routeState") routeState = value;
  if (e.target.dataset.field) {
    updateInput(e.target);
    return;
  }
  if (id === "interval") return;
  if (id === "scenario") {
    scenario = value;
    result = null;
    tab = "request";
    render();
    $("#scenario").value = value;
    return;
  }
  if (id === "bank" || id === "op") {
    if (dirty && !confirm("Discard unsaved route changes?")) {
      e.target.value = id === "bank" ? bank : op;
      return;
    }
    dirty = false;
    if (id === "bank") changeProvider(value);
    else {
      resetTest();
      op = value;
    }
  }
  if (id === "filter") filter = value;
  if (id === "logBank") logBank = value;
  if (id === "logState") logState = value;
  if (id !== "search") render();
});
root.addEventListener("input", (e) => {
  if (e.target.dataset.field) {
    updateInput(e.target);
    return;
  }
  if (e.target.id === "search") {
    search = e.target.value;
    $("#events").innerHTML = table();
  }
});
// Refresh read-only telemetry without replacing an operator's in-progress edits.
if (!offline)
  setInterval(async () => {
    if (
      pending ||
      document.hidden ||
      view !== "home" ||
      document.activeElement?.closest("#content, .navgroup")
    )
      return;
    try {
      const snapshot = await api("console");
      if (
        !pending &&
        view === "home" &&
        !document.activeElement?.closest("#content, .navgroup")
      ) {
        data = snapshot;
        $("#content").innerHTML = overview();
      }
    } catch {
      notice("Refresh failed. Showing the last snapshot.");
    }
  }, 60000);
load()
  .then(render)
  .catch(() => {
    root.innerHTML =
      '<section class="panel"><h2>Service unavailable</h2><p>Open the console from the running Rust service or use the offline preview.</p></section>';
  });
