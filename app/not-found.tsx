import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card" style={{ maxWidth: 520, margin: "40px auto", textAlign: "center" }}>
      <h1>ไม่พบหน้าที่ต้องการ</h1>
      <p className="muted">รายการนี้อาจถูกลบไปแล้ว หรือลิงก์ไม่ถูกต้อง</p>
      <div className="actions" style={{ justifyContent: "center", marginTop: 16 }}>
        <Link href="/" className="btn primary">กลับหน้าแรก</Link>
        <Link href="/bookings" className="btn">ดูรายการจอง</Link>
        <Link href="/calendar" className="btn">ดูผังห้อง</Link>
      </div>
    </div>
  );
}
