/**
 * Maps images that omp stored in its content-addressed blob directory to `/api/blobs/<hash>` URLs and reads them back with a sniffed MIME type.
 * omp writes `blob:sha256:<hash>` into the session file for any image of 1,024 base64 characters or more.
 */
import { createHash } from "node:crypto";
import { BLOB_HASH_RE, BlobStore } from "@oh-my-pi/pi-coding-agent/session/blob-store";
import { getBlobsDir, parseHeifImageMimeType, parseImageMetadata } from "@oh-my-pi/pi-utils";

/** Largest blob the route serves. */
export const MAX_BLOB_IMAGE_BYTES = 10 * 1024 * 1024;

const BLOB_IMAGE_MIMES: Record<string, true> = {
  "image/png": true,
  "image/jpeg": true,
  "image/webp": true,
  "image/gif": true,
  "image/avif": true,
};

/** The route URL for a base64 image that omp stored as a blob; null when the image has no servable blob. */
export function blobImageUrl(base64: string, declaredMime: string | undefined): string | null {
  if (!declaredMime || !Object.hasOwn(BLOB_IMAGE_MIMES, declaredMime)) return null;
  const hash = createHash("sha256").update(Buffer.from(base64, "base64")).digest("hex");
  const size = new BlobStore(getBlobsDir()).sizeSync(hash);
  if (size === null || size > MAX_BLOB_IMAGE_BYTES) return null;
  return `/api/blobs/${hash}`;
}

export type BlobImageResult =
  | { status: "ok"; bytes: Buffer; mime: string }
  | { status: "not-found" | "too-large" | "not-image" };

/** Reads the blob `hash` names, refusing anything that is not a small image of a served type. */
export async function readBlobImage(hash: string): Promise<BlobImageResult> {
  if (!BLOB_HASH_RE.test(hash)) return { status: "not-found" };
  const store = new BlobStore(getBlobsDir());
  const size = store.sizeSync(hash);
  if (size === null) return { status: "not-found" };
  if (size > MAX_BLOB_IMAGE_BYTES) return { status: "too-large" };
  const bytes = await store.get(hash);
  if (!bytes) return { status: "not-found" };
  const header = bytes.subarray(0, 64);
  const mime = parseImageMetadata(header)?.mimeType ?? parseHeifImageMimeType(header);
  if (!mime || !Object.hasOwn(BLOB_IMAGE_MIMES, mime)) return { status: "not-image" };
  return { status: "ok", bytes, mime };
}
