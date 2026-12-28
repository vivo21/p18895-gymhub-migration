import { adaptMemberPage } from "@/lib/legacy-adapter";
import { listMembers } from "@/lib/members";

export const dynamic = "force-dynamic";

export default async function MembersPage() {
  const sp = new URLSearchParams({ page: "1", page_size: "20" });
  const page = adaptMemberPage(await listMembers(sp));
  const rows = page.items as Array<{
    id: number;
    member_no: string;
    name: string;
    level_code: string;
    status: string;
  }>;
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
