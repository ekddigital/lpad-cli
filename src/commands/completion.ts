import { fail } from "../output";

/** Every command with its sub-commands; also used to suggest near misses. */
export const COMMAND_TREE: Record<string, string[]> = {
  completion: ["zsh", "bash"],
  config: ["get", "set"],
  deploy: [],
  deployments: ["list", "inspect", "cancel"],
  detect: [],
  doctor: [],
  domains: [],
  env: ["list", "pull", "export", "set", "remove"],
  help: [],
  init: [],
  issues: ["list", "sync"],
  link: [],
  login: [],
  logout: [],
  logs: [],
  migrate: [],
  open: ["dashboard"],
  org: ["list", "create", "show", "members"],
  pause: [],
  pr: ["list", "sync"],
  projects: ["list"],
  pull: [],
  push: [],
  repo: ["list", "create", "clone"],
  resume: [],
  rollback: [],
  rollbacks: ["list"],
  status: [],
  team: ["list", "create", "delete", "members"],
  unlink: [],
  update: [],
  version: [],
  whoami: [],
  workflow: ["list", "create", "dispatch", "runs"],
};

const FLAGS = [
  "--branch", "--dashboard", "--environment", "--follow", "--json", "--limit",
  "--message", "--force", "--no-checks", "--no-detect", "--no-secret", "--show-secrets", "--output", "--print", "--production", "--runtime", "--secret",
  "--service", "--state", "--timeout", "--wait", "--yes", "--help",
];

export function completionScript(shell: string): string {
  const commands = Object.keys(COMMAND_TREE).join(" ");
  const flags = FLAGS.join(" ");
  const cases = Object.entries(COMMAND_TREE)
    .filter(([, subs]) => subs.length)
    .map(([name, subs]) => `      ${name}) words_="${subs.join(" ")}" ;;`)
    .join("\n");

  if (shell === "bash") {
    return `# bash completion for lpad
_lpad() {
  local cur="\${COMP_WORDS[COMP_CWORD]}" words_=""
  if [[ "$cur" == -* ]]; then
    words_="${flags}"
  elif [ "$COMP_CWORD" -eq 1 ]; then
    words_="${commands}"
  elif [ "$COMP_CWORD" -eq 2 ]; then
    case "\${COMP_WORDS[1]}" in
${cases}
    esac
  fi
  COMPREPLY=( $(compgen -W "$words_" -- "$cur") )
}
complete -o default -F _lpad lpad
`;
  }
  return `#compdef lpad
_lpad() {
  local words_=""
  if [[ "\${words[CURRENT]}" == -* ]]; then
    words_="${flags}"
  elif (( CURRENT == 2 )); then
    words_="${commands}"
  elif (( CURRENT == 3 )); then
    case "\${words[2]}" in
${cases}
    esac
  fi
  if [[ -n "$words_" ]]; then compadd -- \${=words_}; else _files; fi
}
if [[ "\${funcstack[1]}" == "_lpad" ]]; then _lpad "$@"; else compdef _lpad lpad; fi
`;
}

export function cmdCompletion(shell: string | undefined): void {
  if (shell !== "zsh" && shell !== "bash") {
    fail("Usage: lpad completion <zsh|bash>");
  }
  process.stdout.write(completionScript(shell));
}
