// batch/http/static.ts — generic static serving; root is INJECTED
import type { Runtime } from "../platform/runtime.ts";
import { extname, join, normalize, relative, resolve, sep } from "node:path";

// Extension → Content-Type. The fallback for an extensionless route is text/html (every such route is a page); an unknown
// extension is application/octet-stream, because HTML is silently wrong for anything binary: a browser handed a PDF or
// a PNG labelled text/html renders the raw bytes as text. That is exactly how this was found, with
// a sample PDF dumping its own source onto a docs page. Serve what a mount can actually contain.
const TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".map": "application/json",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".html": "text/html; charset=utf-8",
};

export function makeStatic(rt: Runtime, root: string) {
  const ROOT = resolve(root);                            // absolute → traversal guard is reliable
  return async (pathname: string): Promise<Response> => {
    const rel = pathname === "/" ? "/index.html" : pathname;
    const path = resolve(normalize(join(ROOT, rel)));
    // separator-aware containment: "/p/frontend-secret" must NOT pass for ROOT "/p/frontend"
    if (path !== ROOT && !path.startsWith(ROOT + sep)) return new Response("Forbidden", { status: 403 });
    // Dotfiles (`.env`, `.git/`) are never served; `.well-known` is the one public convention.
    const hidden = relative(ROOT, path).split(sep).some((part) => part.startsWith(".") && part !== ".well-known");
    if (hidden) return new Response("Not found", { status: 404 });
    if (!(await rt.fileExists(path))) return new Response("Not found", { status: 404 });
    const ext = extname(path).toLowerCase();
    // No extension is a page route, so HTML is right. An extension we do not know is a file, and
    // labelling it HTML would make a browser render its bytes as markup: octet-stream plus nosniff.
    if (ext !== "" && !TYPES[ext]) {
      return new Response(await rt.readFile(path), {
        headers: { "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff" },
      });
    }
    return new Response(await rt.readFile(path), { headers: { "Content-Type": TYPES[ext] ?? "text/html; charset=utf-8" } });
  };
}
