import Link from "next/link";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { ROOM_TYPES, STATUS_LABEL, addDays, bookingOn, formatSource, formatThaiDate, isValidISODate, shortThaiDay, todayInBangkok } from "@/lib/logic";
import { listBookingsBetween, listRooms } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; type?: string; days?: string }>;
}) {
  await requirePageUser(["manager", "reception"], "/calendar");
  const sp = await searchParams;
  const today = todayInBangkok();
  const start = sp.start && isValidISODate(sp.start) ? sp.start : today;
  const selectedType = sp.type ?? "";
  const days = sp.days === "30" ? 30 : 14;

  const dates = Array.from({ length: days }, (_, i) => addDays(start, i));
  const [allRooms, bookings] = await Promise.all([listRooms(), listBookingsBetween(start, addDays(start, days))]);
  const roomTypes = Array.from(new Set([...ROOM_TYPES.map((t) => t.type), ...allRooms.map((r) => r.type)]));
  const rooms = selectedType ? allRooms.filter((r) => r.type === selectedType) : allRooms;
  const freeByDate = dates.map(
    (d) => rooms.filter((r) => r.status !== "out_of_order" && !bookingOn(r.id, d, bookings)).length,
  );

  const buildUrl = (opts: { start?: string; days?: number; type?: string }) => {
    const p = new URLSearchParams();
    const s = opts.start ?? start;
    const d = opts.days ?? days;
    const t = opts.type ?? selectedType;
    if (s && s !== today) p.set("start", s);
    if (d !== 14) p.set("days", String(d));
    if (t) p.set("type", t);
    const qs = p.toString();
    return qs ? `/calendar?${qs}` : "/calendar";
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ผังห้องพัก ({days} วัน)</h1>
          <p className="page-sub">
            {formatThaiDate(dates[0])} – {formatThaiDate(dates[days - 1])}
            {selectedType ? ` · เฉพาะห้อง ${selectedType} (${rooms.length} ห้อง)` : ` · ทั้งหมด ${rooms.length} ห้อง`}
          </p>
        </div>
        <div className="actions">
          <div className="seg-group" role="group" aria-label="ช่วงจำนวนวัน">
            <Link href={buildUrl({ days: 14 })} className={days === 14 ? "active" : undefined}>14 วัน</Link>
            <Link href={buildUrl({ days: 30 })} className={days === 30 ? "active" : undefined}>30 วัน</Link>
          </div>
          <Link href="/bookings/new" className="btn small primary">+ จองใหม่</Link>
        </div>
      </div>

      <div className="toolbar cal-toolbar">
        <div className="actions cal-nav">
          <Link className="btn small" href={buildUrl({ start: addDays(start, -days) })}>← {days} วันก่อน</Link>
          <Link className="btn small" href={buildUrl({ start: today })}>วันนี้</Link>
          <Link className="btn small" href={buildUrl({ start: addDays(start, days) })}>{days} วันถัดไป →</Link>
        </div>
        <form className="actions" action="/calendar">
          {days !== 14 && <input type="hidden" name="days" value={String(days)} />}
          <input id="cal-start" type="date" name="start" defaultValue={start} aria-label="เริ่มวันที่" />
          <select id="cal-type" name="type" defaultValue={selectedType} aria-label="ประเภทห้อง">
            <option value="">ทุกประเภท</option>
            {roomTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <button className="btn small">ไป</button>
        </form>
        <span className="spacer" />
        <div className="legend">
          <span className="badge confirmed">{STATUS_LABEL.confirmed}</span>
          <span className="badge checked_in">{STATUS_LABEL.checked_in}</span>
          <span className="badge checked_out">{STATUS_LABEL.checked_out}</span>
          <span>คลิกช่องว่างเพื่อจองห้อง</span>
        </div>
      </div>

      <div className="mobile-scroll-hint">← เลื่อนตารางซ้าย-ขวาเพื่อดูวันอื่น →</div>
      <div className="cal-wrap">
        <table className={days === 30 ? "cal cal-30" : "cal"}>
          <thead>
            <tr>
              <th className="room-cell">ห้อง</th>
              {dates.map((d, i) => {
                const s = shortThaiDay(d);
                const weekend = s.dow === "ส" || s.dow === "อา";
                return (
                  <th key={d} className={`${d === today ? "today" : ""} ${weekend ? "weekend" : ""}`}>
                    <span className="dow">{s.dow}</span>
                    {s.day} {s.day === 1 || i === 0 ? s.month : ""}
                    <span className="dow">ว่าง {freeByDate[i]}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rooms.map((room) => {
              const cells: React.ReactNode[] = [];
              for (let i = 0; i < dates.length; ) {
                const d = dates[i];
                const b = bookingOn(room.id, d, bookings);
                if (!b) {
                  if (room.status === "out_of_order") {
                    cells.push(
                      <td key={d} className="ooo" title={`ห้อง ${room.number} ปิดซ่อม`} />,
                    );
                  } else {
                    const label = `จองห้อง ${room.number} วันที่ ${formatThaiDate(d)}`;
                    cells.push(
                      <td key={d} className={`free ${d === today ? "today" : ""}`}>
                        <Link href={`/bookings/new?roomId=${room.id}&checkIn=${d}&checkOut=${addDays(d, 1)}`} title={label} aria-label={label} />
                      </td>,
                    );
                  }
                  i++;
                  continue;
                }
                let span = 1;
                while (i + span < dates.length && dates[i + span] < b.checkOut) span++;
                cells.push(
                  <td key={d} colSpan={span} className={`bk ${b.status}`}>
                    <Link
                      href={`/bookings/${b.id}`}
                      title={`${b.guestName} (${formatSource(b.source)}) · ${formatThaiDate(b.checkIn)} – ${formatThaiDate(b.checkOut)} · ${STATUS_LABEL[b.status]}`}
                    >
                      {b.checkIn < d ? "… " : ""}
                      {b.guestName}
                    </Link>
                  </td>,
                );
                i += span;
              }
              return (
                <tr key={room.id}>
                  <td className="room-cell">
                    <RoomTag number={room.number} muted={room.status === "out_of_order"} />
                    <span className="type">{room.type}</span>
                    {room.status !== "clean" && (
                      <span className={`badge ${room.status}`} style={{ marginLeft: 6, fontSize: 10 }}>
                        {room.status === "dirty" ? "รอทำ" : "ซ่อม"}
                      </span>
                    )}
                  </td>
                  {cells}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
