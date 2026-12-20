import { buildTimeline, cmp, id, instant, warning } from "./events.js";
import {
  statuses,
  type Carton,
  type Shipment,
  type Status,
  type TrackingEvent,
  type Warning,
  type ShipmentStatus,
} from "./types.js";

const movement = new Set<Status>([
  "PICKED_UP",
  "IN_TRANSIT",
  "AT_FACILITY",
  "CUSTOMS_PROCESSING",
  "OUT_FOR_DELIVERY",
]);
const problems = new Set<Status>(["EXCEPTION", "CUSTOMS_HOLD", "DELIVERY_ATTEMPTED"]);
function clock(value?: string) {
  if (value === undefined) return null;
  const iso = instant(value);
  if (!iso) throw RangeError("Use an ISO evaluation or deadline timestamp with offset");
  return iso;
}
// Business days count entire eligible UTC days, including fractions at both endpoints.
function timer(input: Shipment) {
  const now = clock(input.asOf),
    due = clock(input.dueAt);
  const threshold = input.inactiveHours ?? 72;
  if (!Number.isFinite(threshold) || threshold <= 0) throw RangeError("Invalid inactiveHours");
  if (
    input.holidays !== undefined &&
    (!Array.isArray(input.holidays) ||
      input.holidays.length > 1000 ||
      input.holidays.some((x) => !instant(`${x}T00:00Z`)))
  )
    throw RangeError("Invalid holiday dates");
  const skip = new Set(input.holidays);
  const prefix: number[] = [0];
  const day = 86400000;
  const end = now ? Date.parse(now) : 0;
  const midnight = Math.floor(end / day) * day;
  const eligible = (d: number) => {
    const dt = new Date(d);
    return dt.getUTCDay() % 6 !== 0 && !skip.has(dt.toISOString().slice(0, 10));
  };
  function elapsed(start: string) {
    const t = Date.parse(start);
    if (!input.businessDays) return (end - t) / 3600000;
    const d = Math.floor(t / day) * day;
    if (d === midnight) return eligible(d) ? (end - t) / 3600000 : 0;
    const between = (midnight - d) / day - 1;
    if (between > 36600) throw RangeError("Business calendar exceeds 100 years");
    while (prefix.length <= between)
      prefix.push((prefix.at(-1) ?? 0) + Number(eligible(midnight - prefix.length * day)));
    return (
      ((eligible(d) ? d + day - t : 0) +
        (prefix[between] ?? 0) * day +
        (eligible(midnight) ? end - midnight : 0)) /
      3600000
    );
  }
  return { now, due, threshold, elapsed };
}
function unique(items: (string | undefined)[]) {
  return Array.from(new Set(items.filter((x): x is string => !!x))).sort();
}
function resolve(
  scans: TrackingEvent[],
  scope: { shipmentId: string; packageId: string },
  warnings: Warning[],
  time: ReturnType<typeof timer>,
): Carton {
  let status: Status = "UNKNOWN",
    deliveredAt: string | null = null,
    problem: TrackingEvent | undefined,
    lastActivity: string | null = null;
  let deliveryLocation: Carton["deliveryLocation"];
  const legs: Carton["legs"] = [];

  for (const e of scans) {
    if (!e.timestamp) continue;
    const last = legs.at(-1);
    if (
      last &&
      last.carrier === e.carrier &&
      last.trackingReference === e.trackingReference &&
      last.masterReference === e.masterReference &&
      last.intermediate === !!e.intermediate
    )
      last.lastScan = e.timestamp;
    else
      legs.push({
        carrier: e.carrier,
        trackingReference: e.trackingReference,
        masterReference: e.masterReference,
        startedAt: e.timestamp,
        lastScan: e.timestamp,
        intermediate: !!e.intermediate,
      });
    if (
      status === "RETURN_IN_TRANSIT" &&
      e.status !== "RETURNED" &&
      (problems.has(e.status) || e.exceptionCategory || e.resolved)
    ) {
      problem = e.resolved ? undefined : e;
      lastActivity = e.timestamp;
      continue;
    }
    if (e.status === "UNKNOWN") continue;
    if (isRegression(status, e.status)) {
      warnings.push(
        warning(
          scope,
          "CONFLICT",
          "Ignored transition after terminal state",
          `${status} to ${e.status}`,
          "Send an explicit correction",
        ),
      );
      continue;
    }
    lastActivity = e.timestamp;
    status = e.status;
    if (status === "DELIVERED") {
      deliveredAt ??= e.timestamp;
      if (e.location || e.city || e.country)
        deliveryLocation = { location: e.location, city: e.city, country: e.country };
    } else deliveredAt = null;
    if (problems.has(status) || e.exceptionCategory) problem = e;
    if (e.resolved || status === "DELIVERED" || status === "RETURNED" || status === "CANCELLED")
      problem = undefined;
  }
  if (problem) {
    const code = problem.exceptionCategory?.toUpperCase() || problem.status;
    warnings.push(
      warning(
        scope,
        code,
        "Carrier reported a problem",
        problem.description || problem.status,
        "Confirm resolution with carrier",
        "carrier",
        "critical",
      ),
    );
  }
  if (status === "RETURNED" || status === "RETURN_IN_TRANSIT")
    warnings.push(
      warning(scope, status, "Carrier reports return", status, "Reconcile return", "carrier"),
    );
  const closed = status === "DELIVERED" || status === "RETURNED" || status === "CANCELLED";
  const delayed = !!(
    !closed &&
    lastActivity &&
    time.now &&
    time.elapsed(lastActivity) >= time.threshold
  );
  if (delayed)
    warnings.push(
      warning(
        scope,
        "INACTIVE",
        "No recent recognised movement",
        String(lastActivity),
        "Request a fresh scan",
        "inferred",
      ),
    );
  if (!lastActivity)
    warnings.push(
      warning(scope, "NO_ACTIVITY", "No usable activity", "0", "Obtain a dated status"),
    );
  return {
    packageId: scope.packageId,
    status,
    deliveredAt,
    deliveryLocation,
    delayed,
    exception: !!problem,
    lastActivity,
    legs,
    references: unique(scans.map((e) => e.trackingReference)),
    carriers: unique(scans.map((e) => e.carrier)),
  };
}
function isRegression(previous: Status, next: Status) {
  if (previous === next) return false;
  if (previous === "DELIVERED") return !["RETURNED", "RETURN_IN_TRANSIT"].includes(next);
  if (previous === "RETURN_IN_TRANSIT") return next !== "RETURNED";
  return previous === "CANCELLED" || previous === "RETURNED";
}
export function summarizeShipment(input: Shipment) {
  id(input.shipmentId);
  const { shipmentId, expectedIds, events } = input;
  if (expectedIds !== undefined && !Array.isArray(expectedIds))
    throw TypeError("Expected list of carton IDs");
  if (expectedIds && expectedIds.length > 100000) throw RangeError("Too many manifest IDs");
  const manifest = new Set(expectedIds);
  for (const x of manifest) id(x);
  if (expectedIds && manifest.size !== expectedIds.length)
    throw RangeError("Duplicate manifest identifiers");
  const expected = input.expected ?? expectedIds?.length ?? null;
  if (
    expected !== null &&
    (!Number.isSafeInteger(expected) || expected < 1 || (expectedIds && expected !== manifest.size))
  )
    throw RangeError("Invalid expected carton count");
  for (const flag of [input.deduplicate, input.businessDays])
    if (flag !== undefined && typeof flag !== "boolean")
      throw TypeError("Expected a boolean option");
  const originalEta = clock(input.originalEta),
    revisedEta = clock(input.revisedEta);
  const etaDelayDays =
    originalEta && revisedEta
      ? Math.max(0, (Date.parse(revisedEta) - Date.parse(originalEta)) / 86400000)
      : null;
  const time = timer({ ...input, dueAt: input.dueAt ?? revisedEta ?? originalEta ?? undefined });
  const timeline = buildTimeline(events, input);
  const warnings = [...timeline.warnings];
  const groups = new Map<string, TrackingEvent[]>();
  const refs = new Map<string, string>();
  // A missing carrier makes every occurrence of that label ambiguous across carriers.
  const unscoped = new Set<string>();
  for (const e of timeline.active)
    if (e.recordType !== "master" && e.packageId && !e.carrier && e.trackingReference)
      unscoped.add(e.trackingReference.trim().toUpperCase());
  const disputed = new Set<string>();
  for (const w of warnings)
    if (w.packageId && ["COMPETING_CORRECTIONS", "EVENT_ID_CONFLICT", "CONFLICT"].includes(w.code))
      disputed.add(w.packageId);

  for (const e of timeline.events) {
    if (e.shipmentId !== shipmentId) throw RangeError("Mixed shipment IDs");
    if (
      e.packageId &&
      e.recordType !== "master" &&
      (!time.now || !e.timestamp || e.timestamp <= time.now)
    )
      groups.set(e.packageId, []);
  }
  for (const e of timeline.active) {
    if (!e.packageId || e.recordType === "master") continue;
    groups.get(e.packageId)?.push(e);
    if (e.trackingReference) {
      const label = e.trackingReference.trim().toUpperCase();
      const key = JSON.stringify([
        unscoped.has(label) ? null : e.carrier?.trim().toUpperCase(),
        label,
      ]);
      const prior = refs.get(key);
      if (prior && prior !== e.packageId) {
        disputed.add(prior);
        disputed.add(e.packageId);
        warnings.push(
          warning(
            e,
            "SHARED_REFERENCE",
            "Child reference used on multiple cartons",
            prior,
            "Verify child IDs or use masterReference",
          ),
        );
      }
      refs.set(key, e.packageId);
    }
  }
  const packages = Array.from(groups, ([packageId, scans]) => {
    const carton = resolve(scans, { shipmentId, packageId }, warnings, time);
    if (disputed.has(packageId) && ["RETURNED", "DELIVERED", "CANCELLED"].includes(carton.status)) {
      carton.status = "UNKNOWN";
      carton.deliveredAt = null;
      carton.deliveryLocation = undefined;
    }
    return carton;
  }).sort((a, b) => cmp(a.packageId, b.packageId));
  const known = packages.length;
  const missingIds = Array.from(manifest)
    .filter((k) => !groups.has(k))
    .sort();
  const unexpectedIds = expectedIds
    ? packages.filter((p) => !manifest.has(p.packageId)).map((p) => p.packageId)
    : [];
  const missing = expectedIds
    ? missingIds.length
    : expected === null
      ? null
      : Math.max(0, expected - known);
  const scope = { shipmentId };
  const alert = (
    code: string,
    message: string,
    evidence: string,
    action: string,
    origin: Warning["origin"] = "quality",
  ) => warnings.push(warning(scope, code, message, evidence, action, origin));
  if (expected === null)
    alert(
      "MISSING_EXPECTED",
      "Cannot verify completion",
      "unknown",
      "Supply expected or expectedIds",
    );
  if (!known) alert("NO_ACTIVITY", "No identified cartons", "0", "Request carton records");
  if (missing)
    alert("MISSING_PACKAGES", "Missing package records", String(missing), "Reconcile manifest");
  if ((expected !== null && known > expected) || unexpectedIds.length)
    alert("MANIFEST_MISMATCH", "Unexpected cartons", String(known), "Check manifest");
  const counts = Object.fromEntries(statuses.map((s) => [s, 0])) as Record<Status, number>;
  for (const p of packages) counts[p.status]++;
  const delivered = counts.DELIVERED;
  const deliveredExpected = packages.filter(
    (p) => p.status === "DELIVERED" && (!expectedIds || manifest.has(p.packageId)),
  ).length;
  const outstandingIds = unique([
    ...missingIds,
    ...packages.filter((p) => p.status !== "DELIVERED").map((p) => p.packageId),
  ]);
  const milestones = timeline.active.filter(
    (e) =>
      e.recordType !== "master" &&
      e.packageId &&
      !disputed.has(e.packageId) &&
      (!expectedIds || manifest.has(e.packageId)),
  );
  const exceptions = packages.filter((p) => p.exception).length;
  const delayed = packages.filter((p) => p.delayed).length;
  const uncertain = warnings.some((w) =>
    [
      "SHARED_REFERENCE",
      "MISSING_ID",
      "CONFLICT",
      "EVENT_ID_CONFLICT",
      "INVALID_CORRECTION",
      "COMPETING_CORRECTIONS",
      "MANIFEST_MISMATCH",
      "FUTURE_SCAN",
      "INVALID_TIMESTAMP",
      "MISSING_TIMEZONE",
    ].includes(w.code),
  );
  const complete = expected === known && !missing && !uncertain;
  const full = complete && delivered === known;
  const partial = deliveredExpected > 0 && !full && (!expected || deliveredExpected < expected);
  if (partial)
    alert(
      "PARTIAL_DELIVERY",
      "Delivery is incomplete or unverified",
      `${deliveredExpected} of ${expected ?? "?"}`,
      "Reconcile outstanding cartons",
      "inferred",
    );
  const closed = complete && counts.CANCELLED + counts.RETURNED + delivered === known;
  if (etaDelayDays && !closed)
    alert(
      "ETA_SLIPPED",
      "Revised estimate is later",
      `${String(etaDelayDays)} days`,
      "Review revised arrival",
      "inferred",
    );
  const overdue = !!(!closed && time.due && time.now && time.now > time.due);
  if (overdue)
    alert(
      "OVERDUE",
      "Expected deadline passed",
      String(time.due),
      "Review delivery promise",
      "inferred",
    );
  const status: ShipmentStatus = full
    ? "DELIVERED"
    : complete && counts.CANCELLED === known
      ? "CANCELLED"
      : complete && counts.RETURNED === known
        ? "RETURNED"
        : exceptions
          ? "EXCEPTION"
          : partial
            ? "PARTIALLY_DELIVERED"
            : !known
              ? "UNKNOWN"
              : !complete
                ? "INCOMPLETE"
                : packages.some((p) => movement.has(p.status))
                  ? "IN_TRANSIT"
                  : counts.RETURNED || counts.CANCELLED || counts.RETURN_IN_TRANSIT
                    ? "INCOMPLETE"
                    : "UNKNOWN";
  const reason = [
    `${delivered} delivered`,
    `${known} known`,
    `${expected ?? "unknown"} expected`,
    ...new Set(warnings.map((w) => w.code)),
  ].join(" · ");
  return {
    shipmentId,
    expected,
    known,
    missing,
    missingIds,
    unexpectedIds,
    outstandingIds,
    delivered,
    deliveredExpected,
    inTransit: packages.filter((p) => movement.has(p.status)).length,
    awaitingPickup: counts.AVAILABLE_FOR_PICKUP,
    returned: counts.RETURNED,
    cancelled: counts.CANCELLED,
    delayed,
    exceptions,
    counts,
    closed,
    overdue,
    originalEta,
    revisedEta,
    etaDelayDays,
    dueAt: time.due,
    partial,
    status,
    reason,
    completion:
      expected === null ||
      (known > expected && !expectedIds) ||
      (!full && deliveredExpected === expected)
        ? null
        : full
          ? 100
          : Math.min(99.9, Math.round((deliveredExpected * 1000) / expected) / 10),
    earliestDispatch: milestones.find((e) => movement.has(e.status))?.timestamp ?? null,
    latestActivity: milestones.at(-1)?.timestamp ?? null,
    firstDelivery: milestones.find((e) => e.status === "DELIVERED")?.timestamp ?? null,
    finalDelivery: full
      ? (unique(packages.map((p) => p.deliveredAt ?? undefined)).at(-1) ?? null)
      : null,
    masterReferences: unique(timeline.events.map((e) => e.masterReference)),
    duplicates: timeline.duplicates,
    packages,
    warnings,
  };
}
export type Summary = ReturnType<typeof summarizeShipment>;
export function detectExceptions(input: Shipment) {
  return summarizeShipment(input).warnings;
}
