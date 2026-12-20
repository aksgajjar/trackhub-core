import assert from "node:assert/strict";
import {
  buildTimeline,
  compareShipments,
  createAdapter,
  detectCarrier,
  detectExceptions,
  easyPostDetails,
  extractNumbers,
  normalizeEvent,
  normalizeEvents,
  summarizeShipment,
} from "trackhub-core";
import { scenario, presets } from "./scenarios.mjs";
import worker from "./worker.mjs";
import { POST } from "./medusa.mjs";

const input = scenario();
assert.equal(normalizeEvent(input.events[0]).status, "PICKED_UP");
assert.equal(normalizeEvents(input.events).length, input.events.length);
const partial = summarizeShipment(input);
assert.equal(partial.completion, 77.8);
assert.equal(partial.delayed, 1);
assert.equal(partial.exceptions, 1);
assert.equal(partial.inTransit, 3);
assert.equal(summarizeShipment(scenario("Missing cartons")).missing, 3);
assert.ok(detectExceptions(input).some((w) => w.code === "INACTIVE"));
assert.equal(buildTimeline(scenario("Duplicate scans").events).duplicates, 5);
assert.deepEqual(
  buildTimeline(scenario("Webhook replay").events).active,
  buildTimeline(scenario("All delivered").events).active,
);
assert.equal(summarizeShipment(scenario("Mixed carriers")).known, 18);
assert.equal(summarizeShipment(scenario("Replaced label")).packages[0].legs.length, 2);
assert.equal(summarizeShipment(scenario("Revised ETA")).etaDelayDays, 2);
for (const preset of presets) assert.equal(summarizeShipment(scenario(preset)).expected, 18);

// Migrate a single guessed carrier to an explicit candidate list.
const candidates = extractNumbers("Label: 0000 0000 0000").map((ref) => ({
  ref,
  candidates: detectCarrier(ref),
}));
assert.equal(candidates[0].candidates.length, 2);
const context = {
  shipmentId: "demo",
  packageId: "A",
  carrier: "Demo",
  trackingReference: "example-A",
};
const map = createAdapter((row) => ({ ...context, status: row.code, timestamp: row.when }));
const timestamp = "2026-01-01T12:00:00Z";
assert.equal(
  normalizeEvent(map([{ code: "OK", when: timestamp }])[0], { mapping: { OK: "DELIVERED" } })
    .status,
  "DELIVERED",
);

const tracker = {
  tracking_details: [
    {
      status: "delivered",
      datetime: timestamp,
      tracking_location: { city: "Oxford", country: "GB" },
    },
  ],
};
const data = easyPostDetails(context, tracker.tracking_details);
assert.equal(summarizeShipment({ shipmentId: "demo", expected: 1, ...data }).status, "DELIVERED");

// Process a validated webhook snapshot twice using a stable upstream revision.
const inbox = new Map();
const receive = (snapshot) => {
  for (const event of compareShipments(partial, summarizeShipment(snapshot), "demo-2")) {
    if (!inbox.has(event.id)) inbox.set(event.id, event.type);
  }
};
receive(scenario("All delivered"));
receive(scenario("All delivered"));
assert.equal([...inbox.values()].filter((t) => t === "package.delivered").length, 4);
assert.equal((await worker.fetch().json()).completion, 77.8);
assert.equal(POST({ body: input }, { json: (x) => x }).known, 18);
assert.equal(POST({ body: {} }, { status: (n) => ({ json: () => n }) }), 400);
