// 会员查询（alt 实现：列表用窗口函数一次带出总数；越界页再补一条 count）。
import { ApiError, badRequest, envelope, parsePaging } from "./api";
import { query } from "./db";

export async function listMembers(params: URLSearchParams) {
  const { page, pageSize, fields } = parsePaging(params);
  const args: unknown[] = [];
  const conds: string[] = [];

  const storeRaw = params.get("store_id");
  if (storeRaw !== null) {
    if (!/^\d+$/.test(storeRaw) || Number(storeRaw) < 1) {
      fields.push({ field: "store_id", message: "must be an integer >= 1" });
    } else {
      args.push(Number(storeRaw));
      conds.push(`m.home_store_id = $${args.length}`);
    }
  }
  const qRaw = params.get("q");
  if (qRaw !== null) {
    const q = qRaw.trim();
    if (q.length > 50) fields.push({ field: "q", message: "must be at most 50 characters" });
    else if (q.length > 0) {
      args.push(`%${q}%`);
      const p = `$${args.length}`;
      conds.push(`(m.name ILIKE ${p} OR m.member_no ILIKE ${p} OR m.phone ILIKE ${p})`);
    }
  }
  if (fields.length) throw badRequest(fields);
  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";

  const rows = await query<Record<string, any>>(
    `SELECT m.id, m.member_no, m.name, m.phone, m.level_code, p.name AS level_name,
            m.home_store_id, m.status, m.expires_at,
            COUNT(*) OVER () AS __total
     FROM members m JOIN plans p ON p.code = m.level_code
     ${where}
     ORDER BY m.id ASC
     LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
    [...args, pageSize, (page - 1) * pageSize]
  );
  let total: number;
  if (rows.length > 0) {
    total = Number(rows[0].__total);
  } else {
    total = (await query<{ c: number }>(`SELECT count(*)::int AS c FROM members m ${where}`, args))[0].c;
  }
  const items = rows.map(({ __total, ...rest }) => rest);
  return envelope(items, page, pageSize, total);
}

export async function getMember(id: number) {
  const rows = await query(
    `SELECT m.id, m.member_no, m.name, m.phone, m.email, m.level_code, p.name AS level_name,
            m.home_store_id, m.status, m.expires_at, m.joined_at
     FROM members m JOIN plans p ON p.code = m.level_code
     WHERE m.id = $1`,
    [id]
  );
  if (!rows[0]) throw new ApiError(404, "not_found");
  const cnt = (
    await query<{ c: number }>("SELECT count(*)::int AS c FROM bookings WHERE member_id = $1", [id])
  )[0].c;
  return { ...rows[0], bookings_count: cnt };
}

export async function listMemberBookings(memberId: number, params: URLSearchParams) {
  const { page, pageSize, fields } = parsePaging(params);
  if (fields.length) throw badRequest(fields);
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
