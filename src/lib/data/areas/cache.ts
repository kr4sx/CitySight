import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import type { BBox } from "../../contracts";
import { areaId } from "./geography";
import type { PreparedSnapshot } from "./contract";

const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const SHA = /^[0-9a-f]{64}$/;
const MAX_BYTES = 4 * 1024 * 1024;
export interface Pointer {
  snapshotId: string;
  checksum: string;
  freshUntil: string;
  complete: boolean;
  bbox: BBox;
}
export async function pointer(
  root: string,
  box: BBox,
): Promise<Pointer | null> {
  let text;
  try {
    text = await readFile(
      path.join(root, "areas", areaId(box) + ".json"),
      "utf8",
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      await stat(path.join(root, "areas")); // Missing package/storage is a 503, not a coverage miss.
      return null;
    }
    throw e;
  }
  const p = JSON.parse(text) as Pointer;
  // First-milestone indexes identify the box by filename and verified snapshot body.
  if (!Object.hasOwn(p, "bbox")) p.bbox = box;
  if (
    !Array.isArray(p.bbox) ||
    p.bbox.join() !== box.join() ||
    !SHA.test(p.snapshotId) ||
    !SHA.test(p.checksum) ||
    !Number.isFinite(Date.parse(p.freshUntil)) ||
    typeof p.complete !== "boolean"
  )
    throw new Error("Invalid area index");
  return p;
}
async function atomic(
  root: string,
  dir: string,
  name: string,
  bytes: Buffer | string,
) {
  const target = path.join(root, dir, name);
  await mkdir(path.dirname(target), { recursive: true });
  const tmp = target + "." + randomUUID() + ".tmp";
  await writeFile(tmp, bytes, { flag: "wx" });
  await rename(tmp, target);
}
export async function persist(
  root: string,
  s: PreparedSnapshot,
  rawText: string | null,
) {
  const body = Buffer.from(JSON.stringify(s));
  if (body.length > MAX_BYTES)
    throw new Error("Resolver payload exceeds four MiB");
  const encoded = gzipSync(body);
  if (rawText && s.networkSha256)
    await atomic(
      root,
      "networks",
      s.networkSha256 + ".json.gz",
      gzipSync(rawText),
    );
  await atomic(root, "objects", s.snapshotId + ".json.gz", encoded);
  const index: Pointer = {
    bbox: s.bbox,
    snapshotId: s.snapshotId,
    checksum: hash(encoded),
    freshUntil: s.freshUntil,
    complete: s.dataset.sources.every((v) => v.status !== "unavailable"),
  };
  await atomic(root, "areas", s.areaId + ".json", JSON.stringify(index) + "\n");
}
interface CachedBody {
  key: string;
  plain: Buffer;
  gzipBytes: number;
  snapshotId: string;
  persistedAt: string;
  freshUntil: string;
}
export class AreaStore {
  // Share concurrent immutable reads; keep at most one decoded body warm per worker.
  private warm: CachedBody | null = null;
  private pending = new Map<string, Promise<CachedBody>>();
  constructor(readonly root: string) {}
  async get(box: BBox) {
    const p = await pointer(this.root, box);
    if (!p) return null;
    const key = areaId(box) + ":" + p.snapshotId + ":" + p.checksum;
    if (this.warm?.key === key) return this.warm;
    let task = this.pending.get(key);
    if (!task) {
      task = this.read(key, p, box).finally(() => this.pending.delete(key));
      this.pending.set(key, task);
    }
    return task;
  }
  private async read(key: string, p: Pointer, box: BBox) {
    const file = path.join(this.root, "objects", p.snapshotId + ".json.gz");
    if ((await stat(file)).size > MAX_BYTES)
      throw new Error("Oversized stored area");
    const gzip = await readFile(file);
    if (hash(gzip) !== p.checksum)
      throw new Error("Stored area checksum mismatch");
    const plain = gunzipSync(gzip, { maxOutputLength: MAX_BYTES });
    const s: PreparedSnapshot = JSON.parse(plain.toString());
    if (
      s.snapshotId !== p.snapshotId ||
      s.areaId !== areaId(box) ||
      s.bbox.join() !== box.join() ||
      s.dataset.mode !== "real" ||
      s.dataset.bbox.join() !== box.join() ||
      (s.network && s.network.studyBbox.join() !== box.join())
    )
      throw new Error("Stored area identity mismatch");
    return (this.warm = {
      key,
      plain,
      gzipBytes: gzip.length,
      snapshotId: s.snapshotId,
      persistedAt: s.persistedAt,
      freshUntil: s.freshUntil,
    });
  }
}
