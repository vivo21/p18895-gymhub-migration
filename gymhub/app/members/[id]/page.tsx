import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { SESSION_COOKIE, memberFromToken } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

type MemberRow = {
  id: number;
  member_no: string;
  name: string;
  level_code: string;
  level_name: string;
  home_store_id: number;
  status: string;
  expires_at: Date;
};

export default async function MemberDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const numeric = Number(id);
  if (!Number.isInteger(numeric) || numeric <= 0) notFound();

  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const me = await memberFromToken(token);
  if (!me) redirect(`/login?next=${encodeURIComponent(`/members/${numeric}`)}`);

  const rows = await query<MemberRow>(
    `SELECT m.id, m.member_no, m.name, m.level_code, p.name AS level_name,
            m.home_store_id, m.status, m.expires_at
     FROM members m JOIN plans p ON p.code = m.level_code
     WHERE m.id = $1`,
    [numeric]
  );
  const member = rows[0];
  if (!member) notFound();

  const bookings =
    sp.tab === "bookings"
      ? await query<{ id: number; class_name: string; starts_at: Date; status: string }>(
          `SELECT b.id, c.name AS class_name, c.starts_at, b.status
           FROM bookings b JOIN classes c ON c.id = b.class_id
           WHERE b.member_id = $1
           ORDER BY c.starts_at ASC, b.id ASC
           LIMIT 50`,
          [numeric]
        )
      : null;

  return (
    <main>
      <h1>{member.name} 的会员中心</h1>
      <div className="card" data-testid="member-card">
        <p>会员编号：{member.member_no}</p>
        <p>
          会籍：<span data-testid="member-level">{member.level_name}</span>
        </p>
        <p>
          到期日：
          <span data-testid="member-expiry">{new Date(member.expires_at).toISOString().slice(0, 10)}</span>
        </p>
        <p>状态：{member.status}</p>
      </div>
      {bookings ? (
        <section>
          <h2>我的预约</h2>
          <ul>
            {bookings.map((b) => (
              <li key={b.id}>
                {b.class_name} · {new Date(b.starts_at).toISOString().slice(0, 10)} · {b.status}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p>
          <a href={`/members/${member.id}?tab=bookings`}>查看我的预约</a>
        </p>
      )}
    </main>
  );
}
