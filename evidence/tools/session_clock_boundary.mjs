// 会话过期临界探针（返工 6170，2026-12-29）：
// 自建新库 → seed → migrate up → build → 起服 → 对同一条迁移后旧会话
// 分别设 expires_at 为 now+5s（临界前）/ now-1s（临界后）/ 还原原值，
// 记录三段 200/401 行为，证明 a3 的会话有效性判定在到期边界两侧语义正确。
// 用法：node evidence/tools/session_clock_boundary.mjs   （仓库根目录下运行）
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import pkg from "pg";
const { Client } = pkg;

const ROOT = path.resolve(process.cwd());
const DB_URL = "postgres://postgres:clawhunt123@127.0.0.1:5433/gymhub";
const ADMIN_URL = "postgres://postgres:clawhunt123@127.0.0.1:5433/postgres";
const BASE = "http://127.0.0.1:8207";
const log = (o) => console.log(JSON.stringify({ ts: new Date().toISOString(), ...o }));

function sh(cmd, opts = {}) {
  execSync(cmd, { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"], ...opts });
}

async function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port }, () => { s.destroy(); resolve(true); });
    s.on("error", () => resolve(false));
    s.setTimeout(1000, () => { s.destroy(); resolve(false); });
  });
}

async function req(url, opts = {}) {
  const r = await fetch(url, { redirect: "manual", ...opts, headers: { connection: "close", ...(opts.headers || {}) } });
  return { status: r.status };
}

const admin = new Client({ connectionString: ADMIN_URL });
await admin.connect();
await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", ["gymhub"]);
await admin.query("DROP DATABASE IF EXISTS gymhub");
await admin.query("CREATE DATABASE gymhub");
await admin.end();

sh("node gymhub/scripts/seed.mjs");
sh("node gymhub/scripts/migrate.js up");
log({ step: "db_ready", note: "fresh DB + seed + migrate up" });

sh("npm run build", { env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });
log({ step: "build_done" });

const child = spawn("npm start -- --port 8207", { cwd: ROOT, shell: true, stdio: ["ignore", "ignore", "inherit"] });
for (let i = 0; i < 60 && !(await portOpen(8207)); i++) await new Promise((r) => setTimeout(r, 1000));
if (!(await portOpen(8207))) { log({ step: "fatal", error: "server not listening" }); process.exit(1); }
log({ step: "server_up", port: 8207 });

const c = new Client({ connectionString: DB_URL });
await c.connect();
const tok = (await c.query(
  "SELECT s.token AS token, s.expires_at AS exp FROM sessions s JOIN legacy_sessions l ON l.token = s.token WHERE l.revoked_at IS NULL AND l.expires_at > now() ORDER BY s.token LIMIT 1"
)).rows[0];
if (!tok) { log({ step: "fatal", error: "no live session found" }); process.exit(1); }
const legacyExp = (await c.query("SELECT expires_at AS e FROM legacy_sessions WHERE token = $1", [tok.token])).rows[0].e;
log({ step: "picked_token", token_tail: tok.token.slice(-8), migrated_expires: tok.exp, legacy_expires: legacyExp });

const cookie = `gym_sid=${tok.token}`;
const url = `${BASE}/api/v1/members?page=1&page_size=1`;

// 临界前：还有 5 秒到期 → 应 200
await c.query("UPDATE sessions SET expires_at = now() + interval '5 seconds' WHERE token = $1", [tok.token]);
await c.query("UPDATE legacy_sessions SET expires_at = now() + interval '5 seconds' WHERE token = $1", [tok.token]);
const before = await req(url, { headers: { cookie } });
log({ step: "boundary_before", expires_in: "+5s", status: before.status, expected: 200 });

// 临界后：已过期 1 秒 → 应 401
await c.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token = $1", [tok.token]);
await c.query("UPDATE legacy_sessions SET expires_at = now() - interval '1 second' WHERE token = $1", [tok.token]);
const after = await req(url, { headers: { cookie } });
log({ step: "boundary_after", expires_in: "-1s", status: after.status, expected: 401 });

// 还原原值 → 应回到 200
await c.query("UPDATE sessions SET expires_at = $1 WHERE token = $2", [tok.exp, tok.token]);
await c.query("UPDATE legacy_sessions SET expires_at = $1 WHERE token = $2", [legacyExp, tok.token]);
const restored = await req(url, { headers: { cookie } });
log({ step: "restored", status: restored.status, expected: 200 });

await c.end();
child.kill();
log({ step: "done" });
