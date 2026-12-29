// batch/http/stream.test.ts — the SSE hub is the stack's push channel and a public endpoint.
import { expect, test } from "bun:test";
import { createStream } from "./stream.ts";

const dec = new TextDecoder();
async function readSome(res: Response, until: (acc: string) => boolean): Promise<string> {
  const reader = res.body!.getReader();
  let acc = "";
  while (!until(acc)) {
    const { value, done } = await reader.read();
    if (done) break;
    acc += dec.decode(value);
  }
  reader.releaseLock();
  return acc;
}

test("subscribe opens an event stream and sends the ready handshake", async () => {
  const res = createStream().subscribe("s1");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/event-stream");
  const text = await readSome(res, (a) => a.includes("event: ready"));
  expect(text).toContain(": connected");
  expect(text).toContain("event: ready");
  await res.body!.cancel();
});

test("push reaches only its own session; broadcast reaches all", async () => {
  const hub = createStream();
  const ra = hub.subscribe("a").body!.getReader();
  const rb = hub.subscribe("b").body!.getReader();
  const until = async (r: ReadableStreamDefaultReader<Uint8Array>, needle: string) => {
    let acc = "";
    while (!acc.includes(needle)) acc += dec.decode((await r.read()).value);
    return acc;
  };
  await until(ra, "event: ready"); await until(rb, "event: ready");
  hub.push("a", "note", { n: 1 });
  const got = await until(ra, '"n":1');
  expect(got).toContain("event: note");
  hub.broadcast("all", { x: 2 });
  const seenB = await until(rb, "event: all");
  expect(seenB).not.toContain("event: note");   // the push to "a" never reached "b"
  await ra.cancel(); await rb.cancel();
});

test("cancel removes the subscriber and frees the slot", async () => {
  const hub = createStream({ maxPerSession: 1 });
  const first = hub.subscribe("s");
  expect(hub.subscribe("s").status).toBe(429);   // full
  await first.body!.cancel();
  const again = hub.subscribe("s");
  expect(again.status).toBe(200);                 // slot freed
  await again.body!.cancel();
});

test("the per-session cap refuses with 429", async () => {
  const hub = createStream({ maxPerSession: 2 });
  const open = [hub.subscribe("s"), hub.subscribe("s")];
  expect(open.every((r) => r.status === 200)).toBe(true);
  expect(hub.subscribe("s").status).toBe(429);
  for (const r of open) await r.body!.cancel();
});

test("the total-session cap refuses a new session id but admits a known one", async () => {
  const hub = createStream({ maxSessions: 2, maxPerSession: 4 });
  const a = hub.subscribe("a"), b = hub.subscribe("b");
  expect(hub.subscribe("c").status).toBe(429);
  const a2 = hub.subscribe("a");
  expect(a2.status).toBe(200);
  for (const r of [a, b, a2]) await r.body!.cancel();
});

test("a session id outside [\\w-]{1,64} is a 400", () => {
  const hub = createStream();
  for (const bad of ["", "x".repeat(65), "a b", "a/b", "<script>"]) expect(hub.subscribe(bad).status).toBe(400);
  expect(hub.subscribe("ok_id-1").status).toBe(200);
});

test("quiet streams get a keep-alive ping", async () => {
  const hub = createStream({ keepAliveMs: 20 });
  const res = hub.subscribe("p");
  const text = await readSome(res, (a) => a.includes(": ping"));
  expect(text).toContain(": ping");
  await res.body!.cancel();
});

test("no hop-by-hop Connection header (invalid under HTTP/2)", async () => {
  const res = createStream().subscribe("h");
  expect(res.headers.get("connection")).toBeNull();
  await res.body!.cancel();
});

// Bun.serve closes a connection idle for 10 s by default: the ping has to beat it with no tuning.
test("the default keep-alive survives Bun.serve's default idle timeout", async () => {
  const hub = createStream();
  const server = Bun.serve({ port: 0, fetch: () => hub.subscribe("idle") });
  try {
    const reader = (await fetch(`http://localhost:${server.port}/`)).body!.getReader();
    const until = Date.now() + 14_000;
    let acc = "";
    while (Date.now() < until && acc.split(": ping").length < 3) {
      const { value, done } = await reader.read();
      expect(done).toBe(false);
      acc += dec.decode(value);
    }
    expect(acc.split(": ping").length).toBe(3);   // one ping before the 10 s mark, one after it
    await reader.cancel();
  } finally { server.stop(true); }
}, 30_000);
