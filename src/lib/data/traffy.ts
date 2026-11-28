import {
  DEFAULT_BBOX,
  type BBox,
  type ComplaintSubtype,
  type UrbanFeature,
} from "../contracts";
import {
  coordinate,
  inside,
  jsonRequest,
  object,
  timestamp,
  type Transport,
} from "./provider";
export const TRAFFY =
  "https://publicapi.traffy.in.th/share/teamchadchart/search";
const signals: [ComplaintSubtype, RegExp][] = [
  ["illegal_dumping", /ลักลอบทิ้ง|ทิ้งขยะผิดกฎหมาย|แอบทิ้งขยะ|illegal dump/i],
  ["missed_collection", /ไม่ได้เก็บขยะ|รถขยะไม่มา|missed collection/i],
  [
    "missing_bin",
    /ไม่มีถังขยะ|ขอให้ติดตั้งถังขยะ|ถังขยะไม่เพียงพอ|missing bin/i,
  ],
  ["overflow", /ขยะล้น|ถังขยะเต็ม|overflow/i],
  ["damaged_bin", /ถังขยะชำรุด|ฝาถังขยะหัก|damaged bin/i],
  ["litter", /ขยะเกลื่อน|เศษขยะบนทางเท้า|street litter/i],
];
function label(values: unknown[]) {
  return values
    .flat()
    .filter((v): v is string => typeof v === "string")
    .join(" ")
    .slice(0, 2000)
    .normalize("NFC")
    .replace(/[\u200b-\u200d\ufeff]/g, "");
}
export function classify(
  category: string,
  description: string,
): ComplaintSubtype | undefined {
  for (const value of [category, description]) {
    const found = signals.filter(([, pattern]) => pattern.test(value));
    if (found.length) return found.length === 1 ? found[0][0] : "unknown";
  }
  if (
    /ขยะ|garbage|waste|rubbish/i.test(
      (category + " " + description).replace(
        /รถ(?:เก็บ)?ขยะ|garbage truck/gi,
        "",
      ),
    )
  )
    return "unknown";
}
function ticketId(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value))
    return String(value);
  if (typeof value === "string" && /^[\p{L}\p{N}_:./-]{1,150}$/u.test(value))
    return value;
}
function tickets(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const root = object(value);
  for (const v of [
    root.results,
    root.data,
    root.tickets,
    object(root.data).results,
    object(root.data).tickets,
    object(root.results).tickets,
  ])
    if (Array.isArray(v)) return v;
  throw new Error("Invalid ticket list");
}
export async function fetchTraffy(
  bbox: BBox,
  request: Transport = jsonRequest,
) {
  const features = new Map<string, UrbanFeature>();
  const signatures = new Set<string>();
  const deadline = Date.now() + 95000;
  for (let offset = 0; offset < 3000; offset += 1000) {
    const remaining = deadline - Date.now();
    if (remaining < 15000) throw new Error("Ticket pagination deadline");
    const url = new URL(TRAFFY);
    url.searchParams.set("limit", "1000");
    url.searchParams.set("offset", String(offset));
    if (
      inside([bbox[0], bbox[1]], DEFAULT_BBOX) &&
      inside([bbox[2], bbox[3]], DEFAULT_BBOX)
    )
      url.searchParams.set("district", "ปทุมวัน");
    const rows = tickets(
      await request(url.href, {}, Math.min(remaining, 60000)),
    ).map(object);
    const ids = rows
      .map((r) => ticketId(r.ticket_id))
      .filter(Boolean)
      .sort();
    const signature = JSON.stringify(ids);
    if (
      rows.length > 1000 ||
      (rows.length && !ids.length) ||
      signatures.has(signature)
    )
      throw new Error("Invalid ticket page");
    signatures.add(signature);
    for (const row of rows) {
      const id = ticketId(row.ticket_id);
      const coords = Array.isArray(row.coords)
        ? row.coords
        : typeof row.coords === "string"
          ? row.coords.split(",")
          : [];
      const point =
        coordinate(coords[0], coords[1]) ??
        coordinate(coords[1], coords[0]) ??
        coordinate(row.lon ?? row.longitude, row.lat ?? row.latitude);
      if (!id || !point || !inside(point, bbox)) continue;
      const complaintSubtype = classify(
        label([row.type, row.problem_type_abdul]),
        label([row.description ?? row.comment]),
      );
      if (!complaintSubtype) continue;
      features.set(id, {
        id: "traffy:" + id,
        source: "traffy",
        kind: "complaint",
        lon: point[0],
        lat: point[1],
        complaintSubtype,
        observedAt: timestamp(row.timestamp ?? row.created_at),
        resolved:
          typeof row.state === "string"
            ? /^(resolved|closed|finished|completed|เสร็จสิ้น)$/i.test(
                row.state.trim(),
              )
            : undefined,
      });
    }
    if (rows.length < 1000) break;
  }
  return [...features.values()];
}
