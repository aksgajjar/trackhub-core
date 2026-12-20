import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTimeline,
  compareShipments,
  createAdapter,
  detectExceptions,
  easyPostDetails,
  normalizeEvent,
  normalizeEvents,
  statuses,
  summarizeShipment,
} from "trackhub-core";
const shipmentId = "demo";
const at = (n) => new Date(Date.UTC(2026, 0, 1, n)).toISOString();
const scan = (status = "DELIVERED", n = 0, packageId = "one", more = {}) => ({
  shipmentId,
  packageId,
  trackingReference: `demo-${packageId}`,
  status,
  timestamp: at(n),
  ...more,
});
const sum = (events, extra = {}) =>
  summarizeShipment({ shipmentId, expected: 1, events, ...extra });
const many = (n) => Array.from({ length: n }, (_, i) => scan("DELIVERED", i, String(i)));
const codes = (s) => s.warnings.map((x) => x.code);
for (const status of statuses)
  test(`status ${status}`, () =>
    assert.equal(normalizeEvent(scan(status.toLowerCase())).status, status));
test("normalization retains original, custom statuses and unknowns", () => {
  const original = Object.freeze(
    scan("signed", 0, "one", {
      metadata: Object.freeze({ sample: true }),
      city: "Test",
      timezone: "UTC",
    }),
  );
  const [a, b] = normalizeEvents([original, scan("Not delivered")], {
    mapping: { signed: "DELIVERED" },
  });
  assert.equal(a.originalStatus, "signed");
  assert.equal(a.status, "DELIVERED");
  assert.equal(b.status, "UNKNOWN");
  assert.notEqual(a.metadata, original.metadata);
  assert.equal(a.city, "Test");
  assert.equal(normalizeEvent(scan("constructor")).status, "UNKNOWN");
  assert.throws(() => normalizeEvent(original, { mapping: { signed: "no" } }));
});
test("invalid and missing fields", () => {
  for (const x of [
    null,
    {},
    scan(77),
    scan("ok", 0, "one", { resolved: "false" }),
    scan("ok", 0, "one", { metadata: { deep: {} } }),
    scan("ok", 0, "one", { metadata: [] }),
  ])
    assert.throws(() => normalizeEvent(x));
  assert.deepEqual(codes(normalizeEvent({ shipmentId })), [
    "INVALID_TIMESTAMP",
    "MISSING_ID",
    "MISSING_REFERENCE",
    "UNKNOWN_STATUS",
  ]);
  assert.throws(() => normalizeEvents({}));
  assert.throws(() => sum([scan("ok", 0, "one", { shipmentId: "other" })]));
  assert.throws(() => sum([], { expectedIds: "a" }));
  for (const expected of [-1, 0, 0.2, Infinity, NaN, "1"])
    assert.throws(() => sum([], { expected }));
  for (const expectedIds of [["A", "A"], ["A", "B"], [" "]])
    assert.throws(() => sum([], { expectedIds }));
  for (const extra of [
    { asOf: "today" },
    { dueAt: "?" },
    { holidays: ["bad"] },
    { inactiveHours: 0 },
  ])
    assert.throws(() => sum([], extra));
});
test("timezone, impossible dates, DST spring and fall", () => {
  const convert = (timestamp, timezone) => normalizeEvent({ ...scan(), timestamp, timezone });
  assert.equal(convert("2026-02-29T10:00Z").timestamp, null);
  assert.equal(
    convert("2026-03-08T02:30", "America/Vancouver").warnings[0].code,
    "MISSING_TIMEZONE",
  );
  assert.equal(convert("2026-01-01T00:00", "UTC").timestamp, at(0));
  assert.equal(convert("2026-01-01T01:00", "+01:00").timestamp, at(0));
  for (const [a, b, minutes] of [
    ["2026-03-08T01:59-08:00", "2026-03-08T03:00-07:00", 1],
    ["2026-11-01T01:00-07:00", "2026-11-01T01:00-08:00", 60],
  ]) {
    assert.equal(
      Date.parse(convert(b).timestamp) - Date.parse(convert(a).timestamp),
      minutes * 60000,
    );
  }
  assert.equal(sum([{ ...scan(), timestamp: "bad" }]).delivered, 0);
});
test("empty, missing IDs and missing denominator", () => {
  assert.deepEqual(buildTimeline([]).events, []);
  assert.equal(sum([]).status, "UNKNOWN");
  assert.equal(sum([scan()], { expected: undefined }).completion, null);
  assert.equal(sum([scan()], { expected: undefined }).finalDelivery, null);
  assert.equal(sum([scan("DELIVERED", 1, "")]).known, 0);
  assert.equal(sum([scan("xxx")]).delivered, 0);
  assert.equal(sum([scan(), scan("IN_TRANSIT", -1)]).status, "DELIVERED");
});
for (const [n, expected, pct] of [
  [1, 1, 100],
  [18, 18, 100],
  [14, 18, 77.8],
  [17, 18, 94.4],
  [240, 2000, 12],
])
  test(`${n} of ${expected}`, () => {
    const s = sum(many(n), { expected });
    assert.equal(s.completion, pct);
    assert.equal(s.missing, expected - n);
    assert.equal(s.status, n === expected ? "DELIVERED" : "PARTIALLY_DELIVERED");
    assert.equal(s.finalDelivery, n === expected ? at(n - 1) : null);
  });
test("master references, mixed carriers, split dates and locations", () => {
  const s = sum(
    [
      scan("PICKED_UP", 0, "A", { carrier: "X", masterReference: "M" }),
      scan("DELIVERED", 12, "A", { carrier: "Y", city: "West" }),
      scan("DELIVERED", 36, "B", { city: "East", masterReference: "M" }),
    ],
    { expected: 2 },
  );
  assert.equal(s.earliestDispatch, at(0));
  assert.equal(s.firstDelivery, at(12));
  assert.equal(s.finalDelivery, at(36));
  assert.deepEqual(s.masterReferences, ["M"]);
  assert.deepEqual(s.packages[0].carriers, ["X", "Y"]);
});
test("missing manifest members cannot be replaced by unexpected cartons", () => {
  const s = sum(many(2), { expected: 2, expectedIds: ["1", "Z"] });
  assert.deepEqual(s.missingIds, ["Z"]);
  assert.deepEqual(s.unexpectedIds, ["0"]);
  assert.equal(s.completion, 50);
  assert.deepEqual(s.outstandingIds, ["Z"]);
  assert.equal(sum(many(2)).completion, null);
  const q = sum([scan(), scan("DELIVERED", 2, "B", { trackingReference: "demo-one" })], {
    expected: 2,
  });
  assert.ok(codes(q).includes("SHARED_REFERENCE"));
  assert.equal(q.finalDelivery, null);
});
test("duplicates, order, conflict and late scans", () => {
  const a = scan(),
    b = scan("LABEL_CREATED", -1);
  assert.equal(buildTimeline([a, b, a]).duplicates, 1);
  assert.equal(buildTimeline([a, b, a], { deduplicate: false }).events.length, 3);
  assert.deepEqual(buildTimeline([b, a]), buildTimeline([a, b]));
  assert.equal(sum([a, scan("IN_TRANSIT", 2)]).packages[0].status, "DELIVERED");
  assert.ok(codes(sum([a, scan("AT_FACILITY")])).includes("CONFLICT"));
  assert.equal(sum([a, scan("CANCELLED")]).finalDelivery, null);
});
test("corrections require unique same-source targets", () => {
  const a = { ...scan(), eventId: "original" };
  const b = { ...scan("IN_TRANSIT", 1), corrects: "original", eventId: "fix" };
  assert.equal(sum([b, a]).status, "IN_TRANSIT");
  assert.ok(codes(sum([b])).includes("INVALID_CORRECTION"));
  assert.ok(codes(sum([a, { ...b, source: "other" }])).includes("INVALID_CORRECTION"));
  assert.ok(codes(sum([a, { ...a, status: "RETURNED" }])).includes("EVENT_ID_CONFLICT"));
});
test("terminal lifecycle and return transitions", () => {
  const r = sum([scan(), scan("RETURN_IN_TRANSIT", 1), scan("RETURNED", 2)]);
  assert.equal(r.returned, 1);
  assert.equal(r.firstDelivery, at(0));
  assert.equal(r.finalDelivery, null);
  assert.equal(r.status, "RETURNED");
  assert.equal(sum([scan("CANCELLED")]).status, "CANCELLED");
  assert.equal(sum([scan("AVAILABLE_FOR_PICKUP")]).awaitingPickup, 1);
  assert.equal(sum([scan("DELIVERED"), scan("DELIVERED", 1)]).finalDelivery, at(0));
});
for (const status of ["CUSTOMS_HOLD", "DELIVERY_ATTEMPTED", "ADDRESS", "DAMAGED"])
  test(`exception ${status}`, () => {
    const a = ["ADDRESS", "DAMAGED"].includes(status)
      ? { ...scan("EXCEPTION"), exceptionCategory: status }
      : scan(status);
    assert.equal(sum([a]).exceptions, 1);
    assert.ok(
      detectExceptions({ shipmentId, events: [a] }).some(
        (w) => w.code === status && w.origin === "carrier",
      ),
    );
    assert.equal(sum([a, { ...scan("IN_TRANSIT", 2), resolved: true }]).exceptions, 0);
  });
test("inactivity and overdue clocks are injected, UTC weekends and holidays", () => {
  const a = scan("IN_TRANSIT", 24);
  const calc = (h, more = {}) =>
    sum([a], { inactiveHours: 30, asOf: at(h), dueAt: at(48), ...more });
  assert.equal(calc(72).delayed, 1);
  assert.equal(calc(72).overdue, true);
  assert.equal(calc(72, { businessDays: true }).delayed, 0);
  assert.equal(calc(103, { businessDays: true }).delayed, 1);
  assert.equal(calc(103, { businessDays: true, holidays: ["2026-01-05"] }).delayed, 0);
  assert.equal(calc(28, { businessDays: true }).delayed, 0);
  assert.ok(codes(calc(0)).includes("FUTURE_SCAN"));
  assert.equal(sum([a]).delayed, 0);
});
test("replay keys, webhook edges and state equality", () => {
  const before = sum([scan("IN_TRANSIT")]);
  const changes = (s) => compareShipments(before, s);
  assert.deepEqual(changes(before), []);
  assert.throws(() => changes({ ...before, shipmentId: "wrong" }));
  assert.deepEqual(
    changes(sum([scan()])).map((c) => c.type),
    ["shipment.updated", "shipment.delivered", "package.delivered"],
  );
  for (const [state, kind] of [
    [sum([scan()], { expected: 2 }), "shipment.partially_delivered"],
    [sum([]), "shipment.missing_packages"],
    [sum([scan("RETURNED")]), "package.returned"],
    [sum([scan("EXCEPTION")]), "shipment.exception"],
    [sum([scan("IN_TRANSIT")], { asOf: at(90) }), "shipment.delayed"],
  ]) {
    const out = changes(state);
    assert.deepEqual(out, changes(state));
    assert.equal(new Set(out.map((c) => c.id)).size, out.length);
    assert.ok(out.some((c) => c.type === kind));
  }
});
test("adapters preserve unknowns and location", () => {
  const result = easyPostDetails({ shipmentId, packageId: "one" }, [
    { datetime: at(0), status: "pre_transit", tracking_location: { country: "CA" } },
    { datetime: at(1), status: "delivered" },
  ]);
  assert.equal(result.events[0].country, "CA");
  assert.equal(summarizeShipment({ shipmentId, expected: 1, ...result }).status, "DELIVERED");
  assert.equal(createAdapter((code) => scan(code))(["NEW"])[0].status, "NEW");
});
test("deterministic invariant sweep with network forbidden", () => {
  const old = globalThis.fetch;
  globalThis.fetch = () => assert.fail("network");
  try {
    for (let i = 1; i <= 80; i++) {
      const events = Object.freeze(
        many(i).map((s, j) => Object.freeze({ ...s, status: statuses[(i + j) % statuses.length] })),
      );
      const a = sum(events, { expected: i + 2 });
      assert.deepEqual(a, sum([...events].reverse(), { expected: i + 2 }));
      assert.equal(a.missing, 2);
      assert.equal(
        a.known,
        Object.values(a.counts).reduce((x, y) => x + y),
      );
      assert.ok(a.completion >= 0 && a.completion <= 100);
      assert.equal(sum([...events, ...events], { expected: i + 2 }).delivered, a.delivered);
    }
  } finally {
    globalThis.fetch = old;
  }
});
test("large batch", () => assert.equal(sum(many(10000), { expected: 10000 }).delivered, 10000));
test("master with forwarder handoff, relabel and replay", () => {
  const legs = [
    {
      ...scan("DELIVERED"),
      carrier: "Linehaul",
      intermediate: true,
      masterReference: "demo-master",
    },
    { ...scan("PICKED_UP", 1), carrier: "UPS", trackingReference: "demo-local" },
    { ...scan("DELIVERED", 2), carrier: "UPS", trackingReference: "demo-relabel" },
  ];
  const first = sum(legs.slice(0, 1));
  assert.equal(first.delivered, 0);
  const s = sum([legs[2], ...legs]);
  assert.equal(s.known, 1);
  assert.equal(s.delivered, 1);
  assert.equal(s.firstDelivery, at(2));
  assert.deepEqual(
    s.packages[0].legs.map((l) => l.carrier),
    ["Linehaul", "UPS", "UPS"],
  );
  assert.equal(s.packages[0].references.length, 3);
  assert.throws(() => normalizeEvent({ ...scan(), intermediate: "false" }));
});
test("ETA drift, deadlines, inferred warnings and revision replay", () => {
  const events = [scan("IN_TRANSIT")];
  const first = sum(events, { originalEta: at(10), asOf: at(8) });
  const next = sum(events, { originalEta: at(10), revisedEta: at(46), asOf: at(16) });
  assert.equal(next.etaDelayDays, 1.5);
  assert.equal(next.overdue, false);
  assert.equal(next.warnings.find((w) => w.code === "ETA_SLIPPED").origin, "inferred");
  assert.ok(compareShipments(first, next, "rev2").some((e) => e.type === "shipment.delayed"));
  assert.equal(sum(events, { originalEta: at(10), revisedEta: at(1) }).etaDelayDays, 0);
  assert.equal(sum(events, { revisedEta: at(10), dueAt: at(2), asOf: at(3) }).overdue, true);
  assert.throws(() => sum(events, { businessDays: "yes" }));
});
test("repeated corrected event IDs when dedup disabled", () => {
  const old = { ...scan(), eventId: "first" };
  assert.equal(
    sum([old, old, { ...scan("IN_TRANSIT", 1), corrects: "first" }], { deduplicate: false })
      .delivered,
    0,
  );
});
test("simultaneous contradictions cannot emit a package delivery", () => {
  const events = [scan(), scan("CANCELLED"), scan("IN_TRANSIT")];
  const s = sum(events);
  assert.equal(s.delivered, 0);
  assert.deepEqual(s, sum([...events].reverse()));
  assert.equal(buildTimeline(events).active.length, 0);
  assert.ok(!compareShipments(sum([]), s).some((e) => e.type === "package.delivered"));
});
test("manifest replacements do not inflate deliveredExpected", () => {
  const result = sum(many(2), { expected: 2, expectedIds: ["1", "other"] });
  assert.equal(result.deliveredExpected, 1);
  assert.equal(result.delivered, 2);
  assert.equal(result.status, "PARTIALLY_DELIVERED");
});
