"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ClientError } from "@/lib/client";
import { STAFF_ROLE_LABEL, safeNextPath, type SessionUser, type StaffRole } from "@/lib/logic";

export interface DemoAccount {
  username: string;
  password: string;
  role: StaffRole;
  title: string;
  desc: string;
}

/** demoAccounts is passed only outside production (see app/login/page.tsx), so test passwords never ship to real users. */
export default function LoginForm({ nextPath, demoAccounts = [] }: { nextPath?: string; demoAccounts?: DemoAccount[] }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function doLogin(u: string, p: string) {
    setError("");
    if (!u.trim() || !p) {
      setError("กรุณากรอกชื่อผู้ใช้และรหัสผ่าน");
      return;
    }
    setPending(true);
    try {
      const user = await api<SessionUser>("POST", "/api/auth/login", { username: u.trim(), password: p });
      router.push(user.mustChangePassword ? "/account/password" : safeNextPath(nextPath, user.role));
      router.refresh();
    } catch (e) {
      setError(e instanceof ClientError ? e.message : "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setPending(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void doLogin(username, password);
  }

  return (
    <div className="login-wrap">
      <div className="card login-card">
        <div className="login-head">
          <div className="login-brand">BUTIK HOTEL · Mini PMS</div>
          <h1>เข้าสู่ระบบพนักงาน</h1>
          <p className="page-sub">ระบบจัดการห้องพัก BUTIK HOTEL · แยกสิทธิ์การใช้งานตามตำแหน่ง</p>
        </div>

        <form onSubmit={onSubmit} className="form" style={{ maxWidth: "none" }} noValidate>
          {error && <div className="alert error" role="alert" style={{ marginBottom: 0 }}>{error}</div>}
          <label htmlFor="login-username">
            ชื่อผู้ใช้
            <input
              id="login-username"
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              placeholder="เช่น manager, frontdesk หรือ housekeeping"
              required
            />
          </label>
          <label htmlFor="login-password">
            รหัสผ่าน
            <input
              id="login-password"
              name="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="กรอกรหัสผ่าน"
              required
            />
          </label>
          <button type="submit" className="btn primary" disabled={pending} style={{ width: "100%" }}>
            {pending ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}
          </button>
        </form>

        {demoAccounts.length > 0 && (
        <div className="login-demo">
          <div className="muted small" style={{ marginBottom: 8 }}>
            <b>บัญชีพนักงานสำหรับทดสอบระบบ</b> (แสดงเฉพาะโหมดพัฒนา · คลิกเพื่อเข้าใช้งานทันที)
          </div>
          <div className="login-demo-list">
            {demoAccounts.map((acc) => (
              <button
                key={acc.username}
                type="button"
                className="login-demo-btn"
                disabled={pending}
                onClick={() => {
                  setUsername(acc.username);
                  setPassword(acc.password);
                  void doLogin(acc.username, acc.password);
                }}
              >
                <div className="actions" style={{ justifyContent: "space-between", width: "100%" }}>
                  <b>{acc.title}</b>
                  <span className="badge confirmed">{STAFF_ROLE_LABEL[acc.role]}</span>
                </div>
                <div className="muted small" style={{ marginTop: 4 }}>
                  ชื่อผู้ใช้: <code>{acc.username}</code> · {acc.desc}
                </div>
              </button>
            ))}
          </div>
        </div>
        )}

        <div className="login-footer">
          <span className="muted small">สำหรับลูกค้าที่ต้องการจองห้องพัก</span>
          <Link href="/book" className="small">ไปหน้าจองห้องพักโดยตรง →</Link>
        </div>
      </div>
    </div>
  );
}
