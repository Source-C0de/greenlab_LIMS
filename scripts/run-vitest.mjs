#!/usr/bin/env node
/**
 * Vitest launcher.
 *
 * Node 22+ exposes an *experimental* `localStorage` global that is enabled by
 * default when the process starts. Inside jsdom-backed tests it shadows
 * jsdom's own `window.localStorage`, so storage-backed code fails with opaque
 * errors ("localStorage is not defined", or writes that never land).
 *
 * Node's `--localstorage-file` opt-in is not usable here: the backing store
 * is a real SQLite database, and Vitest runs test files in parallel workers
 * that would all open the same file — the result is intermittent
 * "unable to open database file" failures that depend on scheduling.
 *
 * `--no-experimental-webstorage` removes the global entirely, so jsdom's
 * implementation is the only one in play. There is no shared file and no
 * cross-worker contention.
 *
 * It is a *Node* flag, not a Vitest flag, so it cannot be passed on the
 * Vitest command line — it has to be set in `NODE_OPTIONS` before the
 * process starts. This wrapper does that in a portable way (npm scripts run
 * under `sh` on POSIX and `cmd.exe` on Windows, so `NODE_OPTIONS=... vitest`
 * would only work on one of them) and then hands off to the real Vitest
 * binary with the caller's arguments.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

const nodeOptions = [process.env.NODE_OPTIONS ?? "", "--no-experimental-webstorage"]
  .filter(Boolean)
  .join(" ");

const vitestBin = path.join(root, "node_modules", "vitest", "vitest.mjs");

const child = spawn(process.execPath, [vitestBin, ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NODE_OPTIONS: nodeOptions },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
