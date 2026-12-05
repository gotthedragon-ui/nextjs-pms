// npm run seed:demo — adds a realistic day of demo bookings, receipt, and OTA sync log around today.
// Works on both SQLite (default) and PostgreSQL (when DATABASE_URL is set).
// Safe to run on an empty database only; it refuses if bookings already exist.
import { getDb } from "../lib/db.ts";
import { addDays, todayInBangkok } from "../lib/logic.ts";
import { changeBookingStatus, createBooking, createPublicBooking, issueReceipt, listRooms, syncChannel } from "../lib/service.ts";

const db = getDb();
try {
  const countRow = await db.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM bookings");
  const existing = Number(countRow?.n ?? 0);
  if (existing > 0) {
    console.log(`มีการจองอยู่แล้ว ${existing} รายการ — ไม่เพิ่มข้อมูลตัวอย่าง (หากใช้ SQLite ลบไฟล์ data/pms.db ถ้าต้องการเริ่มใหม่)`);
  } else {

  const t = todayInBangkok();
  const rooms = await listRooms();
  const room = (n: string) => rooms.find((r) => r.number === n)!.id;
  const make = (n: string, guestName: string, from: number, to: number, extra: Record<string, unknown> = {}) =>
    createBooking({ roomId: room(n), guestName, guests: 2, checkIn: addDays(t, from), checkOut: addDays(t, to), source: "phone", ...extra });

  // In house now (checked in a few days ago), some leaving today
  for (const [n, name, from, to] of [
    ["101", "สมชาย ใจดี", -2, 0],
    ["102", "Anna Schmidt", -1, 0],
    ["201", "วิภา ศรีสุข", -3, 2],
    ["205", "John Lee", -1, 3],
    ["301", "Maria Garcia", -2, 1],
  ] as const) {
    const b = await make(n, name, from, to, { source: n === "102" ? "agoda" : "phone" });
    await changeBookingStatus(b.id, "checked_in", addDays(t, from));
  }
  // Arriving today (101 and 102 are turned over the same day)
  await make("101", "ประยุทธ มั่นคง", 0, 2, { contact: "086-111-2222", note: "ขอเตียงเสริม", guests: 3 });
  await make("102", "Kenji Sato", 0, 3, { source: "booking.com", contact: "kenji@example.com" });
  await make("110", "นภา แสงทอง", 0, 1, { source: "line" });
  // Future (including direct-web & OTA synced booking)
  await createPublicBooking({
    roomType: "Deluxe",
    guestName: "กิตติพงศ์ วัฒนา",
    contact: "089-444-5566",
    guests: 2,
    checkIn: addDays(t, 2),
    checkOut: addDays(t, 4),
    note: "จองตรงผ่านเว็บโรงแรม ขอชั้นเงียบ",
  });
  await syncChannel({
    channel: "agoda",
    roomId: room("203"),
    mode: "booking",
    booking: {
      externalRef: "AGD-74821",
      guestName: "Liam Nguyen",
      contact: "liam@example.com",
      guests: 2,
      checkIn: addDays(t, 3),
      checkOut: addDays(t, 6),
    },
  });
  await make("302", "ครอบครัวศรีวงศ์", 7, 10, { guests: 4 });
  await make("115", "Sara Kim", 10, 12, { source: "booking.com" });
  // Last month (checked out + issued sample accounting receipt)
  const past = await make("118", "รัชนี เจริญสุข", -30, -27, { contact: "081-999-1234" });
  await changeBookingStatus(past.id, "checked_in", addDays(t, -30));
  await changeBookingStatus(past.id, "checked_out", addDays(t, -27));
  await issueReceipt({ bookingId: past.id, payerName: "รัชนี เจริญสุข", paymentMethod: "transfer", includeVat: true }, addDays(t, -27));
  await db.execute("UPDATE rooms SET status = 'clean' WHERE number = '118'");
  // A dirty room for housekeeping
  await db.execute("UPDATE rooms SET status = 'dirty', status_updated_at = ? WHERE number = '108'", [new Date().toISOString()]);

  console.log(`เพิ่มข้อมูลตัวอย่างแล้ว (${db.dialect}) — เปิด http://localhost:3000`);
  }
} finally {
  await db.close();
}
