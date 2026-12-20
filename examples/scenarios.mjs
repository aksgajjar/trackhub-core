export const presets = [
  "Partial delivery",
  "All delivered",
  "Missing cartons",
  "Customs hold",
  "Duplicate scans",
  "Out of order",
  "Mixed carriers",
  "Returned package",
  "Stale tracking",
  "Master AWB",
  "Carrier handoff",
  "Replaced label",
  "Revised ETA",
  "Webhook replay",
];
export function scenario(name = presets[0]) {
  const shipmentId = "DEMO-018";
  const expectedIds = Array.from({ length: 18 }, (_, i) => `CT-${String(i + 1).padStart(2, "0")}`);
  const events = [];
  const time = (hours) => new Date(Date.UTC(2026, 2, 18, hours)).toISOString();
  for (const [i, packageId] of expectedIds.entries()) {
    if (name === "Missing cartons" && i >= 15) continue;
    if (name === "Master AWB" && i === 17) continue;
    const lastMile = name === "Carrier handoff";
    const carrier = lastMile || name === "Mixed carriers" ? (i % 2 ? "UPS" : "DPD") : "Parcel Air";
    const add = (status, hour, city, extra = {}) =>
      events.push({
        shipmentId,
        packageId,
        carrier,
        trackingReference: `demo-child-${packageId}`,
        masterReference: "demo-airwaybill",
        status,
        timestamp: time(hour),
        city,
        ...extra,
      });
    add(
      "PICKED_UP",
      0,
      "Osaka",
      lastMile
        ? { carrier: "Forwarder", intermediate: true, trackingReference: `demo-leg-${packageId}` }
        : {},
    );
    if (lastMile)
      add("DELIVERED", 19, "London", {
        carrier: "Forwarder",
        intermediate: true,
        trackingReference: `demo-leg-${packageId}`,
      });
    const standard = name === "Partial delivery";
    if ((standard && i === 16) || (name === "Stale tracking" && i > 9)) continue;
    add(
      "IN_TRANSIT",
      62,
      "London",
      name === "Replaced label" ? { trackingReference: `demo-replacement-${packageId}` } : {},
    );
    if (standard && i === 17) {
      add("EXCEPTION", 70, "London", {
        exceptionCategory: "ADDRESS",
        description: "Delivery address requires confirmation",
      });
      continue;
    }
    if (name === "Customs hold" && i >= 15) {
      add("CUSTOMS_HOLD", 63, "London");
      continue;
    }
    if (
      ((standard || name === "Revised ETA") && i >= 14) ||
      (name === "Carrier handoff" && i === 17)
    )
      continue;
    add(
      "DELIVERED",
      64 + (i % 8),
      "Oxford",
      name === "Replaced label" ? { trackingReference: `demo-replacement-${packageId}` } : {},
    );
    if (name === "Returned package" && i === 0) add("RETURNED", 73, "London");
  }
  if (name === "Master AWB")
    events.push({
      shipmentId,
      recordType: "master",
      trackingReference: "demo-airwaybill",
      status: "DELIVERED",
      timestamp: time(74),
      description: "Master delivered, child manifest still incomplete",
    });
  if (name === "Webhook replay") events.push(...events);
  if (name === "Duplicate scans") events.push(...events.slice(0, 5));
  if (["Out of order", "Webhook replay"].includes(name)) events.reverse();
  return {
    shipmentId,
    expectedIds,
    asOf: time(76),
    originalEta: time(80),
    ...(name === "Revised ETA" ? { revisedEta: time(128) } : {}),
    inactiveHours: 48,
    events,
  };
}
