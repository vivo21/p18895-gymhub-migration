import { query } from "./db";

export async function listClasses(params: URLSearchParams) {
  const page = Number(params.get("page") || 1) || 1;
  const pageSize = Number(params.get("page_size") || 20) || 20;
  const storeId = params.get("store_id");
  const where = storeId ? "WHERE c.store_id = $1" : "";
  const args: unknown[] = storeId ? [Number(storeId)] : [];

  const totalRows = await query<{ c: number }>(
    `SELECT count(*)::int AS c FROM classes c ${where}`,
    args
  );
  const total = totalRows[0].c;
  const items = await query(
    `SELECT c.id, c.code, c.name, c.store_id, c.coach, c.starts_at, c.duration_min,
            c.capacity, c.booked, GREATEST(c.capacity - c.booked, 0) AS remaining
     FROM classes c ${where}
     ORDER BY c.starts_at ASC, c.id ASC
     LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
    [...args, pageSize, (page - 1) * pageSize]
  );
  return { items, page, page_size: pageSize, total };
}
