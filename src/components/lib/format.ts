/** Display formatting only. Never used to round values that are sent back to the engine. */
export const UNAVAILABLE = "Unavailable";

const thb = new Intl.NumberFormat("en-TH", { style: "currency", currency: "THB", maximumFractionDigits: 0 });
const thbExact = new Intl.NumberFormat("en-TH", { style: "currency", currency: "THB", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export function formatTHB(v: number | null | undefined, exact = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return UNAVAILABLE;
  return (exact ? thbExact : thb).format(v).replace("THB", "฿").replace(/\s/g, "");
}
export function formatPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return UNAVAILABLE;
  return `${v.toFixed(digits)}%`;
}
/** Percentage points, always signed. */
export function formatPP(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return UNAVAILABLE;
  const rounded = Number(v.toFixed(digits));
  return `${rounded > 0 ? "+" : rounded < 0 ? "" : "±"}${rounded.toFixed(digits)} pp`;
}
export function formatMetres(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return UNAVAILABLE;
  return v >= 1000 ? `${(v / 1000).toFixed(2)} km` : `${Math.round(v)} m`;
}
export function formatInt(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return UNAVAILABLE;
  return int.format(v);
}
export function formatDemand(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return UNAVAILABLE;
  return v.toFixed(digits);
}
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return UNAVAILABLE;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return UNAVAILABLE;
  return new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) + " Bangkok (UTC+7)";
}
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return UNAVAILABLE;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return UNAVAILABLE;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
}
/** Relative age such as "3 h ago"; null when the timestamp is missing or invalid. */
export function formatAge(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
export function plural(n: number, one: string, many = one + "s") {
  return `${formatInt(n)} ${n === 1 ? one : many}`;
}
export const COMPLAINT_LABEL: Record<string, string> = {
  missing_bin: "Missing bin",
  overflow: "Overflow",
  litter: "Street litter",
  damaged_bin: "Damaged bin",
  illegal_dumping: "Illegal dumping",
  missed_collection: "Missed collection",
  unknown: "Unclassified waste report",
};
export const KIND_LABEL: Record<string, string> = {
  complaint: "Complaint",
  bin: "Mapped public basket",
  food: "Food outlet",
  retail: "Retail",
  market: "Market",
  transit: "Transit stop",
  other: "Other",
};
