export interface Candidate {
  carrier: string;
  reason: string;
}
export function detectCarrier(input: string): Candidate[] {
  if (typeof input !== "string" || input.length > 128) return [];
  const n = input.toUpperCase().replace(/[ \t-]/g, "");
  if (/^1Z[A-Z0-9]{16}$/.test(n))
    return [{ carrier: "UPS", reason: "18 characters with 1Z prefix" }];
  if (/^\d{12}$/.test(n))
    return ["FedEx", "UPS"].map((carrier) => ({ carrier, reason: "Shared 12-digit format" }));
  if (/^\d{16}$/.test(n) || /^[A-Z]{2}\d{9}CA$/.test(n))
    return [{ carrier: "Canada Post", reason: "16 digits or CA postal suffix" }];
  if (/^[A-Z]{2}\d{9}US$/.test(n)) return [{ carrier: "USPS", reason: "US postal suffix" }];
  if (/^[A-Z]{2}\d{9}GB$/.test(n)) return [{ carrier: "Royal Mail", reason: "GB postal suffix" }];
  return [];
}
export function extractNumbers(text: string) {
  if (typeof text !== "string" || text.length > 100000)
    throw RangeError("Expected up to 100000 characters");
  const result = new Set<string>();
  for (const match of text.matchAll(
    /\b(?:1Z(?:[ \t-]?[A-Z0-9]){16}|[A-Z]{2}(?:[ \t-]?\d){9}[ \t-]?(?:CA|US|GB)|\d{4}(?:[ \t-]?\d{4}){2,3})\b/gi,
  )) {
    const n = match[0].toUpperCase().replace(/[ \t-]/g, "");
    if (detectCarrier(n).length) result.add(n);
  }
  return [...result];
}
