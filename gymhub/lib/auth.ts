// 会话与口令：Cookie 名与属性、口令哈希格式沿用旧站，旧会话 token 迁移后继续有效。
import crypto from "node:crypto";
import { ApiError } from "./api";
import { query } from "./db";

export const SESSION_COOKIE = "gym_sid";
export const SESSION_TTL_SEC = 604800;

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  try {
    const salt = Buffer.from(parts[4], "hex");
    const expected = Buffer.from(parts[5], "hex");
    const got = crypto.scryptSync(password, salt, expected.length, { N, r, p });
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  } catch {
    return false;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N: 1024, r: 8, p: 1 });
  return `scrypt$1024$8$1$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function cookieHeader(token: string, maxAge: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export async function createSession(memberId: number): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SEC * 1000);
  await query(
    "INSERT INTO sessions (token, member_id, created_at, expires_at) VALUES ($1, $2, now(), $3)",
    [token, memberId, expiresAt]
  );
  return { token, expiresAt };
}

export async function revokeSession(token: string): Promise<void> {
  await query("UPDATE sessions SET revoked_at = now() WHERE token = $1 AND revoked_at IS NULL", [token]);
}

export type SessionMember = {
  id: number;
  member_no: string;
  name: string;
  phone: string;
  email: string;
  level_code: string;
  home_store_id: number;
  status: string;
  joined_at: Date;
  frozen_at: Date | null;
  expires_at: Date;
};

export async function memberFromToken(token: string | null | undefined): Promise<SessionMember | null> {
  if (!token) return null;
  const rows = await query<SessionMember>(
    `SELECT m.id, m.member_no, m.name, m.phone, m.email, m.level_code, m.home_store_id,
            m.status, m.joined_at, m.frozen_at, m.expires_at
     FROM sessions s JOIN members m ON m.id = s.member_id
     WHERE s.token = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
    [token]
  );
  return rows[0] ?? null;
}

export async function memberFromRequest(req: Request): Promise<SessionMember | null> {
  return memberFromToken(readCookie(req, SESSION_COOKIE));
}

export async function requireMember(req: Request): Promise<SessionMember> {
  const m = await memberFromRequest(req);
  if (!m) throw new ApiError(401, "unauthorized");
  return m;
}
