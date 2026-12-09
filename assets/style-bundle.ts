// batch/assets/style-bundle.ts — concatenate every component's co-located
// .css into one cached bundle. No build step: read once, cache, refresh on change.
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { Runtime } from "../platform/runtime.ts";

export function createStyleBundle(rt: Runtime, componentsDir: string | string[]) {
  let cache: string | null = null;

  function collect(dir: string, out: string[]) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) collect(full, out);
      else if (e.name.endsWith(".css")) out.push(full);
    }
  }

  async function css(): Promise<string> {
    if (cache != null) return cache;
    const files: string[] = [];
    const roots = ([] as string[]).concat(componentsDir);                              // one or many roots
    for (const root of roots) collect(root, files);
    files.sort();   // deterministic order across hosts
    // never an absolute path: this CSS is public, and a banner would publish the build machine's layout
    const label = (f: string) => relative(roots.find((r) => f.startsWith(join(r, "/"))) ?? "", f);
    const parts = await Promise.all(files.map(f =>
      rt.readFile(f).then(s => `/* ${label(f)} */\n${s}`)));
    cache = parts.join("\n");
    return cache;
  }

  function refresh() { cache = null; }   // hook the dev watcher calls on change

  return { css, refresh };
}
