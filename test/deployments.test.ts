import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import {
  cmdDeploymentsCancel,
  cmdDeploymentsInspect,
  deploymentLogLines,
} from "../src/commands/deployments.js";

test("deploymentLogLines accepts the API's array-of-log-lines response", () => {
  assert.deepEqual(
    deploymentLogLines(["health check failed\nconnection refused", "retrying"]),
    ["health check failed", "connection refused", "retrying"],
  );
});

test("deploymentLogLines also accepts a string and ignores invalid array values", () => {
  assert.deepEqual(deploymentLogLines("first\r\nsecond"), ["first", "second"]);
  assert.deepEqual(deploymentLogLines(["visible", null, 42]), ["visible"]);
});

test("deployment inspection prints API errorLogs arrays without crashing", async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        data: {
          id: "deployment123",
          status: "ERROR",
          isProduction: true,
          branch: "main",
          environment: "production",
          errorLogs: [
            "Service api failed its health check\nconnection refused",
          ],
        },
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const previousApiUrl = process.env.LPAD_API_URL;
  const previousToken = process.env.LPAD_TOKEN;
  delete process.env.LPAD_API_URL;
  delete process.env.LPAD_TOKEN;
  const originalLog = console.log;
  const output: string[] = [];
  console.log = (...values: unknown[]) => output.push(values.join(" "));
  try {
    await cmdDeploymentsInspect(
      {
        apiUrl: `http://127.0.0.1:${address.port}`,
        token: "test-token",
      },
      "deployment123",
      "mednet",
    );
    assert.ok(output.some((line) => line.includes("Service api failed")));
    assert.ok(output.some((line) => line.includes("connection refused")));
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

test("deployment cancel sends DELETE and reports status", async () => {
  let method = "";
  const server = createServer((request, response) => {
    method = request.method ?? "";
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        data: { deploymentId: "deployment123", status: "CANCELLED" },
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const previousApiUrl = process.env.LPAD_API_URL;
  const previousToken = process.env.LPAD_TOKEN;
  delete process.env.LPAD_API_URL;
  delete process.env.LPAD_TOKEN;
  const stderrChunks: string[] = [];
  const originalWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array, ...args: unknown[]) => {
    stderrChunks.push(String(chunk));
    return originalWrite(chunk as string, ...(args as []));
  }) as typeof process.stderr.write;
  try {
    await cmdDeploymentsCancel(
      {
        apiUrl: `http://127.0.0.1:${address.port}`,
        token: "test-token",
        linkedProject: "mednet",
      },
      "deployment123",
      undefined,
    );
    assert.equal(method, "DELETE");
    assert.ok(stderrChunks.join("").toLowerCase().includes("cancelled"));
  } finally {
    process.stderr.write = originalWrite;
    if (previousApiUrl === undefined) delete process.env.LPAD_API_URL;
    else process.env.LPAD_API_URL = previousApiUrl;
    if (previousToken === undefined) delete process.env.LPAD_TOKEN;
    else process.env.LPAD_TOKEN = previousToken;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
