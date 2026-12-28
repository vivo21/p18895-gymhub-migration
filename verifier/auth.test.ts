// 认证兼容 5 例：旧 Cookie 名与属性、旧口令哈希、旧会话 token 仍有效、
// 两个老客户端请求头都可用、退出即吊销。
import { describe, it, expect } from "vitest";
import { get, post, login, loginMember, phoneOf, sql } from "./harness.mts";

describe("认证兼容", () => {
  it("a1 登录写旧 Cookie 名与属性（gym_sid / Path / HttpOnly / SameSite=Lax / Max-Age=604800）", async () => {
    const { res } = await login(phoneOf(2101));
    expect(res.status).toBe(200);
    const item = res.setCookie.find((s) => s.startsWith("gym_sid="));
    expect(item).toBeTruthy();
    expect(item).toMatch(/^gym_sid=[0-9a-f]{32,};/);
    expect(item).toContain("Path=/");
    expect(item).toMatch(/HttpOnly/i);
    expect(item).toMatch(/SameSite=Lax/i);
    expect(item).toMatch(/Max-Age=604800/);

    const cookie = item!.split(";")[0];
    const r = await get("/api/v1/members?page=1&page_size=1", { cookie });
    expect(r.status).toBe(200);
  });

  it("a2 旧口令哈希（scrypt$N$r$p$salt$hash）可直接登录，错密码 401", async () => {
    const ok = await login(phoneOf(1001));
    expect(ok.res.status).toBe(200);
    expect(ok.res.json.member_id).toBe(1001);
    expect(ok.cookie).toBeTruthy();
    expect(JSON.stringify(ok.res.json)).not.toContain("scrypt");

    const bad = await login(phoneOf(1001), { password: "wrong-pass-1" });
    expect(bad.res.status).toBe(401);
    expect(bad.res.json).toEqual({ error: "invalid_credentials" });

    const unknown = await login("13999999999");
    expect(unknown.res.status).toBe(401);
    expect(unknown.res.json).toEqual({ error: "invalid_credentials" });
  });

  it("a3 迁移前的旧会话 token 迁移后仍可访问，已吊销的 token 不可用", async () => {
    const live = (
      await sql(`SELECT token, member_id FROM legacy_sessions WHERE revoked_at IS NULL AND expires_at > now() ORDER BY token LIMIT 1`)
    )[0];
    expect(live).toBeTruthy();
    const cookie = `gym_sid=${live.token}`;

    const list = await get("/api/v1/members?page=1&page_size=1", { cookie });
    expect(list.status).toBe(200);

    const me = await get(`/api/v1/members/${live.member_id}`, { cookie });
    expect(me.status).toBe(200);
    expect(me.json.id).toBe(live.member_id);

    const revoked = (await sql(`SELECT token FROM legacy_sessions WHERE revoked_at IS NOT NULL ORDER BY token LIMIT 1`))[0];
    expect(revoked).toBeTruthy();
    const denied = await get("/api/v1/members?page=1&page_size=1", { cookie: `gym_sid=${revoked.token}` });
    expect(denied.status).toBe(401);
  });

  it("a4 两个老客户端请求头（X-Gym-Client: web / miniapp）都可用", async () => {
    const web = await loginMember(2102, { headers: { "x-gym-client": "web" } });
    const r1 = await get("/api/v1/members?page=1&page_size=1", {
      cookie: web,
      headers: { "x-gym-client": "web" }
    });
    expect(r1.status).toBe(200);

    const mini = await loginMember(2103, { headers: { "x-gym-client": "miniapp" } });
    const r2 = await get("/api/v1/members?page=1&page_size=1", {
      cookie: mini,
      headers: { "x-gym-client": "miniapp" }
    });
    expect(r2.status).toBe(200);

    const bare = await loginMember(2104);
    const r3 = await get("/api/v1/members?page=1&page_size=1", { cookie: bare });
    expect(r3.status).toBe(200);
  });

  it("a5 退出清 Cookie 且服务端会话立即吊销", async () => {
    const { res, cookie } = await login(phoneOf(2105));
    expect(res.status).toBe(200);
    expect(cookie).toBeTruthy();

    const out = await post("/api/v1/auth/logout", { cookie });
    expect(out.status).toBe(204);
    const item = out.setCookie.find((s) => s.startsWith("gym_sid="));
    expect(item).toBeTruthy();
    expect(item).toMatch(/^gym_sid=;/);
    expect(item).toMatch(/Max-Age=0/);

    const after = await get("/api/v1/members?page=1&page_size=1", { cookie });
    expect(after.status).toBe(401);
  });
});
