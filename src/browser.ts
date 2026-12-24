import { spawn } from "node:child_process";

/**
 * Open a web page in the default browser. The address can come from the server,
 * so only http(s) is opened and no shell ever parses it.
 */
export function openBrowser(address: string): void {
  const url = new URL(address);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`Refusing to open a ${url.protocol} address.`);
  }
  const [program, ...args] =
    process.platform === "darwin"
      ? ["open"]
      : process.platform === "win32"
        ? ["rundll32", "url.dll,FileProtocolHandler"]
        : ["xdg-open"];
  const child = spawn(program, [...args, url.href], {
    stdio: "ignore",
    detached: true,
  });
  // Without a listener a missing opener would crash the CLI.
  child.on("error", () => {
    process.stderr.write(`Open this address yourself: ${url.href}\n`);
  });
  child.unref();
}
