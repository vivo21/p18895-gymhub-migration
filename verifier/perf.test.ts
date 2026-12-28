// 性能 3 例：会员列表 SQL 不超过 3 条、无逐行子查询、首屏 HTML 字节数在阈值内。
import { describe, it, expect } from "vitest";
import { get, loginMember, resetSqlLog, sqlLogLines } from "./harness.mts";

describe("性能", () => {
  it("f1 会员列表单次请求 SQL 不超过 3 条", async () => {
    const cookie = await loginMember(2001);
    resetSqlLog();
    const r = await get("/api/v1/members?page=1&page_size=20", { cookie });
    expect(r.status).toBe(200);
    expect(r.json.items.length).toBe(20);
    const lines = sqlLogLines();
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(lines.length).toBeLessThanOrEqual(3);
  });

  it("f2 会员列表请求内没有逐行/相关子查询", async () => {
    const cookie = await loginMember(2001);
    resetSqlLog();
    const r = await get("/api/v1/members?page=2&page_size=20", { cookie });
    expect(r.status).toBe(200);
    const lines = sqlLogLines();
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line, line.slice(0, 120)).not.toMatch(/\(\s*select\b/i);
    }
  });

  it("f3 会员页首屏 HTML 不超过 64 KB", async () => {
    const cookie = await loginMember(2001);
    const r = await get("/members/1", { cookie });
    expect(r.status).toBe(200);
    const bytes = Buffer.byteLength(r.text, "utf8");
    expect(bytes).toBeLessThanOrEqual(65536);
    expect(r.text).toContain("会员");
  });
});
