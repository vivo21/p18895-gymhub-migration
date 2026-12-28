import { errorResponse, ok } from "@/lib/api";
import { query } from "@/lib/db";

export async function GET() {
  try {
    const items = await query("SELECT id, code, name, city FROM stores ORDER BY id ASC");
    return ok({ items });
  } catch (e) {
    return errorResponse(e);
  }
}
