import ChangePasswordForm from "@/components/ChangePasswordForm";
import { CHANGE_PASSWORD_PATH, requirePageUser } from "@/lib/auth";
import { MIN_PASSWORD_LENGTH, homePathForRole } from "@/lib/logic";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const user = await requirePageUser(undefined, CHANGE_PASSWORD_PATH);
  return (
    <div className="login-wrap">
      <div className="card login-card">
        <div className="login-head">
          <h1>{user.mustChangePassword ? "ตั้งรหัสผ่านใหม่ก่อนเริ่มใช้งาน" : "เปลี่ยนรหัสผ่าน"}</h1>
          <p className="page-sub">
            {user.displayName} ({user.username}) · รหัสผ่านใหม่ยาวอย่างน้อย {MIN_PASSWORD_LENGTH} ตัวอักษร และไม่มีชื่อผู้ใช้อยู่ในรหัส
          </p>
        </div>
        <ChangePasswordForm username={user.username} home={homePathForRole(user.role)} />
      </div>
    </div>
  );
}
