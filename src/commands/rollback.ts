import { type Config } from "../config";
import { extractData, isUnsupported, requestJson, sanitize } from "../http";
import { fail, info, ok, printJson } from "../output";
import { confirm } from "../predeploy";
import { resolveProject } from "../project";
import { projectPath, requireAuth, type Session } from "../session";

interface Release {
  deploymentId: string;
  createdAt?: string;
  commitSha?: string | null;
}

async function releases(session: Session, slug: string): Promise<Release[]> {
  let payload: unknown;
  try {
    payload = await requestJson({
      method: "GET",
      pathName: projectPath(slug, "/rollback"),
      ...session,
    });
  } catch (error) {
    if (!isUnsupported(error)) throw error;
    fail("This Launchpad server does not support rollback yet.");
  }
  return extractData<{ releases?: Release[] }>(payload)?.releases ?? [];
}

function print(list: Release[]): void {
  for (const r of list) {
    const when = r.createdAt ? new Date(r.createdAt).toLocaleString() : "";
    console.log(
      sanitize(`${r.deploymentId}  ${r.commitSha?.slice(0, 7) ?? "-------"}  ${when}`),
    );
  }
}

export async function cmdRollbacksList(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const session = requireAuth(config);
  const list = await releases(session, await resolveProject(config, projectArg));
  if (flags.json) return printJson(list);
  if (!list.length) return info("No earlier releases are kept for this project.");
  print(list);
}

export async function cmdRollback(
  config: Config,
  deploymentId: string | undefined,
  projectArg: string | undefined,
  flags: Record<string, string | boolean> = {},
): Promise<void> {
  const session = requireAuth(config);
  const slug = await resolveProject(config, projectArg);

  if (!deploymentId) {
    const list = await releases(session, slug);
    if (!list.length) fail(`No releases to roll back to for ${slug}.`);
    print(list);
    fail("Choose a release: lpad rollback <deploymentId> [projectSlug]");
  }

  await releases(session, slug); // says clearly when the server is too old
  if (!flags.yes) {
    if (!process.stdin.isTTY) fail(`Add --yes to roll back ${slug} without a terminal.`);
    if (!(await confirm(`Switch live site ${slug} to ${deploymentId}?`))) {
      fail("Nothing was changed.");
    }
  }
  info(`Rolling ${slug} back to ${deploymentId}...`);
  await requestJson({
    method: "POST",
    pathName: projectPath(slug, "/rollback"),
    body: { deploymentId },
    // The server starts the old release and health-checks it before answering.
    timeoutMs: 300_000,
    ...session,
  });
  ok(`${slug} is now serving ${deploymentId}.`);
}
