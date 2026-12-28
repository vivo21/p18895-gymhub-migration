// 页面数据访问层（alt 实现：服务端组件只调这里，不直接拼 SQL）。
import { query } from "./db";

export type PageMember = {
  id: number;
  member_no: string;
  name: string;
  level_code: string;
  level_name: string;
  home_store_id: number;
  status: string;
  expires_at: Date;
};

export type PageBooking = {
  id: number;
  class_name: string;
  starts_at: Date;
  status: string;
};

export async function loadMemberForPage(id: number): Promise<PageMember | null> {
  const rows = await query<PageMember>(
    `SELECT m.id, m.member_no, m.name, m.level_code, p.name AS level_name,
            m.home_store_id, m.status, m.expires_at
     FROM members m JOIN plans p ON p.code = m.level_code
     WHERE m.id = $1`,
    [id]
  );
  return rows[0] ?? null;
}

export async function loadMemberBookingsForPage(id: number): Promise<PageBooking[]> {
  return query<PageBooking>(
    `SELECT b.id, c.name AS class_name, c.starts_at, b.status
     FROM bookings b JOIN classes c ON c.id = b.class_id
     WHERE b.member_id = $1
     ORDER BY c.starts_at ASC, b.id ASC
     LIMIT 50`,
    [id]
  );
}
