import Link from "next/link";
import BookingForm from "@/components/BookingForm";
import { requirePageUser } from "@/lib/auth";
import { addDays, isValidISODate, todayInBangkok } from "@/lib/logic";
import { listRooms } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ roomId?: string; checkIn?: string; checkOut?: string }>;
}) {
  await requirePageUser(["manager", "reception"], "/bookings/new");
  const sp = await searchParams;
  // Prefill only from valid dates; a broken link (?checkIn=abc) falls back to today instead of crashing in addDays.
  const checkIn = isValidISODate(sp.checkIn) ? sp.checkIn : todayInBangkok();
  const checkOut = isValidISODate(sp.checkOut) ? sp.checkOut : addDays(checkIn, 1);
  const rooms = await listRooms();
  return (
    <>
      <div className="page-head">
        <div>
          <h1>จองใหม่</h1>
          <p className="page-sub">เลือกวันที่เข้าพักและห้องพัก ระบบจะตรวจห้องว่างและคำนวณยอดรวมให้อัตโนมัติ</p>
        </div>
        <div className="actions">
          <Link href="/bookings" className="btn small">← รายการจอง</Link>
          <Link href="/calendar" className="btn small">ดูผังห้องพัก</Link>
        </div>
      </div>
      <BookingForm rooms={rooms} initial={{ roomId: sp.roomId, checkIn, checkOut }} />
    </>
  );
}
