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
  "wait",
  "json",
  "dashboard",
  "print",
  "help",
  "version",
  "no-detect",
  "no-secret",
  "show-secrets",
  ]);

const SHORT_FLAGS: Record<string, string> = {
  f: "follow",
  v: "version",
  h: "help",
  y: "yes",
};

/** Flags that are useless without a value. */
const VALUE_FLAGS = [
  "custom-domain", "api", "branch", "description", "email", "environment",
  "file", "limit", "lines", "message", "on", "output", "password", "region",
  "role", "service", "slug", "state", "timeout", "token",
];

export function flagMissingValue(
  flags: Record<string, string | boolean>,
): string | undefined {
  return VALUE_FLAGS.find((name) => flags[name] === true);
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  const env: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];

    // Everything after `--` is a value, even if it starts with a dash.
    if (token === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }

    if (!token.startsWith("-") || token === "-") {
      positional.push(token);
      continue;
    }

    if (!token.startsWith("--")) {
      const long = SHORT_FLAGS[token.slice(1)];
      if (!long) throw new Error(unknownOption(token));
      flags[long] = true;
      continue;
    }

    const equals = token.indexOf("=");
    const key = token.slice(2, equals === -1 ? undefined : equals);
    // A typo such as `--prd` must stop the command, not change what it does.
    if (!BOOLEAN_FLAGS.has(key) && !VALUE_FLAGS.includes(key) && key !== "env") {
      throw new Error(unknownOption(`--${key}`));
    }
    let value: string | boolean = true;
    if (equals !== -1) {
      value = token.slice(equals + 1);
    } else if (!BOOLEAN_FLAGS.has(key)) {
      const next = argv[i + 1];
      // A lone "-" means standard output, so it is a value.
      if (next !== undefined && (next === "-" || !next.startsWith("-"))) {
        value = next;
        i++;
      }
    }

    if (key === "env" && typeof value === "string") env.push(value);
    else flags[key] = value;
  }

  return { positional, flags, env };
}

function unknownOption(option: string): string {
  return `Unknown option ${option}. Run \`lpad help\` to see the options.`;
}
