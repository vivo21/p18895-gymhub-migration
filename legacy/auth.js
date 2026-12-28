const crypto = require("node:crypto");

// 旧站会话 Cookie 名与属性（新站必须逐项保持一致）。
const SESSION_COOKIE = "gym_sid";
const SESSION_TTL_SEC = 604800;

function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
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

function sessionCookie(token, maxAge) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

module.exports = { SESSION_COOKIE, SESSION_TTL_SEC, verifyPassword, sessionCookie };
