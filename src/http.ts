import { VERSION } from "./constants";

interface RequestOptions {
  method: string;
  pathName: string;
  apiUrl: string;
  token?: string;
  body?: unknown;
  /** Request timeout in ms. Defaults to 30 000. Pass 0 to disable. */
  timeoutMs?: number;
}

/**
 * Strip ANSI escape sequences and other non-printable control characters
 * from a string returned by the API before printing to the terminal.
 * Preserves tab (\t) and newline (\n).
 */
export function sanitize(s: string): string {
  // Remove CSI / OSC / ESC sequences
  // eslint-disable-next-line no-control-regex
  return (
    s
      .replace(/\x1b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07]*\x07)/g, "")
      // Remove any remaining raw control chars except \t and \n
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
  );
}

/**
 * Reject plain-HTTP URLs when an Authorization header will be sent.
 * Localhost is exempted to support local development.
 */
export function assertSecureTransport(url: string, hasToken: boolean): void {
  if (!hasToken) return;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid API URL: "${url}"`);
  }
  const isLocal =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol === "http:" && !isLocal) {
    throw new Error(
      `Refusing to send credentials over plain HTTP to "${parsed.host}". ` +
        "Set the API URL to an HTTPS endpoint or use LPAD_API_URL.",
    );
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The field-level reasons the server adds to "Validation failed" and the like. */
function errorDetails(data: Record<string, unknown>): string {
  const list = Array.isArray(data.details) ? data.details : data.errors;
  if (!Array.isArray(list)) return "";
  const reasons = list.map((item) => {
    if (typeof item === "string") return item;
    const { path, message } = item as { path?: unknown; message?: string };
    const field = Array.isArray(path) ? path.join(".") : String(path ?? "");
    return field ? `${field}: ${message}` : String(message);
  });
  return reasons.length ? ` (${sanitize(reasons.join("; "))})` : "";
}

/** Send a request and return the body as text; failures throw ApiError. */
export async function requestText(opts: RequestOptions): Promise<string> {
  const url = `${opts.apiUrl.replace(/\/$/, "")}${opts.pathName}`;

  assertSecureTransport(url, Boolean(opts.token));
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    // Sent with every request so server logs can identify the CLI version.
    // Recommended by 12-factor CLI apps §3.
    "User-Agent": `lpad-cli/${VERSION}`,
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  const timeoutMs = opts.timeoutMs ?? 30_000;
  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller?.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        `Request timed out after ${timeoutMs / 1000}s. Check your network or API URL.`,
      );
    }
    // fetch hides the reason ("fetch failed") in `cause`.
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    throw new Error(
      `Cannot reach ${opts.apiUrl} (${cause?.code ?? cause?.message ?? (err as Error).message}). Run \`lpad doctor\`.`,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }

  const text = await res.text();

  if (!res.ok) {
    const err = parseBody(text) as Record<string, string>;
    const message =
      sanitize(String(err?.message ?? err?.error ?? `HTTP ${res.status}`)) +
      errorDetails(err ?? {});
    if (res.status === 401 && opts.token) {
      throw new ApiError(
        `${message}. Your session may have expired: run \`lpad login\`.`,
        res.status,
        err?.code,
      );
    }
    throw new ApiError(message, res.status, err?.code);
  }

  return text;
}

function parseBody(text: string): unknown {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

export async function requestJson<T = unknown>(
  opts: RequestOptions,
): Promise<T> {
  return parseBody(await requestText(opts)) as T;
}

export function extractData<T = unknown>(payload: unknown): T {
  if (payload !== null && typeof payload === "object" && "data" in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

/** True when the server has no such route yet, as opposed to a missing record. */
export function isUnsupported(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 405 || (error.status === 404 && !error.code))
  );
}
