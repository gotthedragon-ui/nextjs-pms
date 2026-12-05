import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableRooms,
  bookingTotal,
  calculateReceiptAmounts,
  canRoleAccessPath,
  checkTransition,
  findConflicts,
  formatBookingRef,
  formatSource,
  formatThaiMonth,
  generateRoomICal,
  homePathForRole,
  monthlyReport,
  parseBookingInput,
  parseCsvRows,
  parseFlexibleDate,
  parseICalEvents,
  parsePublicBookingInput,
  parseReceiptInput,
  thaiBahtText,
  toCsv,
  validateDates,
  type Booking,
  type Room,
} from "../lib/logic.ts";

const room = (id: number, number: string, type = "Standard", rate = 1200): Room => ({
  id,
  number,
  type,
  rate,
  status: "clean",
  statusUpdatedAt: "",
});

let nextId = 1;
const booking = (p: Partial<Booking>): Booking => ({
  id: nextId++,
  roomId: 1,
  guestName: "A",
  contact: "",
  guests: 2,
  checkIn: "2026-12-10",
  checkOut: "2026-12-12",
  rate: 1200,
  source: "phone",
  note: "",
  status: "confirmed",
  createdAt: "",
  ...p,
});

// ----- pricing (hotel rule: nights × rate, check-out day not charged) -----

test("total = nights × rate; 24 → 27 is 3 nights", () => {
  assert.equal(bookingTotal({ checkIn: "2026-12-24", checkOut: "2026-12-27", rate: 1800 }), 5400);
});

// ----- availability / overlap -----

test("overlapping stay in the same room is a conflict", () => {
  const c = findConflicts({ roomId: 1, checkIn: "2026-12-11", checkOut: "2026-12-13" }, [booking({ guestName: "สมชาย" })]);
  assert.equal(c[0]?.guestName, "สมชาย");
});

test("same-day turnover (check-out 12th, next check-in 12th) is allowed", () => {
  const existing = [booking({})];
  assert.equal(findConflicts({ roomId: 1, checkIn: "2026-12-12", checkOut: "2026-12-14" }, existing).length, 0);
  assert.equal(findConflicts({ roomId: 1, checkIn: "2026-12-08", checkOut: "2026-12-10" }, existing).length, 0);
});

test("a stay that wraps around an existing one is a conflict", () => {
  assert.equal(findConflicts({ roomId: 1, checkIn: "2026-12-01", checkOut: "2026-12-20" }, [booking({})]).length, 1);
});

test("cancelled bookings and other rooms do not block", () => {
  const existing = [booking({ status: "cancelled" }), booking({ roomId: 2 })];
  assert.equal(findConflicts({ roomId: 1, checkIn: "2026-12-10", checkOut: "2026-12-12" }, existing).length, 0);
});

test("checked-out bookings still occupied those nights", () => {
  assert.equal(findConflicts({ roomId: 1, checkIn: "2026-12-10", checkOut: "2026-12-11" }, [booking({ status: "checked_out" })]).length, 1);
});

test("editing a booking does not conflict with itself", () => {
  const b = booking({});
  assert.equal(findConflicts({ roomId: 1, checkIn: "2026-12-10", checkOut: "2026-12-13" }, [b], b.id).length, 0);
});

test("availableRooms filters by dates, type, out-of-order and ignoreBookingId", () => {
  const rooms = [room(1, "101"), room(2, "102"), room(3, "201", "Deluxe", 1800), { ...room(4, "103"), status: "out_of_order" as const }];
  const b1 = booking({ roomId: 1 });
  const bookings = [b1];
  const q = { checkIn: "2026-12-11", checkOut: "2026-12-12" };
  assert.deepEqual(availableRooms(rooms, bookings, q).map((r) => r.number), ["102", "201"]);
  assert.deepEqual(availableRooms(rooms, bookings, { ...q, type: "Deluxe" }).map((r) => r.number), ["201"]);
  assert.deepEqual(availableRooms(rooms, bookings, { ...q, ignoreBookingId: b1.id }).map((r) => r.number), ["101", "102", "201"]);
});

// ----- validation -----

test("dates: check-out must be after check-in", () => {
  assert.deepEqual(validateDates("2026-12-10", "2026-12-11"), {});
  assert.ok(validateDates("2026-12-10", "2026-12-10").checkOut);
  assert.ok(validateDates("2026-12-10", "2026-12-09").checkOut);
  assert.ok(validateDates("2026-02-30", "2026-03-02").checkIn);
  assert.ok(validateDates(undefined, "2026-03-02").checkIn);
});

test("booking input: guest name required, guests 1–10, junk types rejected", () => {
  const ok = parseBookingInput({ roomId: "3", guestName: " สมชาย ใจดี ", guests: "2", checkIn: "2026-12-24", checkOut: "2026-12-27" });
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.value.guestName, "สมชาย ใจดี");

  const bad = parseBookingInput({ roomId: "x", guestName: "   ", guests: 0, checkIn: "2026-12-27", checkOut: "2026-12-24", rate: -5 });
  assert.ok(!bad.ok);
  if (!bad.ok) assert.deepEqual(Object.keys(bad.errors).sort(), ["checkOut", "guestName", "guests", "rate", "roomId"]);

  const weird = parseBookingInput({ roomId: { $gt: 1 }, guestName: ["a"], guests: null, checkIn: 5, checkOut: null });
  assert.ok(!weird.ok);
  if (!weird.ok) assert.ok(weird.errors.guests);

  const bounds = parseBookingInput({
    roomId: 1,
    guestName: "ทดสอบ",
    guests: 2,
    checkIn: "2026-01-01",
    checkOut: "2026-04-01",
    rate: 2_000_000,
    source: "x".repeat(60),
  });
  assert.ok(!bounds.ok);
  if (!bounds.ok) assert.deepEqual(Object.keys(bounds.errors).sort(), ["checkOut", "rate", "source"]);
});

// ----- status workflow -----

test("status: confirmed → checked_in → checked_out, or cancelled", () => {
  const b = booking({ checkIn: "2026-12-10", checkOut: "2026-12-12" });
  assert.equal(checkTransition(b, "checked_in", "2026-12-10"), null);
  assert.equal(checkTransition(b, "cancelled", "2026-12-01"), null);
  assert.match(checkTransition(b, "checked_out", "2026-12-10")!, /ไม่ได้/);
  assert.match(checkTransition(b, "checked_in", "2026-12-09")!, /ยังไม่ถึง/);
  assert.match(checkTransition({ ...b, status: "checked_in" }, "cancelled", "2026-12-10")!, /ไม่ได้/);
  assert.match(checkTransition({ ...b, status: "cancelled" }, "confirmed", "2026-12-10")!, /ไม่ได้/);
});

// ----- report -----

test("monthly report counts only nights inside the month and skips cancelled", () => {
  const bs = [
    booking({ checkIn: "2026-11-29", checkOut: "2026-12-02", rate: 1000, source: "agoda" }),
    booking({ roomId: 2, checkIn: "2026-12-30", checkOut: "2027-01-03", rate: 2000 }),
    booking({ roomId: 3, checkIn: "2026-12-10", checkOut: "2026-12-15", status: "cancelled" }),
  ];
  const r = monthlyReport("2026-12", 30, bs);
  assert.equal(r.availableRoomNights, 930);
  assert.equal(r.soldRoomNights, 3);
  assert.equal(r.revenue, 5000);
});

// ----- receipts -----

test("receipt math supports non-VAT and 7% VAT-inclusive breakdown", () => {
  assert.deepEqual(calculateReceiptAmounts(5400, false), { subtotal: 5400, vatAmount: 0, grandTotal: 5400 });
  const withVat = calculateReceiptAmounts(5400, true);
  assert.equal(withVat.grandTotal, 5400);
  assert.equal(withVat.vatAmount, Math.round((5400 * 7) / 107));
  assert.equal(withVat.subtotal + withVat.vatAmount, withVat.grandTotal);
});

test("receipt & public booking input validation", () => {
  const badRc = parseReceiptInput({ bookingId: 0, payerName: " ", paymentMethod: "bitcoin" });
  assert.ok(!badRc.ok);
  if (!badRc.ok) assert.deepEqual(Object.keys(badRc.errors).sort(), ["bookingId", "payerName", "paymentMethod"]);

  const badPub = parsePublicBookingInput({ roomType: "", guestName: "สมชาย", contact: "", guests: 2, checkIn: "2026-12-24", checkOut: "2026-12-27" });
  assert.ok(!badPub.ok);
  if (!badPub.ok) assert.deepEqual(Object.keys(badPub.errors).sort(), ["contact", "roomType"]);
});

// ----- OTA iCal -----

test("iCal generator and parser round-trip active bookings and skip cancelled", () => {
  const r = room(1, "205", "Deluxe", 1800);
  const ics = generateRoomICal(r, [
    booking({ id: 10, roomId: 1, guestName: "สมชาย ใจดี", checkIn: "2026-12-24", checkOut: "2026-12-27", source: "phone" }),
    booking({ id: 11, roomId: 1, guestName: "ยกเลิกแล้ว", checkIn: "2026-12-28", checkOut: "2026-12-30", status: "cancelled" }),
  ]);
  const events = parseICalEvents(ics);
  assert.equal(events.length, 1);
  assert.equal(events[0].checkIn, "2026-12-24");
  assert.equal(events[0].checkOut, "2026-12-27");
  assert.match(events[0].summary, /สมชาย ใจดี/);
});

// ----- Thai formatting helpers -----

test("thaiBahtText and shared Thai labels format accurately", () => {
  assert.equal(thaiBahtText(0), "ศูนย์บาทถ้วน");
  assert.equal(thaiBahtText(11), "สิบเอ็ดบาทถ้วน");
  assert.equal(thaiBahtText(21), "ยี่สิบเอ็ดบาทถ้วน");
  assert.equal(thaiBahtText(5400), "ห้าพันสี่ร้อยบาทถ้วน");
  assert.equal(thaiBahtText(1_020_501), "หนึ่งล้านสองหมื่นห้าร้อยเอ็ดบาทถ้วน");
  assert.equal(formatBookingRef(12), "#BK-00012");
  assert.equal(formatSource("direct-web"), "เว็บไซต์โรงแรม");
  assert.equal(formatThaiMonth("2026-12"), "ธันวาคม 2569");
});

test("monthlyReport breaks down revenue by room type and realized vs upcoming stays", () => {
  const rooms = [room(1, "101", "Standard", 1200), room(2, "201", "Deluxe", 1800)];
  const bs = [
    booking({ roomId: 1, checkIn: "2026-12-01", checkOut: "2026-12-03", rate: 1200, status: "checked_out" }),
    booking({ roomId: 2, checkIn: "2026-12-20", checkOut: "2026-12-22", rate: 1800, status: "confirmed" }),
  ];
  const r = monthlyReport("2026-12", rooms.length, bs, rooms);
  assert.equal(r.realizedRoomNights, 2);
  assert.equal(r.realizedRevenue, 2400);
  assert.equal(r.upcomingRoomNights, 2);
  assert.equal(r.upcomingRevenue, 3600);
  assert.equal(r.byRoomType.length, 2);
  assert.equal(r.byRoomType[0].type, "Deluxe");
  assert.equal(r.byRoomType[0].revenue, 3600);
});

test("CSV export/import helpers handle UTF-8 BOM, formula neutralization, and Thai Buddhist dates", () => {
  const csv = toCsv(["ชื่อ", "หมายเหตุ", "ยอด"], [["สมชาย, ใจดี", "=HYPERLINK(\"bad\")", 5400]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /"สมชาย, ใจดี"/);
  assert.match(csv, /'=HYPERLINK/);

  const parsed = parseCsvRows('\uFEFFห้อง,ชื่อแขก,เช็คอิน,เช็คเอาท์\r\n205,"สมชาย, ใจดี",24/12/2569,27/12/2569\r\n');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]["ห้อง"], "205");
  assert.equal(parsed[0]["ชื่อแขก"], "สมชาย, ใจดี");
  assert.equal(parseFlexibleDate("24/12/2569"), "2026-12-24");
  assert.equal(parseFlexibleDate("24/12/69"), "2026-12-24");
  assert.equal(parseFlexibleDate("24 ธ.ค. 2569"), "2026-12-24");
  assert.equal(parseFlexibleDate(46380), "2026-12-24"); // Excel 1900 serial date
  assert.equal(parseFlexibleDate("24/12/2026"), "2026-12-24");
  assert.equal(parseFlexibleDate("2026-12-24"), "2026-12-24");
  assert.equal(parseFlexibleDate("31/02/2569"), null);
});

test("role path permissions separate manager, reception, housekeeping, and public /book", () => {
  assert.equal(canRoleAccessPath("manager", "/reports"), true);
  assert.equal(canRoleAccessPath("manager", "/import"), true);
  assert.equal(canRoleAccessPath("manager", "/audit"), true);
  assert.equal(canRoleAccessPath("reception", "/bookings"), true);
  assert.equal(canRoleAccessPath("reception", "/reports"), false);
  assert.equal(canRoleAccessPath("reception", "/rooms"), false);
  assert.equal(canRoleAccessPath("reception", "/import"), false);
  assert.equal(canRoleAccessPath("reception", "/audit"), false);
  assert.equal(canRoleAccessPath("housekeeping", "/housekeeping"), true);
  assert.equal(canRoleAccessPath("housekeeping", "/"), false);
  assert.equal(canRoleAccessPath("housekeeping", "/book"), true);
  assert.equal(homePathForRole("housekeeping"), "/housekeeping");
  assert.equal(homePathForRole("reception"), "/");
});
