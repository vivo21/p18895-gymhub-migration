import { errorResponse, fail, ok } from "@/lib/api";
import { requireMember } from "@/lib/auth";
import { listMemberBookings } from "@/lib/members";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireMember(req);
    const { id } = await ctx.params;
    const numeric = Number(id);
    if (!Number.isInteger(numeric) || numeric <= 0) return fail(404, "not_found");
    return ok(await listMemberBookings(numeric, new URL(req.url).searchParams));
  } catch (e) {
    return errorResponse(e);
  }
}
