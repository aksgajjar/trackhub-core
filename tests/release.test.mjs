import test from "node:test";
import assert from "node:assert/strict";
import { summarizeShipment, compareShipments, normalizeEvents, buildTimeline } from "trackhub-core";
import { scenario } from "../examples/scenarios.mjs";
const shipmentId = "review";
const at = (h) => new Date(Date.UTC(2026, 2, 1, h)).toISOString();
const scan = (status = "DELIVERED", hour = 0, extra = {}) => ({
  shipmentId,
  packageId: "A",
  trackingReference: "demo-A",
  status,
  timestamp: at(hour),
  ...extra,
});
const sum = (events, options = {}) =>
  summarizeShipment({ shipmentId, expected: 1, events, ...options });
const types = (a, b) => compareShipments(a, b).map((e) => e.type);
const master = scan("DELIVERED", 1, {
  packageId: "M",
  masterReference: "M",
  trackingReference: "M",
});
test("H1 legacy AWB cannot fill absent child", () => {
  const result = sum([master, scan()], { expected: 2 });
  assert.deepEqual(
    [result.known, result.missing, result.completion, result.finalDelivery],
    [1, 1, 50, null],
  );
});
test("H1 explicit master retained outside physical lifecycle even with overlapping ID", () => {
  const events = [
    scan("DELIVERED", 0, { recordType: "master", trackingReference: "airwaybill" }),
    scan("IN_TRANSIT", 0),
  ];
  assert.equal(buildTimeline(events).events.length, 2);
  assert.equal(sum(events).inTransit, 1);
  assert.equal(sum(events).firstDelivery, null);
});
test("H2 damage in reverse logistics remains open until resolution", () => {
  const events = [
    scan(),
    scan("RETURN_IN_TRANSIT", 1),
    scan("EXCEPTION", 2, { exceptionCategory: "DAMAGED" }),
  ];
  const s = sum(events);
  assert.equal(s.exceptions, 1);
  assert.equal(s.packages[0].status, "RETURN_IN_TRANSIT");
  assert.ok(s.warnings.some((w) => w.code === "DAMAGED" && w.origin === "carrier"));
  assert.equal(sum([...events, scan("RETURN_IN_TRANSIT", 3, { resolved: true })]).exceptions, 0);
});
test("H3 disputed references cannot trigger deliveries, independent cartons still can", () => {
  const events = [
    scan(),
    scan("DELIVERED", 1, { packageId: "B" }),
    scan("DELIVERED", 2, { packageId: "C", trackingReference: "demo-C" }),
  ];
  const s = sum(events, { expected: 3 });
  assert.equal(s.finalDelivery, null);
  assert.equal(s.delivered, 1);
  assert.deepEqual(
    compareShipments(sum([], { expected: 3 }), s)
      .filter((x) => x.type === "package.delivered")
      .map((x) => x.packageId),
    ["C"],
  );
  assert.deepEqual(s, sum([...events].reverse(), { expected: 3 }));
});
test("H4 late ETA update stays historical after closure", () => {
  const one = sum([scan()]);
  const two = sum([scan()], { originalEta: at(2), revisedEta: at(50) });
  assert.equal(two.etaDelayDays, 2);
  assert.deepEqual(types(one, two), ["shipment.updated"]);
  assert.equal(
    two.warnings.some((w) => w.code === "ETA_SLIPPED"),
    false,
  );
});
test("return conflict invalidates earlier completion", () => {
  const s = sum([scan(), scan("RETURNED", 1), scan("IN_TRANSIT", 1)]);
  assert.equal(s.delivered, 0);
  assert.equal(s.finalDelivery, null);
  assert.ok(!types(sum([]), s).includes("package.delivered"));
});
test("competing corrections quarantine both alternatives and target", () => {
  const events = [
    scan("IN_TRANSIT", 0, { eventId: "x" }),
    scan("DELIVERED", 1, { eventId: "y", corrects: "x" }),
    scan("AT_FACILITY", 2, { eventId: "z", corrects: "x" }),
  ];
  const s = sum(events);
  assert.equal(s.delivered, 0);
  assert.equal(buildTimeline(events).active.length, 0);
  assert.ok(s.warnings.some((w) => w.code === "COMPETING_CORRECTIONS"));
});
test("future corrections cannot erase earlier activity", () => {
  const s = sum(
    [scan("IN_TRANSIT", 0, { eventId: "x" }), scan("DELIVERED", 5, { corrects: "x" })],
    { asOf: at(2) },
  );
  assert.equal(s.inTransit, 1);
});
test("rounded and disputed percentages never promise completion", () => {
  const events = Array.from({ length: 2000 }, (_, i) =>
    scan("DELIVERED", 0, { packageId: String(i), trackingReference: `test-${i}` }),
  );
  assert.equal(sum(events, { expected: 2001 }).completion, 99.9);
  assert.notEqual(sum([scan(), scan("IN_TRANSIT", 5)]).completion, 100);
});
test("no manifest member delivered means no partial notification", () => {
  const s = sum([scan()], { expectedIds: ["B"] });
  assert.equal(s.partial, false);
  assert.equal(s.completion, 0);
  assert.ok(!types(sum([]), s).includes("package.delivered"));
});
test("material delivery location change does not replay delivery", () => {
  const state = (city) => sum([scan("DELIVERED", 0, { city })]);
  assert.deepEqual(types(state("North"), state("South")), ["shipment.updated"]);
});
test("normalized inputs keep original metadata and mappings during replay", () => {
  const events = normalizeEvents([scan("Signed")], { mapping: { Signed: "DELIVERED" } });
  assert.equal(buildTimeline(events).events[0].originalStatus, "Signed");
  assert.equal(sum(events).status, "DELIVERED");
});
test("reject invalid role, configuration and excessive metadata", () => {
  assert.throws(() => sum([scan("DELIVERED", 1, { recordType: "unknown" })]));
  assert.throws(() => sum([], { mapping: [] }));
  assert.throws(() => sum([], { mapping: { x: "invalid" } }));
  assert.throws(() =>
    sum([
      scan("DELIVERED", 1, {
        metadata: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [i, "a".repeat(2000)])),
      }),
    ]),
  );
});
test("playground exercises real master events and separate handoffs", () => {
  assert.ok(scenario("Master AWB").events.some((e) => e.recordType === "master"));
  assert.notDeepEqual(scenario("Master AWB"), scenario("All delivered"));
  assert.notDeepEqual(
    scenario("Mixed carriers").events.slice(0, 3),
    scenario("Carrier handoff").events.slice(0, 3),
  );
});
test("H3 absent carrier cannot disambiguate a reused child label", () => {
  const batch = [
    scan(),
    scan("DELIVERED", 1, { packageId: "B", carrier: "Demo", trackingReference: "DEMO-A" }),
  ];
  assert.equal(sum(batch, { expected: 2 }).delivered, 0);
  const distinct = batch.map((e, i) => ({ ...e, carrier: i ? "North" : "South" }));
  assert.equal(sum(distinct, { expected: 2 }).delivered, 2);
});
test("H1 master alias with surrounding whitespace remains outside manifest", () => {
  assert.equal(sum([{ ...master, trackingReference: " m " }, scan()], { expected: 2 }).missing, 1);
});
