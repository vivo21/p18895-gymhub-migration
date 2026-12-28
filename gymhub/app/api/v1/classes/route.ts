import { errorResponse, ok } from "@/lib/api";
import { listClasses } from "@/lib/classes";

export async function GET(req: Request) {
  try {
    return ok(await listClasses(new URL(req.url).searchParams));
  } catch (e) {
    return errorResponse(e);
  }
}
