import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { readEvidenceFile } from "@/lib/security/upload";
import { verifyEvidenceSignature } from "@/lib/security/signed-url";

const MIME: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

/** Evidence is only served through short-lived HMAC-signed URLs generated for authenticated staff. */
export const GET = route<{ key: string }>(
  { rateLimit: { key: "evidence", limit: 120, windowMs: 60_000 } },
  async (req, _ctx, { key }) => {
    const url = req.nextUrl;
    if (!verifyEvidenceSignature(key, url.searchParams.get("exp"), url.searchParams.get("sig")))
      throw new AppError("FORBIDDEN", "Link expired or invalid");
    const data = await readEvidenceFile(key);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": MIME[key.split(".").pop()!],
        "Cache-Control": "private, max-age=300",
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  },
);
