#!/usr/bin/env node
/**
 * Copy the module into <userDataPath>/Data/modules/<id> so Foundry loads it.
 * Run via `npm run dev:sync`, then refresh the Foundry world.
 */
import { cp, mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_DIR } from "./lib/fvtt-config.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MANIFEST = JSON.parse(readFileSync(path.join(ROOT, "module.json"), "utf8"));
const TARGET = path.join(DATA_DIR, "modules", MANIFEST.id);

// Only what Foundry needs. Dev tooling in scripts/ stays out.
const ENTRIES_TO_SYNC = [
  "module.json",
  "scripts/module.js",
  "scripts/reputation.js",
  "scripts/spend-luck.js",
  "styles",
  "lang",
];

await mkdir(TARGET, { recursive: true });
for (const entry of ENTRIES_TO_SYNC) {
  const source = path.join(ROOT, entry);
  if (!existsSync(source)) continue;
  const dest = path.join(TARGET, entry);
  await mkdir(path.dirname(dest), { recursive: true });
  await cp(source, dest, { recursive: true, force: true });
  console.log(`Synced ${entry} -> ${dest}`);
}

console.log(`\nModule deployed to ${TARGET}`);
console.log("Refresh the Foundry world to pick up changes.");
