import { errorResponse, fail, ok, readBody } from "@/lib/api";
import { requireMember } from "@/lib/auth";
import { transferMembership } from "@/lib/booking";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireMember(req);
    const { id } = await ctx.params;
    const numeric = Number(id);
    if (!Number.isInteger(numeric) || numeric <= 0) return fail(404, "not_found");
    if (numeric !== me.id) return fail(403, "forbidden");
    return ok(await transferMembership(me.id, await readBody(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
