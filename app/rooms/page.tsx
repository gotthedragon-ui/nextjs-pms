import Flash from "@/components/Flash";
import RoomRow from "@/components/RoomRow";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { ROOM_STATUS_LABEL, ROOM_TYPES } from "@/lib/logic";
import { listRooms } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function RoomsPage({ searchParams }: { searchParams: Promise<{ msg?: string; room?: string }> }) {
  await requirePageUser(["manager"], "/rooms");
  const { msg, room } = await searchParams;
  const rooms = await listRooms();
  const typeCounts = new Map<string, number>();
  for (const r of rooms) typeCounts.set(r.type, (typeCounts.get(r.type) ?? 0) + 1);
  const summary = [...typeCounts.entries()].map(([t, n]) => `${t} ${n}`).join(" · ");
  const allTypes = Array.from(new Set([...ROOM_TYPES.map((t) => t.type), ...typeCounts.keys()]));
  const cleanCount = rooms.filter((r) => r.status === "clean").length;
  const dirtyCount = rooms.filter((r) => r.status === "dirty").length;
  const oooCount = rooms.filter((r) => r.status === "out_of_order").length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>จัดการห้องพัก ({rooms.length} ห้อง)</h1>
          <p className="page-sub">
            {summary} — การปรับราคาจะมีผลเฉพาะการจองใหม่ (การจองเดิมยังคงราคาเดิม) และลบได้เฉพาะห้องที่ยังไม่เคยมีประวัติการจอง
          </p>
        </div>
      </div>
      <Flash msg={msg} room={room} />

      <div className="grid cols-4" style={{ marginBottom: 18 }}>
        <div className="card stat"><div className="label">ห้องพักทั้งหมด</div><div className="value">{rooms.length}</div></div>
        <div className="card stat"><div className="label">พร้อมรับแขก (สะอาด)</div><div className="value">{cleanCount}</div></div>
        <div className="card stat"><div className="label">รอทำความสะอาด</div><div className="value">{dirtyCount}</div></div>
        <div className="card stat"><div className="label">ปิดซ่อม</div><div className="value">{oooCount}</div></div>
      </div>

      <datalist id="room-types">
        {allTypes.map((t) => <option key={t} value={t} />)}
      </datalist>

      <div className="card" style={{ marginBottom: 18 }}>
        <h2>เพิ่มห้องใหม่</h2>
        <RoomRow />
      </div>

      <div className="card" style={{ padding: 0 }}>
        <table className="rtable">
          <thead>
            <tr><th>ห้อง</th><th>สถานะ</th><th>เลขห้อง / ประเภท / ราคาต่อคืน (บาท)</th></tr>
          </thead>
          <tbody>
            {rooms.map((r) => (
              <tr key={r.id}>
                <td className="cell-head" data-label="">
                  <RoomTag number={r.number} muted={r.status === "out_of_order"} />
                </td>
                <td data-label="สถานะ"><span className={`badge ${r.status}`}>{ROOM_STATUS_LABEL[r.status]}</span></td>
                <td className="cell-editor" data-label="">
                  <RoomRow id={r.id} number={r.number} type={r.type} rate={r.rate} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
