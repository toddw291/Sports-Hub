/**
 * Herald Phase 3 daily brief CLI.
 * Offline when --snapshot is set; otherwise fetches via buildLiveSnapshot.
 *
 * Usage:
 *   node scripts/daily-brief-data.mjs [--snapshot path] [--state path]
 *     [--write-state] [--now ISO] [--tz America/Indianapolis]
 *     [--format json|markdown]
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildLiveSnapshot } from "../sports/js/api.js";
import {
  DEFAULT_TZ,
  buildDailyBrief,
  formatDailyBrief,
} from "./daily-brief-lib.mjs";

export function parseArgs(argv) {
  const args = {
    snapshot: null,
    state: null,
    writeState: false,
    now: null,
    tz: DEFAULT_TZ,
    format: "json",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--write-state") {
      args.writeState = true;
      continue;
    }
    if (token === "--snapshot" || token === "--state" || token === "--now" || token === "--tz" || token === "--format") {
      const value = argv[i + 1];
      if (value == null || value.startsWith("--")) {
        throw new Error(`${token} requires a value`);
      }
      i += 1;
      if (token === "--snapshot") args.snapshot = value;
      else if (token === "--state") args.state = value;
      else if (token === "--now") args.now = value;
      else if (token === "--tz") args.tz = value;
      else if (token === "--format") args.format = value;
      continue;
    }
    throw new Error(`Unknown argument: ${token}`);
  }
  if (args.format !== "json" && args.format !== "markdown") {
    throw new Error(`--format must be json or markdown (got ${args.format})`);
  }
  return args;
}

async function loadJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function loadPriorState(path) {
  if (!path) return null;
  try {
    return await loadJson(path);
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Atomic write: temp file in the same directory, then rename.
 */
export async function writeStateAtomic(path, state) {
  const target = resolve(path);
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  const body = `${JSON.stringify(state, null, 2)}\n`;
  await writeFile(temp, body, "utf8");
  await rename(temp, target);
}

export async function runDailyBrief(args, { fetchImpl = globalThis.fetch, stdout = process.stdout } = {}) {
  const now = args.now ? new Date(args.now) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error(`Invalid --now value: ${args.now}`);

  let snapshot;
  if (args.snapshot) {
    snapshot = await loadJson(resolve(args.snapshot));
  } else {
    snapshot = await buildLiveSnapshot(fetchImpl, now);
  }

  const priorState = await loadPriorState(args.state ? resolve(args.state) : null);
  const brief = buildDailyBrief({
    snapshot,
    priorState,
    now,
    timeZone: args.tz,
  });

  if (args.writeState) {
    if (!args.state) throw new Error("--write-state requires --state <path>");
    await writeStateAtomic(args.state, brief.state);
  }

  // Drop the persistence blob from formatted stdout unless the caller wants raw JSON
  // that includes it (json format keeps it for tooling).
  const output = formatDailyBrief(brief, args.format);
  stdout.write(output);
  return brief;
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    await runDailyBrief(args);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
