---
title: Close the audit findings for batch
date: 2026-12-29
status: complete
lane: gated
branch: main
skills: [voice, readme-standard]
scope: [assets, audit, export, http, render, docs, .github/workflows, package.json]
scopeGrowth: the bread repo's findings were fixed in the same run, committed there
touched: [export, http, render, audit test, publish workflow, README, CLAUDE.md, AUDIT.md, package.json]
dirty: []
plans: []
gates: ["bun run check | exit 0", "bun test | 104 pass, 0 fail", "bun run lint | clean", "gates-batch container | 103 pass, 1 skip, 0 fail"]
diffstat: eight fix commits plus this report
unpushed: "all of them | the owner asks for every push"
doctor: one flag due at start, worktree isolation, carried
verifiedBy: nobody yet
---

## Gate output

Host, Bun 1.3.14:

```
$ tsc --noEmit
 104 pass
 0 fail
 248 expect() calls
Ran 104 tests across 10 files. [21.52s]
$ oxlint
```

Container, Bun 1.4.2:

```
 103 pass
 1 skip
 0 fail
 243 expect() calls
Ran 104 tests across 10 files. [17.98s]
$ oxlint
Found 0 warnings and 0 errors.
```

The skip is the Chromium test: the container has no browser.

## Behaviour changes a consumer can see

- A bound URL now has its ampersands written as `&amp;`, which a browser reads the same way.
- Relative bound URLs that used to disappear are now kept.
- A dropped value warns, or throws under `missing: "throw"`.
- Dotfiles are a 404, `.tsx` client modules are a 415, the SSE ping is every 8 seconds.
- `ExportReport.ok` is false when a client module or asset directory fails.

## Not done

- The workflow has not run in GitHub Actions. It runs on the first push.
- The publish job still ends green when the version is already on npm, even if packaged files changed.
- Why the Chromium test once took 30 s is not proven. A cold first launch is the likely cause.
- The canonical batch docs in the portfolio repo were not checked against these changes.

## Needs human eyes

- The README, which is also the npm page.
