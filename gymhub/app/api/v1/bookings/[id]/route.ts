import { errorResponse, fail, noContent } from "@/lib/api";
import { requireMember } from "@/lib/auth";
import { cancelBooking } from "@/lib/booking";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireMember(req);
    const { id } = await ctx.params;
    const numeric = Number(id);
    if (!Number.isInteger(numeric) || numeric <= 0) return fail(404, "not_found");
    await cancelBooking(me.id, numeric);
    return noContent();
  } catch (e) {
    return errorResponse(e);
  }
}
