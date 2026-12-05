// Regression tests for the fixes in docs/DESIGN-FIXES.md (session secret, iCal privacy, login lockout,
// forced password change, safe redirect, malformed import rows, web-booking limits).
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createSessionToken, getSecret, verifySessionToken } from "../lib/auth-crypto.ts";
import { openDatabase, setDb, getDb } from "../lib/db.ts";
import { ApiError } from "../lib/errors.ts";
import { isBookingStatus, isValidContact, parsePublicBookingInput, safeNextPath, validateNewPassword } from "../lib/logic.ts";
import { checkRate, clientIp, recordHit, releaseHit, reserveHit, resetAllHits } from "../lib/rate-limit.ts";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  authenticateStaff,
  changeOwnPassword,
  commitLegacyImport,
  createBooking,
  createPublicBooking,
  getRoomICalFeedByToken,
  issueReceipt,
  listRoomICalTokens,
  listRooms,
  resolveSessionUser,
  rotateRoomICalToken,
  verifyWebBooking,
} from "../lib/service.ts";

beforeEach(() => {
  setDb(openDatabase(":memory:"));
  resetAllHits();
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
  assert.fail("expected an ApiError");
}

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    saved[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  try {
    fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const roomId = async (n: string) => (await listRooms()).find((r) => r.number === n)!.id;

// ---------- Fix 1: session secret ----------

test("Fix 1: production refuses to sign sessions without a long PMS_AUTH_SECRET", () => {
  const user = { id: 1, username: "manager", displayName: "M", role: "manager" as const };
  withEnv({ NODE_ENV: "production", PMS_AUTH_SECRET: undefined }, () => {
    assert.throws(() => createSessionToken(user), /PMS_AUTH_SECRET/);
  });
  withEnv({ NODE_ENV: "production", PMS_AUTH_SECRET: "too-short" }, () => {
    assert.throws(() => getSecret(), /32/);
  });
  withEnv({ NODE_ENV: "production", PMS_AUTH_SECRET: "x".repeat(40) }, () => {
    assert.ok(verifySessionToken(createSessionToken(user)));
  });
});

test("Fix 1: a token signed with the old hard-coded secret is rejected", () => {
  withEnv({ PMS_AUTH_SECRET: undefined, NODE_ENV: "test" }, () => {
    const payload = Buffer.from(
      JSON.stringify({ id: 999, username: "attacker", displayName: "x", role: "manager", exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64url");
    const sig = crypto.createHmac("sha256", "mini-pms-local-counter-secret-change-in-production").update(payload).digest("base64url");
    assert.equal(verifySessionToken(`${payload}.${sig}`), null);
  });
});

// ---------- Fix 2: iCal feed ----------

test("Fix 2: every room has a unique 64-hex feed token", async () => {
  const tokens = Object.values(await listRoomICalTokens());
  assert.equal(tokens.length, 30);
  assert.ok(tokens.every((t) => /^[0-9a-f]{64}$/.test(t)));
  assert.equal(new Set(tokens).size, 30);
});

test("Fix 2: the public feed has the dates but no guest data; rotating retires the old link", async () => {
  const id = await roomId("205");
  await createBooking({ roomId: id, guestName: "สมชาย ใจดี", contact: "081-234-5678", guests: 2, checkIn: "2027-02-10", checkOut: "2027-02-12", source: "phone" });
  const token = (await listRoomICalTokens())[id];
  const feed = await getRoomICalFeedByToken(token);
  assert.ok(feed);
  assert.match(feed.ics, /DTSTART;VALUE=DATE:20270210/);
  assert.match(feed.ics, /SUMMARY:Not available/);
  for (const secret of ["สมชาย", "081-234-5678", "phone", "mini-pms-booking-"]) assert.ok(!feed.ics.includes(secret), secret);

  assert.equal(await getRoomICalFeedByToken("0".repeat(64)), null);
  assert.equal(await getRoomICalFeedByToken("../../etc/passwd"), null);

  const { token: fresh } = await rotateRoomICalToken(id);
  assert.notEqual(fresh, token);
  assert.equal(await getRoomICalFeedByToken(token), null);
  assert.ok(await getRoomICalFeedByToken(fresh));
});

// ---------- Fix 3: lockout + password change ----------

test("Fix 3: rate limiter blocks the 6th attempt in the window and frees it afterwards", () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) {
    assert.ok(checkRate("login:x:ip", 5, 15 * 60_000, t0 + i).ok);
    recordHit("login:x:ip", t0 + i);
  }
  const blocked = checkRate("login:x:ip", 5, 15 * 60_000, t0 + 10);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.ok(blocked.retryAfterSec > 14 * 60);
  assert.ok(checkRate("login:x:ip", 5, 15 * 60_000, t0 + 15 * 60_000 + 5).ok);
  assert.ok(checkRate("login:y:ip", 5, 15 * 60_000, t0 + 10).ok, "other keys are not affected");
});

test("Fix 3: new password rules", () => {
  assert.ok(validateNewPassword("1234", "manager"));
  assert.ok(validateNewPassword("short", "manager"));
  assert.ok(validateNewPassword("11111111", "manager"));
  assert.ok(validateNewPassword("manager2026!", "manager"));
  assert.equal(validateNewPassword("Lobby-Green-2026", "manager"), null);
});

test("Fix 3: changing the password requires the current one and clears the forced-change flag", async () => {
  await getDb().execute("UPDATE users SET must_change_password = 1 WHERE username = 'frontdesk'");
  const user = await authenticateStaff("frontdesk", "1234");
  assert.equal(user.mustChangePassword, true);

  await expectApiError(() => changeOwnPassword(user, "wrong", "Lobby-Green-2026"), 400, "validation_error");
  await expectApiError(() => changeOwnPassword(user, "1234", "1234"), 400, "validation_error");
  const updated = await changeOwnPassword(user, "1234", "Lobby-Green-2026");
  assert.equal(updated.mustChangePassword, undefined);

  await expectApiError(() => authenticateStaff("frontdesk", "1234"), 401, "invalid_credentials");
  const again = await authenticateStaff("frontdesk", "Lobby-Green-2026");
  assert.equal(again.mustChangePassword, undefined);
});

test("Fix 3: the session token carries the forced-change flag", () => {
  const t = createSessionToken({ id: 1, username: "m", displayName: "M", role: "manager", mustChangePassword: true });
  assert.equal(verifySessionToken(t)?.mustChangePassword, true);
  const t2 = createSessionToken({ id: 1, username: "m", displayName: "M", role: "manager" });
  assert.equal(verifySessionToken(t2)?.mustChangePassword, undefined);
});

test("reserveHit counts at once (parallel requests cannot all pass) and releaseHit gives the slot back", () => {
  const r1 = reserveHit("t", 2, 60_000, 1000);
  const r2 = reserveHit("t", 2, 60_000, 1000);
  assert.ok(r1.ok && r2.ok);
  assert.equal(reserveHit("t", 2, 60_000, 1000).ok, false);
  releaseHit("t", r2.at!);
  assert.equal(reserveHit("t", 2, 60_000, 1000).ok, true);
});

test("isBookingStatus rejects inherited object keys", () => {
  assert.equal(isBookingStatus("checked_in"), true);
  assert.equal(isBookingStatus("toString"), false);
  assert.equal(isBookingStatus("__proto__"), false);
});

test("receipt numbers keep counting past 9999", async () => {
  const [room] = await listRooms();
  const mk = (checkIn: string, checkOut: string) =>
    createBooking({ roomId: room.id, guestName: "แขก", guests: 1, checkIn, checkOut });
  const b1 = await mk("2026-12-01", "2026-12-02");
  const b2 = await mk("2026-12-02", "2026-12-03");
  const b3 = await mk("2026-12-03", "2026-12-04");
  await getDb().execute(
    `INSERT INTO receipts (receipt_no, booking_id, payer_name, tax_id, payment_method, include_vat, nights, rate, subtotal, vat_amount, grand_total, issued_at)
     VALUES ('RCP-2569-9999', ?, 'x', '', 'cash', 0, 1, 1, 1, 0, 1, ?)`,
    [b1.id, new Date().toISOString()],
  );
  const pay = (bookingId: number) => issueReceipt({ bookingId, payerName: "x", paymentMethod: "cash" }, "2026-12-05");
  assert.equal((await pay(b2.id)).receiptNo, "RCP-2569-10000");
  assert.equal((await pay(b3.id)).receiptNo, "RCP-2569-10001");
});

test("Session revocation: a password change kills older cookies; role changes apply at once", async () => {
  const user = await authenticateStaff("frontdesk", "1234");
  const oldCookie = verifySessionToken(createSessionToken(user));
  assert.ok(await resolveSessionUser(oldCookie));

  // A cookie from before session_version existed (no "sv") still works until the first password change.
  const legacy = verifySessionToken(createSessionToken({ id: user.id, username: user.username, displayName: user.displayName, role: user.role }));
  assert.ok(await resolveSessionUser(legacy));

  const updated = await changeOwnPassword(user, "1234", "Lobby-Green-2026");
  assert.equal(await resolveSessionUser(oldCookie), null);
  assert.equal(await resolveSessionUser(legacy), null);
  const fresh = verifySessionToken(createSessionToken(updated));
  assert.equal((await resolveSessionUser(fresh))?.role, "reception");

  await getDb().execute("UPDATE users SET role = 'housekeeping' WHERE id = ?", [user.id]);
  assert.equal((await resolveSessionUser(fresh))?.role, "housekeeping");

  await getDb().execute("DELETE FROM users WHERE id = ?", [user.id]);
  assert.equal(await resolveSessionUser(fresh), null);
});

// ---------- Fix 4: redirect after login ----------

test("Fix 4: only safe internal paths survive as the post-login destination", () => {
  for (const bad of ["/\\evil.com", "//evil.com", "/%5Cevil.com", "https://evil.com", "javascript:alert(1)", "/\t/evil.com", "/" + "a".repeat(250), undefined, 42]) {
    assert.equal(safeNextPath(bad, "manager"), "/", JSON.stringify(bad));
  }
  assert.equal(safeNextPath("/bookings", "manager"), "/bookings");
  assert.equal(safeNextPath("/bookings/12?msg=saved", "reception"), "/bookings/12?msg=saved");
  assert.equal(safeNextPath("/reports", "housekeeping"), "/housekeeping");
  assert.equal(safeNextPath("/login", "manager"), "/");
});

// ---------- Fix 5: malformed import rows ----------

test("Fix 5: malformed import rows become per-row errors instead of crashing", async () => {
  const good = { line: 7, roomNumber: "205", guestName: "Good Row", guests: 2, checkIn: "2027-01-10", checkOut: "2027-01-12" };
  const res = await commitLegacyImport([
    null,
    "x",
    5,
    [],
    { line: -1, roomNumber: { a: 1 }, guestName: ["x"] },
    { line: 6, roomNumber: 206, guestName: "Number Room", checkIn: "2027-01-10", checkOut: "2027-01-12" },
    good,
  ]);
  assert.equal(res.imported, 2, JSON.stringify(res));
  assert.equal(res.errors.length, 5);
  assert.deepEqual(res.errors.slice(0, 4).map((e) => e.line), [2, 3, 4, 5]);
  assert.ok(res.errors.every((e) => !/TypeError|Cannot read/.test(e.reason)));
});

// ---------- Fix 6: guest web booking ----------

test("Fix 6: contact must be a phone number or e-mail", () => {
  for (const ok of ["081-234-5678", "0812345678", "+66 81 234 5678", "anna@example.com"]) assert.ok(isValidContact(ok), ok);
  for (const bad of ["call me", "1234", "abc@", "@x.com"]) assert.ok(!isValidContact(bad), bad);
});

test("Fix 6: web bookings are limited to today…+365 days and 14 nights", () => {
  const base = { roomType: "Suite", guestName: "Guest", contact: "081-234-5678", guests: 2 };
  const today = "2026-12-05";
  assert.ok(parsePublicBookingInput({ ...base, checkIn: "2026-12-05", checkOut: "2026-12-19" }, today).ok);
  const past = parsePublicBookingInput({ ...base, checkIn: "2026-12-04", checkOut: "2026-12-06" }, today);
  assert.ok(!past.ok && past.errors.checkIn);
  const far = parsePublicBookingInput({ ...base, checkIn: "2028-01-10", checkOut: "2028-01-11" }, today);
  assert.ok(!far.ok && far.errors.checkIn);
  const long = parsePublicBookingInput({ ...base, checkIn: "2026-12-10", checkOut: "2026-12-25" }, today);
  assert.ok(!long.ok && long.errors.checkOut);
});

test("Fix 6: staff can mark a web booking as phoned and confirmed; other bookings cannot be 'verified'", async () => {
  const web = await createPublicBooking({ roomType: "Deluxe", guestName: "Web Guest", contact: "081-000-0009", guests: 2, checkIn: "2026-12-28", checkOut: "2026-12-30" });
  assert.equal(web.verifiedAt, null);
  const v = await verifyWebBooking(web.id);
  assert.ok(v.verifiedAt);
  const phone = await createBooking({ roomId: await roomId("101"), guestName: "Phone", guests: 1, checkIn: "2026-12-28", checkOut: "2026-12-29", source: "phone" });
  await expectApiError(() => verifyWebBooking(phone.id), 409, "not_web_booking");
});

test("Fix 3: the limiter's memory stays bounded when someone invents thousands of addresses", () => {
  for (let i = 0; i < 25_000; i++) recordHit(`login:x:10.0.${i}`);
  // after the cap the oldest keys were dropped, the newest still counted
  assert.ok(checkRate("login:x:10.0.24999", 1, 60_000).ok === false);
  assert.ok(checkRate("login:x:10.0.0", 1, 60_000).ok);
});

test("clientIp takes the first X-Forwarded-For entry and falls back to one shared bucket", () => {
  assert.equal(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } })), "1.2.3.4");
  assert.equal(clientIp(new Request("http://x")), "local");
});

test("upgrading an old database copies guest/dates/room into receipts issued before the snapshot columns", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pms-upgrade-rc-"));
  const file = path.join(dir, "old.db");
  openDatabase(file);
  const raw = new DatabaseSync(file);
  raw.exec(`INSERT INTO bookings (id, room_id, guest_name, contact, guests, check_in, check_out, rate, source, created_at)
            VALUES (1, 1, 'Old Guest', '', 1, '2026-12-20', '2026-12-22', 1000, 'phone', '2026-11-01T00:00:00.000Z')`);
  raw.exec(`INSERT INTO receipts (receipt_no, booking_id, payer_name, tax_id, payment_method, include_vat, nights, rate, subtotal, vat_amount, grand_total, issued_at)
            VALUES ('RCP-2569-0001', 1, 'x', '', 'cash', 0, 2, 1000, 2000, 0, 2000, '2026-12-22T00:00:00.000Z')`);
  for (const col of ["guest_name", "check_in", "check_out", "room_number", "room_type"]) raw.exec(`ALTER TABLE receipts DROP COLUMN ${col}`);
  raw.close();

  openDatabase(file); // migration runs
  const check = new DatabaseSync(file);
  const rc = check.prepare("SELECT guest_name, check_in, check_out, room_number, room_type FROM receipts").get() as Record<string, string>;
  check.close();
  assert.deepEqual({ ...rc }, { guest_name: "Old Guest", check_in: "2026-12-20", check_out: "2026-12-22", room_number: "101", room_type: "Standard" });
});

test("upgrading a database whose receipts.booking_id was UNIQUE keeps every receipt and allows void + re-issue", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pms-upgrade-void-"));
  const file = path.join(dir, "old.db");
  openDatabase(file);
  const raw = new DatabaseSync(file);
  raw.exec("DROP INDEX IF EXISTS idx_receipts_active_booking; DROP TABLE receipts;");
  raw.exec(`CREATE TABLE receipts (
    id INTEGER PRIMARY KEY, receipt_no TEXT NOT NULL UNIQUE, booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id),
    payer_name TEXT NOT NULL, tax_id TEXT NOT NULL DEFAULT '', payment_method TEXT NOT NULL, include_vat INTEGER NOT NULL DEFAULT 0,
    nights INTEGER NOT NULL, rate INTEGER NOT NULL, subtotal INTEGER NOT NULL, vat_amount INTEGER NOT NULL, grand_total INTEGER NOT NULL,
    issued_at TEXT NOT NULL)`);
  raw.exec(`INSERT INTO bookings (id, room_id, guest_name, contact, guests, check_in, check_out, rate, source, created_at)
            VALUES (1, 1, 'Old Guest', '', 1, '2026-12-20', '2026-12-22', 1000, 'phone', '2026-11-01T00:00:00.000Z')`);
  raw.exec(`INSERT INTO receipts (id, receipt_no, booking_id, payer_name, payment_method, nights, rate, subtotal, vat_amount, grand_total, issued_at)
            VALUES (7, 'RCP-2569-0007', 1, 'x', 'cash', 2, 1000, 2000, 0, 2000, '2026-12-22T00:00:00.000Z')`);
  raw.close();

  openDatabase(file); // migration rebuilds the table
  const db = new DatabaseSync(file);
  const kept = db.prepare("SELECT id, receipt_no, guest_name, voided_at FROM receipts").all() as Record<string, unknown>[];
  assert.deepEqual(kept.map((r) => ({ ...r })), [{ id: 7, receipt_no: "RCP-2569-0007", guest_name: "Old Guest", voided_at: null }]);
  const insert = `INSERT INTO receipts (receipt_no, booking_id, payer_name, payment_method, nights, rate, subtotal, vat_amount, grand_total, issued_at)
                  VALUES (?, 1, 'x', 'cash', 2, 1000, 2000, 0, 2000, '2026-12-23T00:00:00.000Z')`;
  assert.throws(() => db.prepare(insert).run("RCP-2569-0008"), /UNIQUE/); // still one active receipt per booking
  db.exec("UPDATE receipts SET voided_at = '2026-12-23T00:00:00.000Z' WHERE id = 7");
  db.prepare(insert).run("RCP-2569-0008"); // after voiding, a new one is allowed
  db.close();
});

test("Fix 6: upgrading an old database does not put past web bookings on the to-call list", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pms-upgrade-"));
  const file = path.join(dir, "old.db");
  // Build the current schema, then simulate a database from before the verified_at column
  openDatabase(file);
  const raw = new DatabaseSync(file);
  raw.exec(`INSERT INTO bookings (room_id, guest_name, contact, guests, check_in, check_out, rate, source, created_at)
            VALUES (1, 'Old Web', '0811111111', 1, '2026-12-20', '2026-12-21', 1000, 'direct-web', '2026-11-01T00:00:00.000Z'),
                   (2, 'Old Phone', '', 1, '2026-12-20', '2026-12-21', 1000, 'phone', '2026-11-01T00:00:00.000Z')`);
  raw.exec("ALTER TABLE bookings DROP COLUMN verified_at");
  raw.close();

  openDatabase(file); // migration runs
  const check = new DatabaseSync(file);
  const rows = check.prepare("SELECT guest_name, verified_at FROM bookings ORDER BY id").all() as { guest_name: string; verified_at: string | null }[];
  check.close();
  assert.equal(rows.find((r) => r.guest_name === "Old Web")!.verified_at, "2026-11-01T00:00:00.000Z");
  assert.equal(rows.find((r) => r.guest_name === "Old Phone")!.verified_at, null);
});
