import PublicBookingPortal from "@/components/PublicBookingPortal";
import { addDays, todayInBangkok } from "@/lib/logic";
import { searchPublicAvailability } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function DirectBookingPage() {
  const checkIn = todayInBangkok();
  const checkOut = addDays(checkIn, 1);
  const initialTypes = await searchPublicAvailability({ checkIn, checkOut });

  return (
    <>
      <section className="guest-hero no-print">
        <h1>จองห้องพักกับโรงแรมโดยตรง</h1>
        <p className="page-sub">
          เช็กห้องว่างล่าสุดได้ทันที ราคาตรงจากโรงแรมไม่บวกค่านายหน้า และยืนยันการจองได้เลย
        </p>
        <div className="guest-pills">
          <span className="guest-pill">ราคาตรงจากโรงแรม</span>
          <span className="guest-pill">ยืนยันห้องว่างทันที</span>
          <span className="guest-pill">ชำระเงินที่เคาน์เตอร์วันเช็คอิน</span>
        </div>
      </section>
      <PublicBookingPortal initialCheckIn={checkIn} initialCheckOut={checkOut} initialTypes={initialTypes} />
    </>
  );
}
