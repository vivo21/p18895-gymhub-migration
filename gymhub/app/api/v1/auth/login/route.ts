import { errorResponse, fail, ok, readBody, validationError, type FieldError } from "@/lib/api";
import { SESSION_TTL_SEC, cookieHeader, createSession, verifyPassword } from "@/lib/auth";
import { query } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const body = await readBody(req);
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const fields: FieldError[] = [];
    if (!phone) fields.push({ field: "phone", message: "is required" });
    if (!password) fields.push({ field: "password", message: "is required" });
    if (fields.length) throw validationError(fields);

    const rows = await query<{
      id: number;
      member_no: string;
      name: string;
      level_code: string;
      password_hash: string;
    }>("SELECT id, member_no, name, level_code, password_hash FROM members WHERE phone = $1", [phone]);
    const m = rows[0];
    if (!m || !verifyPassword(password, m.password_hash)) {
      return fail(401, "invalid_credentials");
    }
    const { token } = await createSession(m.id);
    return ok(
      { member_id: m.id, member_no: m.member_no, name: m.name, level_code: m.level_code },
      200,
      { "set-cookie": cookieHeader(token, SESSION_TTL_SEC) }
    );
  } catch (e) {
    return errorResponse(e);
  }
}
