import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseArgs } from "../src/args.js";
import { formatEnvValue } from "../src/dotenv.js";
import { readGitState } from "../src/git.js";
import { predeployProblems } from "../src/predeploy.js";
import { suggestCommand } from "../src/suggest.js";
import { tokenExpiry } from "../src/commands/doctor.js";
import { updateInstructions } from "../src/commands/update.js";

test("boolean flags do not swallow the next argument", () => {
  const parsed = parseArgs(["deploy", "--prod", "shop", "--yes"]);
  assert.deepEqual(parsed.positional, ["deploy", "shop"]);
  assert.equal(parsed.flags.prod, true);
});

test("keeps every --env value and supports --key=value", () => {
  const parsed = parseArgs(["deploy", "--env", "A=1", "--env=B=x=y", "--branch=dev"]);
  assert.deepEqual(parsed.env, ["A=1", "B=x=y"]);
  assert.equal(parsed.flags.branch, "dev");
});

test("quotes values that a dotenv loader would change", () => {
  assert.equal(formatEnvValue("plain-1.2/x="), "plain-1.2/x=");
  assert.equal(formatEnvValue("a b # c"), "'a b # c'");
  assert.equal(formatEnvValue("one\ntwo"), '"one\\ntwo"');
});

test("reports work that would not be deployed", () => {
  assert.deepEqual(predeployProblems({ branch: "main", uncommitted: 0, unpushed: 0 }, "main"), []);
  assert.equal(predeployProblems({ branch: "dev", uncommitted: 2, unpushed: 1 }, "main").length, 3);
  assert.match(predeployProblems({ branch: "main", uncommitted: 0, unpushed: null }, undefined)[0], /no upstream/);
});

test("reads git state and ignores .lpad", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lpad-git-"));
  assert.equal(readGitState(dir), null);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  fs.mkdirSync(path.join(dir, ".lpad"));
  fs.writeFileSync(path.join(dir, ".lpad", "manifest.json"), "{}");
  assert.deepEqual(readGitState(dir), { branch: "main", uncommitted: 0, unpushed: null });
  fs.writeFileSync(path.join(dir, "app.js"), "1");
  assert.equal(readGitState(dir)?.uncommitted, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("suggests the nearest command", () => {
  assert.equal(suggestCommand("deplyo", ["deploy", "logs"]), "deploy");
  assert.equal(suggestCommand("zzzzzz", ["deploy", "logs"]), null);
});

test("reads a token's expiry", () => {
  const body = Buffer.from(JSON.stringify({ exp: 42 })).toString("base64url");
  assert.equal(tokenExpiry(`x.${body}.y`), 42);
  assert.equal(tokenExpiry("not-a-token"), null);
});

test("advises brew for a Homebrew install", () => {
  assert.match(updateInstructions(path.join("/opt/homebrew/Cellar/lpad/1/bin/lpad")), /brew upgrade/);
});
