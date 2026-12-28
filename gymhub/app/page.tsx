export default function HomePage() {
  return (
    <main>
      <h1>GymHub 会员中心</h1>
      <div className="card">
        <p>连锁健身房会员、会籍、课程与预约管理。</p>
        <ul>
          <li>
            <a href="/members">会员列表</a>
          </li>
          <li>
            <a href="/members/1">会员详情示例</a>
          </li>
          <li>
            <a href="/login">会员登录</a>
          </li>
        </ul>
      </div>
    </main>
  );
}
