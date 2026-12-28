import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GymHub 会员中心",
  description: "连锁健身房会员、课程与预约管理"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <header className="site-header">
          <a href="/">GymHub 会员中心</a>
          <nav>
            <a href="/members">会员</a>
            <a href="/login">登录</a>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
