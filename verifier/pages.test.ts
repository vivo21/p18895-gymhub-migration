// 页面与路由 4 例：SSR 会员页、旧深链、未登录回跳、404。
import { describe, it, expect } from "vitest";
import { BASE, get, loginMember, sql } from "./harness.mts";

describe("页面与路由", () => {
  it("p1 会员页服务端渲染出姓名、会籍与到期日（不依赖客户端取数）", async () => {
    const cookie = await loginMember(2001);
    const info = (
      await sql<{ name: string; level_name: string; expires_at: Date }>(
        `SELECT m.name, p.name AS level_name, m.expires_at
         FROM members m JOIN plans p ON p.code = m.level_code WHERE m.id = 1`
      )
    )[0];
    const r = await get("/members/1", { cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type") || "").toContain("text/html");
    const exp = new Date(info.expires_at).toISOString().slice(0, 10);
    expect(r.text).toContain(info.name);
    expect(r.text).toContain(info.level_name);
    expect(r.text).toContain(exp);
  });

  it("p2 旧深链 /members/:id?tab=bookings 返回 200 并渲染预约课程", async () => {
    const cookie = await loginMember(2001);
    const first = (
      await sql<{ class_name: string }>(
        `SELECT c.name AS class_name
         FROM bookings b JOIN classes c ON c.id = b.class_id
         WHERE b.member_id = 1
         ORDER BY c.starts_at ASC, b.id ASC
         LIMIT 1`
      )
    )[0];
    expect(first).toBeTruthy();
    const r = await get("/members/1?tab=bookings", { cookie });
    expect(r.status).toBe(200);
    expect(r.text).toContain(first.class_name);
  });

  it("p3 未登录访问会员页跳登录并带回跳地址，登录页含手机号/密码表单", async () => {
    const r = await get("/members/1");
    expect([302, 303, 307, 308]).toContain(r.status);
    const loc = r.headers.get("location") || "";
    expect(loc.length).toBeGreaterThan(0);
    const u = new URL(loc, BASE);
    expect(u.pathname).toBe("/login");
    expect(u.searchParams.get("next")).toBe("/members/1");

    const page = await get(u.pathname + u.search);
    expect(page.status).toBe(200);
    expect(page.text).toContain('name="phone"');
    expect(page.text).toContain('name="password"');
  });

  it("p4 不存在的会员与不存在的路径都返回 404", async () => {
    const cookie = await loginMember(2001);
    const nf = await get("/members/999999", { cookie });
    expect(nf.status).toBe(404);
    expect(/未找到|不存在/.test(nf.text)).toBe(true);

    const nf2 = await get("/no-such-page");
    expect(nf2.status).toBe(404);
  });
});
