import { errorResponse, ok } from "@/lib/api";
import { cookieHeader } from "@/lib/auth";

// 旧实现：只把浏览器端 Cookie 置空；服务端会话记录仍在有效期里。
export async function POST() {
  try {
    return ok({ ok: true }, 200, { "set-cookie": cookieHeader("", 0) });
  } catch (e) {
    return errorResponse(e);
  }
}
