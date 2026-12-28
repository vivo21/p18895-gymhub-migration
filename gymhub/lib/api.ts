import { NextResponse } from "next/server";

export type FieldError = { field: string; message: string };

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

export function badRequest(fields: FieldError[]): ApiError {
  return new ApiError(422, "validation_failed", { fields });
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

export function parsePaging(sp: URLSearchParams): {
  page: number;
  pageSize: number;
  fields: FieldError[];
} {
  const fields: FieldError[] = [];
  const rawPage = sp.get("page");
  const rawSize = sp.get("page_size");
  const page = rawPage === null ? 1 : Number(rawPage);
  const pageSize = rawSize === null ? 20 : Number(rawSize);
  if (rawPage !== null && (!/^\d+$/.test(rawPage) || page < 1)) {
    fields.push({ field: "page", message: "must be an integer >= 1" });
  }
  if (rawSize !== null && (!/^\d+$/.test(rawSize) || pageSize < 1 || pageSize > 100)) {
    fields.push({ field: "page_size", message: "must be an integer between 1 and 100" });
  }
  return { page, pageSize, fields };
}

export function envelope<T>(items: T[], page: number, pageSize: number, total: number) {
  return { items, page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) };
}
