import fs from "node:fs";
import path from "node:path";
import { type Config, getApiUrl, getToken } from "../config";
import { requestJson, requestText, extractData, sanitize } from "../http";
import { ok, info, warn, fail, printJson } from "../output";
import { confirm } from "../predeploy";
import { requireAuth, projectPath } from "../session";
import { formatEnvValue } from "../dotenv";
import { isTrackableByGit } from "../git";
import { resolveProject } from "../project";

interface EnvVar {
  key: string;
  value: string;
  environment?: string;
}

export async function cmdEnvPull(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");

  const projectSlug = resolveProject(config, projectArg);
  const envName = String(flags.environment ?? "production").toLowerCase();
  const output = String(flags.output ?? `.env.${envName}`);

  const payload = await requestJson<{ variables?: EnvVar[] }>({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/environment`,
    apiUrl,
    token,
  });

  const data = extractData<{ variables?: EnvVar[] }>(payload);
  const vars: EnvVar[] = Array.isArray(data.variables) ? data.variables : [];

  // A variable set for this environment overrides the one shared by all.
  const merged = new Map<string, string>();
  for (const scope of ["all", envName]) {
    for (const v of vars) {
      if (String(v.environment ?? "").toLowerCase() === scope) {
        merged.set(v.key, String(v.value));
      }
    }
  }
  const lines = [...merged].map(([k, v]) => `${k}=${formatEnvValue(v)}`);

  writeSecretFile(output, lines.join("\n") + (lines.length ? "\n" : ""));
  ok(`Wrote ${lines.length} variable(s) to ${output}`);
}

/** Write a file holding secrets: readable by the owner only, even if it existed. */
function writeSecretFile(output: string, text: string): void {
  const target = path.resolve(output);
  if (fs.existsSync(target)) fs.chmodSync(target, 0o600);
  fs.writeFileSync(target, text, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(target, 0o600);
  if (isTrackableByGit(target)) {
    warn(`${output} is not ignored by git. Add it to .gitignore before committing.`);
  }
}

/** The server builds the .env file and records the download. */
export async function cmdEnvExport(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const { apiUrl, token } = requireAuth(config);
  const projectSlug = resolveProject(config, projectArg);
  const envName = String(flags.environment ?? "production").toLowerCase();
  const output = String(flags.output ?? `.env.${envName}`);

  const text = await requestText({
    method: "GET",
    pathName: projectPath(
      projectSlug,
      `/environment/export?environment=${encodeURIComponent(envName)}`,
    ),
    apiUrl,
    token,
  });

  if (output === "-") {
    process.stdout.write(text);
    return;
  }
  writeSecretFile(output, text);
  ok(`Exported ${projectSlug} (${envName}) to ${output}`);
}

export async function cmdEnvRemove(
  config: Config,
  args: string[],
  flags: Record<string, string | boolean>,
): Promise<void> {
  const { apiUrl, token } = requireAuth(config);
  const [projectArg, key] = args.length > 1 ? args : [undefined, args[0]];
  if (!key) {
    fail("Usage: lpad env remove [projectSlug] <KEY> [--environment production] [--yes]");
  }
  const projectSlug = resolveProject(config, projectArg);
  const envName = String(flags.environment ?? "production").toLowerCase();

  const payload = await requestJson<unknown>({
    method: "GET",
    pathName: projectPath(projectSlug, "/environment"),
    apiUrl,
    token,
  });
  const matches = (
    extractData<{ variables?: Array<EnvVar & { id: string }> }>(payload)
      ?.variables ?? []
  ).filter((v) => v.key === key);
  const variable = matches.find(
    (v) => String(v.environment ?? "").toLowerCase() === envName,
  );
  if (!variable) {
    const elsewhere = matches.map((v) => v.environment).join(", ");
    fail(
      `${key} is not set for ${envName} in ${projectSlug}.` +
        (elsewhere ? ` It is set for: ${elsewhere} (use --environment).` : ""),
    );
  }

  const what = `${key} from ${projectSlug} (${envName})`;
  if (!flags.yes) {
    if (!process.stdin.isTTY) fail(`Add --yes to remove ${what} without a terminal.`);
    if (!(await confirm(`Remove ${what}?`))) fail("Nothing was removed.");
  }

  await requestJson({
    method: "DELETE",
    pathName: projectPath(
      projectSlug,
      `/environment/${encodeURIComponent(variable.id)}`,
    ),
    apiUrl,
    token,
  });
  ok(`Removed ${what}. It takes effect on the next deploy.`);
}

export async function cmdEnvSet(
  config: Config,
  args: string[],
  flags: Record<string, string | boolean>,
): Promise<void> {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");

  const [projectMaybe, keyMaybe, valueMaybe] = args;
  let projectSlug: string | undefined;
  let key = keyMaybe;
  let value = valueMaybe;

  if (args.length >= 3) {
    projectSlug = projectMaybe;
  } else if (args.length === 2) {
    key = projectMaybe;
    value = keyMaybe;
  }

  projectSlug = resolveProject(config, projectSlug);

  if (!key || value === undefined) {
    fail(
      "Usage: lpad env set [projectSlug] <KEY> <VALUE> [--environment production] [--secret]",
    );
  }

  const body = {
    key: String(key),
    value: String(value),
    environment: String(flags.environment ?? "production").toLowerCase(),
    isSecret: Boolean(flags.secret),
    description: flags.description ? String(flags.description) : undefined,
  };

  await requestJson({
    method: "POST",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/environment`,
    apiUrl,
    token,
    body,
  });

  ok(`Saved ${key} for ${projectSlug} (${body.environment})`);
}

export async function cmdEnvList(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");

  const projectSlug = resolveProject(config, projectArg);
  const envFilter = flags.environment ? String(flags.environment).toLowerCase() : null;

  const payload = await requestJson<unknown>({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/environment`,
    apiUrl,
    token,
  });

  const data = extractData<{ variables?: Array<{
    id: string;
    key: string;
    value: string;
    environment?: string;
    isSecret?: boolean;
    description?: string;
  }> }>(payload);

  const vars = (data?.variables ?? []).filter((v) => {
    if (!envFilter) return true;
    const env = String(v.environment ?? "").toLowerCase();
    return env === envFilter || env === "all";
  });

  if (flags.json) {
    return printJson(
      vars.map((v) => ({ ...v, value: v.isSecret ? null : v.value })),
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
    const displayValue = v.isSecret ? "●●●●●●●●" : v.value;
    console.log(`  ${v.key}=${sanitize(displayValue)}${secret}${env}`);
  }
  console.log();
}
