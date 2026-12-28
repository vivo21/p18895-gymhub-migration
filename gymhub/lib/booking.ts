import { query } from "./db";
import { ApiError } from "./api";

function ymd(d: Date | string): string {
  return new Date(d).toISOString().slice(0, 10).replace(/-/g, "");
}

export async function createBooking(memberId: number, body: Record<string, any>) {
  const classId = Number(body.class_id);
  if (!Number.isInteger(classId) || classId <= 0) throw new ApiError(400, "invalid_body");
  if (body.member_id !== undefined && Number(body.member_id) !== memberId) {
    throw new ApiError(403, "forbidden");
  }

  const m = await query<{ id: number; status: string; expires_at: Date }>(
    "SELECT id, status, expires_at FROM members WHERE id = $1",
    [memberId]
  );
  if (!m[0]) throw new ApiError(404, "not_found");
  if (m[0].status === "transferred") throw new ApiError(403, "member_transferred");
  if (new Date(m[0].expires_at).getTime() <= Date.now()) {
    throw new ApiError(403, "membership_expired");
  }

  const c = await query<{ id: number; capacity: number; booked: number }>(
    "SELECT id, capacity, booked FROM classes WHERE id = $1",
    [classId]
  );
  if (!c[0]) throw new ApiError(404, "not_found");
  if (c[0].booked >= c[0].capacity) throw new ApiError(409, "class_full");

  const rows = await query(
    `INSERT INTO bookings (member_id, class_id, status, booked_at, source)
     VALUES ($1, $2, 'booked', now(), 'web')
     RETURNING id, member_id, class_id, status, booked_at`,
    [memberId, classId]
  );
  await query("UPDATE classes SET booked = booked + 1 WHERE id = $1", [classId]);
  return { ...rows[0], message: "booked" };
}

export async function cancelBooking(memberId: number, bookingId: number) {
  const rows = await query<{ id: number; member_id: number; class_id: number; status: string }>(
    "SELECT id, member_id, class_id, status FROM bookings WHERE id = $1",
    [bookingId]
  );
  if (!rows[0]) throw new ApiError(404, "not_found");
  if (rows[0].member_id !== memberId) throw new ApiError(403, "forbidden");
  if (rows[0].status !== "booked") throw new ApiError(404, "not_found");

  await query("UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [bookingId]);
  await query("UPDATE classes SET booked = GREATEST(booked - 1, 0) WHERE id = $1", [rows[0].class_id]);
  return { ok: true };
}

export async function transferMembership(fromId: number, body: Record<string, any>) {
  const toId = Number(body.to_member_id);
  if (!Number.isInteger(toId) || toId <= 0) throw new ApiError(400, "invalid_body");
  if (toId === fromId) throw new ApiError(400, "invalid_body");

  const from = (
    await query<{ id: number; status: string; level_code: string; expires_at: Date }>(
      "SELECT id, status, level_code, expires_at FROM members WHERE id = $1",
      [fromId]
    )
  )[0];
  const to = (
    await query<{ id: number; status: string }>("SELECT id, status FROM members WHERE id = $1", [toId])
  )[0];
  if (!from || !to) throw new ApiError(404, "not_found");
  if (to.status !== "active") throw new ApiError(409, "target_not_active");

  await query("UPDATE members SET status = 'transferred' WHERE id = $1", [from.id]);
  await query("UPDATE members SET level_code = $1, expires_at = $2 WHERE id = $3", [
    from.level_code,
    from.expires_at,
    to.id
  ]);
  const t = await query<{ id: number }>(
    `INSERT INTO transfers (from_member_id, to_member_id, level_code, expires_at)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [from.id, to.id, from.level_code, from.expires_at]
  );
  return {
    from_member_id: from.id,
    to_member_id: to.id,
    status: "transferred",
    level_code: from.level_code,
    expires_at: from.expires_at,
    transfer_id: t[0].id
  };
}

export async function runReminders(asOfRaw: string | null) {
  const asOf = asOfRaw ? new Date(asOfRaw) : new Date();
  if (Number.isNaN(asOf.getTime())) throw new ApiError(400, "invalid_body");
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
    const { sendSms } = await import("./notify");
    sendSms(m.id, `会籍将于 ${ymd(m.expires_at)} 到期`);
    await query(
      `INSERT INTO reminders (member_id, kind, dedupe_key, sent_at)
       VALUES ($1, 'expiry', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
      [m.id, key, asOf]
    );
    sent++;
  }
  return { as_of: asOf.toISOString(), scanned: due.length, sent, skipped };
}
