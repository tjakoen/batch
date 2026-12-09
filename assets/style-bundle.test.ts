// batch/assets/style-bundle.test.ts — the stylesheet is public, so it must not leak the build machine.
import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStyleBundle } from "./style-bundle.ts";
import { bunRuntime } from "../platform/bun-runtime.ts";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "batch-style-"));
  await mkdir(join(root, "b-card"), { recursive: true });
  await writeFile(join(root, "b-card", "b-card.css"), ".card{color:red}");
  await writeFile(join(root, "a-top.css"), ".top{color:blue}");
  await writeFile(join(root, "ignored.txt"), "nope");
  return root;
}

test("the banner is relative to the components root, never an absolute path", async () => {
  const root = await fixture();
  try {
    const css = await createStyleBundle(bunRuntime, root).css();
    expect(css).toContain("/* a-top.css */");
    expect(css).toContain("/* b-card/b-card.css */");
    expect(css).not.toContain(root);
    expect(css).not.toContain("/tmp");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("files concatenate in a deterministic order and non-css is skipped", async () => {
  const root = await fixture();
  try {
    const css = await createStyleBundle(bunRuntime, root).css();
    expect(css.indexOf(".top")).toBeLessThan(css.indexOf(".card"));
    expect(css).not.toContain("nope");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a second root is labelled relative to its own root", async () => {
  const a = await fixture();
  const b = await mkdtemp(join(tmpdir(), "batch-style-b-"));
  await writeFile(join(b, "z.css"), ".z{}");
  try {
    const css = await createStyleBundle(bunRuntime, [a, b]).css();
    expect(css).toContain("/* z.css */");
    expect(css).not.toContain(b);
  } finally { await rm(a, { recursive: true, force: true }); await rm(b, { recursive: true, force: true }); }
});

test("refresh drops the cache so an edited file is picked up", async () => {
  const root = await fixture();
  try {
    const bundle = createStyleBundle(bunRuntime, root);
    expect(await bundle.css()).toContain(".top{color:blue}");
    await writeFile(join(root, "a-top.css"), ".top{color:green}");
    expect(await bundle.css()).toContain("color:blue");   // still cached
    bundle.refresh();
    expect(await bundle.css()).toContain("color:green");
  } finally { await rm(root, { recursive: true, force: true }); }
});
