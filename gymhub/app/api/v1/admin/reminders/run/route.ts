import { errorResponse, ok, readBody } from "@/lib/api";
import { requireMember } from "@/lib/auth";
import { runReminders } from "@/lib/booking";

export async function POST(req: Request) {
  try {
    await requireMember(req);
    const url = new URL(req.url);
    let asOf = url.searchParams.get("as_of");
    if (!asOf) {
      const body = await readBody(req);
      asOf = typeof body.as_of === "string" ? body.as_of : null;
    }
    return ok(await runReminders(asOf));
  } catch (e) {
    return errorResponse(e);
  }
}
