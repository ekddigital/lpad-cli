import { type Config, getApiUrl, getToken } from "./config";
import { fail } from "./output";

export interface Session {
  apiUrl: string;
  token: string;
}

export function requireAuth(config: Config): Session {
  const token = getToken(config);
  if (!token) fail("Not logged in. Run `lpad login`.");
  return { apiUrl: getApiUrl(config).replace(/\/$/, ""), token };
}

export function projectPath(slug: string, rest = ""): string {
  return `/api/projects/${encodeURIComponent(slug)}${rest}`;
}
