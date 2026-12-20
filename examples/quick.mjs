import { summarizeShipment } from "trackhub-core";

const summary = summarizeShipment({
  shipmentId: "demo",
  expected: 2,
  events: [
    {
      shipmentId: "demo",
      packageId: "A",
      trackingReference: "demo-A",
      status: "DELIVERED",
      timestamp: "2026-01-02T10:00:00Z",
    },
  ],
});
console.log(summary.status, summary.completion, summary.missing);
