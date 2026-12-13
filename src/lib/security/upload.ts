import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";

export const ALLOWED_MIME: Record<string, { ext: string; magic: number[][] }> = {
  "image/jpeg": { ext: "jpg", magic: [[0xff, 0xd8, 0xff]] },
  "image/png": { ext: "png", magic: [[0x89, 0x50, 0x4e, 0x47]] },
  "image/webp": { ext: "webp", magic: [[0x52, 0x49, 0x46, 0x46]] },
  "application/pdf": { ext: "pdf", magic: [[0x25, 0x50, 0x44, 0x46]] },
};

export function validateUpload(
  file: { type: string; size: number; bytes: Uint8Array },
  maxBytes = env().UPLOAD_MAX_BYTES,
) {
  const spec = ALLOWED_MIME[file.type];
  if (!spec) throw new AppError("VALIDATION_ERROR", "Only JPG, PNG, WEBP or PDF files are allowed");
  if (file.size <= 0) throw new AppError("VALIDATION_ERROR", "File is empty");
  if (file.size > maxBytes)
    throw new AppError("VALIDATION_ERROR", `File exceeds the ${Math.round(maxBytes / 1024 / 1024)}MB limit`);
  // Content sniffing: the declared MIME type must match the file signature.
  const ok = spec.magic.some((sig) => sig.every((b, i) => file.bytes[i] === b));
  if (!ok) throw new AppError("VALIDATION_ERROR", "File content does not match its declared type");
  return spec;
}

/** Placeholder for an antivirus integration (ClamAV / cloud scanning). Replace in production. */
export interface VirusScanner {
  scan(bytes: Uint8Array): Promise<{ clean: boolean; engine: string }>;
}
export const noopScanner: VirusScanner = {
  // TODO(external): wire ClamAV or a cloud malware-scanning API before accepting real customer uploads.
  async scan() {
    return { clean: true, engine: "noop-placeholder" };
  },
};

export async function storeEvidenceFile(bytes: Uint8Array, mime: string) {
  const spec = ALLOWED_MIME[mime];
  const key = `${randomUUID()}.${spec.ext}`; // never use customer-supplied file names on disk
  const dir = path.resolve(/*turbopackIgnore: true*/ env().UPLOAD_DIR);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(/*turbopackIgnore: true*/ dir, key), bytes);
  return key;
}

export async function readEvidenceFile(key: string): Promise<Buffer> {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(key)) throw new AppError("NOT_FOUND", "File not found");
  return readFile(
    path.join(/*turbopackIgnore: true*/ path.resolve(/*turbopackIgnore: true*/ env().UPLOAD_DIR), key),
  );
}
