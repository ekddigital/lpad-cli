/**
 * Checks run before `lpad deploy`. Launchpad builds from GitHub, so anything
 * that is only on this machine will not be deployed.
 */

import readline from "node:readline";
import { type GitState } from "./git";

export function predeployProblems(
  state: GitState,
  deployBranch: string | undefined,
): string[] {
  const problems: string[] = [];
  if (state.uncommitted > 0) {
    problems.push(
      `${state.uncommitted} uncommitted file(s) will not be deployed.`,
    );
  }
  if (state.unpushed === null) {
    problems.push(
      "This branch has no upstream, so its commits may not be on GitHub.",
    );
  } else if (state.unpushed > 0) {
    problems.push(
      `${state.unpushed} commit(s) are not pushed and will not be deployed.`,
    );
  }
  if (deployBranch && state.branch && state.branch !== deployBranch) {
    problems.push(
      `You are on "${state.branch}" but "${deployBranch}" will be deployed.`,
    );
  }
  return problems;
}

export function confirm(question: string): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  return new Promise((resolve) => {
    rl.on("close", () => resolve(false));
    rl.question(`${question} [y/N] `, (answer) => {
      resolve(/^y(es)?$/i.test(answer.trim()));
      rl.close();
    });
  });
}
