# 🥖 BATCH: the substrate

[![Made with Claude, Codex and DeepSeek](https://img.shields.io/badge/Made_with-Claude_%C2%B7_Codex_%C2%B7_DeepSeek-D97757)](https://portfolio.tjakoen.com/notes/ten-times-zero)
[![npm](https://img.shields.io/npm/v/@tjakoen/batch?logo=npm&logoColor=white)](https://www.npmjs.com/package/@tjakoen/batch)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache_2.0-blue)](LICENSE)

**B**un · **A**ddressable · **T**ypeScript · **C**SS · **H**tmx: a no-build, server-rendered
hypermedia substrate. This repository is BATCH itself: the composition engine, the HTTP and asset
helpers, the static export and the audit engine. The app that proves it out is
[tjakoen.github.io](https://github.com/tjakoen/tjakoen.github.io), the composition root that wires
the stack together.

**GRAIN** (the design system) and **MILL** (the content engine) build on top of BATCH; the product
and the portfolio consume the whole stack. → the *why*: [PHILOSOPHY.md](https://github.com/tjakoen/tjakoen.github.io/blob/main/docs/PHILOSOPHY.md) · the full
reasoning (SSOT): [ARCHITECTURE](https://tjakoen.github.io/batch/docs/architecture) · the build rules:
[CONVENTIONS](https://tjakoen.github.io/batch/docs/conventions) · where BATCH sits in the wider
stack: [bread](https://github.com/tjakoen/bread).

**Landing:** [tjakoen.github.io/batch](https://tjakoen.github.io/batch/) · **Docs:**
[tjakoen.github.io/batch/docs](https://tjakoen.github.io/batch/docs).

> BATCH's explanatory docs are homed in the portfolio repo (`tjakoen.github.io/docs/batch/`) and
> rendered there through MILL. This repo keeps its code and this README.

## Install

BATCH runs on [Bun](https://bun.sh) and ships TypeScript source: there is no build and no `dist/`.

```sh
bun add @tjakoen/batch
```

## Use

A component is an HTML file with a hyphen in its name. A page is an HTML file under the pages root.

```ts
// server.ts, beside components/x-hello.html and pages/index.html
import { createRenderer } from "@tjakoen/batch/render/render.ts";
import { makePageServer } from "@tjakoen/batch/http/pages.ts";
import { bunRuntime } from "@tjakoen/batch/platform/bun-runtime.ts";

const renderer = createRenderer({ componentsDir: "components", missing: "warn" });
const pages = makePageServer(bunRuntime, "pages", (html) => renderer.renderPage(html, { who: "world" }));

Bun.serve({ port: 3000, fetch: (req) => pages(new URL(req.url).pathname) });
```

```html
<!-- components/x-hello.html -->
<p>Hello, <span data-field="who"></span>.</p>

<!-- pages/index.html -->
<!doctype html>
<body><x-hello></x-hello></body>
```

## The bindings

- `data-field="path"` sets an element's text, escaped.
- `data-bind-<attr>="path"` sets an attribute. In URL attributes, relative URLs and the `http`, `https`, `mailto` and `tel` schemes pass; any other scheme is dropped and reported. `srcdoc` cannot be bound.
- `each="path"` on a component tag renders it once per item, and `data="path"` narrows the data it sees.
- A component tag is *replaced* by its template. There are no slots: whatever you write between the tags is discarded, so pass content as attributes.

## What each subpath gives you

| Import | What it does |
|---|---|
| `@tjakoen/batch/render/render.ts` | `createRenderer`: the composition engine |
| `@tjakoen/batch/http/pages.ts` | `makePageServer`: flat-file page routing over the static server |
| `@tjakoen/batch/http/static.ts` | `makeStatic`: static files with real content types; dotfiles are refused |
| `@tjakoen/batch/http/stream.ts` | `createStream`: a per-session SSE push hub |
| `@tjakoen/batch/http/modules.ts` | `makeModuleServer`: client `.ts` transpiled on request behind a client-safe guard |
| `@tjakoen/batch/http/sitemap.ts`, `llms.ts` | sitemap, robots.txt and llms.txt from one page list |
| `@tjakoen/batch/assets/style-bundle.ts` | `createStyleBundle`: every component's CSS as one stylesheet, at request time |
| `@tjakoen/batch/export/export.ts` | `exportSite`: a static copy of a running server, never a second renderer |
| `@tjakoen/batch/audit/audit.ts` | `audit`: performance and SEO measurements of any site |
| `@tjakoen/batch/platform/*` | the runtime port, its Bun adapter and the dev file watcher |

BATCH has zero runtime dependencies. The one exception is optional: `audit/` drives Chromium through
`@playwright/test`, a peer dependency you install only if you import it
(`bun add -d @playwright/test`, then `bunx playwright install chromium`).

## Develop

```sh
bun install
bun test               # unit + integration
bun run check          # tsc, erasable-only
bun run lint           # oxlint
```

To see it composed and running, clone
[tjakoen.github.io](https://github.com/tjakoen/tjakoen.github.io) and `bun run dev` there, then open
`/`: the home route is a live desk where a click and an AI decision are the same Intent.

---

🤖 **Built with Claude, Codex and DeepSeek. I don't prompt and pray, I prompt and prove.** Every change here was made with an AI, on purpose, and every commit carries my name. [How I actually work with AI, receipts and all →](https://portfolio.tjakoen.com/notes/ten-times-zero)
