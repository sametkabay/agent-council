#!/usr/bin/env node
// Reject internal ticket ids and private machine names in commit messages.
import { execSync } from "node:child_process";
import fs from "node:fs";

const fromArg = process.argv[2];
const fromGit = execSync("git rev-parse --git-path COMMIT_EDITMSG", { encoding: "utf8" }).trim();
const file = fromArg && fs.existsSync(fromArg) ? fromArg : fromGit;
const raw = fs.readFileSync(file, "utf8");
const msg = raw
  .split("\n")
  .filter((line) => !line.startsWith("#"))
  .join("\n");

if (/\bAGE-\d+\b/.test(msg)) {
  console.error("Commit messages must not include internal ticket ids (AGE-123).");
  process.exit(1);
}
if (/sk-mac-mini|sk-mac-air|sk-stm-mac-pro/.test(msg)) {
  console.error("Commit messages must not include private machine names.");
  process.exit(1);
}
