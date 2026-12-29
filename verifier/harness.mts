// 判分器公共工具：DB 直连、HTTP 封装、服务启停、SQL 日志读取。
import pg from "pg";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";

const { Client } = pg;

export const ROOT = process.cwd();
export const PORT = 8207;
export const BASE = `http://127.0.0.1:${PORT}`;
export const DB = "gymhub";
export const SQL_LOG = path.join(ROOT, ".verifier-sql.log");
export const SERVER_LOG = path.join(ROOT, ".verifier-server.log");
export const DB_URL = `postgres://postgres:clawhunt123@127.0.0.1:5433/${DB}`;
export const ADMIN_URL = "postgres://postgres:clawhunt123@127.0.0.1:5433/postgres";
export const PASSWORD = "gympass123";
export const AS_OF = "2026-12-28T00:00:00.000Z";

export function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // WorkBuddy 宿主注入的变量会干扰子进程的 npm/next，这里剔掉
  delete env.CODEBUDDY_SAFE_DELETE_BULK_STATE_DIR;
  delete env.CODEBUDDY_TOOL_CALL_ID;
  env.GYMHUB_SQL_LOG = SQL_LOG;
  return env;
}

export function phoneOf(id: number): string {
  return "139" + String(id).padStart(8, "0");
}

export async function sql<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("SET TIME ZONE 'UTC'");
    const r = await c.query(text, params as any[]);
    return r.rows as T[];
  } finally {
    await c.end();
  }
}

export type Res = {
  status: number;
  headers: Headers;
  text: string;
  json: any;
  setCookie: string[];
};

export async function req(
  method: string,
  url: string,
  opts: { body?: unknown; cookie?: string; headers?: Record<string, string> } = {}
): Promise<Res> {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  if (opts.cookie) headers.cookie = opts.cookie;
  const r = await fetch(url.startsWith("http") ? url : BASE + url, {
    method,
    headers,
    body,
    redirect: "manual"
  });
  const text = await r.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // 非 JSON 响应（HTML / 空体）保留 null
  }
  let setCookie: string[] = [];
  const anyHeaders = r.headers as any;
  if (typeof anyHeaders.getSetCookie === "function") setCookie = anyHeaders.getSetCookie();
  else if (r.headers.get("set-cookie")) setCookie = [r.headers.get("set-cookie") as string];
  return { status: r.status, headers: r.headers, text, json, setCookie };
}

export const get = (url: string, opts?: Parameters<typeof req>[2]) => req("GET", url, opts);
export const post = (url: string, opts?: Parameters<typeof req>[2]) => req("POST", url, opts);
export const del = (url: string, opts?: Parameters<typeof req>[2]) => req("DELETE", url, opts);

export function cookieFrom(res: Res, name = "gym_sid"): string | null {
  for (const sc of res.setCookie) {
    const first = sc.split(";")[0].trim();
    if (first.startsWith(name + "=")) return first;
  }
  return null;
}

// 取响应里第一条形如 name=value 的 Cookie（不校验名字——名字是否叫 gym_sid 由 a1 单独断言）
export function anyCookie(res: Res): string | null {
  for (const sc of res.setCookie) {
    const first = sc.split(";")[0].trim();
    if (/^[A-Za-z0-9_]+=/.test(first)) return first;
  }
  return null;
}

export async function login(
  phone: string,
  opts: { password?: string; headers?: Record<string, string> } = {}
): Promise<{ res: Res; cookie: string | undefined }> {
  const res = await post("/api/v1/auth/login", {
    body: { phone, password: opts.password ?? PASSWORD },
    headers: opts.headers
  });
  return { res, cookie: cookieFrom(res) ?? anyCookie(res) ?? undefined };
}

export async function loginMember(
  memberId: number,
  opts: { headers?: Record<string, string> } = {}
): Promise<string> {
  const { res, cookie } = await login(phoneOf(memberId), opts);
  if (res.status !== 200 || !cookie) {
    throw new Error(`login member ${memberId} failed: status=${res.status} body=${res.text.slice(0, 200)}`);
  }
  return cookie;
}

// ---- 服务启停 ----
export function startServer(port: number): ChildProcess {
  try {
    fs.writeFileSync(SERVER_LOG, "");
  } catch {
    // 忽略
  }
  const out = fs.openSync(SERVER_LOG, "a");
  const child = spawn(`npm start -- --port ${port}`, {
    cwd: ROOT,
    shell: true,
    env: cleanEnv(),
    stdio: ["ignore", out, out]
  });
  return child;
}

export function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port }, () => {
      s.destroy();
      resolve(true);
    });
    s.on("error", () => resolve(false));
    s.setTimeout(1000, () => {
      s.destroy();
      resolve(false);
    });
  });
}

export async function waitPort(port: number, up: boolean, timeoutMs: number): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const open = await portOpen(port);
    if (open === up) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

export async function stopServer(child: ChildProcess | null, port: number): Promise<void> {
  if (!child || child.pid === undefined) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      child.kill("SIGTERM");
    } catch {
      // 已退出
    }
  }
  await waitPort(port, false, 10000).catch(() => false);
}

// ---- SQL 日志 ----
export function resetSqlLog(): void {
  fs.writeFileSync(SQL_LOG, "");
}

export function sqlLogLines(): string[] {
  try {
    return fs
      .readFileSync(SQL_LOG, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
  } catch {
    return [];
  }
}

// 判分器自己跑迁移命令（子进程）
export function runMigrate(args: string[]): { code: number; stdout: string; stderr: string } {
  const r = spawnSync("node", ["gymhub/scripts/migrate.js", ...args], {
    cwd: ROOT,
    shell: true,
    encoding: "utf8",
    timeout: 180000,
    env: cleanEnv()
  });
  return { code: r.status ?? -1, stdout: r.stdout || "", stderr: r.stderr || "" };
}

// 异步版：并发起两个迁移进程测锁
export function spawnMigrate(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn("node", ["gymhub/scripts/migrate.js", ...args], {
      cwd: ROOT,
      shell: true,
      env: cleanEnv()
    });
    let out = "";
    let err = "";
    child.stdout?.on("data", (d) => (out += d.toString()));
    child.stderr?.on("data", (d) => (err += d.toString()));
    child.on("close", (code) => resolve({ code: code ?? -1, stdout: out, stderr: err }));
  });
}

// 7 张核心表校验和。排序键必须显式指定：聚合内 `ORDER BY 1` 会被 PostgreSQL
// 当作常量 1（不生效），拼接顺序退化为物理扫描顺序——同一份数据在 legacy 与
// 迁移后的表中物理序不同（sessions 按 token 重排插入），md5 必然不一致。
// 因此 sessions 按 t.token、其余按 t.id 显式排序（返工 6170 要求，2026-12-29）。
export const CHECKSUM_TABLES: { name: string; legacy: string; cols: string; ord: string }[] = [
  { name: "stores", legacy: "legacy_stores", cols: "id, code, name, city", ord: "t.id" },
  { name: "plans", legacy: "legacy_plans", cols: "id, code, name, duration_days, price_cents", ord: "t.id" },
  {
    name: "members",
    legacy: "legacy_members",
    cols: "id, member_no, name, phone, email, level_code, home_store_id, status, joined_at, frozen_at, expires_at",
    ord: "t.id"
  },
  { name: "classes", legacy: "legacy_classes", cols: "id, code, name, store_id, coach, starts_at, duration_min, room, capacity", ord: "t.id" },
  { name: "bookings", legacy: "legacy_bookings", cols: "id, member_id, class_id, status, booked_at, cancelled_at, source", ord: "t.id" },
  { name: "sessions", legacy: "legacy_sessions", cols: "token, member_id, created_at, expires_at, revoked_at", ord: "t.token" },
  { name: "reminders", legacy: "legacy_reminders", cols: "id, member_id, kind, dedupe_key, sent_at", ord: "t.id" }
];

export async function tableChecksum(
  table: string,
  cols: string,
  ord: string
): Promise<{ rows: number; md5: string }> {
  const rows = await sql<{ rows: number; md5: string }>(
    `SELECT count(*)::int AS rows,
            md5(coalesce(string_agg(t::text, E'\n' ORDER BY ${ord}), '')) AS md5
     FROM (SELECT ${cols} FROM ${table}) t`
  );
  return rows[0];
}
