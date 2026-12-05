// Service-layer tests on a real (in-memory) SQLite database — the same code the REST API calls.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase, setDb, getDb } from "../lib/db.ts";
import { ApiError } from "../lib/errors.ts";
import {
  authenticateStaff,
  changeBookingStatus,
  commitLegacyImport,
  createBooking,
  createPublicBooking,
  createRoom,
  deleteRoom,
  exportMonthlyReportCsv,
  exportReceiptsCsv,
  getBooking,
  getHousekeepingLiveData,
  getHousekeepingTurnaround,
  getMonthlyReport,
  getReceiptByBookingId,
  getRoomICalFeed,
  issueReceipt,
  listAuditLogs,
  listBookings,
  listChannelSyncLogs,
  listReceipts,
  listRooms,
  previewLegacyImport,
  searchAvailable,
  searchPublicAvailability,
  setRoomStatus,
  syncChannel,
  updateBooking,
  voidReceipt,
  updateRoom,
} from "../lib/service.ts";
import { generateImportTemplateXlsx, parseSpreadsheetBuffer } from "../lib/spreadsheet.ts";
import { runCsvImport } from "../scripts/import-csv.ts";

beforeEach(() => setDb(openDatabase(":memory:")));
afterEach(async () => {
  await getDb().close();
  setDb(undefined);
});

const roomId = async (number: string) => (await listRooms()).find((r) => r.number === number)!.id;
const base = async () => ({
  roomId: await roomId("205"),
  guestName: "สมชาย ใจดี",
  contact: "081-234-5678",
  guests: 2,
  checkIn: "2026-12-24",
  checkOut: "2026-12-27",
});

async function expectApiError(fn: () => Promise<unknown>, status: number, code?: string) {
  try {
    await fn();
  } catch (e) {
    assert.ok(e instanceof ApiError, `expected ApiError, got ${e}`);
    assert.equal(e.status, status);
    if (code) assert.equal(e.code, code);
    return e;
  }
  assert.fail("expected an error");
}

test("seeds the 30 rooms from the brief", async () => {
  const rooms = await listRooms();
  assert.equal(rooms.length, 30);
  assert.equal(rooms.filter((r) => r.type === "Standard").length, 18);
  assert.equal(rooms.filter((r) => r.type === "Deluxe").length, 10);
  assert.equal(rooms.filter((r) => r.type === "Suite").length, 2);
  assert.equal(rooms.find((r) => r.number === "302")?.rate, 3500);
});

test("creates a booking priced nights × room rate", async () => {
  const b = await createBooking(await base());
  assert.equal(b.status, "confirmed");
  assert.equal(b.rate, 1800);
  assert.equal(b.roomNumber, "205");
});

test("rejects an overlapping booking with 409", async () => {
  const data = await base();
  await createBooking(data);
  const e = await expectApiError(
    () => createBooking({ ...data, guestName: "B", checkIn: "2026-12-26", checkOut: "2026-12-28" }),
    409,
    "booking_overlap",
  );
  assert.match(e.message, /205/);
});

test("allows same-day turnover and re-booking a cancelled stay", async () => {
  const data = await base();
  const first = await createBooking(data);
  await createBooking({ ...data, guestName: "Next", checkIn: "2026-12-27", checkOut: "2026-12-29" });
  await changeBookingStatus(first.id, "cancelled", "2026-12-01");
  await createBooking({ ...data, guestName: "Replacement" });
});

test("an edit that would overlap is rejected; an edit of its own dates is fine", async () => {
  const data = await base();
  const a = await createBooking(data);
  const b = await createBooking({ ...data, guestName: "B", checkIn: "2026-12-27", checkOut: "2026-12-29" });
  await updateBooking(a.id, { checkOut: "2026-12-26" });
  await expectApiError(() => updateBooking(b.id, { checkIn: "2026-12-25" }), 409, "booking_overlap");
});

test("the database triggers block overlaps on INSERT and UPDATE even when the app check is bypassed", async () => {
  const data = await base();
  const a = await createBooking(data);
  const b = await createBooking({ ...data, guestName: "B", checkIn: "2026-12-27", checkOut: "2026-12-29" });
  await assert.rejects(
    () =>
      getDb().execute(
        `INSERT INTO bookings (room_id, guest_name, guests, check_in, check_out, rate, status, created_at)
         VALUES (?, 'raw', 1, '2026-12-25', '2026-12-26', 0, 'confirmed', '')`,
        [data.roomId],
      ),
    /BOOKING_OVERLAP/,
  );
  await assert.rejects(
    () => getDb().execute("UPDATE bookings SET check_in = '2026-12-26' WHERE id = ?", [b.id]),
    /BOOKING_OVERLAP/,
  );
  assert.equal((await getBooking(a.id)).checkOut, "2026-12-27");
});

test("API-side validation: empty guest name and check-out before check-in → 400 with field errors", async () => {
  const data = await base();
  const e = await expectApiError(() => createBooking({ ...data, guestName: " ", checkOut: "2026-12-20" }), 400, "validation_error");
  assert.ok(e.fields?.guestName);
  assert.ok(e.fields?.checkOut);
});

test("status workflow, housekeeping hand-off, and same-day turnover check-in guard", async () => {
  const data = await base();
  const b = await createBooking(data);
  const next = await createBooking({ ...data, guestName: "แขกถัดไป", checkIn: "2026-12-27", checkOut: "2026-12-29" });
  await expectApiError(() => changeBookingStatus(b.id, "checked_out", "2026-12-24"), 409, "invalid_transition");
  await changeBookingStatus(b.id, "checked_in", "2026-12-24");
  await expectApiError(async () => updateBooking(b.id, { roomId: await roomId("206") }), 409, "guest_in_house");
  // Next guest cannot check into room 205 while previous guest is still checked in
  const occupied = await expectApiError(() => changeBookingStatus(next.id, "checked_in", "2026-12-27"), 409, "room_occupied");
  assert.match(occupied.message, /สมชาย ใจดี/);

  await changeBookingStatus(b.id, "checked_out", "2026-12-27");
  assert.equal((await listRooms()).find((r) => r.number === "205")?.status, "dirty");
  await expectApiError(() => updateBooking(b.id, { note: "x" }), 409, "booking_closed");

  // Once checked out, next guest CAN check in even while dirty (non-blocking warning)
  const checkedInNext = await changeBookingStatus(next.id, "checked_in", "2026-12-27");
  assert.equal(checkedInNext.status, "checked_in");
});

test("out-of-order room cannot be booked or checked into", async () => {
  const data = await base();
  const b = await createBooking(data);
  await setRoomStatus(data.roomId, "out_of_order");
  await expectApiError(() => createBooking({ ...data, checkIn: "2026-12-28", checkOut: "2026-12-30" }), 400, "validation_error");
  await expectApiError(() => changeBookingStatus(b.id, "checked_in", "2026-12-24"), 409, "invalid_transition");
  await expectApiError(() => setRoomStatus(data.roomId, "invalid"), 400, "validation_error");
});

test("search returns free rooms with total and respects excludeBookingId", async () => {
  const b = await createBooking(await base());
  const free = await searchAvailable({ checkIn: "2026-12-25", checkOut: "2026-12-26", type: "Deluxe" });
  assert.equal(free.length, 9);
  assert.ok(!free.some((r) => r.number === "205"));
  assert.equal(free[0].total, 1800);

  const freeEditing = await searchAvailable({ checkIn: "2026-12-25", checkOut: "2026-12-26", type: "Deluxe", excludeBookingId: b.id });
  assert.equal(freeEditing.length, 10);
  assert.ok(freeEditing.some((r) => r.number === "205"));

  await expectApiError(() => searchAvailable({ checkIn: "2026-12-26", checkOut: "2026-12-25" }), 400);
});

test("room CRUD: unique numbers, alphanumeric room sorting, rate change keeps old booking price, cannot delete booked room", async () => {
  await expectApiError(() => createRoom({ number: "101", type: "Standard", rate: 1200 }), 400, "validation_error");
  const added = await createRoom({ number: "A101", type: "Standard", rate: 1200 });
  assert.equal(added.number, "A101");
  const roomsAfterAdd = await listRooms();
  assert.equal(roomsAfterAdd[0].number, "101");
  assert.equal(roomsAfterAdd[roomsAfterAdd.length - 1].number, "A101");

  const data = await base();
  const b = await createBooking(data);
  await updateRoom(data.roomId, { rate: 2200 });
  assert.equal((await getBooking(b.id)).rate, 1800); // historical booking keeps original price
  const b2 = await createBooking({ ...data, checkIn: "2026-12-28", checkOut: "2026-12-29" });
  assert.equal(b2.rate, 2200); // new booking gets updated rate

  await expectApiError(() => deleteRoom(data.roomId), 409, "room_in_use");
  await deleteRoom(added.id);
  assert.ok(!(await listRooms()).some((r) => r.number === "A101"));
});

test("listBookings supports status, query (case-insensitive with LIKE escaping), and date filters", async () => {
  const b1 = await createBooking({ ...(await base()), source: "agoda" });
  const b2 = await createBooking({
    roomId: await roomId("101"),
    guestName: "Anna Schmidt",
    contact: "anna_s@example.com",
    guests: 1,
    checkIn: "2026-12-28",
    checkOut: "2026-12-30",
  });
  await changeBookingStatus(b1.id, "cancelled", "2026-12-01");

  assert.equal((await listBookings({ status: "active" })).length, 1);
  assert.equal((await listBookings({ status: "cancelled" })).length, 1);
  assert.equal((await listBookings({ q: "anna" })).length, 1);
  assert.equal((await listBookings({ q: "101" }))[0]?.id, b2.id);
  assert.equal((await listBookings({ q: "_" })).length, 1); // matches anna_s@example.com literally, not all rows
  assert.equal((await listBookings({ q: "%" })).length, 0); // literal % does not act as SQL wildcard
  assert.equal((await listBookings({ from: "2026-12-29", to: "2026-12-31" })).length, 1);
});

test("monthly report computes occupancy, revenue, ADR, and validates month format", async () => {
  await createBooking({ ...(await base()), source: "agoda" }); // 3 nights × 1800 = 5400
  const r = await getMonthlyReport("2026-12");
  assert.equal(r.daysInMonth, 31);
  assert.equal(r.roomCount, 30);
  assert.equal(r.soldRoomNights, 3);
  assert.equal(r.revenue, 5400);
  assert.equal(r.adr, 1800);
  assert.equal(r.bySource[0]?.source, "agoda");
  await expectApiError(() => getMonthlyReport("2026-13"), 400, "validation_error");
});

test("receipts: sequential numbering, VAT 7%, duplicate & cancelled guards", async () => {
  const data = await base();
  const b1 = await createBooking(data);
  const b2 = await createBooking({ ...data, roomId: await roomId("206"), guestName: "แขกสอง" });
  const cancelled = await createBooking({ ...data, roomId: await roomId("207"), guestName: "แขกยกเลิก" });
  await changeBookingStatus(cancelled.id, "cancelled", "2026-12-01");

  await expectApiError(
    () => issueReceipt({ bookingId: cancelled.id, payerName: "แขกยกเลิก", paymentMethod: "cash" }, "2026-12-24"),
    409,
    "invalid_transition",
  );

  const r1 = await issueReceipt(
    { bookingId: b1.id, payerName: "บริษัท ทดสอบ จำกัด", taxId: "0105551234567", paymentMethod: "transfer", includeVat: true },
    "2026-12-24",
  );
  assert.equal(r1.receiptNo, "RCP-2569-0001");
  assert.equal(r1.grandTotal, 5400);
  assert.equal(r1.subtotal + r1.vatAmount, 5400);
  assert.ok(r1.vatAmount > 0);
  assert.equal((await getReceiptByBookingId(b1.id))?.id, r1.id);

  await expectApiError(
    () => issueReceipt({ bookingId: b1.id, payerName: "ซ้ำ", paymentMethod: "cash" }, "2026-12-24"),
    409,
    "receipt_exists",
  );

  const r2 = await issueReceipt(
    { bookingId: b2.id, payerName: "แขกสอง", paymentMethod: "promptpay", includeVat: false },
    "2026-12-24",
  );
  assert.equal(r2.receiptNo, "RCP-2569-0002");
  assert.equal(r2.vatAmount, 0);
  assert.equal((await listReceipts()).length, 2);

  // An issued receipt is a fixed document: editing the booking afterwards does not change what it prints.
  await updateBooking(b1.id, { checkOut: "2026-12-28", guestName: "ชื่อใหม่" });
  const r1Again = await getReceiptByBookingId(b1.id);
  assert.equal(r1Again?.checkOut, "2026-12-27");
  assert.equal(r1Again?.guestName, b1.guestName);
  assert.equal(r1Again?.roomNumber, "205");
  assert.equal(r1Again?.grandTotal, 5400);

  // Money was received → the booking can no longer be cancelled.
  await expectApiError(() => changeBookingStatus(b2.id, "cancelled", "2026-12-01"), 409, "receipt_exists");
  assert.equal((await getBooking(b2.id)).status, "confirmed");

  // Refund: the manager voids the receipt (reason required), then the booking can be cancelled.
  await expectApiError(() => voidReceipt(r2.id, "  "), 400, "validation_error");
  const v2 = await voidReceipt(r2.id, "แขกยกเลิก คืนเงินแล้ว");
  assert.ok(v2.voidedAt);
  assert.equal(v2.voidReason, "แขกยกเลิก คืนเงินแล้ว");
  await expectApiError(() => voidReceipt(r2.id, "ซ้ำ"), 409, "receipt_voided");
  assert.equal(await getReceiptByBookingId(b2.id), null);
  await changeBookingStatus(b2.id, "cancelled", "2026-12-01");

  // Correction: void r1 and issue a new one for the same booking; the voided number is never re-used.
  await voidReceipt(r1.id, "แก้วันเช็คเอาท์หลังรับเงิน");
  const r3 = await issueReceipt({ bookingId: b1.id, payerName: "บริษัท ทดสอบ จำกัด", paymentMethod: "transfer" }, "2026-12-24");
  assert.equal(r3.receiptNo, "RCP-2569-0003");
  assert.equal(r3.checkOut, "2026-12-28");
  assert.equal((await getReceiptByBookingId(b1.id))?.id, r3.id);
  assert.equal((await listReceipts()).length, 3); // voided ones stay listed
  await expectApiError(
    () => issueReceipt({ bookingId: b1.id, payerName: "ซ้ำ", paymentMethod: "cash" }, "2026-12-24"),
    409,
    "receipt_exists",
  );
  const csv = (await exportReceiptsCsv()).csv;
  assert.match(csv, /RCP-2569-0001.*ยกเลิกแล้ว/);
});

test("OTA channels: iCal export, idempotent sync, and overlap conflict logging", async () => {
  const data = await base();
  await createBooking(data); // Room 205: 2026-12-24 to 2026-12-27
  const feed = await getRoomICalFeed(data.roomId);
  assert.match(feed.ics, /BEGIN:VCALENDAR/);
  assert.match(feed.ics, /DTSTART;VALUE=DATE:20261224/);

  // Clashing Agoda booking is NOT saved — logged as conflict
  const clashRes = await syncChannel({
    channel: "agoda",
    roomId: data.roomId,
    mode: "booking",
    booking: { externalRef: "AGD-CLASH", guestName: "Clash OTA", checkIn: "2026-12-25", checkOut: "2026-12-28" },
  });
  assert.equal(clashRes.imported, 0);
  assert.equal(clashRes.conflicts, 1);

  // Non-clashing Booking.com iCal sync imports cleanly, and re-syncing same UID skips as duplicate
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:bdc-999@booking.com",
    "DTSTART;VALUE=DATE:20261228",
    "DTEND;VALUE=DATE:20261230",
    "SUMMARY:Booking.com Guest",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const first = await syncChannel({ channel: "booking.com", roomId: data.roomId, mode: "ical", icsText: ics });
  assert.equal(first.imported, 1);
  const second = await syncChannel({ channel: "booking.com", roomId: data.roomId, mode: "ical", icsText: ics });
  assert.equal(second.imported, 0);
  assert.equal(second.duplicates, 1);
  assert.equal((await listChannelSyncLogs()).length, 3);
});

test("public direct booking assigns clean room by type and rejects when sold out", async () => {
  const avail = await searchPublicAvailability({ checkIn: "2026-12-24", checkOut: "2026-12-26" });
  const suite = avail.find((t) => t.type === "Suite");
  assert.equal(suite?.availableCount, 2);
  assert.equal(suite?.total, 7000);

  // Mark 301 dirty so 302 (clean) is assigned first
  await setRoomStatus(await roomId("301"), "dirty");
  const b1 = await createPublicBooking({
    roomType: "Suite",
    guestName: "Direct 1",
    contact: "081-000-0001",
    guests: 2,
    checkIn: "2026-12-24",
    checkOut: "2026-12-26",
    note: "",
  });
  assert.equal(b1.roomNumber, "302");
  assert.equal(b1.source, "direct-web");

  const b2 = await createPublicBooking({
    roomType: "Suite",
    guestName: "Direct 2",
    contact: "081-000-0002",
    guests: 2,
    checkIn: "2026-12-24",
    checkOut: "2026-12-26",
    note: "",
  });
  assert.equal(b2.roomNumber, "301");

  await expectApiError(
    () =>
      createPublicBooking({
        roomType: "Suite",
        guestName: "Direct 3",
        contact: "081-000-0003",
        guests: 2,
        checkIn: "2026-12-24",
        checkOut: "2026-12-26",
        note: "",
      }),
    409,
    "no_room_available",
  );
});

test("staff authentication, audit logs, housekeeping turnaround time, and CSV exports", async () => {
  const manager = await authenticateStaff("manager", "1234");
  assert.equal(manager.role, "manager");
  await expectApiError(() => authenticateStaff("manager", "wrong"), 401, "invalid_credentials");

  const data = await base();
  const b = await createBooking(data, manager);
  await updateBooking(b.id, { checkOut: "2026-12-28" }, manager);
  await changeBookingStatus(b.id, "checked_in", "2026-12-24", manager);
  await changeBookingStatus(b.id, "checked_out", "2026-12-28", manager);

  // Room is dirty and visible on live housekeeping board
  const liveBefore = await getHousekeepingLiveData("2026-12-28");
  assert.equal(liveBefore.counts.dirty, 1);
  assert.equal(liveBefore.dirtyRooms[0].number, "205");
  assert.equal(liveBefore.dirtyRooms[0].isCheckOut, true);

  // Mark room clean and verify turnaround log is recorded
  const hk = await authenticateStaff("housekeeping", "1234");
  await setRoomStatus(data.roomId, "clean", hk);
  const turnaround = await getHousekeepingTurnaround();
  assert.equal(turnaround.completedCount, 1);
  assert.ok(turnaround.avgMinutes !== null && turnaround.avgMinutes >= 0);

  // Audit logs record all actions for this booking
  const bookingAudit = await listAuditLogs({ entityType: "booking", entityId: b.id });
  assert.equal(bookingAudit.length, 4); // create, update, checked_in, checked_out

  // Monthly report includes room-type breakdown & CSV exports include UTF-8 BOM + Thai headers
  const report = await getMonthlyReport("2026-12");
  assert.equal(report.byRoomType.length, 3);
  assert.equal(report.realizedRevenue, 4 * 1800);
  const repCsv = await exportMonthlyReportCsv("2026-12");
  assert.ok(repCsv.csv.startsWith("\uFEFF"));
  assert.match(repCsv.csv, /Deluxe/);

  await issueReceipt({ bookingId: b.id, payerName: "สมชาย ใจดี", paymentMethod: "promptpay", includeVat: true }, "2026-12-28", manager);
  const rcCsv = await exportReceiptsCsv();
  assert.ok(rcCsv.csv.startsWith("\uFEFF"));
  assert.match(rcCsv.csv, /RCP-2569-0001/);
});

test("CLI legacy CSV migration supports --dry-run, Buddhist Era dates, and anti-double-booking", async () => {
  const csv = [
    "ห้อง,ชื่อแขก,เบอร์โทร,ผู้เข้าพัก,เช็คอิน,เช็คเอาท์,ราคา,ช่องทาง,หมายเหตุ",
    "101,แขกเก่าหนึ่ง,081-111-1111,2,10/01/2570,12/01/2570,1200,โทร,ย้ายจาก Excel",
    "101,แขกชนกันในไฟล์,081-222-2222,2,11/01/2570,13/01/2570,1200,agoda,ต้องโดนข้าม",
    "999,ห้องไม่มีจริง,,1,10/01/2570,11/01/2570,,phone,",
  ].join("\n");

  const preview = await runCsvImport(csv, { dryRun: true });
  assert.equal(preview.total, 3);
  assert.equal(preview.imported, 1);
  assert.equal(preview.conflicts.length, 1);
  assert.equal(preview.errors.length, 1);
  assert.equal((await listBookings()).length, 0); // dry-run writes nothing

  const live = await runCsvImport(csv, { dryRun: false });
  assert.equal(live.imported, 1);
  assert.equal(live.conflicts.length, 1);
  assert.equal(live.errors.length, 1);
  const saved = await listBookings();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].checkIn, "2027-01-10");
  assert.equal(saved[0].checkOut, "2027-01-12");
});

test("Excel (.xlsx) template round-trips through 2-step preview & commit and catches re-import overlaps", async () => {
  const xlsxBuf = await generateImportTemplateXlsx("2026-12-01");
  const parsedRows = await parseSpreadsheetBuffer(xlsxBuf, "legacy-400.xlsx");
  assert.equal(parsedRows.length, 3);

  const preview1 = await previewLegacyImport(parsedRows);
  assert.equal(preview1.readyCount, 3);
  assert.equal(preview1.conflictCount, 0);
  assert.equal((await listBookings()).length, 0);

  const manager = await authenticateStaff("manager", "1234");
  const committed = await commitLegacyImport(
    preview1.items.filter((i) => i.status === "ready"),
    manager,
    "legacy-400.xlsx",
  );
  assert.equal(committed.imported, 3);
  assert.equal((await listBookings()).length, 3);

  // One batch audit log entry instead of 3 individual spam entries
  const importAudit = (await listAuditLogs({ entityType: "booking" })).filter((a) => a.action === "booking.import");
  assert.equal(importAudit.length, 1);
  assert.match(importAudit[0].summary, /legacy-400\.xlsx/);

  // Re-previewing the same file flags all 3 rows as conflict against DB
  const preview2 = await previewLegacyImport(parsedRows);
  assert.equal(preview2.readyCount, 0);
  assert.equal(preview2.conflictCount, 3);
});
