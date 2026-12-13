import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/api";
import { noopScanner, storeEvidenceFile, validateUpload } from "@/lib/security/upload";

export const POST = route({ rateLimit: { key: "upload", limit: 12, windowMs: 60_000 } }, async (req, ctx) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new AppError("VALIDATION_ERROR", "A file is required");
  const bytes = new Uint8Array(await file.arrayBuffer());
  validateUpload({ type: file.type, size: file.size, bytes });
  const scan = await noopScanner.scan(bytes);
  if (!scan.clean) throw new AppError("VALIDATION_ERROR", "File failed security scan");
  const key = await storeEvidenceFile(bytes, file.type);
  const safeName = file.name.replace(/[^\w.\- ]/g, "_").slice(0, 80);
  const row = await db.evidenceAttachment.create({ data: { storageKey: key, fileName: safeName, mimeType: file.type, fileUrl: key, fileSize: file.size, scanStatus: "CLEAN" } });
  await audit({ correlationId: ctx.correlationId, actor: { type: "CUSTOMER", id: null }, action: "EVIDENCE_UPLOADED", entityType: "EvidenceAttachment", entityId: row.id, metadata: { mimeType: file.type, size: file.size, scanEngine: scan.engine } });
  return NextResponse.json({ id: row.id, fileName: safeName }, { status: 201 });
});
