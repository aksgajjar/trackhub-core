# TrackHub Core

[![License MIT](https://img.shields.io/badge/license-MIT-177d68)](LICENSE)

**Which cartons are still missing?** Give TrackHub Core a manifest and carrier scans. It returns a timeline, delivery percentage, outstanding IDs and operational warnings, even when one carton changes carriers.

TypeScript · ESM and CommonJS · zero runtime dependencies · offline. Bring your own events. This library never fetches tracking data.

## Try it

Unpublished review build. Use Node.js 22.15 or newer and npm.

1. In the checkout, run `npm ci --ignore-scripts`.
2. For [the local playground](http://127.0.0.1:4173), run `npm run demo`.
3. To install in a separate project, run `npm run build && npm pack` in the checkout. Copy the resulting `trackhub-core-0.1.0.tgz` into that project's root.
4. In the consumer project, run `npm install ./trackhub-core-0.1.0.tgz`. Save the following example as `quick.mjs` and run `node quick.mjs`.

```js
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
```

Result — `PARTIALLY_DELIVERED 50 1`. The other carton is missing from the records. Its physical whereabouts remain unknown.

## Why count cartons?

With 14 of 18 delivered, two moving normally, one inactive and one carrier exception, the answer is **77.8%**. Track a carton using a stable package ID across forwarder and local labels. Flag intermediate handoffs so they never close the delivery. Mark master AWB scans with `recordType: "master"`. Supply expected IDs to detect the wrong carton even if the total looks right.

![Shipment playground with progress and carton timeline](https://raw.githubusercontent.com/aksgajjar/trackhub-core/main/docs/desktop.png)

[Mobile preview](docs/mobile.png) · [API and rules](docs/api.md) · [Integration guide](docs/integrations.md) · [Executable examples](examples/recipes.mjs) · [Contributing](CONTRIBUTING.md)

## How it works

```mermaid
flowchart LR
  A[Text] --> B[Optional carrier hints]
  C[Supplied scans] --> D[Adapter and status map]
  D --> E[UTC timeline and corrections]
  E --> F[Group by physical carton]
  G[Manifest and clock] --> H[Shipment summary]
  F --> H
  H --> I[Warnings and changes]
```

Designed for Node.js 22.15+, modern browsers and worker runtimes with standard ES2022 globals. No telemetry, persistent state or paid service. Missing timestamps and unknown statuses stay visible. Delivery proves neither receiving nor financial settlement. See [zero-cost policy](docs/zero-cost.md) and [limitations](docs/api.md).

MIT · [Security](SECURITY.md) · [Roadmap](ROADMAP.md)
