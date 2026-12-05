"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ClientError } from "@/lib/client";
import { validateNewPassword, type FieldErrors } from "@/lib/logic";

export default function ChangePasswordForm({ username, home }: { username: string; home: string }) {
  const router = useRouter();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const fields: FieldErrors = {};
    if (!currentPassword) fields.currentPassword = "กรุณากรอกรหัสผ่านปัจจุบัน";
    const nextError = validateNewPassword(newPassword, username);
    if (nextError) fields.newPassword = nextError;
    if (!nextError && confirm !== newPassword) fields.confirm = "รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน";
    setErrors(fields);
    if (Object.keys(fields).length) return;

    setPending(true);
    try {
      await api("POST", "/api/auth/password", { currentPassword, newPassword });
      router.push(home);
      router.refresh();
    } catch (err) {
      if (err instanceof ClientError) {
        setError(err.message);
        setErrors(err.fields ?? {});
      } else setError("เปลี่ยนรหัสผ่านไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    try {
      await api("POST", "/api/auth/logout");
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  const fieldError = (k: string) => errors[k] && <span className="field-error">{errors[k]}</span>;

  return (
    <form onSubmit={onSubmit} className="form" style={{ maxWidth: "none" }} noValidate>
      {error && <div className="alert error" role="alert" style={{ marginBottom: 0 }}>{error}</div>}
      <label>
        รหัสผ่านปัจจุบัน
        <input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} aria-invalid={!!errors.currentPassword} />
        {fieldError("currentPassword")}
      </label>
      <label>
        รหัสผ่านใหม่
        <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNext(e.target.value)} aria-invalid={!!errors.newPassword} />
        {fieldError("newPassword")}
      </label>
      <label>
        ยืนยันรหัสผ่านใหม่
        <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={!!errors.confirm} />
        {fieldError("confirm")}
      </label>
      <button type="submit" className="btn primary" disabled={pending} style={{ width: "100%" }}>
        {pending ? "กำลังบันทึก…" : "บันทึกรหัสผ่านใหม่"}
      </button>
      <button type="button" className="btn" onClick={logout} style={{ width: "100%" }}>
        ออกจากระบบ
      </button>
    </form>
  );
}
