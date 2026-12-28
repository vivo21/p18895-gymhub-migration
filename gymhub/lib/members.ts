import { query } from "./db";
import { ApiError } from "./api";

export type MemberListItem = {
  id: number;
  member_no: string;
  name: string;
  phone: string;
  level_code: string;
  store_name: string;
  home_store_id: number;
  status: string;
  expires_at: Date;
};

export async function listMembers(params: URLSearchParams) {
  const page = Number(params.get("page") || 1) || 1;
  const pageSize = Number(params.get("page_size") || 20) || 20;
  const storeId = params.get("store_id");
  const where = storeId ? "WHERE m.home_store_id = $1" : "";
  const args: unknown[] = storeId ? [Number(storeId)] : [];

  const totalRows = await query<{ c: number }>(
    `SELECT count(*)::int AS c FROM members m ${where}`,
    args
  );
  const total = totalRows[0].c;
  const rows = await query<Omit<MemberListItem, "store_name">>(
    `SELECT m.id, m.member_no, m.name, m.phone, m.level_code, m.home_store_id, m.status, m.expires_at
     FROM members m ${where}
     ORDER BY m.name ASC, m.id ASC
     LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
    [...args, pageSize, (page - 1) * pageSize]
  );

  const items: MemberListItem[] = [];
  for (const r of rows) {
    const s = await query<{ name: string }>("SELECT name FROM stores WHERE id = $1", [r.home_store_id]);
    items.push({ ...r, store_name: s[0]?.name ?? "" });
  }
  return { items, page, page_size: pageSize, total };
}

export async function getMember(id: number) {
  const rows = await query(
    `SELECT m.id, m.member_no, m.name, m.phone, m.email, m.level_code, p.name AS level_name,
            m.home_store_id, m.status, m.expires_at, m.joined_at,
            (SELECT count(*)::int FROM bookings b WHERE b.member_id = m.id) AS bookings_count
     FROM members m JOIN plans p ON p.code = m.level_code
     WHERE m.id = $1`,
    [id]
  );
  if (!rows[0]) throw new ApiError(404, "not_found");
  return rows[0];
}

export async function listMemberBookings(memberId: number, params: URLSearchParams) {
  const m = await query<{ id: number }>("SELECT id FROM members WHERE id = $1", [memberId]);
  if (!m[0]) throw new ApiError(404, "not_found");
  const page = Number(params.get("page") || 1) || 1;
  const pageSize = Number(params.get("page_size") || 20) || 20;

  const totalRows = await query<{ c: number }>(
    "SELECT count(*)::int AS c FROM bookings WHERE member_id = $1",
    [memberId]
  );
  const total = totalRows[0].c;
  const items = await query(
    `SELECT b.id, b.class_id, c.name AS class_name, c.starts_at, b.status, b.booked_at
     FROM bookings b JOIN classes c ON c.id = b.class_id
     WHERE b.member_id = $1
     ORDER BY c.starts_at ASC, b.id ASC
     LIMIT $2 OFFSET $3`,
    [memberId, pageSize, (page - 1) * pageSize]
  );
  return { items, page, page_size: pageSize, total };
}
