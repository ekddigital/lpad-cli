import { type Config } from "../config";
import { ApiError, requestJson } from "../http";
import { fail, ok } from "../output";
import { confirm } from "../predeploy";
import { resolveProject } from "../project";
import { projectPath, requireAuth } from "../session";

async function setPaused(
  config: Config,
  projectArg: string | undefined,
  enabled: boolean,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const session = requireAuth(config);
  const slug = await resolveProject(config, projectArg);

  // Pausing takes the site offline for visitors.
  if (enabled && !flags.yes) {
    if (!process.stdin.isTTY) fail(`Add --yes to pause ${slug} without a terminal.`);
    if (!(await confirm(`Take ${slug} offline?`))) fail("Nothing was changed.");
  }

  try {
    await requestJson({
      method: "POST",
      pathName: projectPath(slug, "/control-plane"),
      body: {
        action: "set-project-safe-mode",
        enabled,
        message: typeof flags.message === "string" ? flags.message : undefined,
      },
      timeoutMs: 120_000,
      ...session,
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 403) throw error;
    fail(
      `${error.message} Older Launchpad servers let only a super admin ${enabled ? "pause" : "resume"}.`,
    );
  }
  ok(enabled ? `Paused ${slug}. \`lpad resume ${slug}\` brings it back.` : `Resumed ${slug}.`);
}

export function cmdPause(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<void> {
  return setPaused(config, projectArg, true, flags);
}

export function cmdResume(
  config: Config,
  projectArg: string | undefined,
): Promise<void> {
  return setPaused(config, projectArg, false, {});
}
