"use client";

import { useState } from "react";

export default function LoginForm({ next }: { next: string }) {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const r = await fetch("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone, password })
    });
    if (r.ok) {
      const target = next.startsWith("/") && !next.startsWith("//") ? next : "/members";
      window.location.href = target;
    } else {
      setError("手机号或密码不正确");
    }
  }

  return (
    <form onSubmit={submit} method="post" action="/api/v1/auth/login">
      <label>
        手机号
        <input name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} required />
      </label>
      <label>
        密码
        <input
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      <input type="hidden" name="next" value={next} />
      <button type="submit">登录</button>
      {error ? <p role="alert">{error}</p> : null}
    </form>
  );
}
