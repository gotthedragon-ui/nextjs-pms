import Link from "next/link";
import ActionButton from "@/components/ActionButton";
import Flash from "@/components/Flash";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { ROOM_STATUS_LABEL, addDays, availableRooms, formatSource, formatThaiDate, nights, todayInBangkok, type Booking, type Room } from "@/lib/logic";
import { listBookings, listBookingsBetween, listRooms } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ msg?: string; room?: string; error?: string }> }) {
  await requirePageUser(["manager", "reception"], "/");
  const { msg, room, error } = await searchParams;
  const today = todayInBangkok();
  const tomorrow = addDays(today, 1);
  const [rooms, active, tonightBookings] = await Promise.all([
    listRooms(),
    listBookings({ status: "active" }),
    listBookingsBetween(today, tomorrow),
  ]);
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const arrivals = active.filter((b) => b.status === "confirmed" && b.checkIn <= today && b.checkOut > today);
  const departures = active.filter((b) => b.status === "checked_in" && b.checkOut <= today);
  const inHouse = active.filter((b) => b.status === "checked_in");
  const webToCall = active
    .filter((b) => b.source === "direct-web" && b.status === "confirmed" && !b.verifiedAt)
    .sort((x, y) => x.checkIn.localeCompare(y.checkIn));
  const inHouseRoomIds = new Set(inHouse.map((b) => b.roomId));
  const freeTonight = availableRooms(rooms, tonightBookings, { checkIn: today, checkOut: tomorrow });
  const cleanCount = rooms.filter((r) => r.status === "clean").length;
  const dirtyCount = rooms.filter((r) => r.status === "dirty").length;
  const oooCount = rooms.filter((r) => r.status === "out_of_order").length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>วันนี้ · {formatThaiDate(today)}</h1>
          <div className="status-strip">
            <span className="badge clean">สะอาด {cleanCount}</span>
            <Link href="/housekeeping" style={{ textDecoration: "none" }}>
              <span className="badge dirty">รอทำความสะอาด {dirtyCount}</span>
            </Link>
            {oooCount > 0 && <span className="badge out_of_order">ปิดซ่อม {oooCount}</span>}
            <span className="muted small">ทั้งหมด {rooms.length} ห้อง</span>
          </div>
        </div>
        <div className="actions">
          <Link href="/search" className="btn small">ค้นหาห้องว่าง</Link>
          <Link href="/calendar" className="btn small">ดูผังห้องพัก</Link>
          <Link href="/bookings/new" className="btn small primary">+ จองห้องใหม่</Link>
        </div>
      </div>
      <Flash msg={msg} room={room} error={error} />

      <div className="grid cols-4" style={{ marginBottom: 18 }}>
        <Stat label="รอเช็คอินวันนี้" value={arrivals.length} />
        <Stat label="รอเช็คเอาท์วันนี้" value={departures.length} />
        <Stat label="กำลังเข้าพัก" value={inHouse.length} href="/bookings?f=checked_in" />
        <Stat label="ห้องว่างคืนนี้" value={`${freeTonight.length} / ${rooms.length}`} href={`/search?checkIn=${today}&checkOut=${tomorrow}`} />
        <Stat label="รอทำความสะอาด" value={dirtyCount} href="/housekeeping" />
      </div>

      <div className="grid cols-2">
        <section className="card">
          <div className="card-head">
            <h2>แขกเข้าวันนี้</h2>
            <span className="muted small">{arrivals.length} รายการ</span>
          </div>
          <GuestTable rows={arrivals} roomById={roomById} inHouseRoomIds={inHouseRoomIds} kind="arrival" today={today} />
        </section>
        <section className="card">
          <div className="card-head">
            <h2>แขกออกวันนี้</h2>
            <span className="muted small">{departures.length} รายการ</span>
          </div>
          <GuestTable rows={departures} roomById={roomById} inHouseRoomIds={inHouseRoomIds} kind="departure" today={today} />
        </section>
      </div>

      {webToCall.length > 0 && (
        <section className="card" style={{ marginTop: 18 }}>
          <div className="card-head">
            <h2>จองผ่านเว็บ · รอโทรยืนยัน</h2>
            <span className="muted small">{webToCall.length} รายการ · โทรตามเบอร์ที่แขกให้ไว้ ถ้าติดต่อไม่ได้ให้ยกเลิกเพื่อคืนห้อง</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>ห้อง</th>
                <th>แขก</th>
                <th>เข้า – ออก</th>
                <th>จองเมื่อ</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {webToCall.map((b) => (
                <tr key={b.id}>
                  <td><RoomTag number={b.roomNumber} /></td>
                  <td>
                    <Link href={`/bookings/${b.id}`}>{b.guestName}</Link>
                    <div className="muted small">{b.contact}</div>
                  </td>
                  <td>{formatThaiDate(b.checkIn)} – {formatThaiDate(b.checkOut)}</td>
                  <td className="muted small">{formatThaiDate(b.createdAt.slice(0, 10))}</td>
                  <td style={{ textAlign: "right" }}>
                    <ActionButton url={`/api/bookings/${b.id}/verify`} className="btn small primary" flash="verified" room={b.roomNumber}>
                      โทรยืนยันแล้ว
                    </ActionButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function Stat({ label, value, href }: { label: string; value: React.ReactNode; href?: string }) {
  const body = (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function GuestTable({
  rows,
  roomById,
  inHouseRoomIds,
  kind,
  today,
}: {
  rows: Booking[];
  roomById: Map<number, Room>;
  inHouseRoomIds: Set<number>;
  kind: "arrival" | "departure";
  today: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="empty">
        {kind === "arrival" ? "ไม่มีแขกเข้าวันนี้" : "ไม่มีแขกต้องเช็คเอาท์"} · <Link href="/calendar">ดูผังห้อง</Link>
      </div>
    );
  }
  return (
    <table className="rtable">
      <thead>
        <tr>
          <th>ห้อง</th>
          <th>แขก</th>
          <th className="num">คืน</th>
          <th>{kind === "arrival" ? "สถานะห้อง" : "กำหนดออก"}</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((b) => {
          const room = roomById.get(b.roomId);
          const hasInHouseGuest = kind === "arrival" && inHouseRoomIds.has(b.roomId);
          const notReady = kind === "arrival" && (hasInHouseGuest || room?.status !== "clean");
          return (
            <tr key={b.id}>
              <td className="cell-head" data-label="">
                <RoomTag number={b.roomNumber} muted={room?.status === "out_of_order"} />
              </td>
              <td data-label="แขก">
                <div>
                  <Link href={`/bookings/${b.id}`}><b>{b.guestName}</b></Link>
                  <div className="muted small">
                    {b.guests} คน · {formatSource(b.source)}
                    {b.contact ? ` · ${b.contact}` : ""}
                  </div>
                </div>
              </td>
              <td className="num" data-label="จำนวนคืน">{nights(b)} คืน</td>
              <td data-label={kind === "arrival" ? "สถานะห้อง" : "กำหนดออก"}>
                {kind === "arrival" && room ? (
                  hasInHouseGuest ? (
                    <span className="badge dirty">แขกเก่ายังไม่ออก</span>
                  ) : (
                    <span className={`badge ${room.status}`}>{ROOM_STATUS_LABEL[room.status]}</span>
                  )
                ) : (
                  <span>
                    {formatThaiDate(b.checkOut)}
                    {b.checkOut < today && <span className="badge cancelled" style={{ marginLeft: 6 }}>เลยกำหนด</span>}
                  </span>
                )}
              </td>
              <td className="cell-action" style={{ textAlign: "right" }} data-label="">
                {kind === "arrival" ? (
                  <ActionButton
                    url={`/api/bookings/${b.id}/status`}
                    body={{ status: "checked_in" }}
                    className={`btn small ${notReady ? "warn" : "primary"}`}
                    flash="checked_in"
                    room={b.roomNumber}
                  >
                    {hasInHouseGuest ? "เช็คอิน (แขกเก่ายังไม่ออก)" : notReady ? "เช็คอิน (ห้องยังไม่พร้อม)" : "เช็คอิน"}
                  </ActionButton>
                ) : (
                  <ActionButton
                    url={`/api/bookings/${b.id}/status`}
                    body={{ status: "checked_out" }}
                    className="btn small primary"
                    flash="checked_out"
                    room={b.roomNumber}
                  >
                    เช็คเอาท์
                  </ActionButton>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
