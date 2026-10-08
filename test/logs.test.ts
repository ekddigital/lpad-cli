import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { cmdLogs } from "../src/commands/logs.js";

test("runtime logs request the selected PM2 service and print its log tail", async () => {
  let requestPath = "";
  let authorization = "";
  const server = createServer((request, response) => {
    requestPath = request.url ?? "";
    authorization = request.headers.authorization ?? "";
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        service: "api",
        file: "error.log",
        lines: ["Application failed to start"],
        truncated: false,
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const originalLog = console.log;
  const previousApiUrl = process.env.LPAD_API_URL;
  const previousToken = process.env.LPAD_TOKEN;
  delete process.env.LPAD_API_URL;
  delete process.env.LPAD_TOKEN;
  const output: string[] = [];
  console.log = (...values: unknown[]) => output.push(values.join(" "));
  try {
    await cmdLogs(
      {
        apiUrl: `http://127.0.0.1:${address.port}`,
        token: "test-token",
      },
      ["mednet", "deployment123"],
      { runtime: true, service: "api", file: "error.log", lines: "7" },
    );
    const requestUrl = new URL(requestPath, "http://127.0.0.1");
    assert.equal(
      requestUrl.pathname,
      "/api/projects/mednet/deployments/deployment123/runtime-logs",
    );
    assert.equal(requestUrl.searchParams.get("service"), "api");
    assert.equal(requestUrl.searchParams.get("file"), "error.log");
    assert.equal(requestUrl.searchParams.get("lines"), "7");
    assert.equal(authorization, "Bearer test-token");
    assert.ok(output.some((line) => line.includes("Application failed to start")));
  } finally {
    console.log = originalLog;
    if (previousApiUrl === undefined) delete process.env.LPAD_API_URL;
    else process.env.LPAD_API_URL = previousApiUrl;
    if (previousToken === undefined) delete process.env.LPAD_TOKEN;
    else process.env.LPAD_TOKEN = previousToken;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
