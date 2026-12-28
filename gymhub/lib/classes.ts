// 课程列表（alt 实现：先校验全部过滤条件再查库）。
import { badRequest, envelope, parsePaging } from "./api";
import { query } from "./db";

export async function listClasses(params: URLSearchParams) {
  const { page, pageSize, fields } = parsePaging(params);
  const storeRaw = params.get("store_id");
  let storeId: number | null = null;
  if (storeRaw !== null) {
    if (!/^\d+$/.test(storeRaw) || Number(storeRaw) < 1) {
      fields.push({ field: "store_id", message: "must be an integer >= 1" });
    } else {
      storeId = Number(storeRaw);
    }
  }
  if (fields.length) throw badRequest(fields);

  const where = storeId === null ? "" : "WHERE c.store_id = $1";
  const args = storeId === null ? [] : [storeId];
  const total = (await query<{ c: number }>(`SELECT count(*)::int AS c FROM classes c ${where}`, args))[0].c;
  const items = await query(
    `SELECT c.id, c.code, c.name, c.store_id, c.coach, c.starts_at, c.duration_min,
            c.capacity, c.booked, GREATEST(c.capacity - c.booked, 0) AS remaining
     FROM classes c ${where}
     ORDER BY c.starts_at ASC, c.id ASC
     LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
    [...args, pageSize, (page - 1) * pageSize]
  );
  return envelope(items, page, pageSize, total);
}
