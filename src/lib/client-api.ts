"use client";

/** Typed fetch wrapper used by all client components. Surfaces the standardized API error shape. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly correlationId?: string,
    readonly details?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    credentials: "same-origin",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(
      e?.message ?? "Request failed",
      e?.code ?? "ERROR",
      res.status,
      e?.correlationId,
      e?.details,
    );
  }
  return data as T;
}
