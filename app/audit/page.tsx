import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { AUDIT_ACTION_LABEL, STAFF_ROLE_LABEL, formatThaiDateTime, isStaffRole } from "@/lib/logic";
import { listAuditLogs } from "@/lib/service";

export const dynamic = "force-dynamic";

const ENTITY_OPTIONS = [
  { key: "", label: "ทุกหมวด" },
  { key: "booking", label: "การจอง" },
  { key: "room", label: "ห้องพักและแม่บ้าน" },
  { key: "receipt", label: "ใบเสร็จรับเงิน" },
  { key: "channel", label: "Agoda / Booking" },
  { key: "auth", label: "การเข้าสู่ระบบ" },
];

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ type?: string; q?: string }> }) {
  await requirePageUser(["manager"], "/audit");
  const { type = "", q = "" } = await searchParams;
  const logs = await listAuditLogs({ entityType: type || null, q: q.trim() || null, limit: 150 });
  const filtered = type !== "" || q !== "";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ประวัติการแก้ไข (Audit Log)</h1>
          <p className="page-sub">ตรวจสอบย้อนหลังว่าใครสร้าง แก้ไข ย้ายห้อง ยกเลิก เปลี่ยนสถานะ หรือออกใบเสร็จเมื่อไร</p>
        </div>
      </div>

      <form className="toolbar filter-bar" action="/audit">
        <input
          id="audit-q"
          name="q"
          className="search-input span-full"
          defaultValue={q}
          placeholder="ค้นหาชื่อพนักงาน / เลขห้อง / ชื่อแขก / รหัสการจอง"
        />
        <select id="audit-type" name="type" className="span-full" defaultValue={type} aria-label="หมวดกิจกรรม">
          {ENTITY_OPTIONS.map((o) => (
            <option key={o.key} value={o.key}>{o.label}</option>
          ))}
        </select>
        <button className="btn small primary">ค้นหา</button>
        {filtered ? (
          <Link className="btn small" href="/audit">ล้างตัวกรอง</Link>
        ) : (
          <span className="muted" style={{ justifySelf: "end" }}>{logs.length} รายการล่าสุด</span>
        )}
      </form>

      <div className="card" style={{ padding: 0 }}>
        {logs.length === 0 ? (
          <div className="empty" style={{ padding: 20 }}>
            ยังไม่มีประวัติกิจกรรมที่ตรงกับเงื่อนไข
          </div>
        ) : (
          <table className="rtable">
            <thead>
              <tr>
                <th>เวลา</th>
                <th>ผู้ดำเนินการ</th>
                <th>กิจกรรม</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => {
                const roleLabel = isStaffRole(l.actorRole)
                  ? STAFF_ROLE_LABEL[l.actorRole]
                  : l.actorRole === "guest"
                    ? "ลูกค้า"
                    : "ระบบ";
                const linkHref =
                  l.entityType === "booking" && l.entityId
                    ? `/bookings/${l.entityId}`
                    : l.entityType === "receipt" && l.entityId
                      ? `/receipts/${l.entityId}`
                      : null;
                return (
                  <tr key={l.id}>
                    <td className="cell-head small muted" data-label="" style={{ whiteSpace: "nowrap" }}>
                      <span>{formatThaiDateTime(l.createdAt, "short")}</span>
                      <span className="badge checked_out mobile-only-badge" style={{ marginLeft: "auto" }}>
                        {AUDIT_ACTION_LABEL[l.action] ?? l.action}
                      </span>
                    </td>
                    <td data-label="ผู้ดำเนินการ">
                      <div>
                        <b>{l.actorName}</b>
                        <div className="muted small">{roleLabel} · {l.actorUsername}</div>
                      </div>
                    </td>
                    <td className="hide-on-mobile" data-label="กิจกรรม">
                      <span className="badge checked_out">{AUDIT_ACTION_LABEL[l.action] ?? l.action}</span>
                    </td>
                    <td className="cell-note" data-label="รายละเอียด">
                      <span>
                        {l.summary}
                        {linkHref && (
                          <>
                            {" · "}
                            <Link href={linkHref} className="small">ดูรายการ →</Link>
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
