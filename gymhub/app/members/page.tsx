import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function MembersPage() {
  const rows = await query<{
    id: number;
    member_no: string;
    name: string;
    level_code: string;
    status: string;
  }>("SELECT id, member_no, name, level_code, status FROM members ORDER BY id ASC LIMIT 20");
  return (
    <main>
      <h1>会员列表</h1>
      <table>
        <thead>
          <tr>
            <th>编号</th>
            <th>姓名</th>
            <th>会籍</th>
            <th>状态</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <td>{m.member_no}</td>
              <td>{m.name}</td>
              <td>{m.level_code}</td>
              <td>{m.status}</td>
              <td>
                <a href={`/members/${m.id}`}>详情</a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
