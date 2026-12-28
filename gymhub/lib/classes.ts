import { envelope, parsePaging, validationError } from "./api";
import { query } from "./db";

export async function listClasses(params: URLSearchParams) {
  const { page, pageSize, fields } = parsePaging(params);
  const args: unknown[] = [];
  let where = "";
  const storeRaw = params.get("store_id");
  if (storeRaw !== null) {
    const sid = Number(storeRaw);
    if (!/^[0-9]+$/.test(storeRaw) || sid < 1) {
      fields.push({ field: "store_id", message: "must be an integer >= 1" });
    } else {
      args.push(sid);
      where = `WHERE c.store_id = $${args.length}`;
    }
  }
  if (fields.length) throw validationError(fields);

  const total = (
    await query<{ c: number }>(`SELECT count(*)::int AS c FROM classes c ${where}`, args)
  )[0].c;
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
