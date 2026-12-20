import {
  statuses,
  type Status,
  type Options,
  type Scan,
  type TrackingEvent,
  type Warning,
} from "./types.js";

export function id(x: unknown): asserts x is string {
  if (typeof x !== "string" || !x.trim() || x.length > 256 || x.trim() !== x)
    throw TypeError("Expected nonblank identifier up to 256 characters without outer spaces");
}
export function instant(raw?: string, zone?: string) {
  const match = raw?.match(
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/,
  );
  if (
    !match ||
    !raw ||
    new Date(Date.parse(`${match[1]}T00:00Z`)).toJSON()?.slice(0, 10) !== match[1]
  )
    return null;
  const suffix = match[3]
    ? ""
    : zone === "UTC"
      ? "Z"
      : zone && /^[+-](?:[01]\d|2[0-3]):[0-5]\d$/.test(zone)
        ? zone
        : null;
  if (suffix === null) return null;
  const iso = new Date(raw + suffix).toJSON();
  return iso?.length === 24 ? iso : null;
}
export function warning(
  scope: Pick<Scan, "shipmentId" | "packageId">,
  code: string,
  explanation: string,
  evidence: string,
  action: string,
  origin: Warning["origin"] = "quality",
  severity: Warning["severity"] = "warning",
): Warning {
  return {
    shipmentId: scope.shipmentId,
    packageId: scope.packageId,
    code,
    explanation,
    evidence,
    action,
    origin,
    severity,
  };
}
const fields = [
  "shipmentId",
  "packageId",
  "trackingReference",
  "masterReference",
  "carrier",
  "timezone",
  "location",
  "country",
  "city",
  "description",
  "source",
  "eventId",
  "corrects",
  "exceptionCategory",
  "status",
  "timestamp",
] as const;
export function normalizeEvent(input: Scan, { mapping = {} }: Options = {}): TrackingEvent {
  if (!input || typeof input !== "object") throw TypeError("Expected an event object");
  id(input.shipmentId);
  const safe: Partial<Scan> = {};
  for (const k of fields) {
    const v = input[k];
    if (v == null) continue;
    if (typeof v !== "string" || v.length > 2048) throw TypeError(`Invalid event field ${k}`);
    if (!v.trim()) continue;
    if (k.endsWith("Id") || k === "corrects") id(v);
    safe[k] = v;
  }
  const { status: originalStatus, timestamp: originalTimestamp, ...rest } = safe;
  if (input.resolved !== undefined && typeof input.resolved !== "boolean")
    throw TypeError("Invalid resolution");
  if (input.intermediate !== undefined && typeof input.intermediate !== "boolean")
    throw TypeError("Invalid intermediate flag");
  if (input.metadata != null) {
    if (
      typeof input.metadata !== "object" ||
      Array.isArray(input.metadata) ||
      Object.keys(input.metadata).length > 50 ||
      Object.entries(input.metadata).some(
        ([k, v]) =>
          k.length > 128 ||
          !(
            v === null ||
            typeof v === "boolean" ||
            Number.isFinite(v) ||
            (typeof v === "string" && v.length <= 2048)
          ),
      )
    )
      throw TypeError("Expected flat metadata");
    rest.metadata = { ...input.metadata };
  }
  const key = originalStatus?.trim().toUpperCase().replace(/[ -]+/g, "_") as Status;
  const status =
    originalStatus && Object.hasOwn(mapping, originalStatus)
      ? mapping[originalStatus]
      : statuses.includes(key)
        ? key
        : "UNKNOWN";
  if (!status || !statuses.includes(status)) throw TypeError("Invalid mapped status");
  const timestamp = instant(originalTimestamp, rest.timezone);
  const warnings: Warning[] = [];
  const warn = (code: string, message: string, v?: string) =>
    warnings.push(warning(rest as Scan, code, message, v ?? "absent", "Review the original scan"));
  if (!timestamp) {
    const noZone = originalTimestamp && instant(originalTimestamp, "UTC");
    warn(
      noZone ? "MISSING_TIMEZONE" : "INVALID_TIMESTAMP",
      noZone ? "Provide UTC or explicit offset" : "Missing or invalid timestamp",
      originalTimestamp,
    );
  }
  if (!rest.packageId) warn("MISSING_ID", "Scan excluded from carton totals");
  if (!rest.trackingReference) warn("MISSING_REFERENCE", "No tracking reference");
  if (status === "UNKNOWN") warn("UNKNOWN_STATUS", "Unrecognised status", originalStatus);
  return {
    ...rest,
    shipmentId: input.shipmentId,
    originalStatus,
    originalTimestamp,
    intermediate: input.intermediate,
    status: input.intermediate && status === "DELIVERED" ? "AT_FACILITY" : status,
    timestamp,
    resolved: input.resolved,
    warnings,
  };
}
export function normalizeEvents(events: readonly Scan[], options?: Options) {
  if (!Array.isArray(events) || events.length > 100000)
    throw RangeError("Expected at most 100000 events");
  return Array.from(events, (e) => normalizeEvent(e, options));
}
export function cmp(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function identity(e: TrackingEvent) {
  return JSON.stringify([
    e.shipmentId,
    e.packageId,
    e.carrier,
    e.source,
    e.trackingReference,
    e.masterReference,
    e.eventId,
    e.timestamp ?? e.originalTimestamp,
    e.originalStatus,
    e.corrects,
    e.intermediate,
    e.resolved,
    e.exceptionCategory,
    e.location,
    e.city,
    e.country,
    e.description,
    e.timezone,
    Object.entries(e.metadata ?? {}).sort(([a], [b]) => cmp(a, b)),
  ]);
}
export function buildTimeline(events: readonly Scan[], options: Options = {}) {
  const seen = new Set<string>();
  let duplicates = 0;
  const list = normalizeEvents(events, options)
    .map((e) => ({ e, key: identity(e) }))
    .filter(({ key }) => {
      if (seen.has(key)) {
        duplicates++;
        return options.deduplicate === false;
      }
      seen.add(key);
      return true;
    })
    .sort((a, b) => cmp(a.e.timestamp ?? "~", b.e.timestamp ?? "~") || cmp(a.key, b.key))
    .map((x) => x.e);
  const warnings = list.flatMap((e) => e.warnings);
  const byId = new Map<string, TrackingEvent>();
  const blocked = new Set<TrackingEvent>();
  const replaced = new Set<TrackingEvent>();
  const scope = (e: TrackingEvent, k: string) =>
    JSON.stringify([e.shipmentId, e.packageId, e.source, e.carrier, k]);
  for (const e of list)
    if (e.eventId) {
      const key = scope(e, e.eventId),
        prior = byId.get(key);
      if (prior && identity(prior) !== identity(e)) {
        warnings.push(
          warning(
            e,
            "EVENT_ID_CONFLICT",
            "Event ID has multiple payloads",
            e.eventId,
            "Provide distinct IDs and explicit corrections",
          ),
        );
        blocked.add(e);
        blocked.add(prior);
      } else if (!prior) byId.set(key, e);
    }
  for (const e of list)
    if (e.corrects && !blocked.has(e)) {
      const old = byId.get(scope(e, e.corrects));
      if (
        !old ||
        !e.packageId ||
        !e.timestamp ||
        e.status === "UNKNOWN" ||
        blocked.has(old) ||
        old === e ||
        old.corrects ||
        (old.timestamp && old.timestamp > e.timestamp)
      ) {
        blocked.add(e);
        warnings.push(
          warning(
            e,
            "INVALID_CORRECTION",
            "Cannot apply correction",
            e.corrects,
            "Check package, source, time and original ID",
          ),
        );
      } else {
        replaced.add(old);
      }
    }
  const active = list.filter((e) => {
    const canonical = e.eventId ? (byId.get(scope(e, e.eventId)) ?? e) : e;
    return !blocked.has(canonical) && !blocked.has(e) && !replaced.has(canonical) && e.timestamp;
  });
  const buckets = new Map<string, TrackingEvent>();
  const conflicts = new Set<string>();
  const slot = (e: TrackingEvent) => JSON.stringify([e.shipmentId, e.packageId, e.timestamp]);
  for (const e of active) {
    const key = slot(e);
    const prev = buckets.get(key);
    if (prev && prev.status !== e.status && e.packageId && !conflicts.has(key)) {
      conflicts.add(key);
      warnings.push(
        warning(
          e,
          "CONFLICT",
          "Different statuses at the same instant",
          String(e.timestamp),
          "Check scan sequence",
        ),
      );
    }
    buckets.set(key, e);
  }
  return {
    events: list,
    active: active.filter((e) => !conflicts.has(slot(e))),
    duplicates,
    warnings,
  };
}
