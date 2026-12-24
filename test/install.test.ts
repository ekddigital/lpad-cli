import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

test("both installers pin the same release and checksum", () => {
  const sh = read("install.sh");
  const ps = read("install.ps1");
  const release = /EKD_RELEASE="(v[\d.]+)"/.exec(sh)?.[1];
  const sha = /EKD_RELEASE_SHA256="([0-9a-f]{64})"/.exec(sh)?.[1];
  assert.ok(release && sha);
  assert.ok(ps.includes(`$Release = "${release}"`));
  assert.ok(ps.includes(`$ReleaseSha256 = "${sha}"`));
});

test("install.sh installs only a download that matches its checksum", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lpad-install-"));
  try {
    const fakes = path.join(dir, "fakes");
    fs.mkdirSync(fakes);
    // Stands in for curl -fsSL <url> -o <file>.
    fs.writeFileSync(path.join(fakes, "curl"), `#!/bin/sh\ncp "${path.join(root, "bin/lpad.js")}" "$4"\n`, { mode: 0o755 });
    const installed = path.join(dir, "bin", "lpad");
    const run = (extra: Record<string, string>) =>
      spawnSync("bash", [path.join(root, "install.sh")], {
        encoding: "utf8",
        env: {
          PATH: `${fakes}${path.delimiter}${process.env.PATH}`,
          HOME: dir,
          LPAD_INSTALL_DIR: path.join(dir, "bin"),
          LPAD_LIB_DIR: path.join(dir, "lib"),
          LPAD_NO_SHELL_HOOK: "1",
          ...extra,
        },
      });

    const bad = run({ LPAD_SHA256: "0".repeat(64) });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /checksum mismatch/);
    assert.ok(!fs.existsSync(installed));

    const unpinned = run({ LPAD_VERSION: "main" });
    assert.equal(unpinned.status, 1);
    assert.match(unpinned.stderr, /set LPAD_SHA256/);

    const sha = createHash("sha256").update(fs.readFileSync(path.join(root, "bin/lpad.js"))).digest("hex");
    const good = run({ LPAD_SHA256: sha });
    assert.equal(good.status, 0, good.stderr);
    assert.ok(fs.existsSync(installed));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
