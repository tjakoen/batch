// batch/audit/audit.test.ts — kb, renderTables and audit(), the three exports of the auditor.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { audit, kb, renderTables, type AuditReport, type PageReport } from "./audit.ts";

const page = (path: string, over: Partial<PageReport> = {}): PageReport => ({
  path, ok: true,
  perf: { status: 200, ttfbMs: 12, domContentLoadedMs: 30, loadMs: 40, wireBytes: 2048, jsBytes: 1024, cssBytes: 512, requests: 3 },
  dom: {
    title: "T", titleLen: 1, metaDescription: "d", canonical: "/", htmlLang: "en", og: ["og:title"], twitter: 0,
    h1Count: 1, hasMain: true, hasArticle: false, hasNav: true, hasTime: false, jsonLd: ["Thing"],
    renderBlockingCss: 1, renderBlockingJs: 0, ariaAttrs: 2, selectorCounts: { surfaces: 4 },
  },
  ...over,
});

test("kb rounds bytes to whole kilobytes", () => {
  expect(kb(0)).toBe("0kb");
  expect(kb(1024)).toBe("1kb");
  expect(kb(1536)).toBe("2kb");
});

test("renderTables writes a row per ok page, a column per selector, and skips failed pages", () => {
  const report: AuditReport = { generatedAgainst: "http://x", endpoints: {}, pages: [page("/a"), { path: "/gone", ok: false, error: "HTTP 404" }] };
  const md = renderTables(report, ["surfaces"]);
  expect(md).toContain("| Page |");
  expect(md).toContain("surfaces |");
  expect(md).toContain("`/a`");
  expect(md).toContain("| 4 |");
  expect(md).not.toContain("/gone");
});

test("renderTables lists every probed endpoint with its status", () => {
  const report: AuditReport = { generatedAgainst: "http://x", pages: [page("/a")], endpoints: { "/sitemap.xml": 200, "/robots.txt": 404 } };
  const md = renderTables(report);
  expect(md).toContain("`/sitemap.xml` ✓");
  expect(md).toContain("`/robots.txt` ✗ (404)");
});

test("audit fails with an actionable message when chromium cannot launch", async () => {
  const empty = await mkdtemp(join(tmpdir(), "batch-nobrowser-"));
  const prev = process.env.PLAYWRIGHT_BROWSERS_PATH;
  process.env.PLAYWRIGHT_BROWSERS_PATH = empty;
  try {
    await expect(audit({ baseURL: "http://127.0.0.1:1", pages: ["/"], launchOptions: { executablePath: join(empty, "nope") } }))
      .rejects.toThrow(/playwright install chromium/);
  } finally {
    if (prev === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH; else process.env.PLAYWRIGHT_BROWSERS_PATH = prev;
    await rm(empty, { recursive: true, force: true });
  }
});

// Needs a real chromium. Where none is installed the test says so instead of failing for the wrong reason.
const hasChromium = (() => { try { return existsSync(chromium.executablePath()); } catch { return false; } })();

test.skipIf(!hasChromium)("audit measures a local page and probes endpoints", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/") return new Response(`<!doctype html><html lang="en"><head><title>Hi</title></head><body><main><h1>x</h1><i data-s></i></main></body></html>`, { headers: { "Content-Type": "text/html" } });
      if (p === "/robots.txt") return new Response("ok");
      return new Response("no", { status: 404 });
    },
  });
  try {
    const report = await audit({ baseURL: `http://localhost:${server.port}`, pages: ["/", "/nope"], endpoints: ["/robots.txt", "/sitemap.xml"], selectors: { s: "[data-s]" } });
    expect(report.pages[0]!.ok).toBe(true);
    expect(report.pages[0]!.dom!.title).toBe("Hi");
    expect(report.pages[0]!.dom!.selectorCounts.s).toBe(1);
    expect(report.pages[1]!.ok).toBe(false);
    expect(report.endpoints).toEqual({ "/robots.txt": 200, "/sitemap.xml": 404 });
  } finally { server.stop(true); }
}, 60_000);   // a cold first launch of Chromium has taken 30 s, past Bun's 5 s default
