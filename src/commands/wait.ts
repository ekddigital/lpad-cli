import { ApiError, extractData, requestJson, sanitize } from "../http";
import { fail, info, ok, warn } from "../output";
import { projectPath, type Session } from "../session";
import { deploymentLogLines } from "./deployments";
import { streamLogs } from "./logs";

const FINAL = new Set(["READY", "ERROR", "CHECKS_FAILED", "CANCELLED"]);

interface DeploymentState {
  status?: string;
  url?: string;
  errorLogs?: string | string[];
}

export function waitTimeoutMs(flags: Record<string, string | boolean>): number {
  const minutes = Number(flags.timeout ?? 45);
  if (!(minutes > 0)) fail("--timeout must be a number of minutes above 0.");
  return minutes * 60_000;
}

/** Wait until the deployment finishes; exit non-zero unless it went live. */
export async function waitForDeployment(
  { apiUrl, token }: Session,
  projectSlug: string,
  deploymentId: string,
  options: { follow: boolean; timeoutMs: number },
): Promise<void> {
  const path = projectPath(
    projectSlug,
    `/deployments/${encodeURIComponent(deploymentId)}`,
  );
  const deadline = Date.now() + options.timeoutMs;
  const interval = Number(process.env.LPAD_POLL_MS) || 3000;

  if (options.follow) {
    try {
      await streamLogs(`${apiUrl}${path}/logs`, token);
    } catch (error) {
      warn(`Log stream stopped (${(error as Error).message}). Checking status instead.`);
    }
  }

  let shown: string | undefined;
  let failures = 0;
  for (;;) {
    let state: DeploymentState | undefined;
    try {
      state = extractData<DeploymentState>(
        await requestJson({ method: "GET", pathName: path, apiUrl, token }),
      );
      failures = 0;
    } catch (error) {
      // Ride out restarts and network blips, not a refused request.
      const status = error instanceof ApiError ? error.status : 0;
      if ((status >= 400 && status < 500 && status !== 429) || ++failures >= 10) {
        fail(
          `Lost track of deployment ${deploymentId}: ${(error as Error).message}`,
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
        process.stderr.write(`  ${sanitize(line)}\n`);
      }
      fail(
        `Deployment ${deploymentId} ended as ${status}. See \`lpad logs ${projectSlug} ${deploymentId}\`.`,
      );
    }
    if (status && status !== shown) {
      info(`Status: ${sanitize(status)}`);
      shown = status;
    }
    if (Date.now() >= deadline) {
      fail(
        `Gave up waiting; deployment ${deploymentId} is still ${shown ?? "unknown"}. It was not cancelled.`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
