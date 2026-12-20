import { buildTimeline, summarizeShipment, compareShipments } from "./lib/index.js";
import { scenario, presets } from "./scenarios.mjs";
const $ = (id) => document.getElementById(id);
const put = (parent, tag, value, tone) => {
  const el = document.createElement(tag);
  el.textContent = value;
  if (tone) el.dataset.tone = tone;
  parent.append(el);
  return el;
};
const words = (s) =>
  s
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (c) => c.toUpperCase());
const json = (data) => JSON.stringify(data, null, 2);
const date = (s) => (s ? `${s.slice(0, 16).replace("T", " ")} UTC` : "Time unavailable");
const tone = (s) =>
  s === "DELIVERED"
    ? "good"
    : ["DELIVERY_ATTEMPTED", "CUSTOMS_HOLD", "EXCEPTION", "RETURNED", "RETURN_IN_TRANSIT"].includes(
          s,
        )
      ? "bad"
      : [
            "IN_TRANSIT",
            "AT_FACILITY",
            "PICKED_UP",
            "CUSTOMS_PROCESSING",
            "OUT_FOR_DELIVERY",
          ].includes(s)
        ? "move"
        : "neutral";
const label = (p) =>
  p.exception
    ? "Exception"
    : p.delayed
      ? "Delayed"
      : tone(p.status) === "move"
        ? "In transit"
        : words(p.status);
$("timeline").tabIndex = 0;
let result, history, cartons, selection, input;
function timeline() {
  $("timeline").replaceChildren();
  const pkg = cartons.find((p) => p.packageId === selection);
  const events = history.events.filter((e) => !selection || e.packageId === selection).reverse();
  $("detail").textContent = pkg
    ? [
        pkg.packageId,
        words(pkg.status),
        ...pkg.legs.map((l) => [l.carrier, l.trackingReference].filter(Boolean).join(" / ")),
      ].join(" → ")
    : `${events.length} scans · ${history.duplicates} duplicates · Newest first`;
  for (const e of events.slice(0, 500)) {
    const node = put($("timeline"), "article", "", tone(e.status));
    put(
      node,
      "b",
      `${words(e.status)} · ${e.recordType === "master" ? "Master AWB" : (e.packageId ?? "Unidentified")}`,
    );
    put(
      node,
      "span",
      [e.carrier, e.city, e.description, e.intermediate ? "Intermediate leg" : null]
        .filter(Boolean)
        .join(" · "),
    );
    put(node, "time", date(e.timestamp));
  }
  if (events.length > 500)
    put($("timeline"), "p", "Showing latest 500. See JSON for full timeline.");
  if (!events.length) put($("timeline"), "p", "No events recorded.");
  $("timeline").scrollTop = 0;
}
function render() {
  const filter = $("filter").value;
  $("cartons").replaceChildren();
  for (const p of cartons) {
    if (filter !== "All statuses" && filter !== label(p)) continue;
    const node = put($("cartons"), "button", p.packageId, p.tone);
    node.setAttribute("aria-pressed", String(selection === p.packageId));
    put(node, "span", label(p));
    node.onclick = () => {
      selection = selection === p.packageId ? null : p.packageId;
      for (const b of $("cartons").children)
        b.setAttribute("aria-pressed", String(b === node && !!selection));
      timeline();
    };
  }
  timeline();
}
function load(data, preset) {
  if (!Array.isArray(data?.events) || data.events.length > 2000 || data.expectedIds?.length > 500)
    throw Error("Supply an events array (up to 2,000 scans and 500 manifest IDs).");
  if (
    Object.keys(data).some(
      (k) =>
        ![
          "shipmentId",
          "events",
          "expected",
          "expectedIds",
          "mapping",
          "deduplicate",
          "inactiveHours",
          "businessDays",
          "holidays",
          "asOf",
          "dueAt",
          "originalEta",
          "revisedEta",
        ].includes(k),
    )
  )
    throw Error("Unexpected shipment field.");
  const s = summarizeShipment(data);
  if (s.known > 500) throw Error("Playground limit is 500 cartons.");
  const t = buildTimeline(data.events, data);
  input = data;
  result = s;
  history = t;
  selection = null;
  $("raw").value = json(input);
  $("ref").textContent = s.shipmentId;
  $("badge").textContent = s.partial
    ? [
        "Partial delivery",
        s.exceptions ? `${s.exceptions} exception${s.exceptions === 1 ? "" : "s"}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : words(s.status);
  const replay =
    preset === "Webhook replay"
      ? compareShipments(
          summarizeShipment({ ...data, events: data.events.slice(0, data.events.length / 2) }),
          s,
        )
      : null;
  $("percent").textContent = s.completion === null ? "—" : `${s.completion}%`;
  $("progress").textContent = `${s.deliveredExpected} of ${s.expected ?? "unknown"} delivered`;
  cartons = [
    ...s.packages,
    ...s.missingIds.map((packageId) => ({ packageId, status: "MISSING", legs: [] })),
  ].map((p) => ({ ...p, tone: p.exception ? "bad" : p.delayed ? "late" : tone(p.status) }));
  $("meter").replaceChildren();
  $("stats").replaceChildren();
  const totals = new Map();
  for (const p of cartons) {
    put($("meter"), "i", "", p.tone);
    const k = label(p);
    totals.set(k, { count: (totals.get(k)?.count ?? 0) + 1, tone: p.tone });
  }
  if (s.missing && !s.missingIds.length) {
    totals.set("Missing", { count: s.missing, tone: "neutral" });
    put($("meter"), "i", "", "neutral").style.flex = String(s.missing);
  }
  $("meter").style.gap = cartons.length > 36 ? "0" : "4px";
  $("meter").hidden = !s.expected || s.known > s.expected || !!s.unexpectedIds.length;
  $("meter").style.display = $("meter").hidden ? "none" : "flex";
  for (const [name, item] of totals) {
    const stat = put($("stats"), "span", "", item.tone);
    put(stat, "b", String(item.count));
    stat.append(name);
  }
  $("filter").replaceChildren();
  for (const name of ["All statuses", ...new Set(cartons.map(label))])
    put($("filter"), "option", name);
  $("extra").textContent = [
    `${s.known} known`,
    `${s.missing ?? "Unknown"} missing`,
    s.returned ? `${s.returned} returned` : null,
    replay ? `Replay · ${replay.length} new changes` : null,
    preset === "Out of order" ? "Reversed input sorted by event time" : null,
    preset === "Mixed carriers" ? "UPS and DPD · independent cartons" : null,
    preset === "Replaced label" ? "Select a carton to compare labels" : null,
    preset === "Carrier handoff" ? "Select a carton to trace the handoff" : null,
    s.masterReferences.join(", "),
    s.originalEta ? `ETA ${date(s.originalEta)}` : null,
    s.revisedEta ? `Revised ${date(s.revisedEta)}` : null,
    s.etaDelayDays ? `+${s.etaDelayDays} days` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  $("alertTitle").textContent = `Operational warnings (${s.warnings.length})`;
  $("warnings").replaceChildren();
  for (const w of s.warnings) {
    put(
      $("warnings"),
      "p",
      [w.origin.toUpperCase(), w.packageId, w.explanation, w.evidence, w.action]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (!s.warnings.length) put($("warnings"), "p", "No rules triggered.");
  $("error").textContent = "";
  $("output").textContent = "";
  render();
  if ($("json").open) output();
}
function output() {
  $("output").textContent = json({ summary: result, timeline: history.events });
}
$("json").ontoggle = () => {
  if ($("json").open) output();
};
for (const p of presets) put($("preset"), "option", p);
$("reset").onclick = $("preset").onchange = () =>
  load(scenario($("preset").value), $("preset").value);
$("edit").onclick = () => {
  $("editor").hidden = !$("editor").hidden;
  $("edit").textContent = $("editor").hidden ? "Edit JSON" : "Close editor";
};
$("apply").onclick = () => {
  try {
    const raw = $("raw").value;
    if (new TextEncoder().encode(raw).length > 250000) throw Error("Input exceeds 250 KB.");
    load(JSON.parse(raw));
    $("message").textContent = "Analysis updated";
  } catch (err) {
    $("error").textContent =
      err instanceof SyntaxError ? "Invalid JSON. Check quotes, commas and brackets." : err.message;
  }
};
$("filter").onchange = $("all").onclick = () => {
  selection = null;
  render();
};
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    $("message").textContent = "Copied to clipboard";
  } catch {
    $("message").textContent = "Clipboard blocked. Select text and copy manually.";
  }
}
$("copy").onclick = () => copy(json(input));
$("install").onclick = () => copy(document.querySelector("code").textContent);
load(scenario());
