import { ApiError, envelope, parsePaging, validationError } from "./api";
import { query } from "./db";

export type MemberListItem = {
  id: number;
  memberNo: string;
  name: string;
  phone: string;
  level_code: string;
  level_name: string;
  home_store_id: number;
  status: string;
  expires_at: Date;
};

// 会员列表：两次查询（count + 明细），一次 JOIN 取会籍名，不做逐行查询与相关子查询。
export async function listMembers(params: URLSearchParams) {
  const { page, pageSize, fields } = parsePaging(params);
  const args: unknown[] = [];
  const conds: string[] = [];

  const storeRaw = params.get("store_id");
  if (storeRaw !== null) {
    const sid = Number(storeRaw);
    if (!/^[0-9]+$/.test(storeRaw) || sid < 1) {
      fields.push({ field: "store_id", message: "must be an integer >= 1" });
    } else {
      args.push(sid);
      conds.push(`m.home_store_id = $${args.length}`);
    }
  }
  const qRaw = params.get("q");
  if (qRaw !== null) {
    const q = qRaw.trim();
    if (q.length > 50) fields.push({ field: "q", message: "must be at most 50 characters" });
    else if (q) {
      args.push(`%${q}%`);
      conds.push(
        `(m.name ILIKE $${args.length} OR m.member_no ILIKE $${args.length} OR m.phone ILIKE $${args.length})`
      );
    }
  }
  if (fields.length) throw validationError(fields);
  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";

  const total = (
    await query<{ c: number }>(`SELECT count(*)::int AS c FROM members m ${where}`, args)
  )[0].c;
  const items = await query<MemberListItem>(
    `SELECT m.id, m.member_no AS "memberNo", m.name, m.phone, m.level_code AS "levelCode",
            p.name AS "levelName", m.home_store_id AS "homeStoreId", m.status,
            m.expires_at AS "expiresAt"
     FROM members m JOIN plans p ON p.code = m.level_code
     ${where}
     ORDER BY m.id ASC
     LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
    [...args, pageSize, (page - 1) * pageSize]
  );
  return envelope(items, page, pageSize, total);
}

export async function getMember(id: number) {
  const rows = await query(
    `SELECT m.id, m.member_no AS "memberNo", m.name, m.phone, m.email, m.level_code AS "levelCode",
            p.name AS "levelName", m.home_store_id AS "homeStoreId", m.status,
            m.expires_at AS "expiresAt", m.joined_at AS "joinedAt",
            (SELECT count(*)::int FROM bookings b WHERE b.member_id = m.id) AS "bookingsCount"
     FROM members m JOIN plans p ON p.code = m.level_code
     WHERE m.id = $1`,
    [id]
  );
  if (!rows[0]) throw new ApiError(404, "not_found");
  return rows[0];
}

export async function listMemberBookings(memberId: number, params: URLSearchParams) {
  const { page, pageSize, fields } = parsePaging(params);
  if (fields.length) throw validationError(fields);
  const m = await query<{ id: number }>("SELECT id FROM members WHERE id = $1", [memberId]);
  if (!m[0]) throw new ApiError(404, "not_found");

  const total = (
    await query<{ c: number }>("SELECT count(*)::int AS c FROM bookings WHERE member_id = $1", [memberId])
  )[0].c;
  const items = await query(
    `SELECT b.id, b.class_id, c.name AS class_name, c.starts_at, b.status, b.booked_at
     FROM bookings b JOIN classes c ON c.id = b.class_id
     WHERE b.member_id = $1
     ORDER BY c.starts_at ASC, b.id ASC
     LIMIT $2 OFFSET $3`,
    [memberId, pageSize, (page - 1) * pageSize]
  );
  return envelope(items, page, pageSize, total);
}
