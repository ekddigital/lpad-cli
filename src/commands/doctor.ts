import fs from "node:fs";
import path from "node:path";
import { type Config, getApiUrl, getToken } from "../config";
import { CONFIG_PATH, VERSION } from "../constants";
import { readGitState } from "../git";
import { requestJson, extractData, sanitize, isUnsupported } from "../http";
import { detectProject } from "../detect";
import { findProjectRoot, manifestPath, readManifest } from "../lpad-dir";
import { isColorEnabled } from "../output";
import { predeployProblems } from "../predeploy";

export interface Check {
  status: "ok" | "warn" | "fail";
  name: string;
  detail: string;
}

/** Seconds-since-epoch expiry of a JWT, without verifying it. */
export function tokenExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

/** Distinct `lpad` programs on PATH; more than one usually means a stale copy. */
export function findInstallations(pathValue = process.env.PATH ?? ""): string[] {
  const found = new Set<string>();
  const names = process.platform === "win32" ? ["lpad.cmd", "lpad.exe"] : ["lpad"];
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      try {
        found.add(fs.realpathSync(path.join(dir, name)));
      } catch {
        // Not in this directory.
      }
    }
  }
  return [...found];
}

function checkLocal(config: Config): Check[] {
  const checks: Check[] = [];
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({
    name: "Node.js",
    status: major >= 20 ? "ok" : "fail",
    detail: major >= 20 ? process.versions.node : `${process.versions.node}; 20 or newer is required`,
  });

  if (fs.existsSync(CONFIG_PATH)) {
    try {
      JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      const open = process.platform !== "win32" && (fs.statSync(CONFIG_PATH).mode & 0o077) !== 0;
      checks.push({
        name: "Config file",
        status: open ? "warn" : "ok",
        detail: open ? `others can read it: chmod 600 ${CONFIG_PATH}` : CONFIG_PATH,
      });
    } catch {
      checks.push({
        name: "Config file",
        status: "fail",
        detail: `${CONFIG_PATH} is not valid JSON; delete it and run \`lpad login\``,
      });
    }
  }

  const installations = findInstallations();
  if (installations.length > 1) {
    checks.push({
      name: "Installations",
      status: "warn",
      detail: `several lpad programs on PATH, the first one wins: ${installations.join(", ")}`,
    });
  }

  const root = findProjectRoot();
  const manifest = root ? readManifest(root) : null;
  if (root && !manifest) {
    checks.push({
      name: "Project",
      status: "fail",
      detail: `${manifestPath(root)} is not valid JSON; run \`lpad migrate --force\``,
    });
  } else if (manifest?.project?.slug) {
    checks.push({
      name: "Project",
      status: "ok",
      detail: `${manifest.project.slug} (from .lpad/manifest.json)`,
    });
    const linkedUrl = manifest.lpad?.apiUrl?.replace(/\/$/, "");
    const usedUrl = getApiUrl(config).replace(/\/$/, "");
    if (linkedUrl && linkedUrl !== usedUrl) {
      checks.push({
        name: "API address",
        status: "warn",
        detail: `this project was linked to ${linkedUrl} but ${usedUrl} is in use`,
      });
    }
    const state = readGitState();
    if (state) {
      const problems = predeployProblems(state, manifest.deploy?.defaultBranch);
      checks.push({
        name: "Git",
        status: problems.length ? "warn" : "ok",
        detail: problems.join(" ") || `clean and pushed (${state.branch ?? "detached"})`,
      });
    }
  } else {
    checks.push({
      name: "Project",
      status: config.linkedProject ? "ok" : "warn",
      detail: config.linkedProject
        ? `${config.linkedProject} (your linked default; this directory is not linked)`
        : "none here: run `lpad link <slug>` or `lpad init`",
    });
  }

  const detected = detectProject(root ?? process.cwd());
  if (detected.type !== "unknown") {
    checks.push({
      name: "Detected",
      status: "ok",
      detail: `${detected.framework} (${detected.deployMode})`,
    });
  }

  return checks;
}

/** Ask without a token: a new route answers 401, a missing one 404 or 405. */
async function supports(apiUrl: string, route: string): Promise<boolean> {
  try {
    await requestJson({
      method: "GET",
      pathName: `/api/projects/lpad-doctor${route}`,
      apiUrl,
      timeoutMs: 15_000,
    });
    return true;
  } catch (error) {
    return !isUnsupported(error);
  }
}

async function checkRemote(config: Config): Promise<Check[]> {
  const checks: Check[] = [];
  const apiUrl = getApiUrl(config);
  const token = getToken(config);

  try {
    await requestJson({ method: "GET", pathName: "/api/health", apiUrl, timeoutMs: 15_000 });
    checks.push({ name: "Launchpad", status: "ok", detail: `reachable at ${apiUrl}` });
  } catch (error) {
    checks.push({ name: "Launchpad", status: "fail", detail: (error as Error).message });
    return checks;
  }

  const missing: string[] = [];
  if (!(await supports(apiUrl, "/rollback"))) missing.push("rollback");
  if (!(await supports(apiUrl, "/environment/export?environment=production"))) {
    missing.push("env export (env pull works)");
  }
  checks.push({
    name: "Server features",
    status: missing.length ? "warn" : "ok",
    detail: missing.length
      ? `not on this server yet: ${missing.join(", ")}`
      : "rollback and env export available",
  });

  if (!token) {
    checks.push({ name: "Login", status: "fail", detail: "not logged in: run `lpad login`" });
    return checks;
  }

  try {
    const payload = await requestJson<unknown>({ method: "GET", pathName: "/api/auth/me", apiUrl, token });
    const data = extractData<{ user?: { email?: string }; email?: string }>(payload);
    const expiry = tokenExpiry(token);
    const days = expiry === null ? null : Math.floor((expiry * 1000 - Date.now()) / 86_400_000);
    const soon = days !== null && days < 3;
    checks.push({
      name: "Login",
      status: soon ? "warn" : "ok",
      detail: `${sanitize(data.user?.email ?? data.email ?? "signed in")}${soon ? "; the session ends within 3 days" : ""}`,
    });
  } catch (error) {
    checks.push({ name: "Login", status: "fail", detail: sanitize((error as Error).message) });
    return checks;
  }

  const slug = readManifest(findProjectRoot() ?? process.cwd())?.project?.slug ?? config.linkedProject;
  if (slug) {
    try {
      await requestJson({
        method: "GET",
        pathName: `/api/projects/${encodeURIComponent(slug)}/deployments?limit=1`,
        apiUrl,
        token,
      });
      checks.push({ name: "Project access", status: "ok", detail: slug });
    } catch (error) {
      checks.push({ name: "Project access", status: "fail", detail: `${slug}: ${sanitize((error as Error).message)}` });
    }
  }

  return checks;
}

export async function cmdDoctor(config: Config): Promise<void> {
  const checks = [...checkLocal(config), ...(await checkRemote(config))];
  const color = { ok: "32", warn: "33", fail: "31" } as const;
  console.log(`lpad v${VERSION}`);
  for (const check of checks) {
    const label = check.status.toUpperCase().padEnd(4);
    const shown = isColorEnabled(process.stdout.isTTY)
      ? `\x1b[${color[check.status]}m${label}\x1b[0m`
      : label;
    console.log(`${shown}  ${check.name}: ${check.detail}`);
  }
  if (checks.some((check) => check.status === "fail")) process.exitCode = 1;
}
