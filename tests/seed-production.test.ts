// Runs in its own process (node --test isolates files): production seeding must not use "1234".
import { test } from "node:test";
import assert from "node:assert/strict";

test("Fix 3: production seed uses PMS_INITIAL_PASSWORD (or a random one), never 1234, and forces a change", async () => {
  (process.env as Record<string, string>).NODE_ENV = "production"; // NODE_ENV is typed read-only
  process.env.PMS_AUTH_SECRET = "s".repeat(48);
  process.env.PMS_INITIAL_PASSWORD = "Initial-Pass-2026";
  const { openDatabase, setDb } = await import("../lib/db.ts");
  const { authenticateStaff } = await import("../lib/service.ts");
  setDb(openDatabase(":memory:"));

  await assert.rejects(() => authenticateStaff("manager", "1234"), /ไม่ถูกต้อง/);
  const user = await authenticateStaff("manager", "Initial-Pass-2026");
  assert.equal(user.mustChangePassword, true);
});

test("Fix 3: an upgraded database whose account still has 1234 (flag 0) is forced to change it in production", async () => {
  const { getDb } = await import("../lib/db.ts");
  const { hashPassword } = await import("../lib/auth-crypto.ts");
  const { authenticateStaff } = await import("../lib/service.ts");
  await getDb().execute("UPDATE users SET password_hash = ?, must_change_password = 0 WHERE username = 'frontdesk'", [hashPassword("1234")]);
  const user = await authenticateStaff("frontdesk", "1234");
  assert.equal(user.mustChangePassword, true);
});
