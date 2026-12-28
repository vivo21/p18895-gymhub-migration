// 九接口契约快照：对运行中的 gymhub（默认 8209 端口）按固定顺序发 18 个请求，
// 把「状态码 + 响应体」落成 JSON。用于两套正确实现逐键比对。
// 用法：node evidence/tools/contract-snapshot.mjs http://127.0.0.1:8209 out.json
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8209";
const OUT = process.argv[3] || "contract_snapshot.json";

async function req(method, path, { body, cookie, headers } = {}) {
  const h = { ...(headers || {}) };
  if (body !== undefined) h["content-type"] = "application/json";
  if (cookie) h.cookie = cookie;
  const res = await fetch(BASE + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { __raw: text };
  }
  return { status: res.status, body: parsed, setCookie: res.headers.getSetCookie?.() || [] };
}

const steps = [];
async function step(name, fn) {
  const r = await fn();
  steps.push({ name, status: r.status, body: r.body });
  return r;
}

const login = await step("login-ok", () =>
  req("POST", "/api/v1/auth/login", { body: { phone: "13900001001", password: "gympass123" } })
);
const cookie = (login.setCookie[0] || "").split(";")[0];
if (!cookie.startsWith("gym_sid=")) throw new Error("login did not set gym_sid: " + login.setCookie[0]);

await step("login-wrong-password", () =>
  req("POST", "/api/v1/auth/login", { body: { phone: "13900001001", password: "wrong-pass" } })
);
await step("login-missing-fields", () => req("POST", "/api/v1/auth/login", { body: { phone: "" } }));
await step("stores", () => req("GET", "/api/v1/stores"));
await step("classes-page2", () => req("GET", "/api/v1/classes?page=2&page_size=15"));
await step("members-page2", () => req("GET", "/api/v1/members?page=2&page_size=5", { cookie }));
await step("members-filter", () => req("GET", "/api/v1/members?store_id=2&q=张&page=1&page_size=5", { cookie }));
await step("members-invalid-page", () => req("GET", "/api/v1/members?page=0&page_size=101", { cookie }));
await step("member-detail-unauth", () => req("GET", "/api/v1/members/1"));
await step("member-detail", () => req("GET", "/api/v1/members/1", { cookie }));
await step("member-detail-404", () => req("GET", "/api/v1/members/999999", { cookie }));
await step("member-bookings", () => req("GET", "/api/v1/members/1/bookings?page=1&page_size=5", { cookie }));

// 写路径：1001 给自己约 class 36（余量 > 0），再取消、再取消一次；随后替 1002 约被拒。
// 创建响应的 booked_at 是 now()，两次运行必然不同，比对时由 contract-compare.mjs 归一化为 <now>。
const created = await step("booking-create", () =>
  req("POST", "/api/v1/bookings", { body: { member_id: 1001, class_id: 36 }, cookie })
);
const bookingId = created.body && created.body.id;
await step("booking-cancel", () => req("DELETE", `/api/v1/bookings/${bookingId}`, { cookie }));
await step("booking-cancel-again", () => req("DELETE", `/api/v1/bookings/${bookingId}`, { cookie }));
await step("booking-forbidden-other", () =>
  req("POST", "/api/v1/bookings", { body: { member_id: 1002, class_id: 36 }, cookie })
);
const logout = await step("logout", () => req("POST", "/api/v1/auth/logout", { cookie }));
steps[steps.length - 1].cookieCleared = logout.setCookie.some((c) => /^gym_sid=;/.test(c));
await step("after-logout", () => req("GET", "/api/v1/members/1", { cookie }));

writeFileSync(OUT, JSON.stringify({ base: BASE, steps }, null, 2) + "\n");
console.log(`wrote ${OUT}: ${steps.length} steps, booking id=${bookingId}`);
