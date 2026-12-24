import { type Config, getApiUrl, getToken } from "./config";
import { git, repoFromRemote } from "./git";
import { extractData, requestJson, sanitize } from "./http";
import { readManifestFromCwd } from "./lpad-dir";
import { fail, info } from "./output";

export type ProjectSource = "arg" | "manifest" | "git" | "default";

let source: ProjectSource = "arg";

/** How the last `resolveProject` call found its project. */
export function projectSource(): ProjectSource {
  return source;
}

export function describeProjectSource(): string {
  return {
    arg: "from the command line",
    manifest: "from .lpad/manifest.json",
    git: "matched to this folder's git remote",
    default: "your linked default",
  }[source];
}

interface ListedProject {
  slug: string;
  repository?: { url?: string } | null;
}

/** Projects whose repository is this folder's `origin`. Opt out: --no-detect. */
async function projectsForRemote(config: Config): Promise<string[]> {
  const token = getToken(config);
  if (!token || process.env.LPAD_NO_DETECT) return [];
  const remote = git(process.cwd(), ["remote", "get-url", "origin"]);
  const repo = remote ? repoFromRemote(remote) : null;
  if (!repo) return [];

  const found: string[] = [];
  try {
    for (let page = 1, pages = 1; page <= pages && page <= 20; page++) {
      const data = extractData<{
        projects?: ListedProject[];
        pagination?: { totalPages?: number };
      }>(
        await requestJson({
          method: "GET",
          pathName: `/api/projects?page=${page}&limit=100`,
          apiUrl: getApiUrl(config),
          token,
          timeoutMs: 10_000,
        }),
      );
      pages = data?.pagination?.totalPages ?? 1;
      for (const project of data?.projects ?? []) {
        const url = project.repository?.url;
        if (url && repoFromRemote(url) === repo) found.push(project.slug);
      }
    }
  } catch {
    return []; // Detection is a convenience; the command reports real problems.
  }
  return found;
}

/**
 * Work out which project is meant: the argument, then `.lpad/manifest.json`,
 * then the project built from this git repository, then the linked default.
 */
export async function resolveProject(
  config: Config,
  arg: string | undefined,
): Promise<string> {
  source = "arg";
  if (arg) return arg;

  const manifest = readManifestFromCwd();
  if (manifest?.project?.slug) {
    source = "manifest";
    return manifest.project.slug;
  }

  const matches = await projectsForRemote(config);
  const linked = config.linkedProject;
  if (matches.length === 1 || (linked && matches.includes(linked))) {
    source = "git";
    const slug = matches.length === 1 ? matches[0] : (linked as string);
    info(`Project ${sanitize(slug)} (${describeProjectSource()})`);
    return slug;
  }
  if (matches.length > 1) {
    fail(
      `Several projects use this repository: ${sanitize(matches.join(", "))}. Name one.`,
    );
  }

  source = "default";
  if (!linked) {
    fail(
      "No project specified. Run `lpad init`, `lpad link`, or `lpad migrate`, or pass the slug explicitly.",
    );
  }
  return linked;
}
