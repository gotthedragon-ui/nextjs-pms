import Link from "next/link";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { ROOM_STATUS_LABEL, ROOM_TYPES, addDays, formatTHB, isValidISODate, formatThaiDate, nights, todayInBangkok } from "@/lib/logic";
import { listRooms, searchAvailable } from "@/lib/service";

export const dynamic = "force-dynamic";

/** ค้นหาห้องว่างตามช่วงวันที่ — the same search the API serves at GET /api/rooms/available. */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ checkIn?: string; checkOut?: string; type?: string }>;
}) {
  await requirePageUser(["manager", "reception"], "/search");
  const sp = await searchParams;
  const today = todayInBangkok();
  // A hand-typed or broken link (?checkIn=abc) shows the normal validation message instead of crashing in addDays.
  const checkIn = sp.checkIn ?? today;
  const checkOut = sp.checkOut ?? (isValidISODate(checkIn) ? addDays(checkIn, 1) : "");
  const type = sp.type ?? "";
  const allRooms = await listRooms();
  const roomTypes = Array.from(new Set([...ROOM_TYPES.map((t) => t.type), ...allRooms.map((r) => r.type)]));

  let results: Awaited<ReturnType<typeof searchAvailable>> = [];
  let fields: Record<string, string> = {};
  try {
    results = await searchAvailable({ checkIn, checkOut, type });
  } catch (e) {
    if (e instanceof ApiError) fields = e.fields ?? { form: e.message };
    else throw e;
  }
  const hasError = Object.keys(fields).length > 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ค้นหาห้องว่าง</h1>
          <p className="page-sub">ตรวจสอบห้องที่ว่างจริงและราคาสุทธิตามจำนวนคืนได้ทันทีสำหรับรับจองทางโทรศัพท์หรือหน้าเคาน์เตอร์</p>
        </div>
      </div>

      <form className="card toolbar filter-bar" action="/search" style={{ alignItems: "flex-end" }}>
        <label className="stack" htmlFor="search-checkin">
          เช็คอิน
          <input id="search-checkin" type="date" name="checkIn" defaultValue={checkIn} required />
        </label>
        <label className="stack" htmlFor="search-checkout">
          เช็คเอาท์
          <input id="search-checkout" type="date" name="checkOut" defaultValue={checkOut} required />
        </label>
        <label className="stack span-full" htmlFor="search-type">
          ประเภทห้อง
          <select id="search-type" name="type" defaultValue={type}>
            <option value="">ทุกประเภท</option>
            {roomTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        <button className="btn primary span-full">ค้นหา</button>
      </form>

      {hasError ? (
        <div className="alert error" role="alert" style={{ marginTop: 14 }}>{Object.values(fields).join(" · ")}</div>
      ) : (
        <>
          <p className="muted" style={{ margin: "14px 0" }}>
            {formatThaiDate(checkIn)} – {formatThaiDate(checkOut)} · {nights({ checkIn, checkOut })} คืน ·{" "}
            <b>ว่าง {results.length} ห้อง</b>
          </p>
          {results.length === 0 ? (
            <div className="card empty">
              ไม่มีห้องว่างในช่วงนี้ · ลองเปลี่ยนวันที่หรือประเภทห้อง หรือ <Link href={`/calendar?start=${checkIn}`}>ดูผังห้อง</Link>
            </div>
          ) : (
            <div className="card" style={{ padding: 0 }}>
              <table className="rtable">
                <thead>
                  <tr>
                    <th>ห้อง</th>
                    <th>ประเภท</th>
                    <th>สถานะห้อง</th>
                    <th className="num">ราคา/คืน</th>
                    <th className="num">ยอดรวม</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.id}>
                      <td className="cell-head" data-label="">
                        <RoomTag number={r.number} />
                      </td>
                      <td data-label="ประเภท">{r.type}</td>
                      <td data-label="สถานะห้อง"><span className={`badge ${r.status}`}>{ROOM_STATUS_LABEL[r.status]}</span></td>
                      <td className="num" data-label="ราคา/คืน">{formatTHB(r.rate)}</td>
                      <td className="num" data-label="ยอดรวม"><b>{formatTHB(r.total)}</b></td>
                      <td className="cell-action" style={{ textAlign: "right" }} data-label="">
                        <Link className="btn small primary" href={`/bookings/new?roomId=${r.id}&checkIn=${checkIn}&checkOut=${checkOut}`}>
                          จองห้องนี้
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
