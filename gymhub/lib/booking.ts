import { ApiError, type FieldError, validationError } from "./api";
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
  if (fields.length) throw validationError(fields);
  if (body.member_id !== undefined && Number(body.member_id) !== memberId) {
    throw new ApiError(403, "forbidden");
  }

  // 状态校验与名额扣减放在同一事务：会员行加锁后判定，课程行用条件更新扣名额，
  // 任一环节失败整体回滚，不会出现「占了名额但约课失败」。
  return withTx(async (c) => {
    const m = (
      await txQuery<{ id: number; status: string; expires_at: Date }>(
        c,
        "SELECT id, status, expires_at FROM members WHERE id = $1 FOR UPDATE",
        [memberId]
      )
    )[0];
    if (!m) throw new ApiError(404, "not_found");
    if (m.status === "frozen") throw new ApiError(403, "member_frozen");
    if (m.status === "transferred") throw new ApiError(403, "member_transferred");
    if (m.status !== "active") throw new ApiError(403, "member_inactive");
    if (new Date(m.expires_at).getTime() <= Date.now()) {
      throw new ApiError(403, "membership_expired");
    }

    const seat = await txQuery<{ id: number }>(
      c,
      "UPDATE classes SET booked = booked + 1 WHERE id = $1 AND booked < capacity RETURNING id",
      [classId]
    );
    if (!seat[0]) {
      const exists = await txQuery<{ id: number }>(c, "SELECT id FROM classes WHERE id = $1", [classId]);
      if (!exists[0]) throw new ApiError(404, "not_found");
      throw new ApiError(409, "class_full");
    }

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

    await txQuery(c, "UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [
      bookingId
    ]);
    await txQuery(c, "UPDATE classes SET booked = GREATEST(booked - 1, 0) WHERE id = $1", [b.class_id]);
  });
}

export async function transferMembership(fromId: number, body: Record<string, any>) {
  const toId = Number(body.to_member_id);
  if (!Number.isInteger(toId) || toId <= 0 || toId === fromId) {
    throw validationError([
      { field: "to_member_id", message: "must be a positive integer different from the current member" }
    ]);
  }

  // 并发转卡只成一张：先锁目标行，再对转出方做条件更新（status='active' 才算成功），
  // 影响行数为 0 说明已被其他请求转走，直接 409。
  return withTx(async (c) => {
    const to = (
      await txQuery<{ id: number; status: string }>(
        c,
        "SELECT id, status FROM members WHERE id = $1 FOR UPDATE",
        [toId]
      )
    )[0];
    if (!to) throw new ApiError(404, "not_found");

    const from = (
      await txQuery<{ id: number; status: string; level_code: string; expires_at: Date }>(
        c,
        "SELECT id, status, level_code, expires_at FROM members WHERE id = $1 FOR UPDATE",
        [fromId]
      )
    )[0];
    if (!from) throw new ApiError(404, "not_found");
    if (to.status !== "active") throw new ApiError(409, "target_not_active");

    const won = await txQuery<{ id: number }>(
      c,
      "UPDATE members SET status = 'transferred' WHERE id = $1 AND status = 'active' RETURNING id",
      [fromId]
    );
    if (!won[0]) throw new ApiError(409, "not_transferable");

    await txQuery(c, "UPDATE members SET level_code = $1, expires_at = $2 WHERE id = $3", [
      from.level_code,
      from.expires_at,
      toId
    ]);
    const t = await txQuery<{ id: number }>(
      c,
      `INSERT INTO transfers (from_member_id, to_member_id, level_code, expires_at)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [fromId, toId, from.level_code, from.expires_at]
    );
    return {
      from_member_id: fromId,
      to_member_id: toId,
      status: "transferred",
      level_code: from.level_code,
      expires_at: from.expires_at,
      transfer_id: t[0].id
    };
  });
}

// 到期提醒：先以 dedupe_key 抢占提醒记录（唯一键冲突即视为已发过，跳过），
// 抢到才真正发短信，保证同一会员同一到期日只发一次。
export async function runReminders(asOfRaw: string | null) {
  const asOf = asOfRaw ? new Date(asOfRaw) : new Date();
  if (Number.isNaN(asOf.getTime())) {
    throw validationError([{ field: "as_of", message: "must be an ISO timestamp" }]);
  }
  const until = new Date(asOf.getTime() + 7 * 86400000);

  const due = await query<{ id: number; expires_at: Date }>(
    `SELECT id, expires_at FROM members
     WHERE status = 'active' AND expires_at >= $1 AND expires_at <= $2
     ORDER BY id ASC`,
    [asOf, until]
  );

  let sent = 0;
  let skipped = 0;
  for (const m of due) {
    const key = `expiry:${m.id}:${ymd(m.expires_at)}`;
    const claimed = await query<{ id: number }>(
      `INSERT INTO reminders (member_id, kind, dedupe_key, sent_at)
       VALUES ($1, 'expiry', $2, $3)
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING id`,
      [m.id, key, asOf]
    );
    if (claimed[0]) {
      sendSms(m.id, `会籍将于 ${ymd(m.expires_at)} 到期`);
      sent++;
    } else {
      skipped++;
    }
  }
  return { as_of: asOf.toISOString(), scanned: due.length, sent, skipped };
}
