// 旧版会员中心：Express 4 单体，九条 /api/v1 接口 + React 17 单页（UMD，无构建）。
// 仅作旧接口契约对照：读写 legacy_* 表，不参与新站运行。
// 已知旧业务缺陷（新站需修）：冻结会员仍可约课；无转卡接口；无提醒幂等。
const express = require("express");
const path = require("node:path");
const crypto = require("node:crypto");
const { Pool } = require("pg");
const { SESSION_COOKIE, SESSION_TTL_SEC, verifyPassword, sessionCookie } = require("./auth");

const DB_URL = process.env.DATABASE_URL || "postgres://postgres:clawhunt123@127.0.0.1:5433/gymhub";
const PORT = Number(process.env.PORT || 8210);

function createApp() {
  const pool = new Pool({ connectionString: DB_URL, max: 5, application_name: "gymhub-legacy" });
  const app = express();
  app.use(express.json());

  const wrap = (fn) => (req, res) => {
    fn(req, res).catch((e) => {
      console.error("[legacy] error:", e);
      res.status(500).json({ error: "internal_error" });
    });
  };

  function readCookie(req, name) {
    const raw = req.headers.cookie || "";
    for (const part of raw.split(";")) {
      const i = part.indexOf("=");
      if (i < 0) continue;
      if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return null;
  }

  async function memberFrom(req) {
    const token = readCookie(req, SESSION_COOKIE);
    if (!token) return null;
    const r = await pool.query(
      `SELECT m.id, m.member_no, m.name, m.phone, m.email, m.level_code, m.home_store_id,
              m.status, m.joined_at, m.frozen_at, m.expires_at
       FROM legacy_sessions s JOIN legacy_members m ON m.id = s.member_id
       WHERE s.token = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
      [token]
    );
    return r.rows[0] || null;
  }

  // 旧站分页校验：page >= 1；page_size 1..100；非法 -> 422 validation_failed
  function parsePaging(query) {
    const fields = [];
    const pageRaw = query.page === undefined ? "1" : String(query.page);
    const sizeRaw = query.page_size === undefined ? "20" : String(query.page_size);
    const page = Number(pageRaw);
    const pageSize = Number(sizeRaw);
    if (!/^[0-9]+$/.test(pageRaw) || page < 1) {
      fields.push({ field: "page", message: "must be an integer >= 1" });
    }
    if (!/^[0-9]+$/.test(sizeRaw) || pageSize < 1 || pageSize > 100) {
      fields.push({ field: "page_size", message: "must be an integer between 1 and 100" });
    }
    return { fields, page, pageSize };
  }

  function envelope(items, page, pageSize, total) {
    return { items, page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) };
  }

  // ---- 1. POST /api/v1/auth/login ----
  app.post(
    "/api/v1/auth/login",
    wrap(async (req, res) => {
      const body = req.body || {};
      const fields = [];
      if (typeof body.phone !== "string" || !body.phone.trim()) {
        fields.push({ field: "phone", message: "is required" });
      }
      if (typeof body.password !== "string" || !body.password) {
        fields.push({ field: "password", message: "is required" });
      }
      if (fields.length) return res.status(422).json({ error: "validation_failed", fields });

      const r = await pool.query(
        "SELECT id, member_no, name, level_code, password_hash FROM legacy_members WHERE phone = $1",
        [body.phone.trim()]
      );
      const m = r.rows[0];
      if (!m || !verifyPassword(body.password, m.password_hash)) {
        return res.status(401).json({ error: "invalid_credentials" });
      }
      const token = crypto.randomBytes(24).toString("hex");
      await pool.query(
        `INSERT INTO legacy_sessions (token, member_id, created_at, expires_at)
         VALUES ($1, $2, now(), now() + ($3 || ' seconds')::interval)`,
        [token, m.id, String(SESSION_TTL_SEC)]
      );
      res.setHeader("Set-Cookie", sessionCookie(token, SESSION_TTL_SEC));
      res.json({ member_id: m.id, member_no: m.member_no, name: m.name, level_code: m.level_code });
    })
  );

  // ---- 2. POST /api/v1/auth/logout ----
  app.post(
    "/api/v1/auth/logout",
    wrap(async (req, res) => {
      const token = readCookie(req, SESSION_COOKIE);
      if (token) {
        await pool.query("UPDATE legacy_sessions SET revoked_at = now() WHERE token = $1 AND revoked_at IS NULL", [token]);
      }
      res.setHeader("Set-Cookie", sessionCookie("", 0));
      res.status(204).end();
    })
  );

  // ---- 3. GET /api/v1/stores ----
  app.get(
    "/api/v1/stores",
    wrap(async (_req, res) => {
      const r = await pool.query("SELECT id, code, name, city FROM legacy_stores ORDER BY id ASC");
      res.json({ items: r.rows });
    })
  );

  // ---- 4. GET /api/v1/classes ----
  app.get(
    "/api/v1/classes",
    wrap(async (req, res) => {
      const { fields, page, pageSize } = parsePaging(req.query);
      const params = [];
      let where = "";
      if (req.query.store_id !== undefined) {
        const sid = Number(req.query.store_id);
        if (!/^[0-9]+$/.test(String(req.query.store_id)) || sid < 1) {
          fields.push({ field: "store_id", message: "must be an integer >= 1" });
        } else {
          params.push(sid);
          where = `WHERE c.store_id = $${params.length}`;
        }
      }
      if (fields.length) return res.status(422).json({ error: "validation_failed", fields });

      const total = (await pool.query(`SELECT count(*)::int AS c FROM legacy_classes c ${where}`, params)).rows[0].c;
      const items = (
        await pool.query(
          `SELECT c.id, c.code, c.name, c.store_id, c.coach, c.starts_at, c.duration_min, c.capacity,
                  (SELECT count(*)::int FROM legacy_bookings b WHERE b.class_id = c.id AND b.status = 'booked') AS booked
           FROM legacy_classes c ${where}
           ORDER BY c.starts_at ASC, c.id ASC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, pageSize, (page - 1) * pageSize]
        )
      ).rows.map((c) => ({ ...c, remaining: Math.max(0, c.capacity - c.booked) }));
      res.json(envelope(items, page, pageSize, total));
    })
  );

  // ---- 5. GET /api/v1/members ----
  app.get(
    "/api/v1/members",
    wrap(async (req, res) => {
      const me = await memberFrom(req);
      if (!me) return res.status(401).json({ error: "unauthorized" });
      const { fields, page, pageSize } = parsePaging(req.query);
      const params = [];
      const conds = [];
      if (req.query.store_id !== undefined) {
        const sid = Number(req.query.store_id);
        if (!/^[0-9]+$/.test(String(req.query.store_id)) || sid < 1) {
          fields.push({ field: "store_id", message: "must be an integer >= 1" });
        } else {
          params.push(sid);
          conds.push(`m.home_store_id = $${params.length}`);
        }
      }
      if (req.query.q !== undefined) {
        const q = String(req.query.q).trim();
        if (q.length > 50) fields.push({ field: "q", message: "must be at most 50 characters" });
        else if (q) {
          params.push(`%${q}%`);
          conds.push(`(m.name ILIKE $${params.length} OR m.member_no ILIKE $${params.length} OR m.phone ILIKE $${params.length})`);
        }
      }
      if (fields.length) return res.status(422).json({ error: "validation_failed", fields });
      const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";

      const total = (await pool.query(`SELECT count(*)::int AS c FROM legacy_members m ${where}`, params)).rows[0].c;
      const items = (
        await pool.query(
          `SELECT m.id, m.member_no, m.name, m.phone, m.level_code, p.name AS level_name,
                  m.home_store_id, m.status, m.expires_at
           FROM legacy_members m JOIN legacy_plans p ON p.code = m.level_code
           ${where}
           ORDER BY m.id ASC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, pageSize, (page - 1) * pageSize]
        )
      ).rows;
      res.json(envelope(items, page, pageSize, total));
    })
  );

  // ---- 6. GET /api/v1/members/:id ----
  app.get(
    "/api/v1/members/:id",
    wrap(async (req, res) => {
      const me = await memberFrom(req);
      if (!me) return res.status(401).json({ error: "unauthorized" });
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: "not_found" });
      const r = await pool.query(
        `SELECT m.id, m.member_no, m.name, m.phone, m.email, m.level_code, p.name AS level_name,
                m.home_store_id, m.status, m.expires_at, m.joined_at,
                (SELECT count(*)::int FROM legacy_bookings b WHERE b.member_id = m.id) AS bookings_count
         FROM legacy_members m JOIN legacy_plans p ON p.code = m.level_code
         WHERE m.id = $1`,
        [id]
      );
      if (!r.rows[0]) return res.status(404).json({ error: "not_found" });
      res.json(r.rows[0]);
    })
  );

  // ---- 7. GET /api/v1/members/:id/bookings ----
  app.get(
    "/api/v1/members/:id/bookings",
    wrap(async (req, res) => {
      const me = await memberFrom(req);
      if (!me) return res.status(401).json({ error: "unauthorized" });
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: "not_found" });
      const { fields, page, pageSize } = parsePaging(req.query);
      if (fields.length) return res.status(422).json({ error: "validation_failed", fields });
      const exists = await pool.query("SELECT id FROM legacy_members WHERE id = $1", [id]);
      if (!exists.rows[0]) return res.status(404).json({ error: "not_found" });

      const total = (await pool.query("SELECT count(*)::int AS c FROM legacy_bookings WHERE member_id = $1", [id])).rows[0].c;
      const items = (
        await pool.query(
          `SELECT b.id, b.class_id, c.name AS class_name, c.starts_at, b.status, b.booked_at
           FROM legacy_bookings b JOIN legacy_classes c ON c.id = b.class_id
           WHERE b.member_id = $1
           ORDER BY c.starts_at ASC, b.id ASC
           LIMIT $2 OFFSET $3`,
          [id, pageSize, (page - 1) * pageSize]
        )
      ).rows;
      res.json(envelope(items, page, pageSize, total));
    })
  );

  // ---- 8. POST /api/v1/bookings ----
  app.post(
    "/api/v1/bookings",
    wrap(async (req, res) => {
      const me = await memberFrom(req);
      if (!me) return res.status(401).json({ error: "unauthorized" });
      const body = req.body || {};
      const fields = [];
      const classId = Number(body.class_id);
      if (body.class_id === undefined || !Number.isInteger(classId) || classId <= 0) {
        fields.push({ field: "class_id", message: "must be a positive integer" });
      }
      if (fields.length) return res.status(422).json({ error: "validation_failed", fields });
      if (body.member_id !== undefined && Number(body.member_id) !== me.id) {
        return res.status(403).json({ error: "forbidden" });
      }
      if (me.status === "transferred") return res.status(403).json({ error: "member_transferred" });
      if (new Date(me.expires_at).getTime() <= Date.now()) {
        return res.status(403).json({ error: "membership_expired" });
      }
      // 旧缺陷：未校验 frozen / disabled
      const c = await pool.query(
        `SELECT c.id, c.capacity,
                (SELECT count(*)::int FROM legacy_bookings b WHERE b.class_id = c.id AND b.status = 'booked') AS booked
         FROM legacy_classes c WHERE c.id = $1`,
        [classId]
      );
      if (!c.rows[0]) return res.status(404).json({ error: "not_found" });
      if (c.rows[0].booked >= c.rows[0].capacity) return res.status(409).json({ error: "class_full" });

      const r = await pool.query(
        `INSERT INTO legacy_bookings (id, member_id, class_id, status, booked_at, source)
         VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM legacy_bookings), $1, $2, 'booked', now(), 'web')
         RETURNING id, member_id, class_id, status, booked_at`,
        [me.id, classId]
      );
      res.status(201).json(r.rows[0]);
    })
  );

  // ---- 9. DELETE /api/v1/bookings/:id ----
  app.delete(
    "/api/v1/bookings/:id",
    wrap(async (req, res) => {
      const me = await memberFrom(req);
      if (!me) return res.status(401).json({ error: "unauthorized" });
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: "not_found" });
      const b = await pool.query("SELECT id, member_id, status FROM legacy_bookings WHERE id = $1", [id]);
      if (!b.rows[0]) return res.status(404).json({ error: "not_found" });
      if (b.rows[0].member_id !== me.id) return res.status(403).json({ error: "forbidden" });
      if (b.rows[0].status !== "booked") return res.status(404).json({ error: "not_found" });
      await pool.query("UPDATE legacy_bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [id]);
      res.status(204).end();
    })
  );

  // 旧版 React 17 单页（UMD 由 node_modules 静态提供，无构建步骤）
  app.use("/vendor-react", express.static(path.join(__dirname, "node_modules", "react", "umd")));
  app.use("/vendor-react-dom", express.static(path.join(__dirname, "node_modules", "react-dom", "umd")));
  app.use(express.static(path.join(__dirname, "public")));
  app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

  return { app, pool };
}

if (require.main === module) {
  const { app } = createApp();
  app.listen(PORT, () => {
    console.log(`[legacy] gymhub legacy server on http://127.0.0.1:${PORT}`);
  });
}

module.exports = { createApp };
