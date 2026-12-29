// batch/http/stream.ts — generic per-session SSE hub. ZERO app knowledge.
//
// Server-Sent Events let the server PUSH to the browser without a refresh. htmx is
// client-initiated (request→swap); this is the additive piece that lets work the
// client never asked for — an async reasoner result, a background worker — land on
// the page. One subscriber set per session id; push to one, or broadcast to all.
//
// Reusable: it knows nothing about intents, render ops, or the app. The app layer
// decides WHAT to push; this just carries opaque JSON-serialisable payloads.

type Controller = ReadableStreamDefaultController<Uint8Array>;

export interface Stream {
  /** A `text/event-stream` Response the browser opens with `new EventSource(url)`. */
  subscribe(sessionId: string): Response;
  /** Push a named event to one session (no-op if nobody is listening on it). */
  push(sessionId: string, event: string, data: unknown): void;
  /** Push a named event to every open session. */
  broadcast(event: string, data: unknown): void;
}

export interface StreamOptions {
  /** Most distinct session ids open at once. Default 500. */
  maxSessions?: number;
  /** Most streams one session id may hold open. Default 8. */
  maxPerSession?: number;
  /** Interval of the `: ping` comment that keeps a quiet stream from being dropped. Default 8000, under
   *  `Bun.serve`'s 10 second idle timeout; keep it below your server's `idleTimeout`. */
  keepAliveMs?: number;
}

const SESSION_ID = /^[\w-]{1,64}$/;   // the id arrives from a query string: bound it

export function createStream(opts: StreamOptions = {}): Stream {
  const maxSessions = opts.maxSessions ?? 500;
  const maxPerSession = opts.maxPerSession ?? 8;
  const keepAliveMs = opts.keepAliveMs ?? 8_000;
  const enc = new TextEncoder();
  const sessions = new Map<string, Set<Controller>>();
  let timer: ReturnType<typeof setInterval> | undefined;

  // One shared timer, alive only while someone is listening, and unref'd so it never holds a process open.
  function ensureTimer() {
    if (timer) return;
    timer = setInterval(() => {
      const ping = enc.encode(`: ping\n\n`);
      for (const [id, set] of sessions) {
        for (const c of set) { try { c.enqueue(ping); } catch { set.delete(c); } }
        if (set.size === 0) sessions.delete(id);
      }
      stopTimerIfIdle();
    }, keepAliveMs);
    (timer as { unref?: () => void }).unref?.();
  }
  function stopTimerIfIdle() {
    if (sessions.size === 0 && timer) { clearInterval(timer); timer = undefined; }
  }

  const frame = (event: string, data: unknown) =>
    enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  function emit(set: Set<Controller>, event: string, data: unknown) {
    const chunk = frame(event, data);
    for (const c of set) {
      try { c.enqueue(chunk); } catch { set.delete(c); }   // closed tab → drop quietly
    }
    if (set.size === 0) {
      for (const [id, s] of sessions) if (s === set) sessions.delete(id);   // no empty sets left behind
      stopTimerIfIdle();
    }
  }

  function subscribe(sessionId: string): Response {
    if (!SESSION_ID.test(sessionId)) return new Response("Bad session id", { status: 400 });
    const existing = sessions.get(sessionId);
    if (existing ? existing.size >= maxPerSession : sessions.size >= maxSessions) {
      return new Response("Too many streams", { status: 429, headers: { "Retry-After": "30" } });
    }
    let self: Controller | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        self = controller;
        const set = sessions.get(sessionId) ?? new Set<Controller>();
        set.add(controller);
        sessions.set(sessionId, set);
        ensureTimer();
        controller.enqueue(enc.encode(`: connected\n\n`));   // comment frame: opens the stream
        // Handshake: a real event emitted AFTER this subscriber is in the set. The client's native
        // `open` fires on response headers, which can arrive BEFORE this `start` runs — so a client
        // that posts an intent on `open` can have the first pushed events dropped (no subscriber
        // yet). Waiting for `ready` guarantees the reply channel is live. Transport-level, not app
        // vocabulary — the app still pushes its own event names on top.
        controller.enqueue(frame("ready", { t: 0 }));
      },
      cancel() {
        const set = sessions.get(sessionId);
        if (!set || !self) return;
        set.delete(self);
        if (set.size === 0) sessions.delete(sessionId);
        stopTimerIfIdle();
      },
    });
    return new Response(body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
    });
  }

  function push(sessionId: string, event: string, data: unknown) {
    const set = sessions.get(sessionId);
    if (set) emit(set, event, data);
  }

  function broadcast(event: string, data: unknown) {
    for (const set of sessions.values()) emit(set, event, data);
  }

  return { subscribe, push, broadcast };
}
