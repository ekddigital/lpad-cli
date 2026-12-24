#!/usr/bin/env node

// src/constants.ts
import os from "node:os";
import path from "node:path";
var VERSION = "0.4.0";
var DEFAULT_API_URL = "https://lpad.ekddigital.com";
var CONFIG_DIR = process.env.LPAD_CONFIG_DIR ?? (process.env.XDG_CONFIG_HOME ? path.join(process.env.XDG_CONFIG_HOME, "lpad") : path.join(os.homedir(), ".config", "lpad"));
var CONFIG_PATH = path.join(CONFIG_DIR, "config.json");

// src/args.ts
var BOOLEAN_FLAGS = /* @__PURE__ */ new Set([
  "prod",
  "production",
  "follow",
  "runtime",
  "force",
  "no-assets",
  "no-ssl",
  "cdn",
  "no-analytics",
  "no-checks",
  "secret",
  "public",
  "github",
  "yes",
  "wait",
  "json",
  "dashboard",
  "print",
  "help",
  "version",
  "no-detect",
  "no-secret",
  "show-secrets"
]);
var SHORT_FLAGS = {
  f: "follow",
  v: "version",
  h: "help",
  y: "yes"
};
var VALUE_FLAGS = [
  "custom-domain",
  "api",
  "branch",
  "description",
  "email",
  "environment",
  "file",
  "limit",
  "lines",
  "message",
  "on",
  "output",
  "password",
  "region",
  "role",
  "service",
  "slug",
  "state",
  "timeout",
  "token"
];
function flagMissingValue(flags) {
  return VALUE_FLAGS.find((name) => flags[name] === true);
}
function parseArgs(argv) {
  const positional = [];
  const flags = {};
  const env = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (!token.startsWith("-") || token === "-") {
      positional.push(token);
      continue;
    }
    if (!token.startsWith("--")) {
      const long = SHORT_FLAGS[token.slice(1)];
      if (!long) throw new Error(unknownOption(token));
      flags[long] = true;
      continue;
    }
    const equals = token.indexOf("=");
    const key = token.slice(2, equals === -1 ? void 0 : equals);
    if (!BOOLEAN_FLAGS.has(key) && !VALUE_FLAGS.includes(key) && key !== "env") {
      throw new Error(unknownOption(`--${key}`));
    }
    let value = true;
    if (equals !== -1) {
      value = token.slice(equals + 1);
    } else if (!BOOLEAN_FLAGS.has(key)) {
      const next = argv[i + 1];
      if (next !== void 0 && (next === "-" || !next.startsWith("-"))) {
        value = next;
        i++;
      }
    }
    if (key === "env" && typeof value === "string") env.push(value);
    else flags[key] = value;
  }
  return { positional, flags, env };
}
function unknownOption(option) {
  return `Unknown option ${option}. Run \`lpad help\` to see the options.`;
}

// src/config.ts
import fs from "node:fs";
function ensureConfigDir() {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
}
function readConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return {};
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    return {};
  }
}
function writeConfig(config) {
  ensureConfigDir();
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n", {
    encoding: "utf8",
    mode: 384
  });
  try {
    fs.chmodSync(CONFIG_PATH, 384);
  } catch {
  }
}
function getApiUrl(config) {
  const url = process.env.LPAD_API_URL ?? config.apiUrl ?? DEFAULT_API_URL;
  return url.replace(/\/+$/, "");
}
function getToken(config) {
  return process.env.LPAD_TOKEN ?? config.token ?? "";
}

// src/output.ts
function isColorEnabled(isTTY) {
  if (process.env.NO_COLOR !== void 0 && process.env.NO_COLOR !== "")
    return false;
  if (process.env.TERM === "dumb") return false;
  return isTTY === true;
}
function color(code, text) {
  if (!isColorEnabled(process.stderr.isTTY)) return text;
  return `\x1B[${code}m${text}\x1B[0m`;
}
function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}
function ok(msg) {
  process.stderr.write(`${color("32", "OK")}: ${msg}
`);
}
function info(msg) {
  process.stderr.write(`${color("34", "->")}: ${msg}
`);
}
function warn(msg) {
  process.stderr.write(`${color("33", "!")}: ${msg}
`);
}
function fail(msg, code = 1) {
  process.stderr.write(`${color("31", "ERR")}: ${msg}
`);
  process.exit(code);
}

// src/http.ts
function sanitize(s) {
  return s.replace(/\x1b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07]*\x07)/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
}
function assertSecureTransport(url, hasToken) {
  if (!hasToken) return;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid API URL: "${url}"`);
  }
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol === "http:" && !isLocal) {
    throw new Error(
      `Refusing to send credentials over plain HTTP to "${parsed.host}". Set the API URL to an HTTPS endpoint or use LPAD_API_URL.`
    );
  }
}
var ApiError = class extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ApiError";
  }
};
function errorDetails(data) {
  const list = Array.isArray(data.details) ? data.details : data.errors;
  if (!Array.isArray(list)) return "";
  const reasons = list.map((item) => {
    if (typeof item === "string") return item;
    const { path: path9, message } = item;
    const field = Array.isArray(path9) ? path9.join(".") : String(path9 ?? "");
    return field ? `${field}: ${message}` : String(message);
  });
  return reasons.length ? ` (${sanitize(reasons.join("; "))})` : "";
}
async function requestText(opts) {
  const url = `${opts.apiUrl.replace(/\/$/, "")}${opts.pathName}`;
  assertSecureTransport(url, Boolean(opts.token));
  const headers = {
    "Content-Type": "application/json",
    // Sent with every request so server logs can identify the CLI version.
    // Recommended by 12-factor CLI apps §3.
    "User-Agent": `lpad-cli/${VERSION}`
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const timeoutMs = opts.timeoutMs ?? 3e4;
  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(url, {
      method: opts.method,
      headers,
      body: opts.body !== void 0 ? JSON.stringify(opts.body) : void 0,
      signal: controller?.signal
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        `Request timed out after ${timeoutMs / 1e3}s. Check your network or API URL.`
      );
    }
    const cause = err.cause;
    throw new Error(
      `Cannot reach ${opts.apiUrl} (${cause?.code ?? cause?.message ?? err.message}). Run \`lpad doctor\`.`
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
  const text = await res.text();
  if (!res.ok) {
    const err = parseBody(text);
    const message = sanitize(String(err?.message ?? err?.error ?? `HTTP ${res.status}`)) + errorDetails(err ?? {});
    if (res.status === 401 && opts.token) {
      throw new ApiError(
        `${message}. Your session may have expired: run \`lpad login\`.`,
        res.status,
        err?.code
      );
    }
    throw new ApiError(message, res.status, err?.code);
  }
  return text;
}
function parseBody(text) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}
async function requestJson(opts) {
  return parseBody(await requestText(opts));
}
function extractData(payload) {
  if (payload !== null && typeof payload === "object" && "data" in payload) {
    return payload.data;
  }
  return payload;
}
function isUnsupported(error) {
  return error instanceof ApiError && (error.status === 405 || error.status === 404 && !error.code);
}

// src/browser.ts
import { spawn } from "node:child_process";
function openBrowser(address) {
  const url = new URL(address);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`Refusing to open a ${url.protocol} address.`);
  }
  const [program, ...args] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler"] : ["xdg-open"];
  const child = spawn(program, [...args, url.href], {
    stdio: "ignore",
    detached: true
  });
  child.on("error", () => {
    process.stderr.write(`Open this address yourself: ${url.href}
`);
  });
  child.unref();
}

// src/input.ts
import readline from "node:readline";
import { Writable } from "node:stream";
async function readHiddenInput(prompt) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return new Promise((resolve) => {
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: false
      });
      rl.question(prompt, (answer) => {
        rl.close();
        resolve(answer);
      });
    });
  }
  return new Promise((resolve) => {
    const mutableStdout = new Writable({
      write(chunk, encoding, callback) {
        if (!mutableStdout.muted) {
          process.stdout.write(chunk, encoding);
        }
        callback();
      }
    });
    mutableStdout.muted = false;
    const rl = readline.createInterface({
      input: process.stdin,
      output: mutableStdout,
      terminal: true
    });
    process.stdout.write(prompt);
    mutableStdout.muted = true;
    rl.question("", (answer) => {
      mutableStdout.muted = false;
      process.stdout.write("\n");
      rl.close();
      resolve(answer);
    });
  });
}
async function readSecretValue(prompt) {
  if (process.stdin.isTTY) return readHiddenInput(prompt);
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

// src/commands/login.ts
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function loginWithGitHub(config, apiUrl) {
  const startPayload = await requestJson({
    method: "POST",
    pathName: "/api/auth/github/device/start",
    apiUrl
  });
  const start = extractData(startPayload);
  ok("Starting GitHub device login...");
  process.stdout.write(
    `Open ${start.verificationUri} and enter code: ${start.userCode}
`
  );
  try {
    openBrowser(start.verificationUri);
  } catch {
    warn("Could not open browser automatically. Please open the URL manually.");
  }
  const pollIntervalMs = Math.max(3, start.interval) * 1e3;
  const expiresAt = Date.now() + start.expiresIn * 1e3;
  while (Date.now() < expiresAt) {
    const completePayload = await requestJson({
      method: "POST",
      pathName: "/api/auth/github/device/complete",
      apiUrl,
      body: { deviceCode: start.deviceCode }
    });
    const complete = extractData(completePayload);
    if (complete.status === "approved" && complete.token) {
      writeConfig({
        ...config,
        token: complete.token,
        apiUrl,
        user: complete.user ?? null
      });
      ok(`Logged in${complete.user?.email ? ` as ${complete.user.email}` : ""}.`);
      return;
    }
    await sleep(pollIntervalMs);
  }
  fail("GitHub login timed out. Please run `lpad login --github` again.");
}
async function cmdLogin(config, flags) {
  const apiUrl = String(flags.api ?? getApiUrl(config));
  if (flags.token) {
    const token2 = flags.token === "-" ? (await readSecretValue("Token: ")).trim() : String(flags.token);
    if (!token2) fail("No token given.");
    if (flags.token !== "-") {
      warn(
        "A token typed on the command line stays in your shell history. Next time use: lpad login --token -"
      );
    }
    writeConfig({ ...config, token: token2, apiUrl });
    ok("Token saved.");
    return;
  }
  if (flags.github) {
    await loginWithGitHub(config, apiUrl);
    return;
  }
  if (!flags.email) fail("Use --email and --password, or --token.");
  if (flags.password) {
    warn(
      "--password is visible in shell history and process lists (ps aux). Omit it to be prompted securely instead."
    );
  }
  const password = flags.password ? String(flags.password) : await readHiddenInput("Password: ");
  if (!password) fail("Password is required.");
  const payload = await requestJson({
    method: "POST",
    pathName: "/api/auth/login",
    apiUrl,
    body: { email: String(flags.email), password }
  });
  const data = extractData(payload);
  const token = data?.token;
  if (!token) fail("Login succeeded but no token returned by API.");
  writeConfig({ ...config, token, apiUrl, user: data.user ?? null });
  ok(`Logged in${data?.user?.email ? ` as ${data.user.email}` : ""}.`);
}

// src/commands/whoami.ts
async function cmdWhoami(config) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const payload = await requestJson({
    method: "GET",
    pathName: "/api/auth/me",
    apiUrl,
    token
  });
  const data = extractData(payload);
  const user = data.user ?? data;
  console.log(`email: ${user.email ?? "unknown"}`);
  console.log(`name:  ${user.name ?? ""}`);
  console.log(`role:  ${user.role ?? ""}`);
}

// src/commands/logout.ts
function cmdLogout(config) {
  const { token: _t, user: _u, ...rest } = config;
  writeConfig(rest);
  ok("Logged out.");
}

// src/commands/projects.ts
function normalizeProjects(payload) {
  if (Array.isArray(payload)) {
    return {
      projects: payload,
      hasNextPage: false,
      page: 1,
      totalPages: 1
    };
  }
  const projects = payload.projects ?? [];
  const page = payload.pagination?.page ?? 1;
  const totalPages = payload.pagination?.totalPages ?? 1;
  const hasNextPage = payload.pagination?.hasNextPage ?? page < totalPages;
  return { projects, hasNextPage, page, totalPages };
}
async function cmdProjectsList(config, flags = {}) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const allProjects = [];
  let page = 1;
  let hasNextPage = true;
  while (hasNextPage) {
    const payload = await requestJson({
      method: "GET",
      pathName: `/api/projects?page=${page}&limit=100`,
      apiUrl,
      token
    });
    const data = extractData(payload);
    const normalized = normalizeProjects(data);
    allProjects.push(...normalized.projects);
    if (normalized.totalPages <= normalized.page) {
      hasNextPage = false;
    } else {
      hasNextPage = normalized.hasNextPage;
    }
    page += 1;
  }
  if (flags.json) return printJson(allProjects);
  if (!allProjects.length) {
    info("No projects found.");
    return;
  }
  for (const p of allProjects) {
    console.log(`${p.slug ?? p.id}  ${p.name ?? ""}`);
  }
}

// src/lpad-dir.ts
import fs3 from "node:fs";
import path3 from "node:path";

// src/detect.ts
import fs2 from "node:fs";
import path2 from "node:path";
function fileExists(root, ...parts) {
  return fs2.existsSync(path2.join(root, ...parts));
}
function readJsonFile(filePath) {
  try {
    return JSON.parse(fs2.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}
function readTextFile(filePath) {
  try {
    return fs2.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}
function packageJson(root) {
  return readJsonFile(path2.join(root, "package.json"));
}
function hasDep(pkg, name) {
  if (!pkg) return false;
  return Boolean(pkg.dependencies?.[name] || pkg.devDependencies?.[name]);
}
function scriptOr(pkg, script, fallback) {
  return pkg?.scripts?.[script]?.trim() || fallback;
}
function detectPython(root) {
  const hasManage = fileExists(root, "manage.py");
  const hasPyproject = fileExists(root, "pyproject.toml");
  const hasReqs = fileExists(root, "requirements.txt");
  if (!hasManage && !hasPyproject && !hasReqs) return null;
  let framework = "Python";
  let startCommand = "python3 -m uvicorn main:app --host 0.0.0.0 --port $PORT";
  if (hasManage) {
    framework = "Django";
    startCommand = "python3 manage.py runserver 0.0.0.0:$PORT";
  } else if (hasPyproject) {
    const toml = readTextFile(path2.join(root, "pyproject.toml")) ?? "";
    if (/fastapi/i.test(toml)) {
      framework = "FastAPI";
      startCommand = "uvicorn main:app --host 0.0.0.0 --port $PORT";
    } else if (/flask/i.test(toml)) {
      framework = "Flask";
      startCommand = "python3 -m flask run --host=0.0.0.0 --port=$PORT";
    }
  } else if (hasReqs) {
    const reqs = readTextFile(path2.join(root, "requirements.txt")) ?? "";
    if (/^fastapi/im.test(reqs)) {
      framework = "FastAPI";
      startCommand = "uvicorn main:app --host 0.0.0.0 --port $PORT";
    } else if (/^flask/im.test(reqs)) {
      framework = "Flask";
      startCommand = "python3 -m flask run --host=0.0.0.0 --port=$PORT";
    } else if (/^django/im.test(reqs)) {
      framework = "Django";
      startCommand = "python3 manage.py runserver 0.0.0.0:$PORT";
    }
  }
  return {
    type: "python",
    framework,
    deployMode: "process",
    runtime: "python",
    buildCommand: "",
    startCommand,
    outputDirectory: ".",
    hasPrisma: false,
    hasNextAuth: false
  };
}
function detectGo(root) {
  if (!fileExists(root, "go.mod")) return null;
  return {
    type: "go",
    framework: "Go",
    deployMode: "process",
    runtime: "go",
    buildCommand: "go build -o bin/app .",
    startCommand: "./bin/app",
    outputDirectory: "bin",
    hasPrisma: false,
    hasNextAuth: false
  };
}
function detectRust(root) {
  if (!fileExists(root, "Cargo.toml")) return null;
  return {
    type: "rust",
    framework: "Rust",
    deployMode: "process",
    runtime: "rust",
    buildCommand: "cargo build --release",
    startCommand: "./target/release/app",
    outputDirectory: "target/release",
    hasPrisma: false,
    hasNextAuth: false
  };
}
function detectDocker(root) {
  const hasDockerfile = fileExists(root, "Dockerfile");
  const hasCompose = fileExists(root, "docker-compose.yml") || fileExists(root, "docker-compose.yaml") || fileExists(root, "compose.yml") || fileExists(root, "compose.yaml");
  if (!hasDockerfile && !hasCompose) return null;
  return {
    type: "docker",
    framework: hasDockerfile ? "Docker" : "Docker Compose",
    deployMode: "docker",
    buildCommand: hasDockerfile ? "docker build -t app ." : void 0,
    startCommand: hasCompose ? "docker compose up -d" : "docker run app",
    hasPrisma: false,
    hasNextAuth: false
  };
}
function detectNode(root, pkg) {
  if (hasDep(pkg, "next")) {
    const hasPrisma = hasDep(pkg, "@prisma/client") || hasDep(pkg, "prisma") || fileExists(root, "prisma", "schema.prisma");
    const hasNextAuth = hasDep(pkg, "next-auth");
    return {
      type: "nextjs",
      framework: "Next.js",
      deployMode: "pm2",
      runtime: "node",
      buildCommand: scriptOr(pkg, "build", "npm run build"),
      startCommand: scriptOr(pkg, "start", "npm start"),
      outputDirectory: ".next",
      hasPrisma,
      hasNextAuth
    };
  }
  if (hasDep(pkg, "vite") || hasDep(pkg, "react-scripts")) {
    const isCra = hasDep(pkg, "react-scripts");
    return {
      type: "static",
      framework: isCra ? "Create React App" : "Vite",
      deployMode: "static",
      runtime: "node",
      buildCommand: scriptOr(pkg, "build", "npm run build"),
      outputDirectory: isCra ? "build" : "dist",
      hasPrisma: false,
      hasNextAuth: false
    };
  }
  if (hasDep(pkg, "express") || hasDep(pkg, "fastify") || hasDep(pkg, "@nestjs/core")) {
    let framework = "Node.js";
    if (hasDep(pkg, "express")) framework = "Express";
    else if (hasDep(pkg, "fastify")) framework = "Fastify";
    else if (hasDep(pkg, "@nestjs/core")) framework = "NestJS";
    return {
      type: "node",
      framework,
      deployMode: "pm2",
      runtime: "node",
      buildCommand: scriptOr(pkg, "build", "npm run build"),
      startCommand: scriptOr(pkg, "start", "node index.js"),
      hasPrisma: hasDep(pkg, "@prisma/client") || hasDep(pkg, "prisma") || fileExists(root, "prisma", "schema.prisma"),
      hasNextAuth: false
    };
  }
  if (pkg.scripts?.start || pkg.scripts?.build) {
    return {
      type: "node",
      framework: "Node.js",
      deployMode: "pm2",
      runtime: "node",
      buildCommand: pkg.scripts.build,
      startCommand: scriptOr(pkg, "start", "npm start"),
      hasPrisma: hasDep(pkg, "@prisma/client") || hasDep(pkg, "prisma") || fileExists(root, "prisma", "schema.prisma"),
      hasNextAuth: hasDep(pkg, "next-auth")
    };
  }
  return null;
}
function detectStaticSite(root) {
  const hasIndex = fileExists(root, "index.html");
  const hasPublic = fileExists(root, "public", "index.html");
  if (!hasIndex && !hasPublic) return null;
  if (packageJson(root)) return null;
  return {
    type: "static",
    framework: "Static HTML",
    deployMode: "static",
    outputDirectory: hasPublic ? "public" : ".",
    hasPrisma: false,
    hasNextAuth: false
  };
}
function detectLpadConfig(root) {
  const config = readJsonFile(path2.join(root, "lpad.config.json"));
  if (!config) return null;
  if (config.runtime === "binary" || config.deployMode === "script") {
    return {
      type: "binary",
      framework: config.type ?? "Custom script",
      deployMode: config.deployMode ?? "script",
      runtime: config.runtime ?? "binary",
      startCommand: config.deployScript,
      hasPrisma: false,
      hasNextAuth: false
    };
  }
  return null;
}
var FALLBACK = {
  type: "unknown",
  framework: "Unknown",
  deployMode: "pm2",
  hasPrisma: false,
  hasNextAuth: false
};
function detectProject(projectRoot) {
  const root = path2.resolve(projectRoot);
  const fromConfig = detectLpadConfig(root);
  if (fromConfig) return fromConfig;
  const pkg = packageJson(root);
  if (pkg) {
    const node = detectNode(root, pkg);
    if (node) return node;
  }
  const detectors = [
    () => detectPython(root),
    () => detectGo(root),
    () => detectRust(root),
    () => detectDocker(root),
    () => detectStaticSite(root)
  ];
  for (const run of detectors) {
    const result = run();
    if (result) return result;
  }
  return FALLBACK;
}

// src/lpad-dir.ts
var LPAD_MANIFEST_VERSION = 1;
var LPAD_DIR_NAME = ".lpad";
var MANIFEST_FILE = "manifest.json";
var README_FILE = "README.md";
function lpadDirPath(projectRoot) {
  return path3.join(projectRoot, LPAD_DIR_NAME);
}
function manifestPath(projectRoot) {
  return path3.join(lpadDirPath(projectRoot), MANIFEST_FILE);
}
function findProjectRoot(startDir = process.cwd()) {
  let current = path3.resolve(startDir);
  const { root } = path3.parse(current);
  while (true) {
    const candidate = manifestPath(current);
    if (fs3.existsSync(candidate)) {
      return current;
    }
    const parent = path3.dirname(current);
    if (parent === current || current === root) {
      return null;
    }
    current = parent;
  }
}
function readManifest(projectRoot) {
  const filePath = manifestPath(projectRoot);
  try {
    if (!fs3.existsSync(filePath)) return null;
    return JSON.parse(fs3.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}
function readManifestFromCwd() {
  const root = findProjectRoot();
  return root ? readManifest(root) : null;
}
function inferSlugFromCwd(cwd = process.cwd()) {
  return path3.basename(cwd).toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
}
function defaultAssetsHints(projectSlug) {
  return [
    {
      key: "ASSETS_API_SECRET",
      description: "Assets API secret (sk_\u2026) \u2014 server-only Bearer token",
      secret: true,
      required: true
    },
    {
      key: "ASSETS_BASE_URL",
      description: "Assets API origin (e.g. https://assets.andgroupco.com)",
      required: true
    },
    {
      key: "ASSETS_PUBLIC_BASE_URL",
      description: "Public CDN origin for relative asset paths"
    },
    {
      key: "ASSETS_CLIENT_ID",
      description: `Assets client_id namespace (default: ${projectSlug})`
    }
  ];
}
function frameworkEnvHints(detected, productionDomain) {
  const hints = [];
  if (detected.hasPrisma) {
    hints.push({
      key: "DATABASE_URL",
      description: "Database connection string (PostgreSQL, MySQL, etc.)",
      secret: true,
      required: true
    });
  }
  if (detected.hasNextAuth) {
    const urlHint = productionDomain ? `https://${productionDomain.replace(/^https?:\/\//, "")}` : "your production URL";
    hints.push(
      {
        key: "NEXTAUTH_URL",
        description: `Public app URL (e.g. ${urlHint})`,
        required: true
      },
      {
        key: "NEXTAUTH_SECRET",
        description: "NextAuth session secret",
        secret: true,
        required: true
      }
    );
  }
  if (detected.type === "python") {
    hints.push({
      key: "PORT",
      description: "HTTP port for the Python process (Launchpad sets this at deploy)"
    });
  }
  if (detected.type === "go" || detected.type === "rust") {
    hints.push({
      key: "PORT",
      description: "HTTP port for the compiled binary"
    });
  }
  return hints;
}
function mergeEnvHints(existing, generated) {
  const byKey = /* @__PURE__ */ new Map();
  for (const hint of generated) {
    byKey.set(hint.key, hint);
  }
  for (const hint of existing ?? []) {
    byKey.set(hint.key, hint);
  }
  return [...byKey.values()];
}
function nginxRoutesForProject(detected) {
  switch (detected.type) {
    case "nextjs":
      return {
        routes: [
          {
            path: "/",
            description: `${detected.framework} app \u2014 reverse-proxied to the Node process`
          },
          {
            path: "/api/*",
            description: "Application API routes"
          }
        ]
      };
    case "node":
      return {
        routes: [
          {
            path: "/",
            description: `${detected.framework} server \u2014 reverse-proxied on the VPS`
          },
          {
            path: "/api/*",
            description: "Application API routes"
          }
        ]
      };
    case "python":
      return {
        routes: [
          {
            path: "/",
            description: `${detected.framework} API \u2014 reverse-proxied to the Python process`
          },
          {
            path: "/docs",
            description: "OpenAPI / Swagger docs (FastAPI)"
          }
        ]
      };
    case "static":
      return {
        routes: [
          {
            path: "/",
            description: "Static files served by nginx"
          }
        ]
      };
    case "docker":
      return {
        routes: [
          {
            path: "/",
            description: "Reverse-proxied to the Docker container"
          }
        ]
      };
    case "go":
    case "rust":
      return {
        routes: [
          {
            path: "/",
            description: `${detected.framework} binary \u2014 reverse-proxied on the VPS`
          }
        ]
      };
    case "binary":
      return {
        routes: [
          {
            path: "/",
            description: "Custom deploy script \u2014 nginx routing may be skipped (see lpad.config.json)"
          }
        ]
      };
    default:
      return {
        routes: [
          {
            path: "/",
            description: "Reverse-proxied to the application process on the VPS"
          }
        ]
      };
  }
}
function buildManifest(input) {
  const slug = input.slug.trim();
  const platformDomain = input.platformDomain ?? `${slug}.lpad.ekddigital.com`;
  const detected = input.detected ?? (input.projectRoot ? detectProject(input.projectRoot) : detectProject(process.cwd()));
  const frameworkHints = frameworkEnvHints(detected, input.productionDomain);
  const assetsHints = input.includeAssets !== false ? defaultAssetsHints(slug) : [];
  const hints = mergeEnvHints(void 0, [
    ...input.envHints ?? [],
    ...assetsHints,
    ...frameworkHints
  ]);
  const manifest = {
    version: LPAD_MANIFEST_VERSION,
    project: {
      slug,
      type: detected.type,
      ...input.name ? { name: input.name } : {}
    },
    lpad: {
      apiUrl: input.apiUrl,
      linkedAt: (/* @__PURE__ */ new Date()).toISOString()
    },
    deploy: {
      target: "vps",
      framework: detected.framework,
      deployMode: detected.deployMode,
      ...detected.runtime ? { runtime: detected.runtime } : {},
      ...detected.buildCommand !== void 0 ? { buildCommand: detected.buildCommand } : {},
      ...detected.startCommand ? { startCommand: detected.startCommand } : {},
      ...detected.outputDirectory ? { outputDirectory: detected.outputDirectory } : {},
      platformDomain,
      defaultBranch: input.defaultBranch ?? "main",
      ...input.productionDomain ? { productionDomain: input.productionDomain } : {}
    }
  };
  if (input.includeAssets !== false) {
    manifest.assets = {
      publicBaseUrl: "https://assets.andgroupco.com",
      apiBaseUrl: "https://assets.andgroupco.com/api/v1",
      clientId: slug,
      projectName: slug,
      cdnPathTemplate: "/assets/{clientId}/{projectName}/{assetType}/{filename}",
      ...input.assets
    };
  }
  if (hints.length > 0) {
    manifest.env = { hints };
  }
  manifest.nginx = nginxRoutesForProject(detected);
  return manifest;
}
function readmeContent(manifest) {
  const slug = manifest?.project?.slug ?? "{slug}";
  const projectType = manifest?.project?.type ?? "unknown";
  const framework = manifest?.deploy?.framework ?? "application";
  const platformDomain = manifest?.deploy?.platformDomain ?? `${slug}.lpad.ekddigital.com`;
  const productionDomain = manifest?.deploy?.productionDomain;
  const deployMode = manifest?.deploy?.deployMode ?? "pm2";
  const deploySection = deployMode === "static" ? `This **${framework}** project deploys as **static files** via nginx on the VPS.` : deployMode === "docker" ? `This **${framework}** project deploys via **Docker** on the VPS.` : deployMode === "script" || deployMode === "systemd" ? `This project uses **${deployMode}** deploy mode \u2014 see \`lpad.config.json\` for overrides.` : projectType === "python" || projectType === "go" || projectType === "rust" ? `This **${framework}** project deploys as a **long-running process** on the VPS (nginx reverse proxy).` : `This **${framework}** project deploys to **VPS via Launchpad** (nginx + PM2/Docker), not Vercel.`;
  const domainLines = [
    `- Platform URL: \`${platformDomain}\``,
    ...productionDomain ? [`- Production URL: \`${productionDomain}\``] : []
  ].join("\n");
  return `# .lpad \u2014 Launchpad project metadata

This directory is created automatically by \`lpad init\`, \`lpad link\`, \`lpad migrate\`, or the first \`lpad deploy\` when missing.
**Do not create or edit these files manually** \u2014 re-run the CLI to refresh metadata.
It is **safe to commit** \u2014 it contains no secrets.

## Files

| File | Purpose |
|------|---------|
| \`manifest.json\` | Project slug, type, linked Launchpad instance, deploy hints, assets URL templates, env hints |
| \`README.md\` | This file (generated by the CLI) |

## What belongs here vs elsewhere

| Location | Contents |
|----------|----------|
| \`.lpad/manifest.json\` | Non-secret metadata: slug, project type, domains, build hints, env **hints** |
| \`lpad.config.json\` (repo root) | Deploy overrides: \`deployMode\`, build commands, runtime env defaults |
| Launchpad dashboard / \`lpad env set\` | Production secrets and environment variables |
| \`~/.config/lpad/config.json\` | CLI auth token and global defaults |

## Deploy target

${deploySection}

${domainLines}

## Assets CDN (optional)

When integrating [EKD Digital Assets](https://assets.andgroupco.com), use:

- **Persist / store:** \`/api/v1/assets/{id}/download\` (canonical API URL)
- **Browser preview:** \`/api/v1/assets/{id}/download?preview=true\`
- **Legacy CDN path:** \`/assets/{clientId}/{projectName}/\u2026/{uuid}.ext\` \u2014 nginx on the Assets VPS may serve files directly; the Assets app also redirects these to the download API.

Set secrets via \`lpad env set\` \u2014 never commit \`sk_\u2026\` keys.

## Commands

\`\`\`bash
lpad migrate              # refresh .lpad/ from Launchpad API + local detection
lpad deploy --prod
lpad env pull --environment production
lpad domains ${slug}
\`\`\`
`;
}
function writeLpadDir(projectRoot, manifest, options) {
  const dir = lpadDirPath(projectRoot);
  const manifestFile = manifestPath(projectRoot);
  const readmeFile = path3.join(dir, README_FILE);
  const manifestExists = fs3.existsSync(manifestFile);
  if (manifestExists && !options?.force) {
    const existing = readManifest(projectRoot);
    const merged = {
      ...existing,
      ...manifest,
      project: { ...existing?.project, ...manifest.project },
      lpad: {
        ...existing?.lpad,
        ...manifest.lpad,
        linkedAt: manifest.lpad.linkedAt
      },
      deploy: {
        target: "vps",
        ...existing?.deploy,
        ...manifest.deploy
      },
      assets: { ...existing?.assets, ...manifest.assets },
      env: {
        hints: mergeEnvHints(existing?.env?.hints, manifest.env?.hints ?? [])
      },
      nginx: manifest.nginx ?? existing?.nginx
    };
    fs3.mkdirSync(dir, { recursive: true });
    fs3.writeFileSync(
      manifestFile,
      JSON.stringify(merged, null, 2) + "\n",
      "utf8"
    );
    fs3.writeFileSync(readmeFile, readmeContent(merged), "utf8");
    return { created: false, updated: true };
  }
  fs3.mkdirSync(dir, { recursive: true });
  fs3.writeFileSync(
    manifestFile,
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8"
  );
  fs3.writeFileSync(readmeFile, readmeContent(manifest), "utf8");
  return { created: !manifestExists, updated: manifestExists };
}
function defaultApiUrlForManifest(apiUrl) {
  return apiUrl ?? process.env.LPAD_API_URL ?? DEFAULT_API_URL;
}

// src/scaffold.ts
import fs4 from "node:fs";
async function fetchProjectMetadata(apiUrl, token, slug) {
  let projectName;
  let defaultBranch = "main";
  let platformDomain = `${slug}.lpad.ekddigital.com`;
  let productionDomain;
  let foundOnServer = false;
  try {
    const settingsPayload = await requestJson({
      method: "GET",
      pathName: `/api/projects/${encodeURIComponent(slug)}/settings`,
      apiUrl,
      token
    });
    const settings = extractData(settingsPayload);
    const projectBlock = settings.project ?? settings.settings;
    projectName = projectBlock?.name ?? settings.name;
    defaultBranch = projectBlock?.repository?.branch ?? projectBlock?.repository?.default_branch ?? defaultBranch;
    foundOnServer = true;
  } catch {
  }
  try {
    const domainsPayload = await requestJson({
      method: "GET",
      pathName: `/api/projects/${encodeURIComponent(slug)}/domains`,
      apiUrl,
      token
    });
    const domainsData = extractData(domainsPayload);
    const activeDomains = (domainsData.domains ?? []).filter(
      (d) => d.isActive !== false && d.isVerified !== false
    );
    const custom = activeDomains.find(
      (d) => d.domain && !d.domain.endsWith(".lpad.ekddigital.com")
    );
    if (custom?.domain) {
      productionDomain = custom.domain;
    }
    const platform = activeDomains.find(
      (d) => d.domain?.endsWith(".lpad.ekddigital.com")
    );
    if (platform?.domain) {
      platformDomain = platform.domain;
    }
  } catch {
  }
  return {
    projectName,
    defaultBranch,
    platformDomain,
    productionDomain,
    foundOnServer
  };
}
async function scaffoldLpadDir(options) {
  const cwd = options.cwd ?? process.cwd();
  const slug = options.slug.trim();
  const includeAssets = options.includeAssets !== false;
  const fetchFromServer = options.fetchFromServer ?? Boolean(options.token?.trim());
  let projectName;
  let defaultBranch = "main";
  let platformDomain = `${slug}.lpad.ekddigital.com`;
  let productionDomain;
  if (fetchFromServer && options.token) {
    const meta = await fetchProjectMetadata(
      options.apiUrl,
      options.token,
      slug
    );
    projectName = meta.projectName;
    defaultBranch = meta.defaultBranch;
    platformDomain = meta.platformDomain;
    productionDomain = meta.productionDomain;
  }
  const detected = detectProject(cwd);
  const manifest = buildManifest({
    slug,
    name: projectName,
    apiUrl: options.apiUrl,
    platformDomain,
    productionDomain,
    defaultBranch,
    includeAssets,
    detected,
    projectRoot: cwd
  });
  const { created, updated } = writeLpadDir(cwd, manifest, {
    force: options.force
  });
  if (options.updateConfig !== false) {
    writeConfig({
      ...options.config,
      linkedProject: slug,
      apiUrl: options.apiUrl
    });
  }
  return {
    created,
    updated,
    manifestFile: manifestPath(cwd),
    slug,
    platformDomain,
    productionDomain
  };
}
function lpadDirExists(cwd = process.cwd()) {
  return fs4.existsSync(manifestPath(cwd));
}

// src/commands/init.ts
async function cmdInit(config, projectArg, flags) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const slug = projectArg ?? (typeof flags.slug === "string" ? flags.slug : void 0) ?? inferSlugFromCwd();
  if (!slug) {
    fail(
      "Usage: lpad init <projectSlug>  (or run from a named project directory)"
    );
  }
  const result = await scaffoldLpadDir({
    config,
    slug,
    apiUrl,
    token,
    force: Boolean(flags.force),
    includeAssets: !flags["no-assets"],
    fetchFromServer: true
  });
  if (result.created) {
    ok(`Initialized ${result.manifestFile}`);
  } else if (result.updated) {
    ok(`Updated ${result.manifestFile}`);
  } else {
    ok(`Linked project: ${slug}`);
  }
  info(`Platform domain: ${result.platformDomain}`);
  if (result.productionDomain) info(`Production domain: ${result.productionDomain}`);
  info("Secrets stay in Launchpad \u2014 use `lpad env set` for production values.");
}

// src/commands/migrate.ts
async function cmdMigrate(config, projectArg, flags) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const slug = projectArg ?? (typeof flags.slug === "string" ? flags.slug : void 0) ?? config.linkedProject ?? inferSlugFromCwd();
  if (!slug) {
    fail(
      "Usage: lpad migrate [projectSlug]  (or run from a linked project directory)"
    );
  }
  const result = await scaffoldLpadDir({
    config,
    slug,
    apiUrl,
    token,
    force: Boolean(flags.force),
    includeAssets: !flags["no-assets"],
    fetchFromServer: true
  });
  if (result.created) {
    ok(`Created ${result.manifestFile}`);
  } else if (result.updated) {
    ok(`Updated ${result.manifestFile}`);
  } else {
    ok(`Project metadata already present: ${result.manifestFile}`);
  }
  info(`Platform domain: ${result.platformDomain}`);
  if (result.productionDomain) {
    info(`Production domain: ${result.productionDomain}`);
  }
  info(
    "Commit `.lpad/` to git \u2014 it contains no secrets. Use `lpad env set` for production values."
  );
}

// src/commands/link.ts
async function cmdLink(config, projectSlug) {
  if (!projectSlug) fail("Usage: lpad link <projectSlug>");
  const apiUrl = defaultApiUrlForManifest(getApiUrl(config));
  const token = getToken(config);
  const result = await scaffoldLpadDir({
    config,
    slug: projectSlug,
    apiUrl,
    token: token || void 0,
    fetchFromServer: Boolean(token),
    includeAssets: true
  });
  ok(`Linked default project: ${projectSlug}`);
  if (result.created) {
    ok(`Created ${result.manifestFile}`);
  } else if (result.updated) {
    ok(`Updated ${result.manifestFile}`);
  }
}
function cmdUnlink(config) {
  const { linkedProject: _lp, ...rest } = config;
  writeConfig(rest);
  ok("Unlinked default project.");
}

// src/git.ts
import { execFileSync } from "node:child_process";
import path4 from "node:path";
function git(cwd, args) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1e4
    }).trim();
  } catch {
    return null;
  }
}
function readGitState(cwd = process.cwd()) {
  if (git(cwd, ["rev-parse", "--is-inside-work-tree"]) !== "true") return null;
  const status = git(cwd, [
    "status",
    "--porcelain",
    "--",
    ":/",
    ":(exclude,top,glob)**/.lpad/**"
  ]);
  const ahead = git(cwd, ["rev-list", "--count", "@{upstream}..HEAD"]);
  return {
    branch: git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
    uncommitted: status ? status.split("\n").length : 0,
    unpushed: ahead === null ? null : Number(ahead)
  };
}
function isTrackableByGit(file) {
  const cwd = path4.dirname(file);
  if (git(cwd, ["rev-parse", "--is-inside-work-tree"]) !== "true") return false;
  return git(cwd, ["check-ignore", "-q", file]) === null;
}
function repoFromRemote(url) {
  const match = url.trim().replace(/\/+$/, "").replace(/\.git$/, "").match(/[/:]([^/:@]+)\/([^/:@]+)$/);
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null;
}

// src/project.ts
var source = "arg";
function projectSource() {
  return source;
}
function describeProjectSource() {
  return {
    arg: "from the command line",
    manifest: "from .lpad/manifest.json",
    git: "matched to this folder's git remote",
    default: "your linked default"
  }[source];
}
async function projectsForRemote(config) {
  const token = getToken(config);
  if (!token || process.env.LPAD_NO_DETECT) return [];
  const remote = git(process.cwd(), ["remote", "get-url", "origin"]);
  const repo = remote ? repoFromRemote(remote) : null;
  if (!repo) return [];
  const found = [];
  try {
    for (let page = 1, pages = 1; page <= pages && page <= 20; page++) {
      const data = extractData(
        await requestJson({
          method: "GET",
          pathName: `/api/projects?page=${page}&limit=100`,
          apiUrl: getApiUrl(config),
          token,
          timeoutMs: 1e4
        })
      );
      pages = data?.pagination?.totalPages ?? 1;
      for (const project of data?.projects ?? []) {
        const url = project.repository?.url;
        if (url && repoFromRemote(url) === repo) found.push(project.slug);
      }
    }
  } catch {
    return [];
  }
  return found;
}
async function resolveProject(config, arg) {
  source = "arg";
  if (arg) return arg;
  const manifest = readManifestFromCwd();
  if (manifest?.project?.slug) {
    source = "manifest";
    return manifest.project.slug;
  }
  const matches = await projectsForRemote(config);
  const linked = config.linkedProject;
  if (matches.length === 1 || linked && matches.includes(linked)) {
    source = "git";
    const slug = matches.length === 1 ? matches[0] : linked;
    info(`Project ${sanitize(slug)} (${describeProjectSource()})`);
    return slug;
  }
  if (matches.length > 1) {
    fail(
      `Several projects use this repository: ${sanitize(matches.join(", "))}. Name one.`
    );
  }
  source = "default";
  if (!linked) {
    fail(
      "No project specified. Run `lpad init`, `lpad link`, or `lpad migrate`, or pass the slug explicitly."
    );
  }
  return linked;
}

// src/predeploy.ts
import readline2 from "node:readline";
function predeployProblems(state, deployBranch) {
  const problems = [];
  if (state.uncommitted > 0) {
    problems.push(
      `${state.uncommitted} uncommitted file(s) will not be deployed.`
    );
  }
  if (state.unpushed === null) {
    problems.push(
      "This branch has no upstream, so its commits may not be on GitHub."
    );
  } else if (state.unpushed > 0) {
    problems.push(
      `${state.unpushed} commit(s) are not pushed and will not be deployed.`
    );
  }
  if (deployBranch && state.branch && state.branch !== deployBranch) {
    problems.push(
      `You are on "${state.branch}" but "${deployBranch}" will be deployed.`
    );
  }
  return problems;
}
function confirm(question) {
  const rl = readline2.createInterface({
    input: process.stdin,
    output: process.stderr
  });
  return new Promise((resolve) => {
    rl.on("close", () => resolve(false));
    rl.question(`${question} [y/N] `, (answer) => {
      resolve(/^y(es)?$/i.test(answer.trim()));
      rl.close();
    });
  });
}

// src/session.ts
function requireAuth(config) {
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl: getApiUrl(config).replace(/\/$/, ""), token };
}
function projectPath(slug, rest = "") {
  return `/api/projects/${encodeURIComponent(slug)}${rest}`;
}

// src/commands/deployments.ts
function statusIcon(status) {
  if (!isColorEnabled(process.stdout.isTTY)) return `[${status}]`;
  const map = {
    SUCCESS: "\x1B[32m\u2713\x1B[0m",
    READY: "\x1B[32m\u2713\x1B[0m",
    FAILED: "\x1B[31m\u2717\x1B[0m",
    ERROR: "\x1B[31m\u2717\x1B[0m",
    CHECKS_FAILED: "\x1B[31m\u2717\x1B[0m",
    CHECKS_RUNNING: "\x1B[33m\u27F3\x1B[0m",
    BUILDING: "\x1B[33m\u27F3\x1B[0m",
    PENDING: "\x1B[33m\u2026\x1B[0m",
    CANCELLED: "\x1B[90m\u2013\x1B[0m"
  };
  return `${map[status.toUpperCase()] ?? ""} ${status}`;
}
function deploymentLogLines(logs) {
  const chunks = typeof logs === "string" ? [logs] : Array.isArray(logs) ? logs.filter((line) => typeof line === "string") : [];
  return chunks.flatMap((chunk) => chunk.split(/\r?\n/));
}
async function cmdDeploymentsList(config, projectArg, flags) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const projectSlug = await resolveProject(config, projectArg);
  const limit = flags.limit ? String(flags.limit) : "10";
  const production = flags.production ? "&production=true" : "";
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deployments?limit=${encodeURIComponent(limit)}${production}`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  const deployments = data?.deployments ?? [];
  if (flags.json) {
    return printJson(
      deployments.map((d) => ({ ...d, buildLogs: void 0 }))
    );
  }
  if (!deployments.length) {
    info("No deployments found.");
    return;
  }
  console.log();
  for (const d of deployments) {
    const bt = d.buildTime ? `  ${(d.buildTime / 1e3).toFixed(1)}s` : "";
    const prod = d.isProduction ? "  [prod]" : "";
    const branch = d.branch ? `  ${sanitize(d.branch)}` : "";
    const url = sanitize(d.deployUrl ?? d.url ?? "");
    const sha = d.commitSha ? `  ${sanitize(d.commitSha).slice(0, 7)}` : "";
    const msg = d.commitMessage ? `  ${sanitize(d.commitMessage.split("\n")[0]).slice(0, 60)}` : "";
    console.log(`  ${statusIcon(d.status)}${prod}${branch}${sha}${bt}${msg}`);
    if (url) console.log(`    ${url}`);
    console.log(`    id: ${sanitize(d.id)}`);
    console.log();
  }
}
async function cmdDeploymentsInspect(config, deploymentId, projectArg) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  if (!deploymentId)
    fail("Usage: lpad deployments inspect <deploymentId> [projectSlug]");
  const projectSlug = await resolveProject(config, projectArg);
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deployments/${encodeURIComponent(deploymentId)}`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  if (!data) fail("Deployment not found.");
  console.log();
  console.log(`  id:          ${sanitize(data.id)}`);
  console.log(`  status:      ${statusIcon(data.status ?? "")}`);
  console.log(`  production:  ${data.isProduction ? "yes" : "no"}`);
  console.log(`  branch:      ${sanitize(data.branch ?? "")}`);
  if (data.environment)
    console.log(`  environment: ${sanitize(data.environment)}`);
  if (data.deployUrl ?? data.url)
    console.log(`  url:         ${sanitize(data.deployUrl ?? data.url ?? "")}`);
  if (data.buildTime)
    console.log(`  build time:  ${(data.buildTime / 1e3).toFixed(1)}s`);
  if (data.commitSha)
    console.log(
      `  commit:      ${sanitize(data.commitSha).slice(0, 7)}  ${sanitize((data.commitMessage ?? "").split("\n")[0])}`
    );
  if (data.commitAuthor)
    console.log(`  author:      ${sanitize(data.commitAuthor)}`);
  if (data.commitUrl) console.log(`  commit url:  ${sanitize(data.commitUrl)}`);
  if (data.createdAt)
    console.log(`  created:     ${new Date(data.createdAt).toLocaleString()}`);
  const errorLines = deploymentLogLines(data.errorLogs).slice(0, 20);
  if (errorLines.length > 0) {
    console.log();
    console.log("  error:");
    for (const line of errorLines) console.log(`    ${sanitize(line)}`);
  }
  console.log();
  ok(
    `Run \`lpad logs ${projectSlug} ${data.id}\` for build logs; add \`--runtime --service <name> --file error.log\` for process logs.`
  );
}
async function cmdDeploymentsCancel(config, deploymentId, projectArg) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  if (!deploymentId)
    fail("Usage: lpad deployments cancel <deploymentId> [projectSlug]");
  const projectSlug = await resolveProject(config, projectArg);
  const payload = await requestJson({
    method: "DELETE",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deployments/${encodeURIComponent(deploymentId)}`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  const status = data?.status ?? "CANCELLED";
  ok(
    `Deployment ${sanitize(data?.deploymentId ?? deploymentId)} cancelled (${status}).`
  );
  info("A build that had already started is not stopped and may still go live.");
}

// src/commands/logs.ts
function levelColor(level, msg) {
  if (!isColorEnabled(process.stdout.isTTY)) return msg;
  const codes = {
    error: "\x1B[31m",
    warn: "\x1B[33m",
    info: "\x1B[34m",
    debug: "\x1B[90m"
  };
  const reset = "\x1B[0m";
  return `${codes[level.toLowerCase()] ?? ""}${msg}${reset}`;
}
function printLog(log) {
  const ts = new Date(log.timestamp).toLocaleTimeString();
  const lvl = log.level.toUpperCase().padEnd(5);
  console.log(levelColor(log.level, `${ts}  ${lvl}  ${sanitize(log.message)}`));
}
async function resolveDeploymentId(projectSlug, deploymentArg, apiUrl, token) {
  if (deploymentArg) return deploymentArg;
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deployments?limit=1`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  const latest = (data?.deployments ?? [])[0];
  if (!latest?.id) {
    fail(`No deployments found for project "${projectSlug}".`);
  }
  return latest.id;
}
async function streamLogs(logsUrl, token) {
  assertSecureTransport(logsUrl, true);
  const STREAM_TIMEOUT_MS = 22 * 60 * 1e3;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(logsUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "text/event-stream",
        "User-Agent": `lpad-cli/${VERSION}`
      },
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Log stream timed out after 22 minutes.");
    }
    throw err;
  }
  if (!res.ok) {
    clearTimeout(timer);
    const text = await res.text();
    let msg;
    try {
      msg = JSON.parse(text).error ?? text;
    } catch {
      msg = text;
    }
    throw new Error(`Logs stream error: ${sanitize(msg)}`);
  }
  if (!res.body) {
    clearTimeout(timer);
    fail("No response body from logs stream.");
  }
  const reader = res.body.getReader();
  let lastStatus;
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        if (!block.trim()) continue;
        const lines = block.split("\n");
        let event = "message";
        let dataStr = "";
        for (const line of lines) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) dataStr = line.slice(5).trim();
        }
        if (event === "done") {
          return;
        }
        if (event === "log") {
          try {
            printLog(JSON.parse(dataStr));
          } catch {
          }
        }
        if (event === "status") {
          try {
            const s = JSON.parse(dataStr);
            if (s.status === lastStatus) continue;
            lastStatus = s.status;
            const bt = s.buildTime ? ` (${(s.buildTime / 1e3).toFixed(1)}s)` : "";
            info(`Status: ${sanitize(s.status ?? "unknown")}${bt}`);
          } catch {
          }
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
async function cmdLogs(config, args, flags) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const projectSlug = await resolveProject(config, args[0]);
  const deploymentArg = args[1];
  const deploymentId = await resolveDeploymentId(
    projectSlug,
    deploymentArg,
    apiUrl,
    token
  );
  if (flags.runtime) {
    if (flags.follow || flags.f) {
      fail("Runtime log snapshots cannot be combined with --follow.");
    }
    const service = typeof flags.service === "string" ? flags.service : void 0;
    const file = typeof flags.file === "string" ? flags.file : "combined.log";
    const lineCount = typeof flags.lines === "string" ? Number(flags.lines) : 200;
    if (!Number.isInteger(lineCount) || lineCount < 1 || lineCount > 1e3) {
      fail("--lines must be a whole number from 1 to 1000.");
    }
    const query = new URLSearchParams({
      file,
      lines: String(lineCount)
    });
    if (service) query.set("service", service);
    const runtimeLogs = await requestJson({
      method: "GET",
      pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deployments/${encodeURIComponent(deploymentId)}/runtime-logs?${query}`,
      apiUrl,
      token
    });
    if (!runtimeLogs.lines?.length) {
      info("The runtime log file is empty.");
      return;
    }
    console.log();
    console.log(
      `Runtime logs \u2014 ${sanitize(runtimeLogs.service ?? "default")} / ${sanitize(runtimeLogs.file)}`
    );
    for (const line of runtimeLogs.lines) console.log(sanitize(line));
    if (runtimeLogs.truncated) {
      info(
        "Output is truncated; increase --lines (maximum 1000) or inspect the host log."
      );
    }
    console.log();
    ok(
      `Read ${runtimeLogs.lines.length} lines from ${runtimeLogs.file} for deployment ${deploymentId}.`
    );
    return;
  }
  const logsBase = `/api/projects/${encodeURIComponent(projectSlug)}/deployments/${encodeURIComponent(deploymentId)}/logs`;
  const follow = flags.follow || flags.f;
  if (follow) {
    info(
      `Streaming logs for deployment ${deploymentId} \u2014 press Ctrl+C to stop`
    );
    console.log();
    await streamLogs(`${apiUrl}${logsBase}`, token);
    ok("Stream ended.");
  } else {
    const payload = await requestJson({
      method: "GET",
      pathName: `${logsBase}?format=json`,
      apiUrl,
      token
    });
    const { logs, deployment } = payload;
    if (!logs || logs.length === 0) {
      info("No logs available for this deployment.");
      return;
    }
    console.log();
    for (const log of logs) printLog(log);
    console.log();
    const bt = deployment.buildTime ? ` \u2014 ${(deployment.buildTime / 1e3).toFixed(1)}s` : "";
    ok(`Deployment ${deploymentId}  status: ${deployment.status}${bt}`);
  }
}

// src/commands/wait.ts
var FINAL = /* @__PURE__ */ new Set(["READY", "ERROR", "CHECKS_FAILED", "CANCELLED"]);
function waitTimeoutMs(flags) {
  const minutes = Number(flags.timeout ?? 45);
  if (!(minutes > 0)) fail("--timeout must be a number of minutes above 0.");
  return minutes * 6e4;
}
async function waitForDeployment({ apiUrl, token }, projectSlug, deploymentId, options) {
  const path9 = projectPath(
    projectSlug,
    `/deployments/${encodeURIComponent(deploymentId)}`
  );
  const deadline = Date.now() + options.timeoutMs;
  const interval = Number(process.env.LPAD_POLL_MS) || 3e3;
  if (options.follow) {
    try {
      await streamLogs(`${apiUrl}${path9}/logs`, token);
    } catch (error) {
      warn(`Log stream stopped (${error.message}). Checking status instead.`);
    }
  }
  let shown;
  let failures = 0;
  for (; ; ) {
    let state;
    try {
      state = extractData(
        await requestJson({ method: "GET", pathName: path9, apiUrl, token })
      );
      failures = 0;
    } catch (error) {
      const status2 = error instanceof ApiError ? error.status : 0;
      if (status2 >= 400 && status2 < 500 && status2 !== 429 || ++failures >= 10) {
        fail(
          `Lost track of deployment ${deploymentId}: ${error.message}`
        );
      }
    }
    const status = state?.status;
    if (state && status && FINAL.has(status)) {
      if (status === "READY") {
        ok(`Deployment ${deploymentId} is live${state.url ? `: ${sanitize(state.url)}` : ""}`);
        return;
      }
      for (const line of deploymentLogLines(state.errorLogs).slice(-20)) {
        process.stderr.write(`  ${sanitize(line)}
`);
      }
      fail(
        `Deployment ${deploymentId} ended as ${status}. See \`lpad logs ${projectSlug} ${deploymentId}\`.`
      );
    }
    if (status && status !== shown) {
      info(`Status: ${sanitize(status)}`);
      shown = status;
    }
    if (Date.now() >= deadline) {
      fail(
        `Gave up waiting; deployment ${deploymentId} is still ${shown ?? "unknown"}. It was not cancelled.`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

// src/commands/deploy.ts
var ACTIVE = /* @__PURE__ */ new Set(["PENDING", "CHECKS_RUNNING", "BUILDING"]);
async function runPredeployChecks(projectSlug, flags, apiUrl, token) {
  if (flags["no-checks"] || process.env.LPAD_NO_CHECKS) return;
  const manifest = readManifestFromCwd();
  const state = manifest?.project?.slug === projectSlug || projectSource() === "git" ? readGitState() : null;
  const problems = state ? predeployProblems(
    state,
    typeof flags.branch === "string" ? flags.branch : manifest?.deploy?.defaultBranch
  ) : [];
  try {
    const payload = await requestJson({
      method: "GET",
      pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deployments?limit=1`,
      apiUrl,
      token
    });
    const latest = extractData(payload)?.deployments?.[0];
    if (latest && ACTIVE.has(latest.status)) {
      info(
        `Deployment ${sanitize(latest.id)} is still ${latest.status}; this one will queue behind it.`
      );
    }
  } catch {
  }
  if (problems.length === 0) return;
  for (const problem of problems) warn(problem);
  if (flags.yes || !process.stdin.isTTY) return;
  if (!await confirm("Deploy anyway?")) {
    fail("Deployment cancelled. Use --yes to skip the question.");
  }
}
async function cmdDeploy(config, projectArg, flags, env = []) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const projectSlug = await resolveProject(config, projectArg);
  info(`Project: ${projectSlug} (${describeProjectSource()})`);
  if (projectSource() === "default" && !flags.yes) {
    const hint = `This folder is not linked. Name the project, run \`lpad link\`, or add --yes.`;
    if (!process.stdin.isTTY) fail(hint);
    if (!await confirm(`Deploy ${projectSlug} (your linked default)?`)) {
      fail(hint);
    }
  }
  const follow = Boolean(flags.follow || flags.f);
  const wait = follow || Boolean(flags.wait);
  const timeoutMs = waitTimeoutMs(flags);
  await runPredeployChecks(projectSlug, flags, apiUrl, token);
  if (!lpadDirExists()) {
    const bootstrapped = await scaffoldLpadDir({
      config,
      slug: projectSlug,
      apiUrl,
      token,
      fetchFromServer: true,
      updateConfig: true
    });
    if (bootstrapped.created) {
      info(`Created ${bootstrapped.manifestFile} (auto-bootstrap on deploy)`);
    } else if (bootstrapped.updated) {
      info(`Updated ${bootstrapped.manifestFile} (auto-bootstrap on deploy)`);
    }
  }
  const body = {
    ssl: !flags["no-ssl"],
    cdn: Boolean(flags.cdn),
    analytics: !flags["no-analytics"]
  };
  if (typeof flags.branch === "string") body.branch = flags.branch;
  if (typeof flags.region === "string") body.region = flags.region;
  if (flags.prod) body.isProduction = true;
  if (flags["custom-domain"])
    body.customDomain = String(flags["custom-domain"]);
  if (env.length > 0) {
    warn(
      "--env values (including secrets) are visible in shell history. Use `lpad env set` for persistent secrets instead."
    );
    const environmentVariables = {};
    for (const entry of env) {
      const eqIdx = entry.indexOf("=");
      if (eqIdx < 1) {
        fail("Invalid --env value. Expected KEY=VALUE.");
      }
      environmentVariables[entry.slice(0, eqIdx)] = entry.slice(eqIdx + 1);
    }
    body.environmentVariables = environmentVariables;
  }
  const payload = await requestJson({
    method: "POST",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deploy`,
    apiUrl,
    token,
    body
  });
  const data = extractData(payload);
  const deployment = data.deployment ?? data;
  ok(
    `Deployment started: ${deployment.deploymentId ?? deployment.id ?? "unknown"}`
  );
  if (deployment.url) info(`URL: ${deployment.url}`);
  if (!wait) return;
  const id = deployment.deploymentId ?? deployment.id;
  if (!id) fail("The server returned no deployment id, so it cannot be followed.");
  await waitForDeployment(
    { apiUrl: apiUrl.replace(/\/$/, ""), token },
    projectSlug,
    id,
    { follow, timeoutMs }
  );
}

// src/commands/env.ts
import fs5 from "node:fs";
import path5 from "node:path";

// src/secrets.ts
var SECRET_NAME = /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|_KEY$|DATABASE_URL|_DSN$/i;
function looksSecret(key, value = "") {
  if (/\/\/[^/@\s]+:[^/@\s]+@/.test(value)) return true;
  return !key.startsWith("NEXT_PUBLIC_") && SECRET_NAME.test(key);
}

// src/dotenv.ts
function formatEnvValue(value) {
  if (/^[A-Za-z0-9_\-./:@,+=]*$/.test(value)) return value;
  const multiline = /[\r\n]/.test(value);
  if (!multiline && !value.includes("'")) return `'${value}'`;
  if (!value.includes('"') && !value.includes("\\")) {
    return `"${value.replace(/\r/g, "\\r").replace(/\n/g, "\\n")}"`;
  }
  if (!value.includes("'")) return `'${value}'`;
  return `\`${value}\``;
}

// src/commands/env.ts
async function cmdEnvPull(config, projectArg, flags) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const projectSlug = await resolveProject(config, projectArg);
  const envName = String(flags.environment ?? "production").toLowerCase();
  const output = String(flags.output ?? `.env.${envName}`);
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/environment`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  const vars = Array.isArray(data.variables) ? data.variables : [];
  const merged = /* @__PURE__ */ new Map();
  for (const scope of ["all", envName]) {
    for (const v of vars) {
      if (String(v.environment ?? "").toLowerCase() === scope) {
        merged.set(v.key, String(v.value));
      }
    }
  }
  const lines = [...merged].map(([k, v]) => `${k}=${formatEnvValue(v)}`);
  await writeSecretFile(
    output,
    lines.join("\n") + (lines.length ? "\n" : ""),
    Boolean(flags.force)
  );
  ok(`Wrote ${lines.length} variable(s) to ${output}`);
}
async function writeSecretFile(output, text, force) {
  const target = path5.resolve(output);
  if (fs5.existsSync(target)) {
    if (!force && fs5.readFileSync(target, "utf8") !== text) {
      if (!process.stdin.isTTY) {
        fail(`${output} exists and differs. Use --force to replace it.`);
      }
      if (!await confirm(`Replace ${output}?`)) fail("Nothing was written.");
    }
    fs5.chmodSync(target, 384);
  }
  fs5.writeFileSync(target, text, { encoding: "utf8", mode: 384 });
  fs5.chmodSync(target, 384);
  if (isTrackableByGit(target)) {
    warn(`${output} is not ignored by git. Add it to .gitignore before committing.`);
  }
}
async function cmdEnvExport(config, projectArg, flags) {
  const { apiUrl, token } = requireAuth(config);
  const projectSlug = await resolveProject(config, projectArg);
  const envName = String(flags.environment ?? "production").toLowerCase();
  const output = String(flags.output ?? `.env.${envName}`);
  let text;
  try {
    text = await requestText({
      method: "GET",
      pathName: projectPath(
        projectSlug,
        `/environment/export?environment=${encodeURIComponent(envName)}`
      ),
      apiUrl,
      token
    });
  } catch (error) {
    if (!isUnsupported(error)) throw error;
    fail("This Launchpad server cannot export yet. Use `lpad env pull` instead.");
  }
  if (output === "-") {
    process.stdout.write(text);
    return;
  }
  await writeSecretFile(output, text, Boolean(flags.force));
  ok(`Exported ${projectSlug} (${envName}) to ${output}`);
}
async function cmdEnvRemove(config, args, flags) {
  const { apiUrl, token } = requireAuth(config);
  const [projectArg, key] = args.length > 1 ? args : [void 0, args[0]];
  if (!key) {
    fail("Usage: lpad env remove [projectSlug] <KEY> [--environment production] [--yes]");
  }
  const projectSlug = await resolveProject(config, projectArg);
  const envName = String(flags.environment ?? "production").toLowerCase();
  const payload = await requestJson({
    method: "GET",
    pathName: projectPath(projectSlug, "/environment"),
    apiUrl,
    token
  });
  const matches = (extractData(payload)?.variables ?? []).filter((v) => v.key === key);
  const variable = matches.find(
    (v) => String(v.environment ?? "").toLowerCase() === envName
  );
  if (!variable) {
    const elsewhere = matches.map((v) => v.environment).join(", ");
    fail(
      `${key} is not set for ${envName} in ${projectSlug}.` + (elsewhere ? ` It is set for: ${elsewhere} (use --environment).` : "")
    );
  }
  const what = `${key} from ${projectSlug} (${envName})`;
  if (!flags.yes) {
    if (!process.stdin.isTTY) fail(`Add --yes to remove ${what} without a terminal.`);
    if (!await confirm(`Remove ${what}?`)) fail("Nothing was removed.");
  }
  await requestJson({
    method: "DELETE",
    pathName: projectPath(
      projectSlug,
      `/environment/${encodeURIComponent(variable.id)}`
    ),
    apiUrl,
    token
  });
  ok(`Removed ${what}. It takes effect on the next deploy.`);
}
async function cmdEnvSet(config, args, flags) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const [projectMaybe, keyMaybe, valueMaybe] = args;
  let projectSlug;
  let key = keyMaybe;
  let value = valueMaybe;
  if (args.length >= 3) {
    projectSlug = projectMaybe;
  } else if (args.length === 2) {
    key = projectMaybe;
    value = keyMaybe;
  }
  projectSlug = await resolveProject(config, projectSlug);
  if (!key || value === void 0) {
    fail(
      "Usage: lpad env set [projectSlug] <KEY> <VALUE|-> [--environment production] [--secret]"
    );
  }
  if (value === "-") value = await readSecretValue(`Value for ${key}: `);
  const environment = String(flags.environment ?? "production").toLowerCase();
  const pathName = `/api/projects/${encodeURIComponent(projectSlug)}/environment`;
  const current = extractData(
    await requestJson({ method: "GET", pathName, apiUrl, token })
  )?.variables?.find(
    (v) => v.key === key && String(v.environment ?? "").toLowerCase() === environment
  );
  const isSecret = flags["no-secret"] ? false : Boolean(flags.secret) || (current?.isSecret ?? looksSecret(String(key), String(value)));
  const body = {
    key: String(key),
    value: String(value),
    environment,
    isSecret,
    description: flags.description ? String(flags.description) : void 0
  };
  await requestJson({
    method: "POST",
    pathName,
    apiUrl,
    token,
    body
  });
  ok(
    `Saved ${key} for ${projectSlug} (${environment}${isSecret ? ", secret" : ""}). It takes effect on the next deploy.`
  );
  if (environment !== "production") {
    warn(`Deploys currently load only "production" variables, not "${environment}".`);
  }
}
async function cmdEnvList(config, projectArg, flags) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const projectSlug = await resolveProject(config, projectArg);
  const envFilter = flags.environment ? String(flags.environment).toLowerCase() : null;
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/environment`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  const vars = (data?.variables ?? []).filter((v) => {
    if (!envFilter) return true;
    const env = String(v.environment ?? "").toLowerCase();
    return env === envFilter || env === "all";
  });
  const hidden = (v) => !flags["show-secrets"] && Boolean(v.isSecret || looksSecret(v.key, String(v.value)));
  if (flags.json) {
    return printJson(
      vars.map((v) => ({ ...v, value: hidden(v) ? null : v.value }))
    );
  }
  if (!vars.length) {
    info("No environment variables found.");
    return;
  }
  const label = envFilter ? ` (${envFilter})` : "";
  console.log();
  console.log(`  Environment variables for ${projectSlug}${label}:`);
  console.log();
  for (const v of vars) {
    const secret = v.isSecret ? "  [secret]" : "";
    const env = v.environment ? `  (${v.environment})` : "";
    const displayValue = hidden(v) ? "\u25CF\u25CF\u25CF\u25CF\u25CF\u25CF\u25CF\u25CF" : String(v.value);
    console.log(`  ${v.key}=${sanitize(displayValue)}${secret}${env}`);
  }
  console.log();
}

// src/commands/status.ts
async function get(session, pathName) {
  return extractData(
    await requestJson({ method: "GET", pathName, ...session })
  );
}
async function recentDeployments(session, slug) {
  const data = await get(
    session,
    projectPath(slug, "/deployments?limit=20")
  );
  return data?.deployments ?? [];
}
async function siteUrl(session, slug, deployments) {
  const live = deployments.find((d) => d.status === "READY" && d.deployUrl);
  if (live?.deployUrl) return live.deployUrl;
  const data = await get(session, projectPath(slug, "/domains"));
  const domain = data?.domains?.find(
    (d) => d.isActive !== false && d.isVerified !== false
  );
  return domain ? `https://${domain.domain}` : null;
}
async function cmdOpen(config, args, flags) {
  const session = requireAuth(config);
  const dashboard = Boolean(flags.dashboard) || args[0] === "dashboard";
  const slug = await resolveProject(config, args[0] === "dashboard" ? args[1] : args[0]);
  const url = dashboard ? `${session.apiUrl}/dashboard/projects/${encodeURIComponent(slug)}` : await siteUrl(session, slug, await recentDeployments(session, slug));
  if (!url) {
    fail(`${slug} has no live site yet. Use \`lpad open --dashboard\`.`);
  }
  if (flags.print) {
    console.log(sanitize(url));
    return;
  }
  info(`Opening ${sanitize(url)}`);
  openBrowser(url);
}
async function cmdStatus(config, projectArg, flags) {
  const session = requireAuth(config);
  const slug = await resolveProject(config, projectArg);
  const { project } = await get(session, projectPath(slug, "/settings"));
  const deployments = await recentDeployments(session, slug);
  const latest = deployments[0] ?? null;
  const url = await siteUrl(session, slug, deployments);
  const paused = project.isActive === false;
  const missing = project.missingFields ?? [];
  if (flags.json) {
    return printJson({
      project: slug,
      name: project.name,
      paused,
      url,
      missingFields: missing,
      latestDeployment: latest && { ...latest, buildLogs: void 0 }
    });
  }
  console.log(`project:  ${slug}${project.name ? `  (${sanitize(project.name)})` : ""}`);
  console.log(`state:    ${paused ? "paused" : "active"}`);
  console.log(`url:      ${url ? sanitize(url) : "none yet"}`);
  if (missing.length) console.log(`missing:  ${sanitize(missing.join(", "))}`);
  if (!latest) {
    console.log("latest:   no deployments");
    return;
  }
  const details = [
    latest.branch,
    latest.commitSha?.slice(0, 7),
    latest.createdAt && new Date(latest.createdAt).toLocaleString()
  ].filter(Boolean).join("  ");
  console.log(`latest:   ${sanitize(latest.status)}  ${sanitize(details)}`);
  console.log(`          id: ${sanitize(latest.id)}`);
}

// src/commands/rollback.ts
async function releases(session, slug) {
  let payload;
  try {
    payload = await requestJson({
      method: "GET",
      pathName: projectPath(slug, "/rollback"),
      ...session
    });
  } catch (error) {
    if (!isUnsupported(error)) throw error;
    fail("This Launchpad server does not support rollback yet.");
  }
  return extractData(payload)?.releases ?? [];
}
function print(list) {
  for (const r of list) {
    const when = r.createdAt ? new Date(r.createdAt).toLocaleString() : "";
    console.log(
      sanitize(`${r.deploymentId}  ${r.commitSha?.slice(0, 7) ?? "-------"}  ${when}`)
    );
  }
}
async function cmdRollbacksList(config, projectArg, flags) {
  const session = requireAuth(config);
  const list = await releases(session, await resolveProject(config, projectArg));
  if (flags.json) return printJson(list);
  if (!list.length) return info("No earlier releases are kept for this project.");
  print(list);
}
async function cmdRollback(config, deploymentId, projectArg, flags = {}) {
  const session = requireAuth(config);
  const slug = await resolveProject(config, projectArg);
  if (!deploymentId) {
    const list = await releases(session, slug);
    if (!list.length) fail(`No releases to roll back to for ${slug}.`);
    print(list);
    fail("Choose a release: lpad rollback <deploymentId> [projectSlug]");
  }
  await releases(session, slug);
  if (!flags.yes) {
    if (!process.stdin.isTTY) fail(`Add --yes to roll back ${slug} without a terminal.`);
    if (!await confirm(`Switch live site ${slug} to ${deploymentId}?`)) {
      fail("Nothing was changed.");
    }
  }
  info(`Rolling ${slug} back to ${deploymentId}...`);
  await requestJson({
    method: "POST",
    pathName: projectPath(slug, "/rollback"),
    body: { deploymentId },
    // The server starts the old release and health-checks it before answering.
    timeoutMs: 3e5,
    ...session
  });
  ok(`${slug} is now serving ${deploymentId}.`);
}

// src/commands/pause.ts
async function setPaused(config, projectArg, enabled, flags) {
  const session = requireAuth(config);
  const slug = await resolveProject(config, projectArg);
  if (enabled && !flags.yes) {
    if (!process.stdin.isTTY) fail(`Add --yes to pause ${slug} without a terminal.`);
    if (!await confirm(`Take ${slug} offline?`)) fail("Nothing was changed.");
  }
  try {
    await requestJson({
      method: "POST",
      pathName: projectPath(slug, "/control-plane"),
      body: {
        action: "set-project-safe-mode",
        enabled,
        message: typeof flags.message === "string" ? flags.message : void 0
      },
      timeoutMs: 12e4,
      ...session
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 403) throw error;
    fail(
      `${error.message} Older Launchpad servers let only a super admin ${enabled ? "pause" : "resume"}.`
    );
  }
  ok(enabled ? `Paused ${slug}. \`lpad resume ${slug}\` brings it back.` : `Resumed ${slug}.`);
}
function cmdPause(config, projectArg, flags) {
  return setPaused(config, projectArg, true, flags);
}
function cmdResume(config, projectArg) {
  return setPaused(config, projectArg, false, {});
}

// src/commands/completion.ts
var COMMAND_TREE = {
  completion: ["zsh", "bash"],
  config: ["get", "set"],
  deploy: [],
  deployments: ["list", "inspect", "cancel"],
  detect: [],
  doctor: [],
  domains: [],
  env: ["list", "pull", "export", "set", "remove"],
  help: [],
  init: [],
  issues: ["list", "sync"],
  link: [],
  login: [],
  logout: [],
  logs: [],
  migrate: [],
  open: ["dashboard"],
  org: ["list", "create", "show", "members"],
  pause: [],
  pr: ["list", "sync"],
  projects: ["list"],
  pull: [],
  push: [],
  repo: ["list", "create", "clone"],
  resume: [],
  rollback: [],
  rollbacks: ["list"],
  status: [],
  team: ["list", "create", "delete", "members"],
  unlink: [],
  update: [],
  version: [],
  whoami: [],
  workflow: ["list", "create", "dispatch", "runs"]
};
var FLAGS = [
  "--branch",
  "--dashboard",
  "--environment",
  "--follow",
  "--json",
  "--limit",
  "--message",
  "--force",
  "--no-checks",
  "--no-detect",
  "--no-secret",
  "--show-secrets",
  "--output",
  "--print",
  "--production",
  "--runtime",
  "--secret",
  "--service",
  "--state",
  "--timeout",
  "--wait",
  "--yes",
  "--help"
];
function completionScript(shell) {
  const commands = Object.keys(COMMAND_TREE).join(" ");
  const flags = FLAGS.join(" ");
  const cases = Object.entries(COMMAND_TREE).filter(([, subs]) => subs.length).map(([name, subs]) => `      ${name}) words_="${subs.join(" ")}" ;;`).join("\n");
  if (shell === "bash") {
    return `# bash completion for lpad
_lpad() {
  local cur="\${COMP_WORDS[COMP_CWORD]}" words_=""
  if [[ "$cur" == -* ]]; then
    words_="${flags}"
  elif [ "$COMP_CWORD" -eq 1 ]; then
    words_="${commands}"
  elif [ "$COMP_CWORD" -eq 2 ]; then
    case "\${COMP_WORDS[1]}" in
${cases}
    esac
  fi
  COMPREPLY=( $(compgen -W "$words_" -- "$cur") )
}
complete -o default -F _lpad lpad
`;
  }
  return `#compdef lpad
_lpad() {
  local words_=""
  if [[ "\${words[CURRENT]}" == -* ]]; then
    words_="${flags}"
  elif (( CURRENT == 2 )); then
    words_="${commands}"
  elif (( CURRENT == 3 )); then
    case "\${words[2]}" in
${cases}
    esac
  fi
  if [[ -n "$words_" ]]; then compadd -- \${=words_}; else _files; fi
}
if [[ "\${funcstack[1]}" == "_lpad" ]]; then _lpad "$@"; else compdef _lpad lpad; fi
`;
}
function cmdCompletion(shell) {
  if (shell !== "zsh" && shell !== "bash") {
    fail("Usage: lpad completion <zsh|bash>");
  }
  process.stdout.write(completionScript(shell));
}

// src/commands/config-cmd.ts
function validateApiUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail(`Invalid URL: "${raw}". Example: https://lpad.ekddigital.com`);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    fail(`URL must use http or https: "${raw}"`);
  }
  return parsed.href.replace(/\/$/, "");
}
function cmdConfig(config, args) {
  const [sub, key, value] = args;
  if (sub === "get") {
    if (key === "api") {
      console.log(getApiUrl(config));
      return;
    }
    fail("Usage: lpad config get api");
  }
  if (sub === "set") {
    if (key === "api" && value) {
      const cleanUrl = validateApiUrl(value);
      writeConfig({ ...config, apiUrl: cleanUrl });
      ok(`apiUrl set to ${cleanUrl}`);
      return;
    }
    fail("Usage: lpad config set api <url>");
  }
  fail("Usage: lpad config <get|set> api [value]");
}

// src/commands/update.ts
import fs6 from "node:fs";
import path6 from "node:path";
function updateInstructions(program) {
  if (program.includes(`${path6.sep}Cellar${path6.sep}`)) {
    return "brew update && brew upgrade lpad";
  }
  const root = path6.dirname(path6.dirname(program));
  if (fs6.existsSync(path6.join(root, ".git"))) {
    return `git -C "${root}" pull --ff-only`;
  }
  const repo = process.env.LPAD_CLI_REPO ?? "ekddigital/lpad-cli";
  const base = `https://raw.githubusercontent.com/${repo}/main`;
  return process.platform === "win32" ? `irm ${base}/install.ps1 | iex` : `curl -fsSL ${base}/install.sh | bash`;
}
function cmdUpdate() {
  const program = fs6.realpathSync(process.argv[1] ?? "lpad");
  info(`Installed at ${program}`);
  info(`To update, run: ${updateInstructions(program)}`);
}

// src/commands/domains.ts
async function cmdDomainsList(config, projectArg, flags = {}) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  const projectSlug = await resolveProject(config, projectArg);
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/domains`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  const domains = data?.domains ?? [];
  if (flags.json) return printJson(domains);
  if (!domains.length) {
    info("No domains configured for this project.");
    return;
  }
  console.log();
  console.log(`  Domains for ${projectSlug}:`);
  console.log();
  for (const d of domains) {
    const ssl = d.sslEnabled ? "  SSL \u2713" : "  SSL \u2717";
    const active = d.isActive === false ? "  [inactive]" : "";
    const unverified = d.isVerified === false ? "  [unverified]" : "";
    const expiry = d.sslExpiresAt ? `  (cert expires ${new Date(d.sslExpiresAt).toLocaleDateString()})` : "";
    console.log(`  ${sanitize(d.domain)}${active}${unverified}${ssl}${expiry}`);
  }
  console.log();
}

// src/commands/org.ts
function requireAuth2(config) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl, token };
}
async function resolveMemberId(apiUrl, token, slug, user) {
  if (!user.includes("@")) return user;
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/organizations/${encodeURIComponent(slug)}/members`,
    apiUrl,
    token
  });
  const member = (extractData(payload) ?? []).find(
    (m) => m.email.toLowerCase() === user.toLowerCase()
  );
  if (!member) fail(`${user} is not a member of ${slug}.`);
  return member.userId;
}
async function cmdOrgList(config, flags = {}) {
  const { apiUrl, token } = requireAuth2(config);
  const payload = await requestJson({
    method: "GET",
    pathName: "/api/organizations",
    apiUrl,
    token
  });
  const orgs = extractData(payload) ?? [];
  if (flags.json) return printJson(orgs);
  if (!orgs.length) {
    info("No organizations found.");
    return;
  }
  for (const org of orgs) {
    const role = org.role ? ` (${org.role})` : "";
    console.log(
      `${org.slug}  ${org.name}${role}  members=${org.stats.members} teams=${org.stats.teams} projects=${org.stats.projects}`
    );
  }
}
async function cmdOrgCreate(config, name, flags) {
  const { apiUrl, token } = requireAuth2(config);
  if (!name) fail("Usage: lpad org create <name> [--slug <slug>] [--description <text>]");
  const payload = await requestJson({
    method: "POST",
    pathName: "/api/organizations",
    apiUrl,
    token,
    body: {
      name,
      slug: flags.slug ? String(flags.slug) : void 0,
      description: flags.description ? String(flags.description) : void 0
    }
  });
  const org = extractData(payload);
  ok(`Created organization ${org.slug} (${org.name})`);
}
async function cmdOrgShow(config, slug) {
  const { apiUrl, token } = requireAuth2(config);
  if (!slug) fail("Usage: lpad org show <orgSlug>");
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/organizations/${encodeURIComponent(slug)}`,
    apiUrl,
    token
  });
  const org = extractData(payload);
  console.log(`${org.name}  (@${org.slug})`);
  if (org.description) console.log(org.description);
  console.log(
    `role=${org.role}  members=${org.stats.members}  teams=${org.stats.teams}  projects=${org.stats.projects}`
  );
}
async function cmdOrgMembersList(config, slug, flags = {}) {
  const { apiUrl, token } = requireAuth2(config);
  if (!slug) fail("Usage: lpad org members list <orgSlug>");
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/organizations/${encodeURIComponent(slug)}/members`,
    apiUrl,
    token
  });
  const members = extractData(payload) ?? [];
  if (flags.json) return printJson(members);
  if (!members.length) {
    info("No members found.");
    return;
  }
  for (const m of members) {
    console.log(`${m.email}  ${m.role}  id=${m.userId}  ${m.name ?? ""}`.trimEnd());
  }
}
async function cmdOrgMembersAdd(config, slug, email, flags) {
  const { apiUrl, token } = requireAuth2(config);
  if (!slug || !email)
    fail("Usage: lpad org members add <orgSlug> <email> [--role VIEWER]");
  const payload = await requestJson({
    method: "POST",
    pathName: `/api/organizations/${encodeURIComponent(slug)}/members`,
    apiUrl,
    token,
    body: { email, role: String(flags.role ?? "VIEWER").toUpperCase() }
  });
  const member = extractData(payload);
  ok(`Added ${member.email} as ${member.role} to ${slug}`);
}
async function cmdOrgMembersRole(config, slug, userId, role) {
  const { apiUrl, token } = requireAuth2(config);
  if (!slug || !userId || !role)
    fail("Usage: lpad org members role <orgSlug> <userId|email> <role>");
  const id = await resolveMemberId(apiUrl, token, slug, userId);
  await requestJson({
    method: "PATCH",
    pathName: `/api/organizations/${encodeURIComponent(slug)}/members/${encodeURIComponent(id)}`,
    apiUrl,
    token,
    body: { role: String(role).toUpperCase() }
  });
  ok(`Updated role for ${userId} to ${String(role).toUpperCase()}`);
}
async function cmdOrgMembersRemove(config, slug, userId) {
  const { apiUrl, token } = requireAuth2(config);
  if (!slug || !userId) fail("Usage: lpad org members remove <orgSlug> <userId|email>");
  const id = await resolveMemberId(apiUrl, token, slug, userId);
  await requestJson({
    method: "DELETE",
    pathName: `/api/organizations/${encodeURIComponent(slug)}/members/${encodeURIComponent(id)}`,
    apiUrl,
    token
  });
  ok(`Removed ${userId} from ${slug}`);
}

// src/commands/team.ts
function requireAuth3(config) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl, token };
}
async function cmdTeamList(config, orgSlug, flags = {}) {
  const { apiUrl, token } = requireAuth3(config);
  if (!orgSlug) fail("Usage: lpad team list <orgSlug>");
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/teams`,
    apiUrl,
    token
  });
  const teams = extractData(payload) ?? [];
  if (flags.json) return printJson(teams);
  if (!teams.length) {
    info("No teams found.");
    return;
  }
  for (const t of teams) {
    console.log(`${t.slug}  ${t.name}  members=${t.memberCount}`);
  }
}
async function cmdTeamCreate(config, orgSlug, name, flags) {
  const { apiUrl, token } = requireAuth3(config);
  if (!orgSlug || !name)
    fail("Usage: lpad team create <orgSlug> <name> [--slug <slug>] [--description <text>]");
  const payload = await requestJson({
    method: "POST",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/teams`,
    apiUrl,
    token,
    body: {
      name,
      slug: flags.slug ? String(flags.slug) : void 0,
      description: flags.description ? String(flags.description) : void 0
    }
  });
  const team = extractData(payload);
  ok(`Created team ${team.slug} (${team.name}) in ${orgSlug}`);
}
async function cmdTeamDelete(config, orgSlug, teamSlug) {
  const { apiUrl, token } = requireAuth3(config);
  if (!orgSlug || !teamSlug) fail("Usage: lpad team delete <orgSlug> <teamSlug>");
  await requestJson({
    method: "DELETE",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/teams/${encodeURIComponent(teamSlug)}`,
    apiUrl,
    token
  });
  ok(`Deleted team ${teamSlug} from ${orgSlug}`);
}
async function cmdTeamMembersAdd(config, orgSlug, teamSlug, userId, flags) {
  const { apiUrl, token } = requireAuth3(config);
  if (!orgSlug || !teamSlug || !userId)
    fail("Usage: lpad team members add <orgSlug> <teamSlug> <userId|email> [--role MEMBER]");
  const id = await resolveMemberId(apiUrl, token, orgSlug, userId);
  await requestJson({
    method: "POST",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/teams/${encodeURIComponent(teamSlug)}/members`,
    apiUrl,
    token,
    body: { userId: id, role: String(flags.role ?? "MEMBER").toUpperCase() }
  });
  ok(`Added ${userId} to team ${teamSlug}`);
}
async function cmdTeamMembersRemove(config, orgSlug, teamSlug, userId) {
  const { apiUrl, token } = requireAuth3(config);
  if (!orgSlug || !teamSlug || !userId)
    fail("Usage: lpad team members remove <orgSlug> <teamSlug> <userId|email>");
  const id = await resolveMemberId(apiUrl, token, orgSlug, userId);
  await requestJson({
    method: "DELETE",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/teams/${encodeURIComponent(teamSlug)}/members/${encodeURIComponent(id)}`,
    apiUrl,
    token
  });
  ok(`Removed ${userId} from team ${teamSlug}`);
}

// src/commands/collaboration.ts
function requireAuth4(config) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl, token };
}
async function cmdIssuesList(config, projectArg, flags) {
  const { apiUrl, token } = requireAuth4(config);
  const projectSlug = await resolveProject(config, projectArg);
  const state = flags.state ? `?state=${encodeURIComponent(String(flags.state))}` : "";
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/issues${state}`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  if (flags.json) return printJson(data.issues ?? []);
  if (data.synced === false) {
    info("Project has no linked GitHub repository.");
    return;
  }
  const issues = data.issues ?? [];
  if (!issues.length) {
    info("No issues found. Run `lpad issues sync` to pull from GitHub.");
    return;
  }
  for (const issue of issues) {
    console.log(`#${issue.number}  [${issue.state}]  ${sanitize(issue.title)}`);
  }
}
async function cmdIssuesSync(config, projectArg) {
  const { apiUrl, token } = requireAuth4(config);
  const projectSlug = await resolveProject(config, projectArg);
  const payload = await requestJson({
    method: "POST",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/collaboration-sync`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  info(`Synced ${data.issuesSynced} issues, ${data.pullRequestsSynced} pull requests.`);
}
async function cmdPullRequestsList(config, projectArg, flags) {
  const { apiUrl, token } = requireAuth4(config);
  const projectSlug = await resolveProject(config, projectArg);
  const state = flags.state ? `?state=${encodeURIComponent(String(flags.state))}` : "";
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/pull-requests${state}`,
    apiUrl,
    token
  });
  const data = extractData(payload);
  if (flags.json) return printJson(data.pullRequests ?? []);
  if (data.synced === false) {
    info("Project has no linked GitHub repository.");
    return;
  }
  const prs = data.pullRequests ?? [];
  if (!prs.length) {
    info("No pull requests found. Run `lpad pr sync` to pull from GitHub.");
    return;
  }
  for (const pr of prs) {
    const status = pr.isMerged ? "merged" : pr.state;
    console.log(
      sanitize(`#${pr.number}  [${status}]  ${pr.title}  (${pr.headBranch} -> ${pr.baseBranch})`)
    );
  }
}

// src/commands/repo.ts
import { spawn as spawn2 } from "node:child_process";
function requireAuth5(config) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl, token };
}
function splitOrgRepo(arg, usage) {
  if (!arg) fail(usage);
  const [org, repo] = arg.split("/");
  if (!org) fail(usage);
  return [org, repo];
}
async function cmdRepoList(config, orgSlug, flags = {}) {
  const { apiUrl, token } = requireAuth5(config);
  if (!orgSlug) fail("Usage: lpad repo list <orgSlug>");
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/repos`,
    apiUrl,
    token
  });
  const repos = extractData(payload) ?? [];
  if (flags.json) return printJson(repos);
  if (!repos.length) {
    info("No repositories found. Run `lpad repo create <orgSlug>/<name>`.");
    return;
  }
  for (const repo of repos) {
    console.log(`${repo.slug}  ${repo.isPrivate ? "private" : "public"}  ${repo.cloneUrl}`);
  }
}
async function cmdRepoCreate(config, arg, flags) {
  const { apiUrl, token } = requireAuth5(config);
  const [orgSlug, repoName] = splitOrgRepo(
    arg,
    "Usage: lpad repo create <orgSlug>/<name> [--description <text>] [--public] [--branch main]"
  );
  if (!repoName) fail("Usage: lpad repo create <orgSlug>/<name>");
  const payload = await requestJson({
    method: "POST",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/repos`,
    apiUrl,
    token,
    body: {
      name: repoName,
      description: flags.description ? String(flags.description) : void 0,
      isPrivate: !flags.public,
      defaultBranch: flags.branch ? String(flags.branch) : "main"
    }
  });
  const repo = extractData(payload);
  ok(`Created ${orgSlug}/${repo.slug}`);
  console.log(repo.cloneUrl);
}
function gitAuthEnv(cloneUrl, token) {
  const basic = Buffer.from(`lpad:${token}`).toString("base64");
  const index = Number(process.env.GIT_CONFIG_COUNT ?? 0);
  return {
    ...process.env,
    GIT_CONFIG_COUNT: String(index + 1),
    [`GIT_CONFIG_KEY_${index}`]: `http.${cloneUrl}.extraHeader`,
    [`GIT_CONFIG_VALUE_${index}`]: `Authorization: Basic ${basic}`
  };
}
async function cmdRepoClone(config, arg, dir) {
  const { apiUrl, token } = requireAuth5(config);
  const [orgSlug, repoSlug] = splitOrgRepo(arg, "Usage: lpad repo clone <orgSlug>/<repoSlug> [dir]");
  if (!repoSlug) fail("Usage: lpad repo clone <orgSlug>/<repoSlug> [dir]");
  const cloneUrl = `${apiUrl.replace(/\/$/, "")}/git/${orgSlug}/${repoSlug}.git`;
  const args = dir ? [cloneUrl, dir] : [cloneUrl];
  assertSecureTransport(cloneUrl, true);
  await new Promise((resolve, reject) => {
    const child = spawn2("git", ["clone", ...args], {
      stdio: "inherit",
      env: gitAuthEnv(cloneUrl, token)
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`git clone exited ${code}`)));
  });
}

// src/commands/workflow.ts
function requireAuth6(config) {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl, token };
}
async function cmdWorkflowList(config, projectArg, flags = {}) {
  const { apiUrl, token } = requireAuth6(config);
  const projectSlug = await resolveProject(config, projectArg);
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/workflows`,
    apiUrl,
    token
  });
  const workflows = extractData(payload) ?? [];
  if (flags.json) return printJson(workflows);
  if (!workflows.length) {
    info("No workflows found. Run `lpad workflow create <name>`.");
    return;
  }
  for (const w of workflows) {
    console.log(
      `${w.name}  ${w.triggerEvent}  branch=${w.branch ?? "default"}  runs=${w.runCount}${w.isActive ? "" : "  (disabled)"}`
    );
  }
}
async function cmdWorkflowCreate(config, name, projectArg, flags) {
  const { apiUrl, token } = requireAuth6(config);
  if (!name) fail("Usage: lpad workflow create <name> [projectSlug] [--branch main] [--on manual|push|pull_request]");
  const projectSlug = await resolveProject(config, projectArg);
  const payload = await requestJson({
    method: "POST",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/workflows`,
    apiUrl,
    token,
    body: {
      name,
      // Left out unless asked for, so the repository's default applies.
      branch: flags.branch ? String(flags.branch) : void 0,
      triggerEvent: flags.on ? String(flags.on).toUpperCase() : "MANUAL"
    }
  });
  const workflow = extractData(payload);
  ok(`Created workflow ${workflow.name} for ${projectSlug}`);
}
async function cmdWorkflowDispatch(config, name, projectArg) {
  const { apiUrl, token } = requireAuth6(config);
  if (!name) fail("Usage: lpad workflow dispatch <name> [projectSlug]");
  const projectSlug = await resolveProject(config, projectArg);
  const workflow = await findWorkflowByName(apiUrl, token, projectSlug, name);
  const payload = await requestJson({
    method: "POST",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/workflows/${workflow.id}/dispatch`,
    apiUrl,
    token
  });
  const result = extractData(payload);
  ok(`Dispatched ${name} \u2014 run ${result.runId} (${result.status})`);
  if (result.deploymentId) info(`Deployment: ${result.deploymentId}`);
}
async function cmdWorkflowRuns(config, name, projectArg, flags = {}) {
  const { apiUrl, token } = requireAuth6(config);
  if (!name) fail("Usage: lpad workflow runs <name> [projectSlug]");
  const projectSlug = await resolveProject(config, projectArg);
  const workflow = await findWorkflowByName(apiUrl, token, projectSlug, name);
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/workflows/${workflow.id}/runs`,
    apiUrl,
    token
  });
  const runs = extractData(payload) ?? [];
  if (flags.json) return printJson(runs);
  if (!runs.length) {
    info("No runs yet.");
    return;
  }
  for (const run of runs) {
    console.log(
      `${run.startedAt}  ${run.status}  ${run.deploymentId ? `deployment=${run.deploymentId}` : run.errorMessage || ""}`
    );
  }
}
async function findWorkflowByName(apiUrl, token, projectSlug, name) {
  const payload = await requestJson({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/workflows`,
    apiUrl,
    token
  });
  const workflows = extractData(payload) ?? [];
  const workflow = workflows.find((w) => w.name === name);
  if (!workflow) fail(`Workflow "${name}" not found in ${projectSlug}`);
  return workflow;
}

// src/commands/doctor.ts
import fs7 from "node:fs";
import path7 from "node:path";
function tokenExpiry(token) {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")
    );
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}
function findInstallations(pathValue = process.env.PATH ?? "") {
  const found = /* @__PURE__ */ new Set();
  const names = process.platform === "win32" ? ["lpad.cmd", "lpad.exe"] : ["lpad"];
  for (const dir of pathValue.split(path7.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      try {
        found.add(fs7.realpathSync(path7.join(dir, name)));
      } catch {
      }
    }
  }
  return [...found];
}
function checkLocal(config) {
  const checks = [];
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({
    name: "Node.js",
    status: major >= 20 ? "ok" : "fail",
    detail: major >= 20 ? process.versions.node : `${process.versions.node}; 20 or newer is required`
  });
  if (fs7.existsSync(CONFIG_PATH)) {
    try {
      JSON.parse(fs7.readFileSync(CONFIG_PATH, "utf8"));
      const open = process.platform !== "win32" && (fs7.statSync(CONFIG_PATH).mode & 63) !== 0;
      checks.push({
        name: "Config file",
        status: open ? "warn" : "ok",
        detail: open ? `others can read it: chmod 600 ${CONFIG_PATH}` : CONFIG_PATH
      });
    } catch {
      checks.push({
        name: "Config file",
        status: "fail",
        detail: `${CONFIG_PATH} is not valid JSON; delete it and run \`lpad login\``
      });
    }
  }
  const installations = findInstallations();
  if (installations.length > 1) {
    checks.push({
      name: "Installations",
      status: "warn",
      detail: `several lpad programs on PATH, the first one wins: ${installations.join(", ")}`
    });
  }
  const root = findProjectRoot();
  const manifest = root ? readManifest(root) : null;
  if (root && !manifest) {
    checks.push({
      name: "Project",
      status: "fail",
      detail: `${manifestPath(root)} is not valid JSON; run \`lpad migrate --force\``
    });
  } else if (manifest?.project?.slug) {
    checks.push({
      name: "Project",
      status: "ok",
      detail: `${manifest.project.slug} (from .lpad/manifest.json)`
    });
    const linkedUrl = manifest.lpad?.apiUrl?.replace(/\/$/, "");
    const usedUrl = getApiUrl(config).replace(/\/$/, "");
    if (linkedUrl && linkedUrl !== usedUrl) {
      checks.push({
        name: "API address",
        status: "warn",
        detail: `this project was linked to ${linkedUrl} but ${usedUrl} is in use`
      });
    }
    const state = readGitState();
    if (state) {
      const problems = predeployProblems(state, manifest.deploy?.defaultBranch);
      checks.push({
        name: "Git",
        status: problems.length ? "warn" : "ok",
        detail: problems.join(" ") || `clean and pushed (${state.branch ?? "detached"})`
      });
    }
  } else {
    checks.push({
      name: "Project",
      status: config.linkedProject ? "ok" : "warn",
      detail: config.linkedProject ? `${config.linkedProject} (your linked default; this directory is not linked)` : "none here: run `lpad link <slug>` or `lpad init`"
    });
  }
  const detected = detectProject(root ?? process.cwd());
  if (detected.type !== "unknown") {
    checks.push({
      name: "Detected",
      status: "ok",
      detail: `${detected.framework} (${detected.deployMode})`
    });
  }
  return checks;
}
async function supports(apiUrl, route) {
  try {
    await requestJson({
      method: "GET",
      pathName: `/api/projects/lpad-doctor${route}`,
      apiUrl,
      timeoutMs: 15e3
    });
    return true;
  } catch (error) {
    return !isUnsupported(error);
  }
}
async function checkRemote(config) {
  const checks = [];
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  try {
    await requestJson({ method: "GET", pathName: "/api/health", apiUrl, timeoutMs: 15e3 });
    checks.push({ name: "Launchpad", status: "ok", detail: `reachable at ${apiUrl}` });
  } catch (error) {
    checks.push({ name: "Launchpad", status: "fail", detail: error.message });
    return checks;
  }
  const missing = [];
  if (!await supports(apiUrl, "/rollback")) missing.push("rollback");
  if (!await supports(apiUrl, "/environment/export?environment=production")) {
    missing.push("env export (env pull works)");
  }
  checks.push({
    name: "Server features",
    status: missing.length ? "warn" : "ok",
    detail: missing.length ? `not on this server yet: ${missing.join(", ")}` : "rollback and env export available"
  });
  if (!token) {
    checks.push({ name: "Login", status: "fail", detail: "not logged in: run `lpad login`" });
    return checks;
  }
  try {
    const payload = await requestJson({ method: "GET", pathName: "/api/auth/me", apiUrl, token });
    const data = extractData(payload);
    const expiry = tokenExpiry(token);
    const days = expiry === null ? null : Math.floor((expiry * 1e3 - Date.now()) / 864e5);
    const soon = days !== null && days < 3;
    checks.push({
      name: "Login",
      status: soon ? "warn" : "ok",
      detail: `${sanitize(data.user?.email ?? data.email ?? "signed in")}${soon ? "; the session ends within 3 days" : ""}`
    });
  } catch (error) {
    checks.push({ name: "Login", status: "fail", detail: sanitize(error.message) });
    return checks;
  }
  const slug = readManifest(findProjectRoot() ?? process.cwd())?.project?.slug ?? config.linkedProject;
  if (slug) {
    try {
      await requestJson({
        method: "GET",
        pathName: `/api/projects/${encodeURIComponent(slug)}/deployments?limit=1`,
        apiUrl,
        token
      });
      checks.push({ name: "Project access", status: "ok", detail: slug });
    } catch (error) {
      checks.push({ name: "Project access", status: "fail", detail: `${slug}: ${sanitize(error.message)}` });
    }
  }
  return checks;
}
async function cmdDoctor(config) {
  const checks = [...checkLocal(config), ...await checkRemote(config)];
  const color2 = { ok: "32", warn: "33", fail: "31" };
  console.log(`lpad v${VERSION}`);
  for (const check of checks) {
    const label = check.status.toUpperCase().padEnd(4);
    const shown = isColorEnabled(process.stdout.isTTY) ? `\x1B[${color2[check.status]}m${label}\x1B[0m` : label;
    console.log(`${shown}  ${check.name}: ${check.detail}`);
  }
  if (checks.some((check) => check.status === "fail")) process.exitCode = 1;
}

// src/suggest.ts
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}
function suggestCommand(input, commands) {
  const [best] = commands.map((command) => ({ command, score: distance(input, command) })).sort((a, b) => a.score - b.score);
  return best && best.score <= 2 ? best.command : null;
}

// src/help.ts
function helpText() {
  return [
    `lpad v${VERSION} \u2014 EKD Digital Launchpad CLI`,
    "",
    "Usage:",
    "  lpad <command> [args] [flags]",
    "",
    "Auth:",
    "  lpad login --email <email>                  Asks for the password",
    "  lpad login --github",
    "  lpad login --token -          Paste a token (hidden) or pipe it in",
    "  lpad whoami",
    "  lpad logout",
    "",
    "Projects:",
    "  lpad init <projectSlug> [--force] [--no-assets]",
    "  lpad migrate [projectSlug] [--force] [--no-assets]  Existing projects",
    "  lpad projects list [--json]",
    "  lpad link <projectSlug>                       Also creates .lpad/",
    "  lpad unlink",
    "",
    "  .lpad/ is created automatically by init, link, migrate, and deploy.",
    "  No manual mkdir \u2014 commit manifest.json (no secrets).",
    "",
    "Deploy:",
    "  lpad deploy [projectSlug] [--prod] [--branch main] [--region us-east-1]",
    "  lpad deploy [projectSlug] [--env KEY=VAL ...]  Inline env overrides",
    "  lpad push  [projectSlug]                       Alias of deploy",
    "  --wait waits for the result, --follow also streams the build log;",
    "  both exit non-zero unless the deployment goes live (--timeout <minutes>).",
    "  Before deploying, lpad warns about work that is not on GitHub and asks.",
    "  --yes skips the question, --no-checks (or LPAD_NO_CHECKS=1) the checks.",
    "",
    "Deployments:",
    "  lpad deployments list    [projectSlug] [--limit 10] [--production]",
    "  lpad deployments inspect <deploymentId> [projectSlug]",
    "  lpad deployments cancel  <deploymentId> [projectSlug]",
    "",
    "  lpad rollbacks list [projectSlug]",
    "  lpad rollback <deploymentId> [projectSlug] [--yes]",
    "",
    "Site:",
    "  lpad status [projectSlug]",
    "  lpad open   [projectSlug] [--dashboard] [--print]",
    "  lpad pause  [projectSlug] [--message <text>] [--yes]   Takes the site offline",
    "  lpad resume [projectSlug]",
    "",
    "Logs:",
    "  lpad logs [projectSlug] [deploymentId] [--follow | -f]",
    "  lpad logs [projectSlug] [deploymentId] --runtime [--service api] [--file error.log] [--lines 200]",
    "",
    "Domains:",
    "  lpad domains [projectSlug]",
    "",
    "Organizations:",
    "  lpad org list",
    "  lpad org create <name> [--slug <slug>] [--description <text>]",
    "  lpad org show <orgSlug>",
    "  lpad org members list <orgSlug>",
    "  lpad org members add <orgSlug> <email> [--role VIEWER]",
    "  lpad org members role <orgSlug> <userId|email> <role>",
    "  lpad org members remove <orgSlug> <userId|email>",
    "",
    "Teams:",
    "  lpad team list <orgSlug>",
    "  lpad team create <orgSlug> <name> [--slug <slug>] [--description <text>]",
    "  lpad team delete <orgSlug> <teamSlug>",
    "  lpad team members add <orgSlug> <teamSlug> <userId|email> [--role MEMBER]",
    "  lpad team members remove <orgSlug> <teamSlug> <userId|email>",
    "",
    "Issues & Pull Requests (synced from GitHub):",
    "  lpad issues list [projectSlug] [--state open|closed|all]",
    "  lpad issues sync [projectSlug]",
    "  lpad pr list [projectSlug] [--state open|closed|all]",
    "  lpad pr sync [projectSlug]",
    "",
    "Self-hosted repos (new repos only \u2014 existing repos stay on GitHub):",
    "  lpad repo create <orgSlug>/<name> [--description <text>] [--public] [--branch main]",
    "  lpad repo list <orgSlug>",
    "  lpad repo clone <orgSlug>/<repoSlug> [dir]",
    "",
    "Workflows (thin wrapper around deploy):",
    "  lpad workflow list [projectSlug]",
    "  lpad workflow create <name> [projectSlug] [--branch main] [--on manual|push|pull_request]",
    "  lpad workflow dispatch <name> [projectSlug]",
    "  lpad workflow runs <name> [projectSlug]",
    "",
    "Environment:",
    "  lpad env list [projectSlug] [--environment production]",
    "  lpad env pull [projectSlug] [--environment production] [--output .env.production]",
    "  lpad env set  [projectSlug] <KEY> <VALUE> [--environment production] [--secret]",
    "  A value of - is typed hidden or piped in. --no-secret unflags a secret.",
    "  env list hides secrets (--show-secrets); env pull asks before replacing a file (--force).",
    "  lpad env export [projectSlug] [--environment production] [--output <file>|-]",
    "  lpad env remove [projectSlug] <KEY> [--environment production] [--yes]",
    "  lpad pull [projectSlug]          Alias of env pull",
    "  Put -- before a value that starts with a dash.",
    "",
    "Config:",
    "  lpad config get api",
    "  lpad config set api <url>",
    "",
    "Other:",
    "  lpad doctor                       Check setup, login and project",
    "  lpad detect [folder] [--json]     Show the detected project type",
    "  lpad completion <zsh|bash>",
    "  --json on list commands and status prints JSON.",
    "  lpad update",
    "  lpad version | -v | --version",
    "  lpad help [command]",
    "",
    "Project: the argument, else .lpad/manifest.json, else the project built from",
    "this git remote (--no-detect or LPAD_NO_DETECT=1 to skip), else the linked one.",
    ""
  ].join("\n");
}
function helpFor(command) {
  const full = helpText();
  if (!command) return full;
  const mentions = new RegExp(`lpad ${command.replace(/[^a-z]/g, "")}\\b`);
  const blocks = full.split("\n\n").filter((block) => mentions.test(block));
  return blocks.length ? `${blocks.join("\n\n").trimEnd()}
` : full;
}

// src/commands/detect.ts
import path8 from "node:path";
function cmdDetect(folder, flags) {
  const root = path8.resolve(folder ?? ".");
  const found = detectProject(root);
  if (flags.json) return printJson(found);
  console.log(`folder:    ${root}`);
  console.log(`type:      ${found.type} (${found.framework})`);
  console.log(`runs as:   ${found.deployMode}`);
  if (found.buildCommand) console.log(`build:     ${found.buildCommand}`);
  if (found.startCommand) console.log(`start:     ${found.startCommand}`);
  if (found.outputDirectory) console.log(`output:    ${found.outputDirectory}`);
}

// src/index.ts
var COMMANDS = Object.keys(COMMAND_TREE);
async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    fail(err.message);
  }
  const { positional, flags, env } = parsed;
  if (flags["no-detect"]) process.env.LPAD_NO_DETECT = "1";
  if (flags.version || positional[0] === "version") {
    console.log(`lpad v${VERSION}`);
    return;
  }
  if (flags.help || positional.length === 0 || positional[0] === "help") {
    const topic = positional[0] === "help" ? positional[1] : positional[0];
    process.stdout.write(helpFor(topic));
    return;
  }
  const [command, ...args] = positional;
  const config = readConfig();
  const missing = flagMissingValue(flags);
  if (missing) {
    fail(`--${missing} needs a value (use --${missing}=<value> if it starts with a dash).`);
  }
  try {
    switch (command) {
      case "login":
        return void await cmdLogin(config, flags);
      case "whoami":
        return void await cmdWhoami(config);
      case "logout":
        return void cmdLogout(config);
      case "projects":
        if (args[0] === "list") return void await cmdProjectsList(config, flags);
        break;
      case "init":
        return void await cmdInit(config, args[0], flags);
      case "migrate":
        return void await cmdMigrate(config, args[0], flags);
      case "link":
        return void await cmdLink(config, args[0]);
      case "unlink":
        return void cmdUnlink(config);
      case "deploy":
      case "push":
        return void await cmdDeploy(config, args[0], flags, env);
      case "env":
        if (args[0] === "pull")
          return void await cmdEnvPull(config, args[1], flags);
        if (args[0] === "set")
          return void await cmdEnvSet(config, args.slice(1), flags);
        if (args[0] === "list")
          return void await cmdEnvList(config, args[1], flags);
        if (args[0] === "export")
          return void await cmdEnvExport(config, args[1], flags);
        if (args[0] === "remove")
          return void await cmdEnvRemove(config, args.slice(1), flags);
        break;
      case "open":
        return void await cmdOpen(config, args, flags);
      case "status":
        return void await cmdStatus(config, args[0], flags);
      case "rollback":
        return void await cmdRollback(config, args[0], args[1], flags);
      case "rollbacks":
        return void await cmdRollbacksList(
          config,
          args[0] === "list" ? args[1] : args[0],
          flags
        );
      case "pause":
        return void await cmdPause(config, args[0], flags);
      case "resume":
        return void await cmdResume(config, args[0]);
      case "completion":
        return void cmdCompletion(args[0]);
      case "pull":
        return void await cmdEnvPull(config, args[0], flags);
      case "logs":
        return void await cmdLogs(config, args, flags);
      case "deployments":
        if (args[0] === "inspect")
          return void await cmdDeploymentsInspect(config, args[1], args[2]);
        if (args[0] === "cancel")
          return void await cmdDeploymentsCancel(config, args[1], args[2]);
        return void await cmdDeploymentsList(
          config,
          args[0] === "list" ? args[1] : args[0],
          flags
        );
      case "domains":
        return void await cmdDomainsList(config, args[0], flags);
      case "org":
        if (args[0] === "list") return void await cmdOrgList(config, flags);
        if (args[0] === "create")
          return void await cmdOrgCreate(config, args[1], flags);
        if (args[0] === "show") return void await cmdOrgShow(config, args[1]);
        if (args[0] === "members") {
          if (args[1] === "list")
            return void await cmdOrgMembersList(config, args[2], flags);
          if (args[1] === "add")
            return void await cmdOrgMembersAdd(
              config,
              args[2],
              args[3],
              flags
            );
          if (args[1] === "role")
            return void await cmdOrgMembersRole(
              config,
              args[2],
              args[3],
              args[4]
            );
          if (args[1] === "remove")
            return void await cmdOrgMembersRemove(config, args[2], args[3]);
        }
        break;
      case "team":
        if (args[0] === "list")
          return void await cmdTeamList(config, args[1], flags);
        if (args[0] === "create")
          return void await cmdTeamCreate(config, args[1], args[2], flags);
        if (args[0] === "delete")
          return void await cmdTeamDelete(config, args[1], args[2]);
        if (args[0] === "members") {
          if (args[1] === "add")
            return void await cmdTeamMembersAdd(
              config,
              args[2],
              args[3],
              args[4],
              flags
            );
          if (args[1] === "remove")
            return void await cmdTeamMembersRemove(
              config,
              args[2],
              args[3],
              args[4]
            );
        }
        break;
      case "issues":
        if (args[0] === "sync") return void await cmdIssuesSync(config, args[1]);
        return void await cmdIssuesList(config, args[0] === "list" ? args[1] : args[0], flags);
      case "pr":
        if (args[0] === "sync") return void await cmdIssuesSync(config, args[1]);
        return void await cmdPullRequestsList(
          config,
          args[0] === "list" ? args[1] : args[0],
          flags
        );
      case "repo":
        if (args[0] === "list") return void await cmdRepoList(config, args[1], flags);
        if (args[0] === "create")
          return void await cmdRepoCreate(config, args[1], flags);
        if (args[0] === "clone")
          return void await cmdRepoClone(config, args[1], args[2]);
        break;
      case "workflow":
        if (args[0] === "list") return void await cmdWorkflowList(config, args[1], flags);
        if (args[0] === "create")
          return void await cmdWorkflowCreate(config, args[1], args[2], flags);
        if (args[0] === "dispatch")
          return void await cmdWorkflowDispatch(config, args[1], args[2]);
        if (args[0] === "runs")
          return void await cmdWorkflowRuns(config, args[1], args[2], flags);
        break;
      case "config":
        return void cmdConfig(config, args);
      case "update":
        return void cmdUpdate();
      case "detect":
        return void cmdDetect(args[0], flags);
      case "doctor":
        return void await cmdDoctor(config);
    }
    const suggestion = COMMANDS.includes(command) ? null : suggestCommand(command, COMMANDS);
    fail(
      `Unknown command: ${positional.join(" ")}.${suggestion ? ` Did you mean \`lpad ${suggestion}\`?` : ""} Run \`lpad help\` for usage.`
    );
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}
main();
