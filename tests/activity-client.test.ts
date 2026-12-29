import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { destroyTelemetry, initTelemetry, trackRouteView } from "../client/src/lib/telemetry";

test("native activity includes the account session and retries only the owner's unsent events", async t => {
  const globals = (name: string, value: unknown) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  };
  const memory = () => {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    };
  };
  const network = { onLine: true };
  const win = new EventTarget();
  const local = memory();
  globals("navigator", network);
  globals("localStorage", local);
  globals("sessionStorage", memory());
  globals("window", win);
  globals("document", Object.assign(new EventTarget(), { hidden: false }));
  const calls: { path: string; init: RequestInit; body: any }[] = [];
  let interrupt = true;
  let retry = false;
  globals("fetch", async (path: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ path, init, body });
    if (body.route === "/animals" && interrupt) throw Error("Connection interrupted");
    if (body.route === "/weights" && retry) return { ok: false, status: 500 };
    return { ok: true, status: 200 };
  });
  try {
    local.setItem("breedlog_telemetry_queue", JSON.stringify([{ eventType: "unattributed" }]));
    initTelemetry("farm-a");
    initTelemetry("farm-a");
    assert.deepEqual(calls.map(c => c.body.eventType || "heartbeat"), ["app_open", "heartbeat"]);
    const first = calls[0].body.sessionId;
    assert.equal(calls[1].path, "/api/activity/session/heartbeat");
    assert.equal(calls[1].body.sessionId, first);
    network.onLine = false;
    win.dispatchEvent(new Event("offline"));
    trackRouteView("/animals");
    trackRouteView("/health");
    destroyTelemetry();
    network.onLine = true;
    win.dispatchEvent(new Event("online"));
    assert.equal(calls.length, 2);
    initTelemetry("farm-b");
    await tick();
    assert.notEqual(calls[2].body.sessionId, first);
    assert.equal(calls.length, 4);
    initTelemetry("farm-a");
    await tick();
    assert.deepEqual(calls.slice(4).map(c => c.body.route || c.body.eventType || "heartbeat"),
      ["app_open", "heartbeat", "offline_detected", "/animals"]);
    interrupt = false;
    win.dispatchEvent(new Event("online"));
    await tick();
    assert.deepEqual(calls.slice(8).map(c => c.body.route || c.body.eventType),
      ["online_restored", "/animals", "/health"]);
    assert.ok(calls.slice(4).every(c => c.body.sessionId === first));
    assert.ok(calls.every(c => c.init.credentials === "include" && c.init.method === "POST"));
    assert.ok(calls.every(c => !JSON.stringify(c.body).includes("farm-")));
    assert.equal(local.getItem("breedlog_telemetry_queue"), null);
    destroyTelemetry();
    trackRouteView("/auth/login");
    assert.equal(calls.length, 11);
    for (const call of calls) {
      const headers = new Headers(call.init.headers);
      assert.equal(headers.get("X-Activity-Workspace"), call.body.sessionId === first ? "farm-a" : "farm-b");
    }

    initTelemetry("farm-a");
    network.onLine = false;
    trackRouteView("/weights");
    trackRouteView("/help");
    retry = true;
    network.onLine = true;
    win.dispatchEvent(new Event("online"));
    await tick();
    assert.deepEqual(calls.slice(-2).map(c => c.body.route), ["/weights", "/help"]);
    retry = false;
    win.dispatchEvent(new Event("online"));
    await tick();
    assert.equal(calls.filter(c => c.body.route === "/weights").length, 2);
    assert.equal(calls.filter(c => c.body.route === "/help").length, 1);
  } finally {
    destroyTelemetry();
  }
});
