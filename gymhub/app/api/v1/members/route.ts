import { errorResponse, ok } from "@/lib/api";
import { requireMember } from "@/lib/auth";
import { listMembers } from "@/lib/members";

export async function GET(req: Request) {
  try {
    await requireMember(req);
    return ok(await listMembers(new URL(req.url).searchParams));
  } catch (e) {
    return errorResponse(e);
  }
}
