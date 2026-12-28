// 预约/转卡/提醒（alt 实现：锁课程行扣名额；转卡用条件 UPDATE 抢占；提醒先查已发键再发）。
import { ApiError, badRequest, type FieldError } from "./api";
import { query, txQuery, withTx } from "./db";
import { sendSms } from "./notify";

function ymd(d: Date | string): string {
  return new Date(d).toISOString().slice(0, 10).replace(/-/g, "");
}

export async function createBooking(memberId: number, body: Record<string, any>) {
  const fields: FieldError[] = [];
  const classId = Number(body.class_id);
  if (body.class_id === undefined || !Number.isInteger(classId) || classId <= 0) {
    fields.push({ field: "class_id", message: "must be a positive integer" });
  }
  if (fields.length) throw badRequest(fields);
  if (body.member_id !== undefined && Number(body.member_id) !== memberId) {
    throw new ApiError(403, "forbidden");
  }

  return withTx(async (c) => {
    const course = (
      await txQuery<{ id: number; capacity: number; booked: number }>(
        c,
        "SELECT id, capacity, booked FROM classes WHERE id = $1 FOR UPDATE",
        [classId]
      )
    )[0];
    if (!course) throw new ApiError(404, "not_found");

    const member = (
      await txQuery<{ id: number; status: string; expires_at: Date }>(
        c,
        "SELECT id, status, expires_at FROM members WHERE id = $1",
        [memberId]
      )
    )[0];
    if (!member) throw new ApiError(404, "not_found");
    if (member.status === "frozen") throw new ApiError(403, "member_frozen");
    if (member.status === "transferred") throw new ApiError(403, "member_transferred");
    if (member.status !== "active") throw new ApiError(403, "member_inactive");
    if (new Date(member.expires_at).getTime() <= Date.now()) {
      throw new ApiError(403, "membership_expired");
    }
    if (course.booked >= course.capacity) throw new ApiError(409, "class_full");

    await txQuery(c, "UPDATE classes SET booked = booked + 1 WHERE id = $1", [classId]);
    const rows = await txQuery(
      c,
      `INSERT INTO bookings (member_id, class_id, status, booked_at, source)
       VALUES ($1, $2, 'booked', now(), 'web')
       RETURNING id, member_id, class_id, status, booked_at`,
      [memberId, classId]
    );
    return rows[0];
  });
}

export async function cancelBooking(memberId: number, bookingId: number): Promise<void> {
  await withTx(async (c) => {
    const b = (
      await txQuery<{ id: number; member_id: number; class_id: number; status: string }>(
        c,
        "SELECT id, member_id, class_id, status FROM bookings WHERE id = $1 FOR UPDATE",
        [bookingId]
      )
    )[0];
    if (!b) throw new ApiError(404, "not_found");
    if (b.member_id !== memberId) throw new ApiError(403, "forbidden");
    if (b.status !== "booked") throw new ApiError(404, "not_found");
    await txQuery(c, "UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [bookingId]);
    await txQuery(c, "UPDATE classes SET booked = GREATEST(booked - 1, 0) WHERE id = $1", [b.class_id]);
  });
}

export async function transferMembership(fromId: number, body: Record<string, any>) {
  const toId = Number(body.to_member_id);
  if (!Number.isInteger(toId) || toId <= 0 || toId === fromId) {
    throw badRequest([
      { field: "to_member_id", message: "must be a positive integer different from the current member" }
    ]);
  }

  // 条件 UPDATE 抢占转出方：只有 status='active' 的那一次能拿到行，其余并发请求影响 0 行 -> 409。
  return withTx(async (c) => {
    const taken = await txQuery<{ level_code: string; expires_at: Date }>(
      c,
      "UPDATE members SET status = 'transferred' WHERE id = $1 AND status = 'active' RETURNING level_code, expires_at",
      [fromId]
    );
    if (!taken[0]) {
      const exists = await txQuery<{ status: string }>(c, "SELECT status FROM members WHERE id = $1", [fromId]);
      if (!exists[0]) throw new ApiError(404, "not_found");
      throw new ApiError(409, "not_transferable");
    }
    const moved = await txQuery<{ id: number }>(
      c,
      "UPDATE members SET level_code = $1, expires_at = $2 WHERE id = $3 AND status = 'active' RETURNING id",
      [taken[0].level_code, taken[0].expires_at, toId]
    );
    if (!moved[0]) {
      const exists = await txQuery<{ status: string }>(c, "SELECT status FROM members WHERE id = $1", [toId]);
      if (!exists[0]) throw new ApiError(404, "not_found");
      throw new ApiError(409, "target_not_active");
    }
    const t = await txQuery<{ id: number }>(
      c,
      `INSERT INTO transfers (from_member_id, to_member_id, level_code, expires_at)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [fromId, toId, taken[0].level_code, taken[0].expires_at]
    );
    return {
      from_member_id: fromId,
      to_member_id: toId,
      status: "transferred",
      level_code: taken[0].level_code,
      expires_at: taken[0].expires_at,
      transfer_id: t[0].id
    };
  });
}

export async function runReminders(asOfRaw: string | null) {
  const asOf = asOfRaw ? new Date(asOfRaw) : new Date();
  if (Number.isNaN(asOf.getTime())) {
    throw badRequest([{ field: "as_of", message: "must be an ISO timestamp" }]);
  }
  const until = new Date(asOf.getTime() + 7 * 86400000);
  const due = await query<{ id: number; expires_at: Date }>(
    `SELECT id, expires_at FROM members
     WHERE status = 'active' AND expires_at >= $1 AND expires_at <= $2
     ORDER BY id ASC`,
    [asOf, until]
  );
  const keys = due.map((m) => `expiry:${m.id}:${ymd(m.expires_at)}`);
  const pending = keys.filter((k) => k.length > 0);
  const already = new Set(
    (
      await query<{ dedupe_key: string }>("SELECT dedupe_key FROM reminders WHERE dedupe_key = ANY($1::text[])", [
        pending
      ])
    ).map((r) => r.dedupe_key)
  );

  let sent = 0;
  let skipped = 0;
  for (let i = 0; i < due.length; i++) {
    const key = keys[i];
    if (already.has(key)) {
      skipped++;
      continue;
    }
    await query(
      "INSERT INTO reminders (member_id, kind, dedupe_key, sent_at) VALUES ($1, 'expiry', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING",
      [due[i].id, key, asOf]
    );
    sendSms(due[i].id, `会籍将于 ${ymd(due[i].expires_at)} 到期`);
    sent++;
  }
  return { as_of: asOf.toISOString(), scanned: due.length, sent, skipped };
}
