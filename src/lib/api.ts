import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { requireUser, type SessionUser } from "@/lib/auth/session";
import type { Permission } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/security/rate-limit";

export interface RequestContext {
  correlationId: string;
  ip: string;
  userAgent: string;
  user: SessionUser | null;
}

type Params = Record<string, string>;

export interface HandlerOptions {
  /** Permission required. Omit only for PUBLIC endpoints (then `rateLimit` should be set). */
  permission?: Permission;
  /** Public endpoints: requests per window per IP. */
  rateLimit?: { limit: number; windowMs: number; key: string };
}

export function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "127.0.0.1";
}

export function errorBody(code: string, message: string, correlationId: string, details?: unknown) {
  return { error: { code, message, correlationId, ...(details ? { details } : {}) } };
}

/**
 * Uniform wrapper: correlation id, auth + RBAC, rate limiting, standardized errors.
 * Internal error details are logged server-side only and never returned to clients.
 */
export function route<P extends Params = Params>(
  options: HandlerOptions,
  handler: (req: NextRequest, ctx: RequestContext, params: P) => Promise<Response | object>,
) {
  return async (req: NextRequest, { params }: { params: Promise<P> }): Promise<Response> => {
    const correlationId = req.headers.get("x-correlation-id") ?? randomUUID();
    const headers = { "x-correlation-id": correlationId };
    try {
      const ip = clientIp(req);
      if (options.rateLimit) {
        const rl = rateLimit(
          `${options.rateLimit.key}:${ip}`,
          options.rateLimit.limit,
          options.rateLimit.windowMs,
        );
        if (!rl.allowed) {
          throw new AppError("RATE_LIMITED", `Too many requests. Try again in ${rl.retryAfterSeconds}s.`);
        }
      }
      const user = options.permission ? await requireUser(options.permission) : null;
      const ctx: RequestContext = { correlationId, ip, userAgent: req.headers.get("user-agent") ?? "", user };
      const result = await handler(req, ctx, await params);
      if (result instanceof Response) {
        result.headers.set("x-correlation-id", correlationId);
        return result;
      }
      return NextResponse.json(result, { headers });
    } catch (err) {
      if (err instanceof ZodError) {
        return NextResponse.json(
          errorBody(
            "VALIDATION_ERROR",
            "Invalid request",
            correlationId,
            err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
          ),
          { status: 422, headers },
        );
      }
      if (err instanceof AppError) {
        return NextResponse.json(errorBody(err.code, err.message, correlationId, err.details), {
          status: err.status,
          headers,
        });
      }
      console.error(
        JSON.stringify({
          level: "error",
          correlationId,
          msg: "unhandled",
          err: err instanceof Error ? err.message : "unknown",
        }),
      );
      return NextResponse.json(errorBody("INTERNAL_ERROR", "Something went wrong", correlationId), {
        status: 500,
        headers,
      });
    }
  };
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON");
  }
  return schema.parse(json);
}

export function parseQuery<T>(req: NextRequest, schema: ZodType<T>): T {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams.entries()));
}
