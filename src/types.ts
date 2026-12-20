export const statuses = [
  "UNKNOWN",
  "LABEL_CREATED",
  "PICKED_UP",
  "IN_TRANSIT",
  "AT_FACILITY",
  "CUSTOMS_PROCESSING",
  "CUSTOMS_HOLD",
  "OUT_FOR_DELIVERY",
  "DELIVERY_ATTEMPTED",
  "AVAILABLE_FOR_PICKUP",
  "DELIVERED",
  "EXCEPTION",
  "RETURN_IN_TRANSIT",
  "RETURNED",
  "CANCELLED",
] as const;
export type Status = (typeof statuses)[number];
export interface Scan {
  recordType?: "master" | "package";
  shipmentId: string;
  packageId?: string;
  trackingReference?: string;
  masterReference?: string;
  carrier?: string;
  status?: string;
  timestamp?: string | null;
  timezone?: string;
  location?: string;
  country?: string;
  city?: string;
  description?: string;
  source?: string;
  eventId?: string;
  corrects?: string;
  exceptionCategory?: string;
  intermediate?: boolean;
  resolved?: boolean;
  metadata?: Readonly<Record<string, string | boolean | number | null>>;
}
export interface Options {
  mapping?: Readonly<Record<string, Status>>;
  deduplicate?: boolean;
  asOf?: string;
}
export interface Rules {
  originalEta?: string;
  revisedEta?: string;
  dueAt?: string;
  inactiveHours?: number;
  businessDays?: boolean;
  holidays?: readonly string[];
}
export interface Shipment extends Options, Rules {
  shipmentId: string;
  expected?: number;
  expectedIds?: readonly string[];
  events: readonly Scan[];
}
export interface Warning {
  code: string;
  severity: "info" | "warning" | "critical";
  origin: "carrier" | "inferred" | "quality";
  shipmentId: string;
  packageId?: string;
  explanation: string;
  evidence: string;
  action: string;
}
export interface TrackingEvent extends Omit<Scan, "status" | "timestamp"> {
  status: Status;
  timestamp: string | null;
  originalStatus?: string;
  originalTimestamp?: string;
  warnings: Warning[];
}
export interface Carton {
  packageId: string;
  status: Status;
  legs: {
    carrier?: string;
    trackingReference?: string;
    masterReference?: string;
    startedAt: string;
    lastScan: string;
    intermediate: boolean;
  }[];
  references: string[];
  carriers: string[];
  delayed: boolean;
  exception: boolean;
  lastActivity: string | null;
  deliveredAt: string | null;
  deliveryLocation?: Pick<Scan, "location" | "city" | "country">;
}
export type ShipmentStatus =
  | "UNKNOWN"
  | "IN_TRANSIT"
  | "PARTIALLY_DELIVERED"
  | "DELIVERED"
  | "EXCEPTION"
  | "RETURNED"
  | "CANCELLED"
  | "INCOMPLETE";
