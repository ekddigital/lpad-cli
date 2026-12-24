import { openBrowser } from "../browser";
import { type Config } from "../config";
import { extractData, requestJson, sanitize } from "../http";
import { fail, info, printJson } from "../output";
import { resolveProject } from "../project";
import { projectPath, requireAuth, type Session } from "../session";

interface Deployment {
  id: string;
  status: string;
  branch?: string;
  commitSha?: string;
  createdAt?: string;
  deployUrl?: string | null;
}

async function get<T>(session: Session, pathName: string): Promise<T> {
  return extractData<T>(
    await requestJson({ method: "GET", pathName, ...session }),
  );
}

async function recentDeployments(
  session: Session,
  slug: string,
): Promise<Deployment[]> {
  const data = await get<{ deployments?: Deployment[] }>(
    session,
    projectPath(slug, "/deployments?limit=20"),
  );
  return data?.deployments ?? [];
}

/** The newest release that went live, else a verified domain. */
async function siteUrl(
  session: Session,
  slug: string,
  deployments: Deployment[],
): Promise<string | null> {
  const live = deployments.find((d) => d.status === "READY" && d.deployUrl);
  if (live?.deployUrl) return live.deployUrl;
  const data = await get<{
    domains?: Array<{ domain: string; isActive?: boolean; isVerified?: boolean }>;
  }>(session, projectPath(slug, "/domains"));
  const domain = data?.domains?.find(
    (d) => d.isActive !== false && d.isVerified !== false,
  );
  return domain ? `https://${domain.domain}` : null;
}

export async function cmdOpen(
  config: Config,
  args: string[],
  flags: Record<string, string | boolean>,
): Promise<void> {
  const session = requireAuth(config);
  const dashboard = Boolean(flags.dashboard) || args[0] === "dashboard";
  const slug = await resolveProject(config, args[0] === "dashboard" ? args[1] : args[0]);

  const url = dashboard
    ? `${session.apiUrl}/dashboard/projects/${encodeURIComponent(slug)}`
    : await siteUrl(session, slug, await recentDeployments(session, slug));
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

export async function cmdStatus(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const session = requireAuth(config);
  const slug = await resolveProject(config, projectArg);

  const { project } = await get<{
    project: {
      name?: string;
      isActive?: boolean;
      canDeploy?: boolean;
      missingFields?: string[];
    };
  }>(session, projectPath(slug, "/settings"));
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
      latestDeployment: latest && { ...latest, buildLogs: undefined },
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
    latest.createdAt && new Date(latest.createdAt).toLocaleString(),
  ]
    .filter(Boolean)
    .join("  ");
  console.log(`latest:   ${sanitize(latest.status)}  ${sanitize(details)}`);
  console.log(`          id: ${sanitize(latest.id)}`);
}
