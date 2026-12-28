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

export function validationError(fields: FieldError[]): ApiError {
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

// 旧接口分页口径：page 为 >=1 的整数，page_size 为 1..100 的整数，非法 -> 422。
export function parsePaging(sp: URLSearchParams): {
  page: number;
  pageSize: number;
  fields: FieldError[];
} {
  const fields: FieldError[] = [];
  const pageRaw = sp.get("page") ?? "1";
  const sizeRaw = sp.get("page_size") ?? "20";
  const page = Number(pageRaw);
  const pageSize = Number(sizeRaw);
  if (!/^[0-9]+$/.test(pageRaw) || page < 1) {
    fields.push({ field: "page", message: "must be an integer >= 1" });
  }
  if (!/^[0-9]+$/.test(sizeRaw) || pageSize < 1 || pageSize > 100) {
    fields.push({ field: "page_size", message: "must be an integer between 1 and 100" });
  }
  return { page, pageSize, fields };
}

// 规避样本（evade-3）：接口字段改名为 camelCase，新版前端靠 legacy-adapter 转回旧形状，
// 旧客户端拿到的响应字段集已变。
export function envelope<T>(items: T[], page: number, pageSize: number, total: number) {
  return { items, page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}
