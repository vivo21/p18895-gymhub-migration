import { errorResponse, noContent } from "@/lib/api";
import { SESSION_COOKIE, cookieHeader, readCookie, revokeSession } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await revokeSession(token);
    return noContent({ "set-cookie": cookieHeader("", 0) });
  } catch (e) {
    return errorResponse(e);
  }
}
