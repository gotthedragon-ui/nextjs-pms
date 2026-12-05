// End-to-end HTTP integration tests against a real Next.js server and isolated SQLite database.
// Verifies staff auth, role permissions, public guest booking, REST CRUD, CSV exports, and SSR pages.
// Run after `npm run build` via `npm run test:http`.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

let server: ChildProcess | null = null;
let baseUrl = process.env.PMS_TEST_URL ?? "";
let tempDir = "";
let managerCookie = "";

// `next start` runs in production mode: accounts are seeded with this password and must change it at first login.
const INITIAL_PASSWORD = "Initial-Pass-2026";
const CHANGED_PASSWORD = "Mini-PMS-Secure-2026";
const currentPassword = new Map<string, string>();

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      s.close(() => resolve(typeof addr === "object" && addr ? addr.port : 0));
    });
    s.on("error", reject);
  });
}

async function waitForServer(url: string, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/auth/me`);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Next.js server did not become ready at ${url}`);
}

/** Logs in; on the first login of an account also proves the forced password change and performs it. */
async function loginAs(username: string): Promise<string> {
  const password = currentPassword.get(username) ?? INITIAL_PASSWORD;
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `login failed for ${username}`);
  const body = await res.json();
  const pair = (res.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(pair, /^pms_session=/);
  if (!body.data.mustChangePassword) return pair;

  // Until the initial password is changed, every other staff API is refused.
  const blocked = await fetch(`${baseUrl}/api/rooms`, { headers: { Cookie: pair } });
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).error.code, "password_change_required");

  const changed = await fetch(`${baseUrl}/api/auth/password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: pair },
    body: JSON.stringify({ currentPassword: password, newPassword: CHANGED_PASSWORD }),
  });
  assert.equal(changed.status, 200, `password change failed for ${username}`);
  currentPassword.set(username, CHANGED_PASSWORD);
  const newPair = (changed.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(newPair, /^pms_session=/);
  return newPair;
}

async function reqJson(method: string, route: string, body?: unknown, cookie = managerCookie) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers["Cookie"] = cookie;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = res.status === 204 ? null : await res.json();
  return { status: res.status, json };
}

before(async () => {
  if (!baseUrl) {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-pms-http-"));
    const dbPath = path.join(tempDir, "test.db");
    const port = await freePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    server = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], {
      env: {
        ...process.env,
        DATABASE_URL: "",
        PMS_DB_PATH: dbPath,
        PMS_AUTH_SECRET: crypto.randomBytes(32).toString("hex"),
        PMS_INITIAL_PASSWORD: INITIAL_PASSWORD,
      },
      stdio: "ignore",
    });
    await waitForServer(baseUrl);
  }
  managerCookie = await loginAs("manager");
});

after(async () => {
  if (server) {
    const exited = new Promise<void>((resolve) => {
      if (!server || server.exitCode !== null) return resolve();
      server.once("exit", () => resolve());
    });
    server.kill();
    await exited;
    server = null;
  }
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test("HTTP: auth protects staff pages/APIs, separates roles, and keeps /book & iCal public", async () => {
  // Unauthenticated staff API returns 401
  const unauthRooms = await reqJson("GET", "/api/rooms", undefined, "");
  assert.equal(unauthRooms.status, 401);
  assert.equal(unauthRooms.json.error.code, "unauthorized");

  // Unauthenticated staff page redirects to /login
  const unauthHome = await fetch(`${baseUrl}/`, { redirect: "manual" });
  assert.equal(unauthHome.status, 307);
  assert.match(unauthHome.headers.get("location") ?? "", /\/login/);

  // Public guest booking page & APIs remain accessible without login
  assert.equal((await fetch(`${baseUrl}/book`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/login`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/public/availability?checkIn=2027-04-01&checkOut=2027-04-02`)).status, 200);
  // The staff iCal (with guest names) needs login; the OTA link is the anonymous /api/ical/:token
  assert.equal((await fetch(`${baseUrl}/api/rooms/1/ical`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/ical/${"0".repeat(64)}`)).status, 404);

  // Bad password returns 401
  const badLogin = await reqJson("POST", "/api/auth/login", { username: "manager", password: "wrong" }, "");
  assert.equal(badLogin.status, 401);

  // 5 wrong passwords for one username from one address → the 6th try is refused even before checking it
  for (let i = 0; i < 5; i++) {
    const r = await reqJson("POST", "/api/auth/login", { username: "nobody", password: `guess-${i}` }, "");
    assert.equal(r.status, 401);
  }
  const locked = await reqJson("POST", "/api/auth/login", { username: "nobody", password: "guess-6" }, "");
  assert.equal(locked.status, 429);
  assert.equal(locked.json.error.code, "too_many_attempts");

  // Forging a new X-Forwarded-For on every try does not get around the per-username limit (20 / 15 min)
  let lastStatus = 0;
  for (let i = 0; i < 21; i++) {
    const r = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": `203.0.113.${i}` },
      body: JSON.stringify({ username: "spray", password: `guess-${i}` }),
    });
    lastStatus = r.status;
  }
  assert.equal(lastStatus, 429);

  // Role checks: housekeeping cannot view reports or add rooms (403)
  const hkCookie = await loginAs("housekeeping");
  assert.equal((await reqJson("GET", "/api/housekeeping/live", undefined, hkCookie)).status, 200);
  assert.equal((await reqJson("GET", "/api/reports/monthly", undefined, hkCookie)).status, 403);
  assert.equal((await reqJson("POST", "/api/rooms", { number: "901", type: "Standard", rate: 1000 }, hkCookie)).status, 403);

  // Role checks: reception cannot view reports, audit log, import Excel, or add rooms (403)
  const frontCookie = await loginAs("frontdesk");
  assert.equal((await reqJson("GET", "/api/bookings", undefined, frontCookie)).status, 200);
  assert.equal((await reqJson("GET", "/api/reports/monthly", undefined, frontCookie)).status, 403);
  assert.equal((await reqJson("GET", "/api/audit", undefined, frontCookie)).status, 403);
  assert.equal((await reqJson("POST", "/api/import/preview", { sample: true }, frontCookie)).status, 403);
  assert.equal((await reqJson("POST", "/api/rooms", { number: "902", type: "Standard", rate: 1000 }, frontCookie)).status, 403);
});

test("HTTP: GET /api/rooms returns 30 seeded rooms and supports CRUD", async () => {
  const list = await reqJson("GET", "/api/rooms");
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 30);

  const created = await reqJson("POST", "/api/rooms", { number: "303", type: "Suite", rate: 3800 });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.number, "303");

  const roomId = created.json.data.id;
  const updated = await reqJson("PATCH", `/api/rooms/${roomId}`, { rate: 4000 });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.data.rate, 4000);

  const st = await reqJson("POST", `/api/rooms/${roomId}/status`, { status: "dirty" });
  assert.equal(st.status, 200);
  assert.equal(st.json.data.status, "dirty");

  const del = await reqJson("DELETE", `/api/rooms/${roomId}`);
  assert.equal(del.status, 204);
});

test("HTTP: bookings lifecycle, 409 double-booking, validation 400, and malformed JSON", async () => {
  const roomsRes = await reqJson("GET", "/api/rooms");
  const room205 = roomsRes.json.data.find((r: { number: string }) => r.number === "205");

  // Malformed JSON and non-object JSON return 400 invalid_json (never 500)
  const badJson = await fetch(`${baseUrl}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: managerCookie },
    body: "{not-json",
  });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error.code, "invalid_json");

  const arrJson = await reqJson("POST", "/api/bookings", [1, 2, 3]);
  assert.equal(arrJson.status, 400);
  assert.equal(arrJson.json.error.code, "invalid_json");

  // Non-numeric / hex / scientific IDs return 404
  for (const rawId of ["abc", "0x1", "1e2"]) {
    const badId = await reqJson("GET", `/api/bookings/${rawId}`);
    assert.equal(badId.status, 404);
    assert.equal(badId.json.error.code, "not_found");
  }

  // Validation error returns 400 with field errors (including null guests)
  const invalid = await reqJson("POST", "/api/bookings", {
    roomId: room205.id,
    guestName: "   ",
    guests: null,
    checkIn: "2026-12-27",
    checkOut: "2026-12-24",
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error.code, "validation_error");
  assert.ok(invalid.json.error.fields.guestName);
  assert.ok(invalid.json.error.fields.guests);
  assert.ok(invalid.json.error.fields.checkOut);

  // Create valid booking
  const created = await reqJson("POST", "/api/bookings", {
    roomId: room205.id,
    guestName: "สมชาย ใจดี",
    contact: "081-234-5678",
    guests: 2,
    checkIn: "2026-12-24",
    checkOut: "2026-12-27",
    note: "ขอเตียงเสริม",
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.nights, 3);
  assert.equal(created.json.data.total, 5400);
  const bookingId = created.json.data.id;

  // Overlapping booking returns 409 booking_overlap
  const clash = await reqJson("POST", "/api/bookings", {
    roomId: room205.id,
    guestName: "แขกชนกัน",
    guests: 2,
    checkIn: "2026-12-26",
    checkOut: "2026-12-28",
  });
  assert.equal(clash.status, 409);
  assert.equal(clash.json.error.code, "booking_overlap");
  assert.match(clash.json.error.message, /205/);

  // Available search excludes 205, unless excludeBookingId is passed
  const avail = await reqJson("GET", "/api/rooms/available?checkIn=2026-12-25&checkOut=2026-12-26&type=Deluxe");
  assert.equal(avail.status, 200);
  assert.equal(avail.json.data.length, 9);
  const availEdit = await reqJson("GET", `/api/rooms/available?checkIn=2026-12-25&checkOut=2026-12-26&type=Deluxe&excludeBookingId=${bookingId}`);
  assert.equal(availEdit.status, 200);
  assert.equal(availEdit.json.data.length, 10);

  // Cannot delete room that has a booking
  const delInUse = await reqJson("DELETE", `/api/rooms/${room205.id}`);
  assert.equal(delInUse.status, 409);
  assert.equal(delInUse.json.error.code, "room_in_use");

  // Monthly report reflects the booking + CSV export downloads UTF-8 CSV
  const report = await reqJson("GET", "/api/reports/monthly?month=2026-12");
  assert.equal(report.status, 200);
  assert.equal(report.json.data.soldRoomNights, 3);
  assert.equal(report.json.data.revenue, 5400);
  assert.equal(report.json.data.byRoomType.length, 3);

  const reportCsvRes = await fetch(`${baseUrl}/api/reports/monthly/export?month=2026-12`, {
    headers: { Cookie: managerCookie },
  });
  assert.equal(reportCsvRes.status, 200);
  assert.match(reportCsvRes.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(await reportCsvRes.text(), /Deluxe/);

  // Cancel booking frees the dates
  const cancel = await reqJson("POST", `/api/bookings/${bookingId}/status`, { status: "cancelled" });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.json.data.status, "cancelled");
});

test("HTTP: check-in → in-house edit rules → check-out → live housekeeping turnaround", async () => {
  const roomsRes = await reqJson("GET", "/api/rooms");
  const room101 = roomsRes.json.data.find((r: { number: string }) => r.number === "101");
  const room102 = roomsRes.json.data.find((r: { number: string }) => r.number === "102");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const shift = (iso: string, d: number) => {
    const dt = new Date(iso + "T00:00:00Z");
    dt.setUTCDate(dt.getUTCDate() + d);
    return dt.toISOString().slice(0, 10);
  };

  const stay1 = await reqJson("POST", "/api/bookings", {
    roomId: room101.id,
    guestName: "แขกวันนี้",
    guests: 2,
    checkIn: today,
    checkOut: shift(today, 1),
  });
  assert.equal(stay1.status, 201);
  const ci = await reqJson("POST", `/api/bookings/${stay1.json.data.id}/status`, { status: "checked_in" });
  assert.equal(ci.status, 200);
  assert.equal(ci.json.data.status, "checked_in");

  // Edit in-house booking: cannot move room (409 guest_in_house), CAN extend checkOut
  const badMove = await reqJson("PATCH", `/api/bookings/${stay1.json.data.id}`, { roomId: room102.id });
  assert.equal(badMove.status, 409);
  assert.equal(badMove.json.error.code, "guest_in_house");

  const extend = await reqJson("PATCH", `/api/bookings/${stay1.json.data.id}`, { checkOut: shift(today, 2), note: "พักต่อ 1 คืน" });
  assert.equal(extend.status, 200);
  assert.equal(extend.json.data.nights, 2);

  // Check out sends room to housekeeping (dirty) and appears in /api/housekeeping/live
  const co = await reqJson("POST", `/api/bookings/${stay1.json.data.id}/status`, { status: "checked_out" });
  assert.equal(co.status, 200);
  const live = await reqJson("GET", "/api/housekeeping/live");
  assert.equal(live.status, 200);
  assert.ok(live.json.data.dirtyRooms.some((r: { number: string }) => r.number === "101"));

  // Housekeeping marks room clean and increments turnaround count
  const cleaned = await reqJson("POST", `/api/rooms/${room101.id}/status`, { status: "clean" });
  assert.equal(cleaned.status, 200);
  assert.equal(cleaned.json.data.status, "clean");
  const liveAfter = await reqJson("GET", "/api/housekeeping/live");
  assert.ok(liveAfter.json.data.turnaround.completedCount >= 1);
});

test("HTTP: receipts (+CSV export), OTA iCal/sync, direct web booking, and audit trail", async () => {
  const pubAvail = await reqJson("GET", "/api/public/availability?checkIn=2027-03-10&checkOut=2027-03-12", undefined, "");
  assert.equal(pubAvail.status, 200);
  assert.ok(pubAvail.json.data.some((t: { type: string }) => t.type === "Suite"));

  const pubBook = await reqJson(
    "POST",
    "/api/public/bookings",
    {
      roomType: "Suite",
      guestName: "แขกจองตรง",
      contact: "089-999-8888",
      guests: 2,
      checkIn: "2027-03-10",
      checkOut: "2027-03-12",
      note: "ขอเช็คอิน 15:00",
    },
    "",
  );
  assert.equal(pubBook.status, 201);
  assert.equal(pubBook.json.data.source, "direct-web");
  assert.equal(pubBook.json.data.total, 7000);
  const bookedId = pubBook.json.data.id;
  const bookedRoomId = pubBook.json.data.roomId;

  const rc = await reqJson("POST", "/api/receipts", {
    bookingId: bookedId,
    payerName: "แขกจองตรง",
    paymentMethod: "promptpay",
    includeVat: true,
  });
  assert.equal(rc.status, 201);
  assert.match(rc.json.data.receiptNo, /^RCP-\d{4}-\d{4}$/);

  const rcCsvRes = await fetch(`${baseUrl}/api/receipts/export`, { headers: { Cookie: managerCookie } });
  assert.equal(rcCsvRes.status, 200);
  assert.match(await rcCsvRes.text(), new RegExp(rc.json.data.receiptNo));

  const dupRc = await reqJson("POST", "/api/receipts", {
    bookingId: bookedId,
    payerName: "ซ้ำ",
    paymentMethod: "cash",
  });
  assert.equal(dupRc.status, 409);
  assert.equal(dupRc.json.error.code, "receipt_exists");

  // Voiding a receipt is manager-only; afterwards a corrected receipt can be issued for the same booking.
  const rcId = rc.json.data.id;
  const frontVoid = await reqJson("POST", `/api/receipts/${rcId}/void`, { reason: "ทดสอบ" }, await loginAs("frontdesk"));
  assert.equal(frontVoid.status, 403);
  const noReason = await reqJson("POST", `/api/receipts/${rcId}/void`, { reason: "" });
  assert.equal(noReason.status, 400);
  const voided = await reqJson("POST", `/api/receipts/${rcId}/void`, { reason: "ออกชื่อผิด" });
  assert.equal(voided.status, 200);
  assert.ok(voided.json.data.voidedAt);
  const voidedPage = await fetch(`${baseUrl}/receipts/${rcId}`, { headers: { Cookie: managerCookie } });
  assert.match((await voidedPage.text()).replace(/<!-- -->/g, ""), /ยกเลิก \(VOID\)/);
  const reissued = await reqJson("POST", "/api/receipts", { bookingId: bookedId, payerName: "แขกจองตรง (แก้ชื่อ)", paymentMethod: "promptpay" });
  assert.equal(reissued.status, 201);
  assert.notEqual(reissued.json.data.receiptNo, rc.json.data.receiptNo);

  const icalRes = await fetch(`${baseUrl}/api/rooms/${bookedRoomId}/ical`, { headers: { Cookie: managerCookie } });
  assert.equal(icalRes.status, 200);
  assert.match(icalRes.headers.get("content-type") ?? "", /text\/calendar/);
  assert.match(await icalRes.text(), /DTSTART;VALUE=DATE:20270310/);

  // Public OTA feed: by secret token, same dates, but no guest data; a new link retires the old one
  const rotated = await reqJson("POST", `/api/rooms/${bookedRoomId}/ical-token`);
  assert.equal(rotated.status, 200);
  const publicFeed = await fetch(`${baseUrl}/api/ical/${rotated.json.data.token}`);
  assert.equal(publicFeed.status, 200);
  const publicIcs = await publicFeed.text();
  assert.match(publicIcs, /DTSTART;VALUE=DATE:20270310/);
  assert.match(publicIcs, /SUMMARY:Not available/);
  assert.ok(!publicIcs.includes("แขกจองตรง"));
  assert.ok(!publicIcs.includes("089-999-8888"));
  const rotatedAgain = await reqJson("POST", `/api/rooms/${bookedRoomId}/ical-token`);
  assert.equal((await fetch(`${baseUrl}/api/ical/${rotated.json.data.token}`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/ical/${rotatedAgain.json.data.token}`)).status, 200);

  // Web booking shows up for a confirmation call; staff can mark it verified
  const verified = await reqJson("POST", `/api/bookings/${bookedId}/verify`);
  assert.equal(verified.status, 200);
  assert.ok(verified.json.data.verifiedAt);

  const otaSync = await reqJson("POST", "/api/channels/sync", {
    channel: "agoda",
    roomId: bookedRoomId,
    mode: "booking",
    booking: { externalRef: "AGD-HTTP-1", guestName: "Agoda Overlap", checkIn: "2027-03-11", checkOut: "2027-03-13" },
  });
  assert.equal(otaSync.status, 200);
  assert.equal(otaSync.json.data.imported, 0);
  assert.equal(otaSync.json.data.conflicts, 1);

  const audit = await reqJson("GET", "/api/audit");
  assert.equal(audit.status, 200);
  assert.ok(audit.json.data.length >= 3);

  // Manager-only Excel (.xlsx) template download → multipart upload preview → commit → re-preview conflict
  const tplRes = await fetch(`${baseUrl}/api/import/template?format=xlsx`, { headers: { Cookie: managerCookie } });
  assert.equal(tplRes.status, 200);
  assert.match(tplRes.headers.get("content-type") ?? "", /spreadsheetml/);
  const xlsxBytes = new Uint8Array(await tplRes.arrayBuffer());

  const fd = new FormData();
  fd.append("file", new Blob([xlsxBytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "future-400.xlsx");
  const prevRes = await fetch(`${baseUrl}/api/import/preview`, {
    method: "POST",
    headers: { Cookie: managerCookie },
    body: fd,
  });
  assert.equal(prevRes.status, 200);
  const prevJson = await prevRes.json();
  assert.equal(prevJson.data.readyCount, 3);
  assert.equal(prevJson.data.conflictCount, 0);

  const commitRes = await reqJson("POST", "/api/import/commit", {
    filename: "future-400.xlsx",
    rows: prevJson.data.items,
  });
  assert.equal(commitRes.status, 201);
  assert.equal(commitRes.json.data.imported, 3);

  // Uploading the exact same file again catches all 3 overlaps
  const fd2 = new FormData();
  fd2.append("file", new Blob([xlsxBytes]), "future-400.xlsx");
  const prev2 = await fetch(`${baseUrl}/api/import/preview`, {
    method: "POST",
    headers: { Cookie: managerCookie },
    body: fd2,
  });
  assert.equal(prev2.status, 200);
  assert.equal((await prev2.json()).data.conflictCount, 3);
});

test("HTTP: all SSR pages return 200 for authenticated manager and unknown routes return 404", async () => {
  const checks: [string, RegExp][] = [
    ["/", /วันนี้ · /],
    ["/calendar", /ผังห้องพัก \(14 วัน\)/],
    ["/calendar?days=30&type=Deluxe", /ผังห้องพัก \(30 วัน\)/],
    ["/search", /ค้นหาห้องว่าง/],
    ["/bookings", /รายการจอง/],
    ["/bookings/new", /จองใหม่/],
    ["/housekeeping", /งานแม่บ้าน · ต้องทำความสะอาด/],
    ["/receipts", /ใบเสร็จรับเงิน/],
    ["/reports", /รายงานประจำเดือน/],
    ["/channels", /เชื่อมต่อ Agoda และ Booking\.com/],
    ["/rooms", /Standard 18 · Deluxe 10 · Suite 2/],
    ["/import", /ย้ายข้อมูลการจองจาก Excel/],
    ["/audit", /ประวัติการแก้ไข/],
    ["/book", /จองห้องพักกับโรงแรมโดยตรง/],
  ];
  for (const [p, pattern] of checks) {
    const res = await fetch(`${baseUrl}${p}`, { headers: { Cookie: managerCookie } });
    assert.equal(res.status, 200, `expected 200 for ${p}, got ${res.status}`);
    const html = (await res.text()).replace(/<!-- -->/g, "");
    assert.match(html, pattern, `expected ${pattern} in ${p}`);
  }
  const notFoundRes = await fetch(`${baseUrl}/bookings/999999`, { headers: { Cookie: managerCookie } });
  assert.equal(notFoundRes.status, 404);
  assert.match(await notFoundRes.text(), /ไม่พบหน้าที่ต้องการ/);
  assert.equal((await fetch(`${baseUrl}/receipts/999999`, { headers: { Cookie: managerCookie } })).status, 404);

  // Broken date links show the form (with a validation message) instead of a 500 page.
  for (const p of ["/search?checkIn=abc", "/bookings/new?checkIn=abc&checkOut=xyz"]) {
    const res = await fetch(`${baseUrl}${p}`, { headers: { Cookie: managerCookie } });
    assert.equal(res.status, 200, `expected 200 for ${p}, got ${res.status}`);
  }

  // The flash banner never shows text typed into the URL.
  // (Next.js also embeds the page URL in its JSON page data; only the rendered alert boxes matter here.)
  const alertsOn = async (query: string) => {
    const html = (await (await fetch(`${baseUrl}/?${query}`, { headers: { Cookie: managerCookie } })).text()).replace(/<!-- -->/g, "");
    return [...html.matchAll(/<div class="alert[^"]*"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => m[1]);
  };
  assert.deepEqual(await alertsOn(`error=${encodeURIComponent("SPOOFED-ALERT")}`), []);
  assert.deepEqual(await alertsOn(`msg=saved&room=${encodeURIComponent("FAKE ROOM!")}`), ["บันทึกการจองแล้ว"]);
  assert.deepEqual(await alertsOn("msg=saved&room=205"), ["ห้อง 205: บันทึกการจองแล้ว"]);
});
