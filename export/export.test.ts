// batch/export/export.test.ts — the crawl+write engine against a throwaway in-process server.
// No product coupling: a 20-line Bun.serve stands in for "a running BATCH app". Uses only bun + fs.
import { expect, test, describe, beforeAll, afterAll } from "bun:test";
import { mkdtemp, mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertSafeDist, exportSite } from "./export.ts";

let server: ReturnType<typeof Bun.serve>;
let baseURL: string;
let assetsSrc: string;
let dist: string;

beforeAll(async () => {
  const tmp = await mkdtemp(join(tmpdir(), "batch-export-"));
  assetsSrc = join(tmp, "styles");
  dist = join(tmp, "dist");
  await mkdir(assetsSrc, { recursive: true });
  // one text asset with an absolute url() + one "binary" + a test file that must NOT ship
  await writeFile(join(assetsSrc, "theme.css"), `@font-face{src:url("/fonts/x.woff2")}`);
  await writeFile(join(assetsSrc, "logo.svg"), `<svg/>`);
  await writeFile(join(assetsSrc, "theme.test.ts"), `// should be skipped`);

  server = Bun.serve({
    port: 0,
    fetch(req) {
      const p = new URL(req.url).pathname;
      const html = (body: string) => new Response(body, { headers: { "Content-Type": "text/html" } });
      if (p === "/") return html(`<!doctype html><link href="/styles/theme.css"><a href="/grain">g</a>`);
      if (p === "/grain") return html(`<h1>grain</h1><script src="/scripts/x.js"></script>`);
      if (p === "/search.json") return Response.json({ pages: [{ title: "Grain", url: "/grain" }] });
      if (p === "/sitemap.xml") return new Response(`<loc>${new URL(req.url).origin}/grain</loc>`, { headers: { "Content-Type": "application/xml" } });
      if (p === "/hang") return new Promise<Response>(() => {});   // never answers
      if (p === "/missing") return new Response("nope", { status: 404 });
      return new Response("not found", { status: 404 });
    },
  });
  baseURL = `http://localhost:${server.port}`;
});

afterAll(() => server?.stop(true));

const exists = async (p: string) => { try { await stat(p); return true; } catch { return false; } };

describe("asset failures remain visible in the report", () => {
  test("a missing configured directory warns even without a logger and other mounts still copy", async () => {
    const missing = join(assetsSrc, "missing");
    const report = await exportSite({ baseURL, distDir: join(dist, "missing-assets"), pages: [],
      assets: [{ prefix: "/missing", dir: missing }, { prefix: "/styles", dir: assetsSrc }] });
    expect(report.warnings.some((w) => w.includes(missing) && w.includes("ENOENT"))).toBe(true);
    expect(report.assets.find((a) => a.prefix === "/styles")?.files).toBe(2);
  });

  test("a file configured as a directory reports the actual filesystem error", async () => {
    const invalid = join(assetsSrc, "theme.css");
    const report = await exportSite({ baseURL, distDir: join(dist, "invalid-assets"), pages: [],
      assets: [{ prefix: "/styles", dir: invalid }] });
    expect(report.warnings.some((w) => w.includes(invalid) && w.includes("ENOTDIR"))).toBe(true);
  });

  test("omitting optional assets produces no asset warnings", async () => {
    const report = await exportSite({ baseURL, distDir: join(dist, "no-assets"), pages: [] });
    expect(report.warnings).toEqual([]);
    expect(report.assets).toEqual([]);
  });
});

describe("exportSite — root host (no base path)", () => {
  test("writes pretty page dirs, data routes, and copied assets", async () => {
    const out = join(dist, "root");
    const report = await exportSite({
      baseURL, distDir: out,
      pages: ["/", "/grain", "/missing"],
      dataRoutes: ["/search.json", "/sitemap.xml"],
      assets: [{ prefix: "/styles", dir: assetsSrc }],
    });

    expect(await readFile(join(out, "index.html"), "utf8")).toContain(`href="/styles/theme.css"`);
    expect(await exists(join(out, "grain/index.html"))).toBe(true);
    expect(await readFile(join(out, "search.json"), "utf8")).toContain(`"/grain"`);
    // asset dir copied verbatim; test file skipped
    expect(await exists(join(out, "styles/theme.css"))).toBe(true);
    expect(await exists(join(out, "styles/logo.svg"))).toBe(true);
    expect(await exists(join(out, "styles/theme.test.ts"))).toBe(false);
    // 404 recorded, not fatal
    expect(report.pages.find((p) => p.route === "/missing")!.ok).toBe(false);
    expect(report.pages.filter((p) => p.ok).length).toBe(2);
  });
});

describe("exportSite — subpath host (base path)", () => {
  test("prefixes every absolute ref across html, css, json", async () => {
    const out = join(dist, "sub");
    await exportSite({
      baseURL, distDir: out, basePath: "/repo",
      pages: ["/", "/grain"],
      dataRoutes: ["/search.json"],
      assets: [{ prefix: "/styles", dir: assetsSrc }],
    });
    expect(await readFile(join(out, "index.html"), "utf8")).toContain(`href="/repo/styles/theme.css"`);
    expect(await readFile(join(out, "grain/index.html"), "utf8")).toContain(`src="/repo/scripts/x.js"`);
    expect(await readFile(join(out, "search.json"), "utf8")).toContain(`"url":"/repo/grain"`);
    expect(await readFile(join(out, "styles/theme.css"), "utf8")).toContain(`url("/repo/fonts/x.woff2")`);
  });

  test("warns when sitemap keeps the crawl origin and no PUBLIC_ORIGIN is set", async () => {
    const out = join(dist, "warn");
    const report = await exportSite({
      baseURL, distDir: out, basePath: "/repo",
      pages: ["/"], dataRoutes: ["/sitemap.xml"],
    });
    expect(report.warnings.some((w) => w.includes("crawl origin"))).toBe(true);
  });

  test("rewrites the crawl origin when PUBLIC_ORIGIN is given", async () => {
    const out = join(dist, "origin");
    await exportSite({
      baseURL, distDir: out, publicOrigin: "https://example.com",
      pages: ["/"], dataRoutes: ["/sitemap.xml"],
    });
    const xml = await readFile(join(out, "sitemap.xml"), "utf8");
    expect(xml).toContain("https://example.com/grain");
    expect(xml).not.toContain(baseURL);
  });
});

describe("assertSafeDist refuses a distDir that removing would wreck", () => {
  // Pure, with cwd and home injected: no test here can delete anything real.
  const env = { cwd: "/home/u/proj/site", home: "/home/u" };
  const refuses = (d: string) => expect(() => assertSafeDist(d, env)).toThrow(/refusing to remove/i);

  test("the cwd, an ancestor of the cwd, the filesystem root and home", () => {
    refuses("/home/u/proj/site");
    refuses("/home/u/proj");
    refuses("/home/u");
    refuses("/home");
    refuses("/");
  });

  test("a subdirectory of the cwd, or a sibling, is fine", () => {
    expect(() => assertSafeDist("/home/u/proj/site/dist", env)).not.toThrow();
    expect(() => assertSafeDist("/home/u/proj/out", env)).not.toThrow();
  });
});

describe("exportSite applies the guard before it removes anything", () => {
  test("distDir '.' inside a throwaway cwd is refused and its files survive", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "batch-guard-"));
    const work = join(tmp, "a", "b");
    await mkdir(work, { recursive: true });
    await writeFile(join(work, "keep.txt"), "keep");
    const before = process.cwd();
    process.chdir(work);
    try {
      await expect(exportSite({ baseURL, distDir: ".", pages: [] })).rejects.toThrow(/refusing to remove/i);
      await expect(exportSite({ baseURL, distDir: "..", pages: [] })).rejects.toThrow(/refusing to remove/i);
    } finally { process.chdir(before); }
    expect(await exists(join(work, "keep.txt"))).toBe(true);
  });
});

describe("failures are stated in the report, not left to the caller", () => {
  test("a route that never answers times out instead of hanging the export", async () => {
    const report = await exportSite({ baseURL, distDir: join(dist, "hang"), pages: ["/hang"], timeoutMs: 150 });
    expect(report.pages[0]!.ok).toBe(false);
    expect(report.ok).toBe(false);
  });

  test("ok is true when every page and data route succeeded", async () => {
    const report = await exportSite({ baseURL, distDir: join(dist, "all-ok"), pages: ["/", "/grain"], dataRoutes: ["/search.json"] });
    expect(report.ok).toBe(true);
  });

  test("a failing page or data route makes ok false", async () => {
    const page = await exportSite({ baseURL, distDir: join(dist, "bad-page"), pages: ["/missing"] });
    expect(page.ok).toBe(false);
    const data = await exportSite({ baseURL, distDir: join(dist, "bad-data"), pages: [], dataRoutes: ["/missing"] });
    expect(data.ok).toBe(false);
  });
});

describe("what makes a report not ok", () => {
  test("a client module that 404s", async () => {
    const report = await exportSite({ baseURL, distDir: join(dist, "bad-module"), pages: [], moduleEntries: ["/modules/nope.js"] });
    expect(report.ok).toBe(false);
  });

  test("an asset directory that cannot be read", async () => {
    const report = await exportSite({ baseURL, distDir: join(dist, "bad-asset"), pages: [],
      assets: [{ prefix: "/x", dir: join(assetsSrc, "nope") }] });
    expect(report.ok).toBe(false);
  });

  test("nothing: a binary data route is written byte for byte", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 0, 255, 254]);
    const binary = Bun.serve({ port: 0, fetch: () => new Response(bytes, { headers: { "Content-Type": "image/png" } }) });
    try {
      const out = join(dist, "binary");
      const report = await exportSite({ baseURL: `http://localhost:${binary.port}`, distDir: out, pages: [], dataRoutes: ["/og.png"] });
      expect(report.ok).toBe(true);
      expect(new Uint8Array(await readFile(join(out, "og.png")))).toEqual(bytes);
    } finally { binary.stop(true); }
  });
});
