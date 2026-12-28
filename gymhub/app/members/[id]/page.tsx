import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { SESSION_COOKIE, memberFromToken } from "@/lib/auth";
import { loadMemberBookingsForPage, loadMemberForPage } from "@/lib/queries";

export const dynamic = "force-dynamic";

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

  const jar = await cookies();
  const viewer = await memberFromToken(jar.get(SESSION_COOKIE)?.value);
  if (!viewer) redirect(`/login?next=${encodeURIComponent(`/members/${numeric}`)}`);

  const member = await loadMemberForPage(numeric);
  if (!member) notFound();

  const bookings = sp.tab === "bookings" ? await loadMemberBookingsForPage(numeric) : null;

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
