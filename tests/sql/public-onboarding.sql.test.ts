import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import express from "express";

test("SQL-backed farmer accounts persist with isolated sessions and one-time recovery", async t => {
  // Never silently opt into a developer/farmer database. This runs only in the
  // existing disposable PostgreSQL CI service after its schema has been pushed.
  if (process.env.CI !== "true" || process.env.BREEDLOG_ISOLATED_SQL_CERT !== "1") {
    t.skip("Requires the explicitly authorized disposable CI database.");
    return;
  }
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.USE_IN_MEMORY_STORAGE, "0");
  const { pool } = await import("../../server/db");
  const database = await pool.query("SELECT current_database() AS name");
  assert.equal(database.rows[0].name, "breedlog_test", "Refusing to mutate a non-certification database");
  const { registerRoutes } = await import("../../server/routes");
  const { storage, DatabaseStorage } = await import("../../server/storage");
  assert.ok(storage instanceof DatabaseStorage);
  const nonce = randomUUID();
  const password = "SQL-isolated-test-password";
  let server: ReturnType<typeof createServer>;
  let base = "";
  const start = async () => {
    const app = express();
    app.use(express.json());
    server = createServer(app);
    await registerRoutes(server, app);
    app.use((err: any, _req: any, res: any, _next: any) => {
      const cause = err.cause || err;
      console.error("[SQL certification]", { code: cause.code, table: cause.table, column: cause.column, constraint: cause.constraint });
      res.status(500).json({ message: "Certification request failed" });
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  };
  const stop = async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  };
  const request = async (path: string, body?: any, cookie = "") => {
    const res = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] || cookie };
  };
  await start();
  try {
    await t.test("atomic fixed-window identity budgets across SQL storage instances", async () => {
      const stores = Array.from({ length: 4 }, () => new DatabaseStorage());
      for (const limit of [3, 5, 12]) {
        const key = `auth-limit:${randomUUID()}`;
        const window = Math.floor(Date.now() / 900_000);
        const results = await Promise.all(Array.from({ length: 48 }, (_, i) => stores[i % stores.length].consumeAuthAttempt(key, window, limit)));
        assert.equal(results.filter(Boolean).length, limit);
        assert.equal(await new DatabaseStorage().consumeAuthAttempt(key, window, limit), false, "new instance cannot reset budget");
        assert.equal(await stores[0].consumeAuthAttempt(key, window + 1, limit), true);
        assert.equal(await stores[1].consumeAuthAttempt(key, window, limit), false, "late old-window arrival must not reset newer counter");
        const next = await Promise.all(Array.from({ length: 32 }, (_, i) => stores[i % 4].consumeAuthAttempt(key, window + 1, limit)));
        assert.equal(next.filter(Boolean).length, Math.max(0, limit - 2), "old-window request consumes defensively, never over-admits");
      }
      const key = `auth-limit:${randomUUID()}`;
      await storage.setSystemSetting(key, "not-json");
      await assert.rejects(storage.consumeAuthAttempt(key, 1, 5));
      await storage.setSystemSetting(key, JSON.stringify({ window: 1, count: -3 }));
      assert.equal(await storage.consumeAuthAttempt(key, 1, 5), false);
    });
    const a = await request("/api/auth/register", { email: `sql-a-${nonce}@example.test`, password, acceptedTerms: true });
    const b = await request("/api/auth/register", { email: `sql-b-${nonce}@example.test`, password, acceptedTerms: true });
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.notEqual(a.body.profile.workspaceUserId, b.body.profile.workspaceUserId);
    await t.test("simultaneous activity and heartbeat requests share one account session", async () => {
      const sessionId = randomUUID();
      const userId = a.body.profile.workspaceUserId;
      const results = await Promise.all(Array.from({ length: 12 }, (_, i) =>
        i % 2 === 0
          ? request("/api/activity/event", { sessionId, eventType: "app_open" }, a.cookie)
          : request("/api/activity/session/heartbeat", { sessionId }, a.cookie)));
      for (const response of results) assert.equal(response.status, 200);
      const sessions = results.filter((_, i) => i % 2 === 1).map(result => result.body.session);
      assert.ok(sessions.every(session => session.userId === userId && session.id === sessions[0].id));
      // Switching accounts in another tab can leave the old session ID with the new cookie.
      const otherUser = b.body.profile.workspaceUserId;
      const before = await storage.getAdminActivityEvents({ userId: otherUser });
      // Even before a server session exists, the tab knows which workspace queued the event.
      const unseen = randomUUID();
      const firstRequest = async (path: string, cookie: string) => fetch(base + "/api/activity/" + path, {
        method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, "X-Activity-Workspace": userId },
        body: JSON.stringify({ sessionId: unseen, eventType: "offline_detected" }),
      });
      assert.equal((await firstRequest("event", b.cookie)).status, 409);
      assert.equal((await firstRequest("session/heartbeat", b.cookie)).status, 409);
      assert.equal(await storage.heartbeatAppSession(unseen, otherUser), undefined);
      assert.equal((await firstRequest("event", a.cookie)).status, 200);
      const stale = await request("/api/activity/event", { sessionId, eventType: "offline_detected" }, b.cookie);
      assert.deepEqual(await storage.getAdminActivityEvents({ userId: otherUser }), before);
      assert.equal(stale.status, 409);
      assert.equal((await request("/api/activity/session/heartbeat", { sessionId }, b.cookie)).status, 409);
      assert.equal(await storage.upsertAppSession(sessionId, b.body.profile.workspaceUserId), undefined);
      assert.equal(await storage.heartbeatAppSession(sessionId, b.body.profile.workspaceUserId), undefined);
    });
    await t.test("guide counters survive concurrent downloads without merging customers", async () => {
      const stores = [storage, new DatabaseStorage()];
      await Promise.all(Array.from({length: 12}, (_, i) =>
        stores[i % 2].recordGuideDownload(a.body.profile.accountId, i % 3 === 0 ? "manual" : "tour")));
      const report = await new DatabaseStorage().getGuideAnalytics();
      const row = report.free.find(customer => customer.email === `sql-a-${nonce}@example.test`);
      assert.equal(row?.tour, 8);
      assert.equal(row?.manual, 4);
      assert.ok(!report.free.some(customer => customer.email === `sql-b-${nonce}@example.test`));
      assert.ok(!report.paid.some(customer => customer.email === row?.email));
    });
    await t.test("concurrent signup/login/recovery HTTP requests cannot bypass identity budgets", async () => {
      const email = `sql-a-${nonce}@example.test`;
      for (const [path, body, admitted] of [
        ["/api/auth/register", { email, password, acceptedTerms: true }, 4],
        ["/api/auth/login", { email, password: "incorrect-password" }, 12],
        ["/api/auth/recovery/request", { email }, 3],
      ] as const) {
        const results = await Promise.all(Array.from({ length: 24 }, () => request(path, body)));
        assert.equal(results.filter(row => row.status !== 429).length, admitted, path);
        assert.ok(results.filter(row => row.status === 429).every(row => row.body.code === "AUTH_RATE_LIMITED"));
        assert.ok(results.every(row => row.status !== 200 && row.status !== 201), "invalid attempts must not authenticate");
      }
    });
    assert.deepEqual((await request("/api/animals", undefined, a.cookie)).body, []);
    const record = await request("/api/animals", { tagId: `SQL-${nonce}`, sex: "ewe" }, a.cookie);
    assert.equal(record.status, 201);
    assert.equal((await request(`/api/animals/${record.body.id}`, undefined, b.cookie)).status, 404);
    assert.deepEqual((await request("/api/animals", undefined, b.cookie)).body, []);
    const rows = await pool.query("SELECT user_id FROM animals WHERE id=$1", [record.body.id]);
    assert.equal(rows.rows[0].user_id, a.body.profile.workspaceUserId);

    // Rebuild the HTTP app and session middleware; only SQL retains the records
    // and session. This is not a claim about real hosting restart acceptance.
    await stop();
    await start();
    assert.equal((await request("/api/auth/me", undefined, a.cookie)).body.authenticated, true);
    assert.equal((await request("/api/animals", undefined, a.cookie)).body.length, 1);
    const reset = { token: a.body.recoveryCode, newPassword: "SQL-recovered-test-password" };
    const attempts = await Promise.all([
      request("/api/auth/recovery/confirm", reset), request("/api/auth/recovery/confirm", reset),
    ]);
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 400]);
    assert.equal((await request("/api/animals", undefined, a.cookie)).status, 401);
    assert.equal((await request("/api/animals", undefined, b.cookie)).status, 200);
  } finally {
    await stop();
    await pool.end();
    // The entire CI service is disposable; no cleanup queries target real data.
  }
});
