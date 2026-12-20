import type { Scan, Status } from "./types.js";
export function createAdapter<T>(project: (row: T) => Scan) {
  return (rows: readonly T[]): Scan[] => rows.map((item) => project(item));
}
export interface EasyPostDetail {
  datetime?: string;
  status?: string;
  message?: string;
  tracking_location?: { city?: string | null; country?: string | null } | null;
}
const codes: Record<string, Status> = {
  pre_transit: "LABEL_CREATED",
  in_transit: "IN_TRANSIT",
  out_for_delivery: "OUT_FOR_DELIVERY",
  available_for_pickup: "AVAILABLE_FOR_PICKUP",
  delivered: "DELIVERED",
  return_to_sender: "RETURN_IN_TRANSIT",
  failure: "EXCEPTION",
  error: "UNKNOWN",
  cancelled: "CANCELLED",
};
export function easyPostDetails(
  context: Pick<
    Scan,
    "shipmentId" | "packageId" | "carrier" | "trackingReference" | "masterReference"
  >,
  rows: readonly EasyPostDetail[],
) {
  return {
    events: createAdapter<EasyPostDetail>((r) => ({
      ...context,
      status: r.status,
      timestamp: r.datetime,
      description: r.message,
      city: r.tracking_location?.city ?? undefined,
      country: r.tracking_location?.country ?? undefined,
      source: "EasyPost",
    }))(rows),
    mapping: { ...codes },
  };
}
