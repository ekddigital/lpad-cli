import { type Config, getApiUrl, getToken } from "../config";
import { requestJson, extractData, sanitize } from "../http";
import { fail, info, printJson } from "../output";
import { resolveProject } from "../project";

interface Domain {
  id: string;
  domain: string;
  type?: string;
  isActive?: boolean;
  isVerified?: boolean;
  sslEnabled?: boolean;
  sslStatus?: string | null;
  sslExpiresAt?: string | null;
}

export async function cmdDomainsList(
  config: Config,
  projectArg: string | undefined,
  flags: Record<string, string | boolean> = {},
): Promise<void> {
  const apiUrl = getApiUrl(config);
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");

  const projectSlug = await resolveProject(config, projectArg);

  const payload = await requestJson<unknown>({
    method: "GET",
    pathName: `/api/projects/${encodeURIComponent(projectSlug)}/domains`,
    apiUrl,
    token,
  });

  const data = extractData<{ domains?: Domain[] }>(payload);
  const domains: Domain[] = data?.domains ?? [];

  if (flags.json) return printJson(domains);

  if (!domains.length) {
    info("No domains configured for this project.");
    return;
  }

  console.log();
  console.log(`  Domains for ${projectSlug}:`);
  console.log();
  for (const d of domains) {
    const ssl = d.sslEnabled ? "  SSL ✓" : "  SSL ✗";
    const active = d.isActive === false ? "  [inactive]" : "";
    const unverified = d.isVerified === false ? "  [unverified]" : "";
    const expiry = d.sslExpiresAt
      ? `  (cert expires ${new Date(d.sslExpiresAt).toLocaleDateString()})`
      : "";
    console.log(`  ${sanitize(d.domain)}${active}${unverified}${ssl}${expiry}`);
  }
  console.log();
}
