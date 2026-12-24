/**
 * Runs the built CLI against a local server that answers with the shapes of the
 * Launchpad routes (src/app/api in the web repository).
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "lpad.js");
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "lpad-cli-"));

interface Call { method: string; url: string; auth?: string; body?: any }
const calls: Call[] = [];
/** Status returned for each successive read of deployment `dep_new`. */
let statuses: string[] = [];
let server: http.Server;
let apiUrl = "";

const ok = (data: unknown) => ({ success: true, data });
const date = "2026-01-02T03:04:05.000Z";
const members = [{ userId: "usr_1", name: "Ann", email: "ann@example.com", role: "DEVELOPER", joinedAt: date }];
const variables = [
  { id: "var_all", key: "API", value: "shared", environment: "all", isSecret: false },
  { id: "var_prod", key: "API", value: "prod value", environment: "production", isSecret: false },
  { id: "var_sec", key: "TOKEN", value: "s3cret", environment: "production", isSecret: true },
];
const deployment = { id: "dep_1", status: "READY", branch: "main", commitSha: "abcdef123456", createdAt: date, deployUrl: "https://shop.example.com", url: "https://shop.example.com", isProduction: true, buildLogs: "very long" };

function route(method: string, url: string, body: any): [number, unknown, string?] {
  const p = url.split("?")[0];
  const is = (m: string, pattern: string) => method === m && p === pattern;
  if (is("GET", "/api/health")) return [200, { status: "healthy" }];
  if (is("POST", "/api/auth/login")) return [200, ok({ token: "tok", user: { email: body.email } })];
  if (is("GET", "/api/auth/me")) return [200, { user: { email: "me@example.com", name: "Me", role: "USER" } }];
  if (is("POST", "/api/auth/github/device/start")) return [200, ok({ deviceCode: "d", userCode: "AB-12", verificationUri: "ftp://unused", expiresIn: 30, interval: 1 })];
  if (is("POST", "/api/auth/github/device/complete")) return [200, ok({ status: "approved", token: "gh-tok", user: { email: "gh@example.com" } })];
  if (is("GET", "/api/projects")) return [200, ok({ projects: [{ id: "p1", slug: "shop", name: "Shop" }], pagination: { page: 1, totalPages: 1, hasNextPage: false } })];
  const s = "/api/projects/shop";
  if (is("GET", `${s}/settings`)) return [200, ok({ project: { name: "Shop", isActive: true, missingFields: [], repository: { branch: "main" } } })];
  if (is("GET", `${s}/domains`)) return [200, ok({ domains: [{ id: "d1", domain: "shop.example.com", type: "custom", isActive: true, isVerified: true, sslEnabled: true, sslExpiresAt: date }] })];
  if (is("POST", `${s}/deploy`)) return [200, ok({ deployment: { deploymentId: "dep_new", status: "building", url: "https://shop.example.com" } })];
  if (is("GET", `${s}/deployments`)) return [200, ok({ deployments: [deployment] })];
  if (is("GET", `${s}/deployments/dep_new`)) {
    const status = statuses.length > 1 ? statuses.shift() : statuses[0];
    if (status === "HTTP502") return [502, "Bad gateway", "text/html"];
    return [200, ok({ id: "dep_new", status, url: "https://shop.example.com", errorLogs: status === "ERROR" ? ["build broke"] : [] })];
  }
  if (is("GET", `${s}/deployments/dep_1`)) return [200, ok({ ...deployment, buildLogs: ["a"], errorLogs: [] })];
  if (is("DELETE", `${s}/deployments/dep_1`)) return [200, ok({ deploymentId: "dep_1", status: "CANCELLED" })];
  if (p.endsWith("/logs") && url.includes("format=json")) return [200, { logs: [{ id: "l1", timestamp: date, level: "info", message: "built" }], deployment: { status: "READY", buildTime: 1500 } }];
  if (p.endsWith("/logs")) return [200, `event: log\ndata: {"id":"l1","timestamp":"${date}","level":"info","message":"streamed"}\n\n` + `event: status\ndata: {"status":"BUILDING"}\n\n`.repeat(3) + "event: done\ndata: {}\n\n", "text/event-stream"];
  if (p.endsWith("/runtime-logs")) return [200, { service: null, file: "combined.log", lines: ["running"], truncated: false }];
  if (is("GET", `${s}/environment`)) return [200, ok({ variables })];
  if (is("POST", `${s}/environment`)) {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(body.key)) return [400, { error: "Validation failed", details: [{ path: "key", message: "Use UPPER_SNAKE_CASE" }] }];
    return [200, ok({ variable: body })];
  }
  if (is("GET", `${s}/environment/export`)) return [200, "API='prod value'\n", "text/plain"];
  if (is("DELETE", `${s}/environment/var_prod`)) return [200, ok({ deleted: true })];
  if (is("GET", `${s}/rollback`)) return [200, ok({ releases: [{ deploymentId: "dep_0", createdAt: date, commitSha: "1234567890" }] })];
  if (is("POST", `${s}/rollback`)) return [200, ok({ deploymentId: body.deploymentId })];
  if (is("POST", `${s}/control-plane`)) return body.enabled === false
    ? [403, { success: false, error: "Other pauses need a super admin.", code: "FORBIDDEN" }]
    : [200, ok({ result: { action: body.action, status: "ok", enabled: body.enabled } })];
  if (is("GET", `${s}/issues`)) return [200, ok({ synced: true, issues: [{ number: 1, title: "Bug", state: "open" }] })];
  if (is("GET", `${s}/pull-requests`)) return [200, ok({ synced: true, pullRequests: [{ number: 2, title: "Fix", state: "open", isMerged: false, headBranch: "fix", baseBranch: "main" }] })];
  if (is("POST", `${s}/collaboration-sync`)) return [200, ok({ issuesSynced: 1, pullRequestsSynced: 1 })];
  if (is("GET", `${s}/workflows`)) return [200, ok([{ id: "wf_1", name: "ci", triggerEvent: "MANUAL", branch: "main", isActive: true, runCount: 1 }])];
  if (is("POST", `${s}/workflows`)) return [201, ok({ name: body.name })];
  if (is("POST", `${s}/workflows/wf_1/dispatch`)) return [200, ok({ runId: "run_1", status: "SUCCESS", deploymentId: "dep_new" })];
  if (is("GET", `${s}/workflows/wf_1/runs`)) return [200, ok([{ id: "run_1", status: "SUCCESS", deploymentId: "dep_new", startedAt: date }])];
  const o = "/api/organizations";
  const org = { id: "o1", slug: "acme", name: "Acme", role: "OWNER", description: null, stats: { members: 1, teams: 1, projects: 1 } };
  if (is("GET", o)) return [200, ok([org])];
  if (is("POST", o)) return [201, ok({ slug: "acme", name: body.name })];
  if (is("GET", `${o}/acme`)) return [200, ok(org)];
  if (is("GET", `${o}/acme/members`)) return [200, ok(members)];
  if (is("POST", `${o}/acme/members`)) return [201, ok({ userId: "usr_2", email: body.email, role: body.role })];
  if (is("PATCH", `${o}/acme/members/usr_1`)) return [200, ok({ userId: "usr_1", role: body.role })];
  if (is("DELETE", `${o}/acme/members/usr_1`)) return [200, ok(null)];
  if (is("GET", `${o}/acme/teams`)) return [200, ok([{ slug: "core", name: "Core", memberCount: 1 }])];
  if (is("POST", `${o}/acme/teams`)) return [201, ok({ slug: "core", name: body.name })];
  if (is("DELETE", `${o}/acme/teams/core`)) return [200, ok(null)];
  if (is("POST", `${o}/acme/teams/core/members`)) return [201, ok({ userId: body.userId, role: body.role })];
  if (is("DELETE", `${o}/acme/teams/core/members/usr_1`)) return [200, ok(null)];
  if (is("GET", `${o}/acme/repos`)) return [200, ok([{ slug: "app", isPrivate: true, cloneUrl: "https://x/git/acme/app.git" }])];
  if (is("POST", `${o}/acme/repos`)) return [201, ok({ slug: body.name, cloneUrl: "https://x/git/acme/app.git" })];
  if (p.startsWith("/git/")) return [401, "auth", "text/plain"];
  return [404, { success: false, error: `no route ${method} ${p}` }];
}

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body });
      const [status, payload, type] = route(req.method!, req.url!, body);
      res.writeHead(status, { "Content-Type": type ?? "application/json" });
      res.end(type ? String(payload) : JSON.stringify(payload));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  apiUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(() => {
  server.close();
  fs.rmSync(ROOT, { recursive: true, force: true });
});

function run(args: string[], env: Record<string, string> = {}) {
  calls.length = 0;
  return new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH ?? "",
        HOME: ROOT,
        LPAD_CONFIG_DIR: path.join(ROOT, "config"),
        LPAD_API_URL: apiUrl,
        LPAD_TOKEN: "tok",
        LPAD_POLL_MS: "5",
        // No credential prompt may appear (Git for Windows opens a window).
        GIT_TERMINAL_PROMPT: "0",
        GIT_CONFIG_NOSYSTEM: "1",
        GCM_INTERACTIVE: "never",
        // Windows needs this to open sockets and start programs.
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        ...env,
      },
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

async function good(args: string[], expected: RegExp, env?: Record<string, string>) {
  const result = await run(args, env);
  assert.equal(result.code, 0, `${args.join(" ")}: ${result.err}`);
  assert.match(result.out + result.err, expected, args.join(" "));
  assert.doesNotMatch(result.out + result.err, /undefined/, args.join(" "));
  return result;
}

const sent = (method: string, part: string) => calls.find((c) => c.method === method && c.url.includes(part));

test("account and project commands", async () => {
  await good(["login", "--email", "a@example.com", "--password", "pw"], /Logged in as a@example.com/);
  await good(["login", "--github"], /Logged in as gh@example.com/, { PATH: "" });
  await good(["login", "--token", "tok"], /Token saved/);
  await good(["whoami"], /me@example.com/);
  assert.equal(calls[0].auth, "Bearer tok");
  await good(["projects", "list"], /shop {2}Shop/);
  await good(["init", "shop"], /Initialized|Updated/);
  await good(["migrate", "shop"], /Updated/);
  await good(["link", "shop"], /Linked default project/);
  await good(["unlink"], /Unlinked/);
  await good(["config", "set", "api", apiUrl], /apiUrl set/);
  await good(["config", "get", "api"], /127\.0\.0\.1/);
  await good(["doctor"], /Launchpad: reachable/);
  await good(["update"], /To update/);
  await good(["version"], /0\.4\.0/);
  await good(["help"], /lpad env export/);
  await good(["logout"], /Logged out/);
});

test("deploy, deployments, logs and domains", async () => {
  await good(["deploy", "shop", "--yes", "--env", "A=1"], /Deployment started: dep_new/);
  assert.deepEqual(sent("POST", "/deploy")?.body.environmentVariables, { A: "1" });
  await good(["push", "shop", "--yes"], /dep_new/);
  await good(["deployments", "list", "shop", "--limit", "5"], /id: dep_1/);
  await good(["deployments", "inspect", "dep_1", "shop"], /status: +\[READY\]/);
  await good(["deployments", "cancel", "dep_1", "shop"], /cancelled \(CANCELLED\)/);
  await good(["logs", "shop"], /Deployment dep_1 {2}status: READY/);
  const followed = await good(["logs", "shop", "dep_1", "-f"], /streamed/);
  assert.equal(followed.err.match(/Status: BUILDING/g)?.length, 1);
  await good(["logs", "shop", "dep_1", "--runtime"], /running/);
  await good(["domains", "shop"], /shop\.example\.com {2}SSL ✓/);
});

test("deploy --wait and --follow report the outcome in the exit code", async () => {
  statuses = ["BUILDING", "HTTP502", "READY"];
  await good(["deploy", "shop", "--yes", "--wait"], /dep_new is live/);
  statuses = ["ERROR"];
  const failed = await run(["deploy", "shop", "--yes", "--follow"]);
  assert.equal(failed.code, 1);
  assert.match(failed.err, /build broke[\s\S]*ended as ERROR/);
  assert.match(failed.out, /streamed/);
  statuses = ["CANCELLED"];
  assert.equal((await run(["deploy", "shop", "--yes", "--wait"])).code, 1);
  statuses = ["BUILDING"];
  const slow = await run(["deploy", "shop", "--yes", "--wait", "--timeout", "0.001"]);
  assert.equal(slow.code, 1);
  assert.match(slow.err, /still BUILDING/);
  assert.equal((await run(["deploy", "shop", "--wait", "--timeout", "x"])).code, 1);
  assert.equal(sent("POST", "/deploy"), undefined);
});

test("environment commands", async () => {
  await good(["env", "list", "shop"], /TOKEN=●+ {2}\[secret\]/);
  const json = await good(["env", "list", "shop", "--json"], /var_sec/);
  assert.doesNotMatch(json.out, /s3cret/);

  await good(["env", "pull", "shop", "--output", "pulled.env"], /Wrote 2 variable/);
  fs.writeFileSync(path.join(ROOT, "kept.env"), "LOCAL_ONLY=1\n");
  const refusedPull = await run(["env", "pull", "shop", "--output", "kept.env"]);
  assert.match(refusedPull.err, /exists and differs/);
  assert.equal(fs.readFileSync(path.join(ROOT, "kept.env"), "utf8"), "LOCAL_ONLY=1\n");
  assert.match(fs.readFileSync(path.join(ROOT, "pulled.env"), "utf8"), /^API='prod value'$/m);
  await good(["pull", "shop"], /Wrote 2/);

  fs.writeFileSync(path.join(ROOT, "out.env"), "old", { mode: 0o644 });
  await good(["env", "export", "shop", "--output", "out.env", "--force"], /Exported shop/);
  assert.equal(fs.readFileSync(path.join(ROOT, "out.env"), "utf8"), "API='prod value'\n");
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(path.join(ROOT, "out.env")).mode & 0o777, 0o600);
  }
  assert.equal((await good(["env", "export", "shop", "--output", "-"], /API/)).out, "API='prod value'\n");
  assert.ok(sent("GET", "export?environment=production"));

  await good(["env", "set", "shop", "PORT", "--environment", "Production", "--", "-1"], /Saved PORT/);
  assert.equal(sent("POST", "/environment")?.body.value, "-1");
  assert.equal(sent("POST", "/environment")?.body.environment, "production");
  const invalid = await run(["env", "set", "shop", "lower", "1"]);
  assert.match(invalid.err, /key: Use UPPER_SNAKE_CASE/);

  const unasked = await run(["env", "remove", "shop", "API"]);
  assert.equal(unasked.code, 1);
  assert.equal(sent("DELETE", "/environment"), undefined);
  await good(["env", "remove", "shop", "API", "--yes"], /Removed API from shop/);
  assert.ok(sent("DELETE", "/environment/var_prod"));
  assert.match((await run(["env", "remove", "shop", "API", "--environment", "preview", "--yes"])).err, /set for: all, production/);
});

test("secrets stay secret, and typos stop the command", async () => {
  await good(["env", "set", "shop", "TOKEN", "new"], /secret/);
  assert.equal(sent("POST", "/environment")?.body.isSecret, true);
  await good(["env", "set", "shop", "DATABASE_URL", "x"], /secret/);
  await good(["env", "set", "shop", "TOKEN", "new", "--no-secret"], /Saved/);
  assert.equal(sent("POST", "/environment")?.body.isSecret, false);
  const unconfirmed = await run(["rollback", "dep_0", "shop"]);
  assert.match(unconfirmed.err, /--yes/);
  assert.equal(sent("POST", "/rollback"), undefined);
  const typo = await run(["deploy", "shop", "--prd"]);
  assert.match(typo.err, /Unknown option --prd/);
  assert.equal(calls.length, 0);
  const help = await good(["help", "rollback"], /lpad rollback/);
  assert.doesNotMatch(help.out, /lpad team/);
  await good(["detect", "--json"], /"type"/);
});

test("status, open, rollback, pause and resume", async () => {
  await good(["status", "shop"], /state: +active[\s\S]*url: +https:\/\/shop\.example\.com[\s\S]*READY/);
  assert.equal(JSON.parse((await good(["status", "shop", "--json"], /shop/)).out).paused, false);
  assert.equal((await good(["open", "shop", "--print"], /shop/)).out, "https://shop.example.com\n");
  assert.equal((await good(["open", "shop", "--dashboard", "--print"], /dashboard/)).out, `${apiUrl}/dashboard/projects/shop\n`);
  await good(["open", "dashboard", "shop", "--print"], /dashboard/);

  await good(["rollbacks", "list", "shop"], /dep_0 {2}1234567/);
  await good(["rollback", "dep_0", "shop", "--yes"], /now serving dep_0/);
  assert.deepEqual(sent("POST", "/rollback")?.body, { deploymentId: "dep_0" });
  const choose = await run(["rollback"], { LPAD_API_URL: apiUrl });
  assert.equal(choose.code, 1);
  assert.equal(sent("POST", "/rollback"), undefined);

  assert.equal((await run(["pause", "shop"])).code, 1);
  assert.equal(sent("POST", "/control-plane"), undefined);
  await good(["pause", "shop", "--yes", "--message", "Back soon"], /Paused shop/);
  assert.deepEqual(sent("POST", "/control-plane")?.body, { action: "set-project-safe-mode", enabled: true, message: "Back soon" });
  const refused = await run(["resume", "shop"]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /super admin/);
});

test("organizations, teams, repos, issues and workflows", async () => {
  await good(["org", "list"], /acme/);
  await good(["org", "create", "Acme"], /Created organization acme/);
  await good(["org", "show", "acme"], /@acme/);
  await good(["org", "members", "list", "acme"], /id=usr_1/);
  await good(["org", "members", "add", "acme", "bob@example.com"], /as VIEWER/);
  await good(["org", "members", "role", "acme", "ann@example.com", "admin"], /ADMIN/);
  await good(["org", "members", "remove", "acme", "usr_1"], /Removed/);
  await good(["team", "list", "acme"], /core/);
  await good(["team", "create", "acme", "Core"], /Created team core/);
  await good(["team", "members", "add", "acme", "core", "ann@example.com"], /Added/);
  assert.equal(sent("POST", "/teams/core/members")?.body.userId, "usr_1");
  await good(["team", "members", "remove", "acme", "core", "usr_1"], /Removed/);
  await good(["team", "delete", "acme", "core"], /Deleted/);
  await good(["repo", "list", "acme"], /app {2}private/);
  await good(["repo", "create", "acme/app"], /Created acme\/app/);
  const clone = await run(["repo", "clone", "acme/app"]);
  assert.equal(clone.code, 1);
  assert.equal(calls[0].auth, `Basic ${Buffer.from("lpad:tok").toString("base64")}`);
  await good(["issues", "list", "shop"], /#1/);
  await good(["issues", "sync", "shop"], /Synced 1 issues/);
  await good(["pr", "list", "shop"], /fix -> main/);
  await good(["pr", "sync", "shop"], /Synced/);
  await good(["workflow", "list", "shop"], /ci {2}MANUAL/);
  await good(["workflow", "create", "ci", "shop"], /Created workflow ci/);
  assert.equal("branch" in sent("POST", "/workflows")?.body, false);
  await good(["workflow", "dispatch", "ci", "shop"], /run_1/);
  await good(["workflow", "runs", "ci", "shop"], /deployment=dep_new/);

  for (const list of [["projects", "list"], ["deployments", "list", "shop"], ["domains", "shop"], ["org", "list"], ["org", "members", "list", "acme"], ["team", "list", "acme"], ["repo", "list", "acme"], ["issues", "list", "shop"], ["pr", "list", "shop"], ["workflow", "list", "shop"], ["workflow", "runs", "ci", "shop"], ["rollbacks", "list", "shop"]]) {
    const { out } = await good([...list, "--json"], /\[/);
    assert.ok(Array.isArray(JSON.parse(out)), list.join(" "));
  }
});

test("completion scripts load and complete", async () => {
  const bash = (await good(["completion", "bash"], /complete -o default/)).out;
  const reply = execFileSync("bash", ["-c", `${bash}\nCOMP_WORDS=(lpad env re); COMP_CWORD=2; _lpad; echo "\${COMPREPLY[*]}"`], { encoding: "utf8" });
  assert.equal(reply.trim(), "remove");
  const zsh = (await good(["completion", "zsh"], /#compdef lpad/)).out;
  if (fs.existsSync("/bin/zsh")) execFileSync("/bin/zsh", ["-n"], { input: zsh });
  assert.equal((await run(["completion", "fish"])).code, 1);
  assert.match((await run(["deploy", "shop", "--branch"])).err, /--branch needs a value/);
});
