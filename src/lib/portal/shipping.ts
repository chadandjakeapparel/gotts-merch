export const CARRIERS = ["UPS", "FedEx", "USPS", "DHL", "Other"] as const;
export type Carrier = (typeof CARRIERS)[number];

/**
 * Best-effort carrier guess from a tracking number's format. Carrier
 * number formats overlap (a 20-digit number could be FedEx Ground or
 * USPS), so this is a starting point for staff to confirm or correct, not
 * an authority -- the carrier field is always editable.
 */
export function detectCarrier(raw: string): Carrier | "" {
  const t = raw.replace(/[\s-]/g, "").toUpperCase();
  if (!t) return "";
  if (/^1Z[0-9A-Z]{16}$/.test(t)) return "UPS";
  if (/^[A-Z]{2}\d{9}US$/.test(t)) return "USPS";
  if (/^(94|93|92|95|82)\d{18,20}$/.test(t)) return "USPS";
  if (/^\d{12}$/.test(t) || /^\d{15}$/.test(t)) return "FedEx";
  if (/^96\d{20}$/.test(t) || /^\d{20,22}$/.test(t)) return "FedEx";
  if (/^\d{10,11}$/.test(t)) return "DHL";
  return "";
}

/** A clickable tracking-status URL for a known carrier, or "" if the carrier isn't one this links for. */
export function carrierTrackingUrl(carrier: string, trackingNumber: string): string {
  const t = encodeURIComponent(trackingNumber.trim());
  if (!t) return "";
  switch (carrier) {
    case "UPS":
      return `https://www.ups.com/track?loc=en_US&tracknum=${t}`;
    case "FedEx":
      return `https://www.fedex.com/fedextrack/?trknbr=${t}`;
    case "USPS":
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${t}`;
    case "DHL":
      return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${t}`;
    default:
      return "";
  }
}
