// Renders docs/images/demo.svg from real CLI output against a local example
// server, so the README never shows real project data. Run: npm run demo
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "lpad-demo-"));
const now = "2026-01-15T10:30:00.000Z";
const latest = { id: "dep_8f2k", status: "READY", branch: "main", commitSha: "3f9c1ab0", commitMessage: "Add checkout page", createdAt: now, deployUrl: "https://shop.example.com", isProduction: true };
const variables = [
  { id: "1", key: "NEXT_PUBLIC_SITE_URL", value: "https://shop.example.com", environment: "production", isSecret: false },
  { id: "2", key: "DATABASE_URL", value: "hidden", environment: "production", isSecret: true },
];

const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const data = (value) => send(200, { success: true, data: value });
  if (url === "/api/health") return send(200, { status: "healthy" });
  if (url.startsWith("/api/projects/lpad-doctor")) return send(401, { error: "Unauthorized", code: "AUTH_ERROR" });
  if (url === "/api/auth/me") return send(200, { user: { email: "you@example.com" } });
  if (url.endsWith("/settings")) return data({ project: { name: "Shop", isActive: true, missingFields: [] } });
  if (url.endsWith("/deployments")) return data({ deployments: [latest] });
  if (url.endsWith("/deploy")) return data({ deployment: { deploymentId: "dep_9a7m", url: latest.deployUrl } });
  if (url.endsWith("/deployments/dep_9a7m")) return data({ status: "READY", url: latest.deployUrl });
  if (url.endsWith("/environment")) return data({ variables });
  return send(404, { error: "Not found", code: "NOT_FOUND" });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

fs.writeFileSync(path.join(work, "package.json"), JSON.stringify({ dependencies: { next: "15" } }));
fs.mkdirSync(path.join(work, ".lpad"));
fs.writeFileSync(path.join(work, ".lpad", "manifest.json"), JSON.stringify({ version: 1, project: { slug: "shop" }, lpad: {} }));

const env = {
  PATH: path.dirname(process.execPath),
  LPAD_CONFIG_DIR: path.join(work, "config"),
  LPAD_API_URL: `http://127.0.0.1:${server.address().port}`,
  LPAD_TOKEN: "example",
  LPAD_POLL_MS: "10",
};
const run = (args) =>
  new Promise((resolve) =>
    execFile(process.execPath, [path.join(root, "bin/lpad.js"), ...args], { cwd: work, env }, (error, out, err) =>
      resolve((err + out).replace(/\n{2,}/g, "\n").trimEnd().split("\n")),
    ),
  );

const lines = [];
for (const args of [["doctor"], ["deploy", "--wait"], ["env", "list"]]) {
  lines.push(`$ lpad ${args.join(" ")}`, ...(await run(args)), "");
}
server.close();
fs.rmSync(work, { recursive: true, force: true });

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const colour = (line) => (line.startsWith("$") ? "#7dd3fc" : line.startsWith("OK") ? "#86efac" : line.startsWith("WARN") ? "#fcd34d" : "#e2e8f0");
const shown = lines
  .map((line) => line.replace(env.LPAD_API_URL, "https://launchpad.example.com").replace(path.join(work, "config", "config.json"), "~/.config/lpad/config.json"))
  .map((line) => (line.length > 84 ? `${line.slice(0, 83)}…` : line));
const height = 56 + shown.length * 20;
const rows = shown
  .map((line, i) => `<text x="20" y="${60 + i * 20}" fill="${colour(line)}">${escape(line)}</text>`)
  .join("\n");
fs.writeFileSync(
  path.join(root, "docs/images/demo.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 ${height}" width="760" height="${height}" role="img" aria-label="lpad doctor, deploy and env list in a terminal">
<style>text{font:14px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}</style>
<rect width="760" height="${height}" rx="10" fill="#0f172a"/>
<circle cx="20" cy="18" r="6" fill="#f87171"/><circle cx="40" cy="18" r="6" fill="#fbbf24"/><circle cx="60" cy="18" r="6" fill="#4ade80"/>
${rows}
</svg>
`,
);
console.log("Wrote docs/images/demo.svg");
