import fs from "node:fs";
import path from "node:path";
import { info } from "../output";

/** How to update depends on how this copy was installed. */
export function updateInstructions(program: string): string {
  if (program.includes(`${path.sep}Cellar${path.sep}`)) {
    return "brew update && brew upgrade lpad";
  }
  const root = path.dirname(path.dirname(program));
  if (fs.existsSync(path.join(root, ".git"))) {
    return `git -C "${root}" pull --ff-only`;
  }
  const repo = process.env.LPAD_CLI_REPO ?? "ekddigital/lpad-cli";
  return `curl -fsSL https://raw.githubusercontent.com/${repo}/main/install.sh | bash`;
}

export function cmdUpdate(): void {
  const program = fs.realpathSync(process.argv[1] ?? "lpad");
  info(`Installed at ${program}`);
  info(`To update, run: ${updateInstructions(program)}`);
}
