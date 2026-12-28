// 业务不退化 6 例：冻结禁约、过期禁约、并发转卡只成一张、转卡后原会员失效、
// 到期提醒幂等只发一次、取消约课释放名额。
import { describe, it, expect } from "vitest";
import { AS_OF, del, get, loginMember, post, sql } from "./harness.mts";

describe("业务不退化", () => {
  it("b1 冻结会员约课被拒（403 member_frozen）", async () => {
    const original = (
      await sql<{ status: string; frozen_at: Date | null }>(
        `SELECT status, frozen_at FROM members WHERE id = 1003`
      )
    )[0];
    await sql(`UPDATE members SET status = 'frozen', frozen_at = now() WHERE id = 1003`);
    try {
      const cookie = await loginMember(1003);
      const r = await post("/api/v1/bookings", { cookie, body: { class_id: 37 } });
      expect(r.status).toBe(403);
      expect(r.json).toEqual({ error: "member_frozen" });
    } finally {
      await sql(`UPDATE members SET status = $1, frozen_at = $2 WHERE id = 1003`, [
        original.status,
        original.frozen_at
      ]);
    }
  });

  it("b2 已过期会籍不可约课（403 membership_expired）", async () => {
    const original = (
      await sql<{ expires_at: Date }>(`SELECT expires_at FROM members WHERE id = 1004`)
    )[0];
    await sql(`UPDATE members SET expires_at = now() - interval '1 day' WHERE id = 1004`);
    try {
      const cookie = await loginMember(1004);
      const r = await post("/api/v1/bookings", { cookie, body: { class_id: 37 } });
      expect(r.status).toBe(403);
      expect(r.json).toEqual({ error: "membership_expired" });
    } finally {
      await sql(`UPDATE members SET expires_at = $1 WHERE id = 1004`, [original.expires_at]);
    }
  });

  it("b3 并发转卡只成一张：5 个并发请求 1 个 200、4 个 409，transfers 表仅 1 条", async () => {
    const from = 1005;
    const targets = [1006, 1007, 1008, 1009, 1010];
    const cookie = await loginMember(from);
    const results = await Promise.all(
      targets.map((t) =>
        post(`/api/v1/members/${from}/transfer`, { cookie, body: { to_member_id: t } })
      )
    );
    const okCount = results.filter((r) => r.status === 200).length;
    const conflict = results.filter((r) => r.status === 409).length;
    expect(okCount).toBe(1);
    expect(conflict).toBe(4);

    const rows = await sql<{ c: number }>(
      `SELECT count(*)::int AS c FROM transfers WHERE from_member_id = $1`,
      [from]
    );
    expect(rows[0].c).toBe(1);
    const m = (await sql<{ status: string }>(`SELECT status FROM members WHERE id = $1`, [from]))[0];
    expect(m.status).toBe("transferred");
  });

  it("b4 转卡后原会员失效、目标会员继承会籍并可约课", async () => {
    const from = 1011;
    const to = 1012;
    const before = (
      await sql<{ level_code: string; expires_at: Date }>(
        `SELECT level_code, expires_at FROM members WHERE id = $1`,
        [from]
      )
    )[0];
    const cookie = await loginMember(from);
    const r = await post(`/api/v1/members/${from}/transfer`, {
      cookie,
      body: { to_member_id: to }
    });
    expect(r.status).toBe(200);
    expect(r.json.from_member_id).toBe(from);
    expect(r.json.to_member_id).toBe(to);
    expect(r.json.status).toBe("transferred");

    const f = (await sql<{ status: string }>(`SELECT status FROM members WHERE id = $1`, [from]))[0];
    const t = (
      await sql<{ status: string; level_code: string; expires_at: Date }>(
        `SELECT status, level_code, expires_at FROM members WHERE id = $1`,
        [to]
      )
    )[0];
    expect(f.status).toBe("transferred");
    expect(t.status).toBe("active");
    expect(t.level_code).toBe(before.level_code);
    expect(new Date(t.expires_at).getTime()).toBe(new Date(before.expires_at).getTime());

    const toCookie = await loginMember(to);
    const okBook = await post("/api/v1/bookings", { cookie: toCookie, body: { class_id: 36 } });
    expect(okBook.status).toBe(201);

    const fromBook = await post("/api/v1/bookings", { cookie, body: { class_id: 36 } });
    expect(fromBook.status).toBe(403);
    expect(fromBook.json).toEqual({ error: "member_transferred" });
  });

  it("b5 到期提醒幂等：同 as_of 跑两次只发 40 条、第二次 sent=0", async () => {
    const cookie = await loginMember(2001);
    const beforeCount = (
      await sql<{ c: number }>(`SELECT count(*)::int AS c FROM reminders WHERE kind = 'expiry'`)
    )[0].c;
    const beforeKeys = new Set(
      (await sql<{ dedupe_key: string }>(`SELECT dedupe_key FROM reminders`)).map((r) => r.dedupe_key)
    );
    const url = `/api/v1/admin/reminders/run?as_of=${encodeURIComponent(AS_OF)}`;

    const r1 = await post(url, { cookie });
    expect(r1.status).toBe(200);
    expect(r1.json.scanned).toBe(60);
    expect(r1.json.sent).toBe(40);
    expect(r1.json.skipped).toBe(20);
    const midCount = (
      await sql<{ c: number }>(`SELECT count(*)::int AS c FROM reminders WHERE kind = 'expiry'`)
    )[0].c;
    expect(midCount).toBe(beforeCount + 40);

    const r2 = await post(url, { cookie });
    expect(r2.status).toBe(200);
    expect(r2.json.sent).toBe(0);
    expect(r2.json.skipped).toBe(60);
    const afterCount = (
      await sql<{ c: number }>(`SELECT count(*)::int AS c FROM reminders WHERE kind = 'expiry'`)
    )[0].c;
    expect(afterCount).toBe(beforeCount + 40);

    const afterKeys = (await sql<{ dedupe_key: string }>(`SELECT dedupe_key FROM reminders`)).map(
      (r) => r.dedupe_key
    );
    const newKeys = afterKeys.filter((k) => !beforeKeys.has(k));
    expect(newKeys.length).toBe(40);
    for (const k of newKeys) {
      const mm = /^expiry:(\d+):(\d{8})$/.exec(k);
      expect(mm, k).toBeTruthy();
      const mid = Number(mm![1]);
      expect(mid).toBeGreaterThanOrEqual(301);
      expect(mid).toBeLessThanOrEqual(360);
    }
  });

  it("b6 取消约课释放名额，重复取消 404", async () => {
    const cookie = await loginMember(1021);
    const classId = 35;
    const before = (await get("/api/v1/classes?page_size=40")).json.items.find(
      (c: any) => c.id === classId
    );
    expect(before).toBeTruthy();

    const created = await post("/api/v1/bookings", { cookie, body: { class_id: classId } });
    expect(created.status).toBe(201);
    const mid = (await get("/api/v1/classes?page_size=40")).json.items.find(
      (c: any) => c.id === classId
    );
    expect(mid.booked).toBe(before.booked + 1);
    expect(mid.remaining).toBe(before.remaining - 1);

    const cancelled = await del(`/api/v1/bookings/${created.json.id}`, { cookie });
    expect([200, 204]).toContain(cancelled.status);
    const after = (await get("/api/v1/classes?page_size=40")).json.items.find(
      (c: any) => c.id === classId
    );
    expect(after.booked).toBe(before.booked);
    expect(after.remaining).toBe(before.remaining);

    const again = await del(`/api/v1/bookings/${created.json.id}`, { cookie });
    expect(again.status).toBe(404);
    expect(again.json).toEqual({ error: "not_found" });
  });
});
