import { cpus } from "node:os";
import { summarizeShipment } from "trackhub-core";
console.log(process.version, process.platform, process.arch, cpus()[0].model);
for (const n of [100, 1000, 10000]) {
  const events = Array.from({ length: n }, (_, i) => ({
    shipmentId: "demo",
    packageId: String(i % (n / 4)),
    trackingReference: `demo-${i % (n / 4)}`,
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    status: i >= n * 0.75 ? "DELIVERED" : "IN_TRANSIT",
  })).reverse();
  const times = [];
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    const result = summarizeShipment({ shipmentId: "demo", events, expected: n / 4 });
    if (result.completion !== 100) throw Error("Bad result");
    if (i >= 2) times.push(performance.now() - start);
  }
  console.log(n, times.sort((a, b) => a - b)[3].toFixed(2), "ms median");
}
