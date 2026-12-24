import { type Config, writeConfig, getApiUrl } from "../config";
import { requestJson, extractData } from "../http";
import { ok, warn, fail } from "../output";
import { openBrowser } from "../browser";
import { readHiddenInput, readSecretValue } from "../input";

interface LoginResponse {
  token?: string;
  user?: { email?: string; name?: string; role?: string };
}

interface GitHubDeviceStartResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

interface GitHubDeviceCompleteResponse extends LoginResponse {
  status?: "pending" | "approved";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loginWithGitHub(config: Config, apiUrl: string): Promise<void> {
  const startPayload = await requestJson<GitHubDeviceStartResponse>({
    method: "POST",
    pathName: "/api/auth/github/device/start",
    apiUrl,
  });
  const start = extractData<GitHubDeviceStartResponse>(startPayload);

  ok("Starting GitHub device login...");
  process.stdout.write(
    `Open ${start.verificationUri} and enter code: ${start.userCode}\n`,
  );

  try {
    openBrowser(start.verificationUri);
  } catch {
    warn("Could not open browser automatically. Please open the URL manually.");
  }

  const pollIntervalMs = Math.max(3, start.interval) * 1000;
  const expiresAt = Date.now() + start.expiresIn * 1000;

  while (Date.now() < expiresAt) {
    const completePayload = await requestJson<GitHubDeviceCompleteResponse>({
      method: "POST",
      pathName: "/api/auth/github/device/complete",
      apiUrl,
      body: { deviceCode: start.deviceCode },
    });
    const complete = extractData<GitHubDeviceCompleteResponse>(completePayload);

    if (complete.status === "approved" && complete.token) {
      writeConfig({
        ...config,
        token: complete.token,
        apiUrl,
        user: complete.user ?? null,
      });
      ok(`Logged in${complete.user?.email ? ` as ${complete.user.email}` : ""}.`);
      return;
    }

    await sleep(pollIntervalMs);
  }

  fail("GitHub login timed out. Please run `lpad login --github` again.");
}

export async function cmdLogin(
  config: Config,
  flags: Record<string, string | boolean>,
): Promise<void> {
  const apiUrl = String(flags.api ?? getApiUrl(config));

  if (flags.token) {
    const token =
      flags.token === "-"
        ? (await readSecretValue("Token: ")).trim()
        : String(flags.token);
    if (!token) fail("No token given.");
    if (flags.token !== "-") {
      warn(
        "A token typed on the command line stays in your shell history. Next time use: lpad login --token -",
      );
    }
    writeConfig({ ...config, token, apiUrl });
    ok("Token saved.");
    return;
  }

  if (flags.github) {
    await loginWithGitHub(config, apiUrl);
    return;
  }

  if (!flags.email) fail("Use --email and --password, or --token.");

  if (flags.password) {
    warn(
      "--password is visible in shell history and process lists (ps aux). " +
        "Omit it to be prompted securely instead.",
    );
  }

  const password = flags.password
    ? String(flags.password)
    : await readHiddenInput("Password: ");

  if (!password) fail("Password is required.");

  const payload = await requestJson<LoginResponse>({
    method: "POST",
    pathName: "/api/auth/login",
    apiUrl,
    body: { email: String(flags.email), password },
  });

  const data = extractData<LoginResponse>(payload);
  const token = data?.token;
  if (!token) fail("Login succeeded but no token returned by API.");

  writeConfig({ ...config, token, apiUrl, user: data.user ?? null });
  ok(`Logged in${data?.user?.email ? ` as ${data.user.email}` : ""}.`);
}
