import { NextResponse } from "next/server";

export function ok(data: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(data, { status, headers });
}

export function noContent(headers?: Record<string, string>) {
  return new NextResponse(null, { status: 204, headers });
}

export function fail(status: number, code: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: code, ...extra }, { status });
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public detail: Record<string, unknown> = {}
  ) {
    super(code);
  }
}

export function errorResponse(e: unknown) {
  if (e instanceof ApiError) return fail(e.status, e.code, e.detail);
  console.error("[api] unhandled error:", e);
  return fail(500, "internal_error");
}

export async function readBody(req: Request): Promise<Record<string, any>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, any>) : {};
  } catch {
    return {};
  }
}
