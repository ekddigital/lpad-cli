import { spawn } from "node:child_process";
import { type Config, getApiUrl, getToken } from "../config";
import { requestJson, extractData, assertSecureTransport } from "../http";
import { ok, info, fail, printJson } from "../output";

interface HostedRepo {
  slug: string;
  name: string;
  isPrivate: boolean;
  defaultBranch: string;
  cloneUrl: string;
}

function requireAuth(config: Config): { apiUrl: string; token: string } {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl, token: token as string };
}

function splitOrgRepo(arg: string | undefined, usage: string): [string, string?] {
  if (!arg) fail(usage);
  const [org, repo] = (arg as string).split("/");
  if (!org) fail(usage);
  return [org, repo];
}

export async function cmdRepoList(
  config: Config,
  orgSlug: string | undefined,
  flags: Record<string, string | boolean> = {},
): Promise<void> {
  const { apiUrl, token } = requireAuth(config);
  if (!orgSlug) fail("Usage: lpad repo list <orgSlug>");

  const payload = await requestJson<unknown>({
    method: "GET",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/repos`,
    apiUrl,
    token,
  });
  const repos = extractData<HostedRepo[]>(payload) ?? [];

  if (flags.json) return printJson(repos);

  if (!repos.length) {
    info("No repositories found. Run `lpad repo create <orgSlug>/<name>`.");
    return;
  }
  for (const repo of repos) {
    console.log(`${repo.slug}  ${repo.isPrivate ? "private" : "public"}  ${repo.cloneUrl}`);
  }
}

export async function cmdRepoCreate(
  config: Config,
  arg: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const { apiUrl, token } = requireAuth(config);
  const [orgSlug, repoName] = splitOrgRepo(
    arg,
    "Usage: lpad repo create <orgSlug>/<name> [--description <text>] [--public] [--branch main]",
  );
  if (!repoName) fail("Usage: lpad repo create <orgSlug>/<name>");

  const payload = await requestJson<unknown>({
    method: "POST",
    pathName: `/api/organizations/${encodeURIComponent(orgSlug)}/repos`,
    apiUrl,
    token,
    body: {
      name: repoName,
      description: flags.description ? String(flags.description) : undefined,
      isPrivate: !flags.public,
      defaultBranch: flags.branch ? String(flags.branch) : "main",
    },
  });
  const repo = extractData<HostedRepo>(payload);
  ok(`Created ${orgSlug}/${repo.slug}`);
  console.log(repo.cloneUrl);
}

/**
 * Log git in for this one command (git 2.31+). Passed through the environment,
 * the token is not written to the clone and does not show in process lists.
 */
export function gitAuthEnv(cloneUrl: string, token: string): NodeJS.ProcessEnv {
  const basic = Buffer.from(`lpad:${token}`).toString("base64");
  const index = Number(process.env.GIT_CONFIG_COUNT ?? 0);
  return {
    ...process.env,
    GIT_CONFIG_COUNT: String(index + 1),
    [`GIT_CONFIG_KEY_${index}`]: `http.${cloneUrl}.extraHeader`,
    [`GIT_CONFIG_VALUE_${index}`]: `Authorization: Basic ${basic}`,
  };
}

export async function cmdRepoClone(
  config: Config,
  arg: string | undefined,
  dir: string | undefined,
): Promise<void> {
  const { apiUrl, token } = requireAuth(config);
  const [orgSlug, repoSlug] = splitOrgRepo(arg, "Usage: lpad repo clone <orgSlug>/<repoSlug> [dir]");
  if (!repoSlug) fail("Usage: lpad repo clone <orgSlug>/<repoSlug> [dir]");

  const cloneUrl = `${apiUrl.replace(/\/$/, "")}/git/${orgSlug}/${repoSlug}.git`;
  const args = dir ? [cloneUrl, dir] : [cloneUrl];

  assertSecureTransport(cloneUrl, true);
  await new Promise<void>((resolve, reject) => {
    const child = spawn("git", ["clone", ...args], {
      stdio: "inherit",
      env: gitAuthEnv(cloneUrl, token),
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`git clone exited ${code}`))));
  });
}
