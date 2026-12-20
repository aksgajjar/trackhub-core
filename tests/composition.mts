import { normalizeEvents, summarizeShipment, buildTimeline } from "trackhub-core";
const events = normalizeEvents(
  [{ shipmentId: "example", packageId: "A", status: "signed", timestamp: "2026-01-01T00:00Z" }],
  { mapping: { signed: "DELIVERED" } },
);
const summary = summarizeShipment({ shipmentId: "example", expected: 1, events });
if (summary.delivered !== 1 || buildTimeline(events).events[0]?.originalStatus !== "signed")
  throw Error("Invalid normalized replay");
