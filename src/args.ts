export interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
  /** Every `--env` value; the flag may be repeated. */
  env: string[];
}

/** Flags that never take a value, so they cannot swallow the next argument. */
const BOOLEAN_FLAGS = new Set([
  "prod",
  "production",
  "follow",
  "runtime",
  "force",
  "no-assets",
  "no-ssl",
  "cdn",
  "no-analytics",
  "no-checks",
  "secret",
  "public",
  "github",
  "yes",
  "help",
  "version",
]);

const SHORT_FLAGS: Record<string, string> = {
  v: "version",
  h: "help",
  y: "yes",
};

export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  const env: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];

    if (!token.startsWith("-") || token === "-") {
      positional.push(token);
      continue;
    }

    if (!token.startsWith("--")) {
      const short = token.slice(1);
      flags[SHORT_FLAGS[short] ?? short] = true;
      continue;
    }

    const equals = token.indexOf("=");
    const key = token.slice(2, equals === -1 ? undefined : equals);
    let value: string | boolean = true;
    if (equals !== -1) {
      value = token.slice(equals + 1);
    } else if (!BOOLEAN_FLAGS.has(key)) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        value = next;
        i++;
      }
    }

    if (key === "env" && typeof value === "string") env.push(value);
    else flags[key] = value;
  }

  return { positional, flags, env };
}
