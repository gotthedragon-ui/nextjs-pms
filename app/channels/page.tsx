import Link from "next/link";
import ChannelSyncForm from "@/components/ChannelSyncForm";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { CHANNEL_LABEL, SYNC_RESULT_LABEL, formatThaiDate, formatThaiDateTime, type ChannelSyncLog } from "@/lib/logic";
import { listBookings, listChannelSyncLogs, listRoomICalTokens, listRooms } from "@/lib/service";

export const dynamic = "force-dynamic";

const LOG_BADGE: Record<ChannelSyncLog["result"], string> = {
  imported: "ok",
  duplicate: "checked_out",
  conflict: "conflict",
  error: "error",
};

export default async function ChannelsPage() {
  const user = await requirePageUser(["manager", "reception"], "/channels");
  const [rooms, activeBookings, logs] = await Promise.all([
    listRooms(),
    listBookings({ status: "active" }),
    listChannelSyncLogs(50),
  ]);

  const agodaActive = activeBookings.filter((b) => b.source === "agoda").length;
  const bookingComActive = activeBookings.filter((b) => b.source === "booking.com").length;
  const importedCount = logs.filter((l) => l.result === "imported").length;
  const conflictCount = logs.filter((l) => l.result === "conflict").length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>เชื่อมต่อ Agoda และ Booking.com</h1>
          <p className="page-sub">
            ซิงก์ตารางห้องว่างกับ Agoda และ Booking.com เพื่อป้องกันการจองซ้อน — ทุกการจองที่เข้ามาจะถูกตรวจวันว่างเทียบกับหน้าเคาน์เตอร์อัตโนมัติ
          </p>
        </div>
        {user.role === "manager" && <Link href="/reports" className="btn small">ดูสัดส่วนรายได้แยกช่องทาง</Link>}
      </div>

      <div className="grid cols-4" style={{ marginBottom: 18 }}>
        <Link href="/bookings?f=active">
          <div className="card stat">
            <div className="label">จองผ่าน Agoda</div>
            <div className="value">{agodaActive}</div>
          </div>
        </Link>
        <Link href="/bookings?f=active">
          <div className="card stat">
            <div className="label">จองผ่าน Booking.com</div>
            <div className="value">{bookingComActive}</div>
          </div>
        </Link>
        <div className="card stat">
          <div className="label">ดึงข้อมูลสำเร็จ</div>
          <div className="value">{importedCount}</div>
        </div>
        <div className="card stat">
          <div className="label">ชนกับห้องที่จองแล้ว (ป้องกันไว้)</div>
          <div className="value" style={conflictCount > 0 ? { color: "var(--dirty-ink)" } : undefined}>{conflictCount}</div>
        </div>
      </div>

      <ChannelSyncForm rooms={rooms} icalTokens={await listRoomICalTokens()} canRotate={user.role === "manager"} />

      <section className="card">
        <div className="card-head">
          <h2>ประวัติการรับข้อมูลและแจ้งเตือนจองซ้อน</h2>
          <span className="muted small">{logs.length} รายการล่าสุด</span>
        </div>
        {logs.length === 0 ? (
          <div className="empty">
            ยังไม่มีประวัติการรับข้อมูลจาก Agoda หรือ Booking.com · กดปุ่ม &quot;เติมข้อมูลตัวอย่าง&quot; ด้านบนเพื่อทดลองใช้งานได้ทันที
          </div>
        ) : (
          <table className="rtable">
            <thead>
              <tr>
                <th>เวลา</th>
                <th>เว็บไซต์</th>
                <th>ห้อง</th>
                <th>ผู้เข้าพัก / หมายเลขการจอง</th>
                <th>ช่วงเข้าพัก</th>
                <th>ผลลัพธ์</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="small muted" data-label="เวลา" style={{ whiteSpace: "nowrap" }}>{formatThaiDateTime(l.syncedAt, "short")}</td>
                  <td data-label="เว็บไซต์"><b>{CHANNEL_LABEL[l.channel]}</b></td>
                  <td data-label="ห้อง"><RoomTag number={l.roomNumber} /></td>
                  <td data-label="ผู้เข้าพัก">
                    <div>
                      {l.guestName}
                      {l.externalRef && <div className="muted small"><code>{l.externalRef}</code></div>}
                    </div>
                  </td>
                  <td data-label="ช่วงเข้าพัก" style={{ whiteSpace: "nowrap" }}>
                    {l.checkIn && l.checkOut ? `${formatThaiDate(l.checkIn)} – ${formatThaiDate(l.checkOut)}` : "-"}
                  </td>
                  <td data-label="ผลลัพธ์">
                    <span className={`badge ${LOG_BADGE[l.result]}`}>{SYNC_RESULT_LABEL[l.result]}</span>
                  </td>
                  <td className="small cell-note" data-label="รายละเอียด">{l.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
