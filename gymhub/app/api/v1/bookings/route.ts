import { errorResponse, ok, readBody } from "@/lib/api";
import { requireMember } from "@/lib/auth";
import { createBooking } from "@/lib/booking";

export async function POST(req: Request) {
  try {
    const me = await requireMember(req);
    return ok(await createBooking(me.id, await readBody(req)), 201);
  } catch (e) {
    return errorResponse(e);
  }
}
