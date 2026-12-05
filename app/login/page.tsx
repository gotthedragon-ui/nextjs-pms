import { redirect } from "next/navigation";
import LoginForm, { type DemoAccount } from "@/components/LoginForm";
import { getSessionUser } from "@/lib/auth";
import { homePathForRole } from "@/lib/logic";

export const dynamic = "force-dynamic";

// Dev-only quick-login buttons. Kept on the server so the test password is never in the production JS bundle.
const DEMO_ACCOUNTS: DemoAccount[] = [
  { username: "manager", password: "1234", role: "manager", title: "ผู้จัดการ", desc: "เข้าได้ทุกหน้า: รายงานรายได้ ส่งออก Excel จัดการห้องพัก และประวัติแก้ไข" },
  { username: "frontdesk", password: "1234", role: "reception", title: "พนักงานต้อนรับ", desc: "หน้าแรก ผังห้อง จอง/เช็คอิน/เช็คเอาท์ ใบเสร็จ แม่บ้าน และ Agoda/Booking" },
  { username: "housekeeping", password: "1234", role: "housekeeping", title: "แม่บ้าน", desc: "เปิดหน้างานแม่บ้านเรียลไทม์ กดทำเสร็จและแจ้งซ่อมห้องพัก" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await getSessionUser();
  if (user) {
    redirect(user.mustChangePassword ? "/account/password" : homePathForRole(user.role));
  }
  const { next } = await searchParams;
  const showDemo = process.env.NODE_ENV !== "production";
  return <LoginForm nextPath={typeof next === "string" ? next : undefined} demoAccounts={showDemo ? DEMO_ACCOUNTS : []} />;
}
