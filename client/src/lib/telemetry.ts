/**
 * BreedLog Telemetry Client
 * Best-effort activity reporting for authenticated workspaces.
 */

const SESSION_KEY = "breedlog_telemetry_session_id";
const QUEUE_KEY = "breedlog_telemetry_queue";
const HEARTBEAT_INTERVAL_MS = 60_000; // 60 seconds

let _sessionId: string | null = null;
let _heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let workspace: string | null = null;
let flushing: string | null = null;

// ── Session ID ────────────────────────────────────────────────────────────────

function getSessionId(): string {
  if (_sessionId) return _sessionId;
  try {
    const stored = sessionStorage.getItem(SESSION_KEY + ":" + workspace);
    if (stored) { _sessionId = stored; return _sessionId; }
  } catch { /* sessionStorage unavailable */ }
  _sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try { sessionStorage.setItem(SESSION_KEY + ":" + workspace, _sessionId); } catch { /* ok */ }
  return _sessionId;
}

// ── Offline queue ─────────────────────────────────────────────────────────────

interface QueuedEvent {
  eventType: string;
  eventCategory?: string;
  route?: string;
  feature?: string;
  metadata?: Record<string, unknown>;
  occurredAt: string;
  sessionId: string;
}

function loadQueue(owner: string): QueuedEvent[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY + ":" + owner);
    if (!raw) return [];
    return JSON.parse(raw) as QueuedEvent[];
  } catch { return []; }
}

function saveQueue(owner: string, q: QueuedEvent[]): void {
  try {
    // Cap queue at 100 items to avoid unbounded growth
    const capped = q.slice(-100);
    localStorage.setItem(QUEUE_KEY + ":" + owner, JSON.stringify(capped));
  } catch { /* storage unavailable */ }
}

function enqueue(ev: QueuedEvent): void {
  if (workspace) saveQueue(workspace, [...loadQueue(workspace), ev]);
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────

function getDeviceToken(): string | null {
  try {
    return localStorage.getItem("breedlog_device_token") ?? null;
  } catch { return null; }
}

function buildHeaders(): Record<string, string> {
  const token = getDeviceToken();
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

// Native API calls cross origins. Include the same HttpOnly session as other account requests.
function postActivity(url: string, body: object): Promise<Response> {
  return fetch(url, {
    method: "POST",
    credentials: "include",
    headers: buildHeaders(),
    body: JSON.stringify(body),
    keepalive: true,
  });
}

// ── Core send ─────────────────────────────────────────────────────────────────

function sendEvent(eventType: string, opts: {
  eventCategory?: string;
  route?: string;
  feature?: string;
  metadata?: Record<string, unknown>;
} = {}): void {
  try {
    if (!workspace) return;
    const ev: QueuedEvent = {
      eventType,
      eventCategory: opts.eventCategory,
      route: opts.route,
      feature: opts.feature,
      metadata: opts.metadata,
      occurredAt: new Date().toISOString(),
      sessionId: getSessionId(),
    };

    if (!navigator.onLine) {
      enqueue(ev);
      return;
    }

    void postActivity("/api/activity/event", ev).catch(() => {});
  } catch { /* never crash */ }
}

// ── Offline queue flush ───────────────────────────────────────────────────────

async function flushQueue(): Promise<void> {
  const owner = workspace;
  if (!owner || flushing === owner || !navigator.onLine) return;
  const queue = loadQueue(owner);
  if (!queue.length) return;
  flushing = owner;
  try {
    for (const event of queue) {
      if (workspace !== owner || !navigator.onLine) break;
      const response = await postActivity("/api/activity/event", event);
      if (!response.ok) break;
      // Preserve the unsent tail and anything queued during this request.
      const current = loadQueue(owner);
      if (JSON.stringify(current[0]) !== JSON.stringify(event)) break;
      saveQueue(owner, current.slice(1));
    }
  } catch { /* Retry on reconnect. */ } finally {
    if (flushing === owner) flushing = null;
  }
}

// ── Heartbeat ─────────────────────────────────────────────────────────────────

function sendHeartbeat(): void {
  try {
    if (!workspace || document.hidden || !navigator.onLine) return;
    void postActivity("/api/activity/session/heartbeat", { sessionId: getSessionId() }).catch(() => {});
  } catch { /* never crash */ }
}

function startHeartbeat(): void {
  if (_heartbeatTimer) return;
  _heartbeatTimer = setInterval(() => {
    sendHeartbeat();
  }, HEARTBEAT_INTERVAL_MS);
}

function stopHeartbeat(): void {
  if (_heartbeatTimer) {
    clearInterval(_heartbeatTimer);
    _heartbeatTimer = null;
  }
}

// ── Visibility change ─────────────────────────────────────────────────────────

function handleVisibilityChange(): void {
  try {
    if (document.hidden) {
      sendEvent("app_background", { eventCategory: "session" });
      stopHeartbeat();
    } else {
      sendEvent("app_foreground", { eventCategory: "session" });
      startHeartbeat();
      flushQueue().catch(() => {});
    }
  } catch { /* never crash */ }
}

// ── Online/offline ─────────────────────────────────────────────────────────────

function handleOnline(): void {
  try {
    sendEvent("online_restored", { eventCategory: "connectivity" });
    flushQueue().catch(() => {});
  } catch { /* never crash */ }
}

function handleOffline(): void {
  try {
    sendEvent("offline_detected", { eventCategory: "connectivity" });
  } catch { /* never crash */ }
}

// ── Public API ────────────────────────────────────────────────────────────────

export function initTelemetry(workspaceId: string): void {
  if (!workspaceId || workspaceId === workspace) return;
  destroyTelemetry();
  workspace = workspaceId;
  // Pre-upgrade analytics have no known owner. Never attribute them to a new login.
  try { localStorage.removeItem(QUEUE_KEY); } catch { /* storage unavailable */ }
  try {
    // app_open
    sendEvent("app_open", { eventCategory: "session" });

    // Start heartbeat
    startHeartbeat();
    sendHeartbeat();

    // Visibility
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Online / offline
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // Flush any queued events from previous offline sessions
    flushQueue().catch(() => {});
  } catch { /* never crash */ }
}

export function trackRouteView(route: string): void {
  try {
    sendEvent("route_view", { eventCategory: "navigation", route });
  } catch { /* never crash */ }
}

export function trackEvent(eventType: string, opts: {
  eventCategory?: string;
  route?: string;
  feature?: string;
  metadata?: Record<string, unknown>;
} = {}): void {
  try {
    sendEvent(eventType, opts);
  } catch { /* never crash */ }
}

export function destroyTelemetry(): void {
  workspace = null;
  _sessionId = null;
  try {
    stopHeartbeat();
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
  } catch { /* never crash */ }
}
