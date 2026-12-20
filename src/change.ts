import { id } from "./events.js";
import type { Summary } from "./shipment.js";
export interface Change {
  type: string;
  shipmentId: string;
  packageId?: string;
  id: string;
}
export function compareShipments(before: Summary, after: Summary, revision?: string): Change[] {
  const { shipmentId } = after;
  if (revision !== undefined) id(revision);
  if (before.shipmentId !== shipmentId) throw RangeError("Cannot compare different shipments");
  const state = (s: Summary) =>
    JSON.stringify([
      s.expected,
      s.status,
      s.missingIds,
      s.packages,
      s.latestActivity,
      s.masterReferences,
      s.earliestDispatch,
      s.firstDelivery,
      s.finalDelivery,
      s.overdue,
      s.originalEta,
      s.revisedEta,
      s.dueAt,
      s.warnings.map((w) => [w.code, w.packageId, w.evidence]),
    ]);
  const previous = state(before),
    current = state(after);
  if (previous === current) return [];
  // Compact replay key only. Callers can supply a durable source revision.
  function signature(value: string) {
    let a = 2166136261,
      b = 5381;
    for (let i = 0; i < value.length; i++) {
      a = Math.imul(a ^ value.charCodeAt(i), 16777619);
      b = Math.imul(b, 33) ^ value.charCodeAt(i);
    }
    return [a, b];
  }
  const transition = revision ?? [signature(previous), signature(current)];
  const changes: Change[] = [];
  const push = (type: string, packageId?: string) =>
    changes.push({
      type,
      shipmentId,
      packageId,
      id: JSON.stringify([shipmentId, transition, type, packageId]),
    });
  push("shipment.updated");
  if (after.partial && !before.partial) push("shipment.partially_delivered");
  if (after.status === "DELIVERED" && before.status !== after.status) push("shipment.delivered");
  if (
    !after.closed &&
    (after.delayed || after.overdue || after.etaDelayDays) &&
    (before.closed || !(before.delayed || before.overdue || before.etaDelayDays))
  )
    push("shipment.delayed");
  if (after.exceptions && !before.exceptions) push("shipment.exception");
  if (after.missing && !before.missing) push("shipment.missing_packages");
  const unexpected = new Set(after.unexpectedIds);
  const prior = new Map(before.packages.map((p) => [p.packageId, p.status]));
  for (const p of after.packages)
    if (!unexpected.has(p.packageId) && prior.get(p.packageId) !== p.status) {
      if (p.status === "DELIVERED") push("package.delivered", p.packageId);
      if (p.status === "RETURNED") push("package.returned", p.packageId);
    }
  return changes;
}
