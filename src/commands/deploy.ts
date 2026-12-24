import { type Config, getApiUrl, getToken } from "../config";
import { requestJson, extractData, sanitize } from "../http";
import { ok, info, warn, fail } from "../output";
import {
  resolveProject,
  describeProjectSource,
  projectSource,
} from "../project";
import { readManifestFromCwd } from "../lpad-dir";
import { readGitState } from "../git";
import { confirm, predeployProblems } from "../predeploy";
import { lpadDirExists, scaffoldLpadDir } from "../scaffold";
import { waitForDeployment, waitTimeoutMs } from "./wait";

interface DeploymentResponse {
  deployment?: { deploymentId?: string; id?: string; url?: string };
  deploymentId?: string;
  id?: string;
  url?: string;
}

const ACTIVE = new Set(["PENDING", "CHECKS_RUNNING", "BUILDING"]);

/** Warn about work that would be left behind; ask before going on. */
async function runPredeployChecks(
  projectSlug: string,
  flags: Record<string, string | boolean>,
  apiUrl: string,
  token: string,
): Promise<void> {
  if (flags["no-checks"] || process.env.LPAD_NO_CHECKS) return;

  // Git state only says something about the project linked to this directory.
  const manifest = readManifestFromCwd();
  const state =
    manifest?.project?.slug === projectSlug || projectSource() === "git"
      ? readGitState()
      : null;
  const problems = state
    ? predeployProblems(
        state,
        typeof flags.branch === "string"
          ? flags.branch
          : manifest?.deploy?.defaultBranch,
      )
    : [];

  try {
    const payload = await requestJson<unknown>({
      method: "GET",
      pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deployments?limit=1`,
      apiUrl,
      token,
    });
    const latest = extractData<{
      deployments?: Array<{ id: string; status: string }>;
    }>(payload)?.deployments?.[0];
    if (latest && ACTIVE.has(latest.status)) {
      info(
        `Deployment ${sanitize(latest.id)} is still ${latest.status}; this one will queue behind it.`,
      );
    }
  } catch {
    // Informational only; the deploy request reports real API problems.
  }

  if (problems.length === 0) return;
  for (const problem of problems) warn(problem);

  if (flags.yes || !process.stdin.isTTY) return;
  if (!(await confirm("Deploy anyway?"))) {
    fail("Deployment cancelled. Use --yes to skip the question.");
  }
}

export async function cmdDeploy(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean>,
  env: string[] = [],
): Promise<void> {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");

  const projectSlug = await resolveProject(config, projectArg);
  info(`Project: ${projectSlug} (${describeProjectSource()})`);
  // The linked default may belong to a completely different folder.
  if (projectSource() === "default" && !flags.yes) {
    const hint = `This folder is not linked. Name the project, run \`lpad link\`, or add --yes.`;
    if (!process.stdin.isTTY) fail(hint);
    if (!(await confirm(`Deploy ${projectSlug} (your linked default)?`))) {
      fail(hint);
    }
  }
  const follow = Boolean(flags.follow || flags.f);
  const wait = follow || Boolean(flags.wait);
  const timeoutMs = waitTimeoutMs(flags); // reject a bad value before deploying
  await runPredeployChecks(projectSlug, flags, apiUrl, token);

  if (!lpadDirExists()) {
    const bootstrapped = await scaffoldLpadDir({
      config,
      slug: projectSlug,
      apiUrl,
      token,
      fetchFromServer: true,
      updateConfig: true,
    });
    if (bootstrapped.created) {
      info(`Created ${bootstrapped.manifestFile} (auto-bootstrap on deploy)`);
    } else if (bootstrapped.updated) {
      info(`Updated ${bootstrapped.manifestFile} (auto-bootstrap on deploy)`);
    }
  }

  const body: Record<string, unknown> = {
    ssl: !flags["no-ssl"],
    cdn: Boolean(flags.cdn),
    analytics: !flags["no-analytics"],
  };

  // Left out unless asked for, so the project's configured values apply.
  if (typeof flags.branch === "string") body.branch = flags.branch;
  if (typeof flags.region === "string") body.region = flags.region;
  if (flags.prod) body.isProduction = true;
  if (flags["custom-domain"])
    body.customDomain = String(flags["custom-domain"]);

  // --env KEY=VALUE (multiple allowed — args parser stores as string or string[])
  if (env.length > 0) {
    warn(
      "--env values (including secrets) are visible in shell history. " +
        "Use `lpad env set` for persistent secrets instead.",
    );
    const environmentVariables: Record<string, string> = {};
    for (const entry of env) {
      const eqIdx = entry.indexOf("=");
      if (eqIdx < 1) {
        // Never echo the entry: it may be a bare secret.
        fail("Invalid --env value. Expected KEY=VALUE.");
      }
      environmentVariables[entry.slice(0, eqIdx)] = entry.slice(eqIdx + 1);
    }
    body.environmentVariables = environmentVariables;
  }

  const payload = await requestJson<DeploymentResponse>({
    method: "POST",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/deploy`,
    apiUrl,
    token,
    body,
  });

  const data = extractData<DeploymentResponse>(payload);
  const deployment = data.deployment ?? data;

  ok(
    `Deployment started: ${deployment.deploymentId ?? deployment.id ?? "unknown"}`,
  );
  if (deployment.url) info(`URL: ${deployment.url}`);

  if (!wait) return;
  const id = deployment.deploymentId ?? deployment.id;
  if (!id) fail("The server returned no deployment id, so it cannot be followed.");
  await waitForDeployment(
    { apiUrl: apiUrl.replace(/\/$/, ""), token },
    projectSlug,
    id,
    { follow, timeoutMs },
  );
}
