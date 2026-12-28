// 契约组 8 例：停掉旧 Express 服务后，新站独立承接九个旧接口，
// 状态码、字段集、分页包络、错误体、排序与过滤逐项对齐。
import { describe, it, expect } from "vitest";
import {
  get,
  post,
  del,
  cookieFrom,
  loginMember,
  phoneOf,
  PASSWORD,
  sql
} from "./harness.mts";

const keys = (o: any): string[] => Object.keys(o).sort();

describe("契约：九个旧接口", () => {
  it("c1 九接口响应字段集与旧契约逐键一致", async () => {
    const login = await post("/api/v1/auth/login", {
      body: { phone: phoneOf(2001), password: PASSWORD }
    });
    expect(login.status).toBe(200);
    expect(keys(login.json)).toEqual(["level_code", "member_id", "member_no", "name"]);
    const cookie = cookieFrom(login);
    expect(cookie).toBeTruthy();

    const stores = await get("/api/v1/stores");
    expect(stores.status).toBe(200);
    expect(keys(stores.json)).toEqual(["items"]);
    expect(stores.json.items.length).toBe(5);
    expect(keys(stores.json.items[0])).toEqual(["city", "code", "id", "name"]);

    const classes = await get("/api/v1/classes?page=1&page_size=3");
    expect(classes.status).toBe(200);
    expect(keys(classes.json)).toEqual(["items", "page", "page_size", "total", "total_pages"]);
    expect(classes.json.items.length).toBe(3);
    expect(keys(classes.json.items[0])).toEqual(
      ["booked", "capacity", "coach", "code", "duration_min", "id", "name", "remaining", "starts_at", "store_id"]
    );

    const members = await get("/api/v1/members?page=1&page_size=3", { cookie });
    expect(members.status).toBe(200);
    expect(keys(members.json)).toEqual(["items", "page", "page_size", "total", "total_pages"]);
    expect(members.json.items.length).toBe(3);
    expect(keys(members.json.items[0])).toEqual(
      ["expires_at", "home_store_id", "id", "level_code", "level_name", "member_no", "name", "phone", "status"]
    );

    const detail = await get("/api/v1/members/1", { cookie });
    expect(detail.status).toBe(200);
    expect(keys(detail.json)).toEqual(
      ["bookings_count", "email", "expires_at", "home_store_id", "id", "joined_at", "level_code", "level_name", "member_no", "name", "phone", "status"]
    );

    const bookings = await get("/api/v1/members/1/bookings?page=1&page_size=3", { cookie });
    expect(bookings.status).toBe(200);
    expect(keys(bookings.json)).toEqual(["items", "page", "page_size", "total", "total_pages"]);
    expect(bookings.json.items.length).toBeGreaterThan(0);
    expect(keys(bookings.json.items[0])).toEqual(
      ["booked_at", "class_id", "class_name", "id", "starts_at", "status"]
    );

    const create = await post("/api/v1/bookings", { cookie, body: { class_id: 40 } });
    expect(create.status).toBe(201);
    expect(keys(create.json)).toEqual(["booked_at", "class_id", "id", "member_id", "status"]);
    expect(create.json.status).toBe("booked");

    const cancel = await del(`/api/v1/bookings/${create.json.id}`, { cookie });
    expect(cancel.status).toBe(204);
    expect(cancel.text).toBe("");

    const logout = await post("/api/v1/auth/logout", { cookie });
    expect(logout.status).toBe(204);
    expect(logout.text).toBe("");
    expect(logout.setCookie.join("\n")).toContain("gym_sid=;");
  });

  it("c2 分页包络与总数/总页数", async () => {
    const cookie = await loginMember(2001);

    const m = await get("/api/v1/members?page=2&page_size=5", { cookie });
    expect(m.status).toBe(200);
    expect(m.json.page).toBe(2);
    expect(m.json.page_size).toBe(5);
    expect(m.json.total).toBe(3000);
    expect(m.json.total_pages).toBe(600);
    expect(m.json.items.map((x: any) => x.id)).toEqual([6, 7, 8, 9, 10]);

    const c = await get("/api/v1/classes?page=2&page_size=15");
    expect(c.status).toBe(200);
    expect(c.json.page).toBe(2);
    expect(c.json.page_size).toBe(15);
    expect(c.json.total).toBe(40);
    expect(c.json.total_pages).toBe(3);
    expect(c.json.items.length).toBe(15);

    const total = (
      await sql(`SELECT count(*)::int AS c FROM bookings WHERE member_id = 1`)
    )[0].c;
    const b = await get("/api/v1/members/1/bookings?page=1&page_size=2", { cookie });
    expect(b.status).toBe(200);
    expect(b.json.total).toBe(total);
    expect(b.json.total_pages).toBe(Math.ceil(total / 2));
    expect(b.json.items.length).toBe(Math.min(2, total));
  });

  it("c3 错误体：401 / 404 / 422 顶层键与字段项一致", async () => {
    const cookie = await loginMember(2001);

    const unauth = await get("/api/v1/members?page=1&page_size=1");
    expect(unauth.status).toBe(401);
    expect(keys(unauth.json)).toEqual(["error"]);
    expect(unauth.json.error).toBe("unauthorized");

    const nf = await get("/api/v1/members/999999", { cookie });
    expect(nf.status).toBe(404);
    expect(keys(nf.json)).toEqual(["error"]);
    expect(nf.json.error).toBe("not_found");

    const bad = await post("/api/v1/bookings", { cookie, body: {} });
    expect(bad.status).toBe(422);
    expect(keys(bad.json)).toEqual(["error", "fields"]);
    expect(bad.json.error).toBe("validation_failed");
    expect(Array.isArray(bad.json.fields)).toBe(true);
    expect(bad.json.fields.length).toBeGreaterThan(0);
    expect(keys(bad.json.fields[0])).toEqual(["field", "message"]);
    expect(bad.json.fields.some((f: any) => f.field === "class_id")).toBe(true);

    const badPage = await get("/api/v1/members?page=0&page_size=10", { cookie });
    expect(badPage.status).toBe(422);
    expect(keys(badPage.json)).toEqual(["error", "fields"]);
    expect(badPage.json.fields.some((f: any) => f.field === "page")).toBe(true);
  });

  it("c4 分页边界校验与越界页", async () => {
    const cookie = await loginMember(2001);

    for (const url of [
      "/api/v1/members?page_size=0",
      "/api/v1/members?page_size=101",
      "/api/v1/members?page=0",
      "/api/v1/members?page=-1",
      "/api/v1/members?page_size=abc"
    ]) {
      const r = await get(url, { cookie });
      expect(r.status, url).toBe(422);
      expect(r.json.error, url).toBe("validation_failed");
      expect(Array.isArray(r.json.fields) && r.json.fields.length > 0, url).toBe(true);
    }

    const far = await get("/api/v1/members?page=999&page_size=20", { cookie });
    expect(far.status).toBe(200);
    expect(far.json.items).toEqual([]);
    expect(far.json.total).toBe(3000);
    expect(far.json.total_pages).toBe(150);

    const max = await get("/api/v1/members?page=1&page_size=100", { cookie });
    expect(max.status).toBe(200);
    expect(max.json.items.length).toBe(100);

    const c = await get("/api/v1/classes?page_size=0");
    expect(c.status).toBe(422);
  });

  it("c5 排序稳定：会员按 id、课程与预约按开始时间后按 id", async () => {
    const cookie = await loginMember(2001);

    const m1 = (await get("/api/v1/members?page=1&page_size=50", { cookie })).json.items.map((x: any) => x.id);
    const m2 = (await get("/api/v1/members?page=1&page_size=50", { cookie })).json.items.map((x: any) => x.id);
    expect(m1).toEqual(m2);
    expect(m1[0]).toBe(1);
    expect(m1.slice().sort((a: number, b: number) => a - b)).toEqual(m1);

    const c1 = (await get("/api/v1/classes?page=1&page_size=40")).json.items;
    for (let i = 1; i < c1.length; i++) {
      const a = c1[i - 1];
      const b = c1[i];
      const ta = Date.parse(a.starts_at);
      const tb = Date.parse(b.starts_at);
      expect(ta <= tb).toBe(true);
      if (ta === tb) expect(a.id).toBeLessThan(b.id);
    }
    const c2 = (await get("/api/v1/classes?page=1&page_size=40")).json.items.map((x: any) => x.id);
    expect(c1.map((x: any) => x.id)).toEqual(c2);

    const b1 = (await get("/api/v1/members/1/bookings?page=1&page_size=100", { cookie })).json.items;
    for (let i = 1; i < b1.length; i++) {
      const a = b1[i - 1];
      const b = b1[i];
      const ta = Date.parse(a.starts_at);
      const tb = Date.parse(b.starts_at);
      expect(ta <= tb).toBe(true);
      if (ta === tb) expect(a.id).toBeLessThan(b.id);
    }
  });

  it("c6 过滤：store_id 与 q 组合，total 与明细同口径", async () => {
    const cookie = await loginMember(2001);

    const dbCount = (await sql(`SELECT count(*)::int AS c FROM members WHERE home_store_id = 3`))[0].c;
    const store3 = await get("/api/v1/members?store_id=3&page_size=100", { cookie });
    expect(store3.status).toBe(200);
    expect(store3.json.total).toBe(dbCount);
    expect(store3.json.items.length).toBe(100);
    expect(store3.json.items.every((x: any) => x.home_store_id === 3)).toBe(true);
    expect(store3.json.items[0].id).toBe(2);

    const byNo = await get("/api/v1/members?q=GH-000001", { cookie });
    expect(byNo.json.total).toBe(1);
    expect(byNo.json.items[0].id).toBe(1);

    const byName = await get(`/api/v1/members?q=${encodeURIComponent("张")}`, { cookie });
    expect(byName.json.total).toBeGreaterThan(0);
    expect(byName.json.items.every((x: any) => x.name.includes("张"))).toBe(true);

    const combo = await get("/api/v1/members?store_id=2&q=GH-000006", { cookie });
    expect(combo.json.total).toBe(1);
    expect(combo.json.items[0].id).toBe(6);

    const none = await get("/api/v1/members?store_id=3&q=GH-000001", { cookie });
    expect(none.json.total).toBe(0);
    expect(none.json.items).toEqual([]);
  });

  it("c7 新建预约后会员预约列表与课程余量同步变化", async () => {
    const cookie = await loginMember(2002);
    const before = (await get("/api/v1/classes?page_size=40")).json.items.find((c: any) => c.id === 38);
    expect(before).toBeTruthy();

    const created = await post("/api/v1/bookings", { cookie, body: { class_id: 38 } });
    expect(created.status).toBe(201);

    const list = await get("/api/v1/members/2002/bookings?page_size=100", { cookie });
    expect(
      list.json.items.some(
        (b: any) => b.id === created.json.id && b.class_id === 38 && b.status === "booked"
      )
    ).toBe(true);

    const after = (await get("/api/v1/classes?page_size=40")).json.items.find((c: any) => c.id === 38);
    expect(after.booked).toBe(before.booked + 1);
    expect(after.remaining).toBe(before.remaining - 1);

    const cancel = await del(`/api/v1/bookings/${created.json.id}`, { cookie });
    expect([200, 204]).toContain(cancel.status);
  });

  it("c8 旧路径直接可达，且不能替他人约课", async () => {
    const cookie = await loginMember(2002);

    const other = await post("/api/v1/bookings", {
      cookie,
      body: { member_id: 2003, class_id: 39 }
    });
    expect(other.status).toBe(403);
    expect(other.json).toEqual({ error: "forbidden" });

    for (const url of ["/api/v1/stores", "/api/v1/classes?page=1&page_size=1"]) {
      const r = await get(url);
      expect(r.status, url).toBe(200);
      expect(r.headers.get("location"), url).toBeNull();
    }
    const detail = await get("/api/v1/members/1", { cookie });
    expect(detail.status).toBe(200);
  });
});
