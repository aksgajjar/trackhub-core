# API and operational rules

All exports come from `trackhub-core`. Types include Scan, TrackingEvent, Options, Rules, Shipment, Status, ShipmentStatus, Carton, Warning, Summary, Candidate, EasyPostDetail and Change. See [types](../src/types.ts) and [working examples](../examples/recipes.mjs). Strict TypeScript declarations ship for import and require.

## Detect

- `detectCarrier(text)` returns possible carriers and reasons, never a verified match. Spaces, tabs and hyphens are ignored. More than 128 characters yields no candidate.
- `extractNumbers(text)` extracts unique uppercase candidates in first-seen order from up to 100,000 characters. Separate references with commas or line breaks. Bare numbers can be order IDs. No checksum, routing or existence validation.

| Hint                           | Reference                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1Z plus 16 alphanumerics       | [UPS](https://www.ups.com/us/en/support/tracking-support)                                                                                                                            |
| 12 digits                      | Both UPS and [FedEx](https://developer.fedex.com/api/en-mf/announcements/August_2022-ReleaseAnnouncements.html)                                                                      |
| 16 digits, or postal suffix CA | [Canada Post](https://www.canadapost-postescanada.ca/cpc/en/support/kb/tracking/find-your-tracking-number.page)                                                                      |
| Postal suffix US or GB         | [USPS](https://faq.usps.com/s/article/International-Inquiries-The-Basics) or [Royal Mail](https://www.royalmail.com/royal-mail-you/intellectual-property-rights/linking-our-website) |

Postal hints use two letters, nine digits and suffix. Origin can differ from last-mile carrier. These rules intentionally cover a subset. Keep explicit carrier information.

## Normalize

- `normalizeEvent(scan, options?)` returns a fresh event. `normalizeEvents(scans, options?)` preserves input order. Use normalizeEvents output directly with buildTimeline or summarizeShipment. Already normalized status codes retain their mapping. Limit 100,000 scans and 32 Mi characters of serialized event keys per batch, 8,192 serialized metadata characters per event and 1,024 status mappings.
- Supply shipmentId, packageId, carrier, trackingReference, optional masterReference, status and timestamp. Optional source, eventId, corrects, timezone, location, city, country, description, intermediate, exceptionCategory, resolved and flat metadata travel with it. Unknown fields are dropped. Use only plain data objects, no getters. String fields up to 2,048 characters, IDs up to 256 without outer whitespace. Metadata supports up to 50 finite numeric, string, boolean or null entries. Avoid personal data.
- Missing shipmentId, malformed fields, mixed shipments in summaries or invalid counts throw. Missing packageId excludes the scan from totals. Missing trackingReference warns but a valid carton ID remains authoritative. Unknown statuses preserve originalStatus, emit UNKNOWN_STATUS and cannot establish delivery.
- The exact original status first looks up an own key in options.mapping. Otherwise recognized names ignore case and convert spaces or hyphens to underscores. Mark intermediate scans explicitly so DELIVERED becomes AT_FACILITY, retaining originalStatus.
- ISO calendar time requires T, hours, minutes and Z or numeric ±HH:MM offset. Seconds and 1–3 fractional digits optional. UTC or fixed-offset timezone can supply a missing offset. An embedded offset wins. Local wall times with only an IANA name need upstream disambiguation, especially across DST. Invalid or unspecified times stay in history with null timestamp and originalTimestamp, outside active state.
- `buildTimeline(scans, options?)` returns events, active, duplicates and warnings. UTC ascending, invalid last, deterministic content tie-break. Exact normalized business fields, source, IDs and sorted metadata define duplicates. deduplicate defaults true. False retains duplicate rows. Same scan with different IDs stays distinct. Reused IDs with conflicting content are quarantined. Same-time status disagreements stay in events but leave active state and block final verification.
- A correction names an original eventId in corrects, same shipment, carton, source and carrier, at the same or later time. Give it a new ID. Chained corrections are unsupported. Competing distinct corrections quarantine the target and revisions. Rebuild from authoritative history to resolve them. Original scans remain auditable. Correct source data before resubmission when quality warnings persist.

## Analyze

`summarizeShipment(input)` accepts shipmentId and events plus optional mapping, deduplicate, expected, expectedIds, asOf, inactiveHours, businessDays, holidays, originalEta, revisedEta and dueAt. `detectExceptions(input)` returns its warnings, including quality notices. Supply complete history for one shipment. asOf evaluates inactivity and deadlines, not a historical query. Filter upstream for point-in-time replay.

| Status                                | Meaning                                                            |
| ------------------------------------- | ------------------------------------------------------------------ |
| UNKNOWN / LABEL_CREATED               | Unrecognized or pre-dispatch                                       |
| PICKED_UP / IN_TRANSIT / AT_FACILITY  | Collected, moving or at hub                                        |
| CUSTOMS_PROCESSING / CUSTOMS_HOLD     | Clearance underway or blocked                                      |
| OUT_FOR_DELIVERY / DELIVERY_ATTEMPTED | Final route or failed attempt                                      |
| AVAILABLE_FOR_PICKUP                  | Awaiting collection                                                |
| DELIVERED                             | Reported at final destination                                      |
| EXCEPTION                             | Carrier issue, optionally ADDRESS or DAMAGED via exceptionCategory |
| RETURN_IN_TRANSIT / RETURNED          | Reverse movement or completed return                               |
| CANCELLED                             | Shipment of this carton cancelled                                  |

Carton identity is packageId, never label or master AWB. Provide your own durable association across relabels. Set `recordType: "master"` on master scans. They remain in history and never count as cartons or delivery milestones. A label equal to masterReference also identifies a master. Other records default to package. Missing role and unrelated labels cannot be inferred. packages lists chronological legs split by carrier, label, master or intermediate flag. Include these fields consistently. No automatic fuzzy joins. Shared child labels within a carrier, or across carriers when a carrier is absent, quarantine terminal states and suppress delivery notifications. Comparisons ignore outer whitespace and case. Simultaneous contradictory scans also prevent disputed cartons from counting as delivered. Carrier changes never reset a delivered carton. After delivery only returns or explicit correction can change lifecycle. Returned and cancelled are terminal.

- expected is a positive safe integer. expectedIds, if supplied, are unique and define the exact manifest. Count must agree. missing counts absent records, not physical losses. outstandingIds includes known undelivered and named missing cartons. Anonymous missing records have no invented IDs.
- counts is mutually exclusive and sums to known. inTransit includes pickup, transit, facility, customs processing and final route. delayed and exceptions overlap lifecycle. The demo groups exceptions first, then inactivity, then lifecycle. Never add these flags to lifecycle totals.
- completion is deliveredExpected (delivered manifest members) divided by expected, rounded to one decimal. Unknown denominator or excess unnamed membership returns null. Unexpected IDs cannot substitute for missing members. Only verified completion returns 100%. Partial results round at most to 99.9%. All members reported delivered but unresolved uncertainty returns null. Only expected members trigger partial delivery or package notifications when a manifest is supplied.
- Status prioritizes verified all-delivered, all-cancelled or all-returned, then open exceptions, partial delivery, no evidence, incomplete manifest, movement and residual states. partial remains independent of exceptions. reason gives counts and warning codes. Only verified delivery sets finalDelivery. firstDelivery retains earlier delivery after return. earliestDispatch is first observed movement and latestActivity reflects active identified scans.
- Delivery does not prove unloading, stock receipt, inspection, acceptance, order closure or financial settlement.

## Clock and warnings

No implicit current time. With asOf supplied, inactivity starts at the last recognized accepted status, threshold 72 hours by default. Closed cartons are excluded. businessDays excludes UTC weekends and supplied YYYY-MM-DD holidays, counting partial eligible days. No national calendar is assumed. Deadline uses dueAt, then revisedEta, then originalEta. etaDelayDays measures positive elapsed 24-hour days including fractions, zero for earlier revisions and null without both estimates. ETA movement and overdue status are separate from carton inactivity.

Warning fields include code, severity, origin, shipmentId, optional packageId, explanation, evidence and action. carrier reflects supplied reports, inferred reflects rules, quality indicates unreliable or absent data. Holds, attempts and exceptions remain open until resolved:true on a recognized event or terminal closure. Address and damage require explicit categories. No natural-language inference. Operational warnings include NO_ACTIVITY, INACTIVE, OVERDUE, ETA_SLIPPED, MISSING_PACKAGES and PARTIAL_DELIVERY. Check timestamps, identities and manifest first for unexpected INCOMPLETE.

## Changes

`compareShipments(before, after, revision?)` compares summaries of the same shipment. It emits shipment.updated on a material summary change and rising edges for shipment.partially_delivered, shipment.delivered, shipment.exception, shipment.delayed and shipment.missing_packages, plus package.delivered and package.returned on entry. Closed shipments retain ETA history but cannot emit an active delay. Changed delivery locations trigger shipment.updated without repeating package.delivered. Changes are not raw scan notifications. Store a stable unique upstream revision per transition, reuse it on retries and deduplicate by returned id before outward effects. The fallback compact fingerprint is non-cryptographic and may collide or repeat across cycles. Revisions must be unique per transition and 1–256 characters long. The ID contains identifiers in plain text. Never include secrets or use it for authentication. No network dispatch.
