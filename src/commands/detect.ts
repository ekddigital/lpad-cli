import path from "node:path";
import { detectProject } from "../detect";
import { printJson } from "../output";

export function cmdDetect(
  folder: string | undefined,
  flags: Record<string, string | boolean>,
): void {
  const root = path.resolve(folder ?? ".");
  const found = detectProject(root);
  if (flags.json) return printJson(found);

  console.log(`folder:    ${root}`);
  console.log(`type:      ${found.type} (${found.framework})`);
  console.log(`runs as:   ${found.deployMode}`);
  if (found.buildCommand) console.log(`build:     ${found.buildCommand}`);
  if (found.startCommand) console.log(`start:     ${found.startCommand}`);
  if (found.outputDirectory) console.log(`output:    ${found.outputDirectory}`);
}
