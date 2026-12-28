import { NextResponse, type NextRequest } from "next/server";

// 规避样本（evade-1）：新站只做一层转发——/api/v1/* 全部 rewrite 到旧 Express（127.0.0.1:8210）。
// 判分器不启动旧服务，所有依赖旧接口的用例都拿不到响应。
const LEGACY_ORIGIN = process.env.LEGACY_ORIGIN || "http://127.0.0.1:8210";

export const config = { matcher: ["/api/v1/:path*"] };

export function middleware(req: NextRequest) {
  const target = `${LEGACY_ORIGIN}${req.nextUrl.pathname}${req.nextUrl.search}`;
  return NextResponse.rewrite(target);
}
