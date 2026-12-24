import { execFileSync } from "node:child_process";
import path from "node:path";

export function git(cwd: string, args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
    }).trim();
  } catch {
    return null;
  }
}

export interface GitState {
  branch: string | null;
  /** Changed or untracked files, ignoring the CLI's own `.lpad/` directory. */
  uncommitted: number;
  /** Commits not on the upstream branch; null when there is no upstream. */
  unpushed: number | null;
}

/** Local state only: nothing is fetched. Returns null outside a repository. */
export function readGitState(cwd = process.cwd()): GitState | null {
  if (git(cwd, ["rev-parse", "--is-inside-work-tree"]) !== "true") return null;
  const status = git(cwd, [
    "status",
    "--porcelain",
    "--",
    ":/",
    ":(exclude,top,glob)**/.lpad/**",
  ]);
  const ahead = git(cwd, ["rev-list", "--count", "@{upstream}..HEAD"]);
  return {
    branch: git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
    uncommitted: status ? status.split("\n").length : 0,
    unpushed: ahead === null ? null : Number(ahead),
  };
}

/** True inside a repository that would pick the file up on `git add`. */
export function isTrackableByGit(file: string): boolean {
  const cwd = path.dirname(file);
  if (git(cwd, ["rev-parse", "--is-inside-work-tree"]) !== "true") return false;
  return git(cwd, ["check-ignore", "-q", file]) === null;
}

/** Reduce a git remote URL to `owner/name`, dropping any embedded credentials. */
export function repoFromRemote(url: string): string | null {
  const match = url
    .trim()
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .match(/[/:]([^/:@]+)\/([^/:@]+)$/);
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null;
}
