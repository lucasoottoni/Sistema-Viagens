import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  DEFAULT_TIMEOUT_MS,
  MAX_SAFE_TIMEOUT_MS,
  checkHttpEndpoint,
  checkTcpPortOpen,
  inspectDatalessFiles,
  parseSmokeOptions,
  runRuntimeSmoke,
} from "../scripts/runtime-smoke.mjs";

test("parseSmokeOptions applies secure defaults", () => {
  const options = parseSmokeOptions([]);
  assert.equal(options.command, "npm");
  assert.deepEqual(options.args, ["run", "dev"]);
  assert.equal(options.host, DEFAULT_HOST);
  assert.equal(options.port, DEFAULT_PORT);
  assert.equal(options.timeoutMs, DEFAULT_TIMEOUT_MS);
  assert.equal(options.httpPath, "/");
  assert.equal(options.expectedHttpStatus, 200);
});

test("parseSmokeOptions correctly parses custom CLI flags", () => {
  const argv = [
    "--timeout",
    "12000",
    "--port",
    "8080",
    "--host",
    "0.0.0.0",
    "--path",
    "/api/health",
    "--cmd",
    "node server.mjs --prod",
  ];
  const options = parseSmokeOptions(argv);
  assert.equal(options.timeoutMs, 12000);
  assert.equal(options.port, 8080);
  assert.equal(options.host, "0.0.0.0");
  assert.equal(options.httpPath, "/api/health");
  assert.equal(options.command, "node");
  assert.deepEqual(options.args, ["server.mjs", "--prod"]);
});

test("parseSmokeOptions enforces MAX_SAFE_TIMEOUT_MS boundary", () => {
  const options = parseSmokeOptions(["--timeout", "60000"]);
  assert.equal(options.timeoutMs, MAX_SAFE_TIMEOUT_MS);
});

test("parseSmokeOptions enforces minimum timeout threshold", () => {
  const options = parseSmokeOptions(["--timeout", "100"]);
  assert.equal(options.timeoutMs, 1000);
});

test("checkTcpPortOpen returns false for closed ports without crashing", async () => {
  // Use a high unlikely port
  const isOpen = await checkTcpPortOpen("127.0.0.1", 59483, 200);
  assert.equal(isOpen, false);
});

test("checkTcpPortOpen returns true for active listening ports", async () => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  assert.ok(port > 0);

  try {
    const isOpen = await checkTcpPortOpen("127.0.0.1", port, 500);
    assert.equal(isOpen, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("checkHttpEndpoint validates 200 status and reports errors", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/ok") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("OK");
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  assert.ok(port > 0);

  try {
    const successRes = await checkHttpEndpoint(
      `http://127.0.0.1:${port}/ok`,
      1000,
      200
    );
    assert.equal(successRes.ok, true);
    assert.equal(successRes.status, 200);

    const notFoundRes = await checkHttpEndpoint(
      `http://127.0.0.1:${port}/missing`,
      1000,
      200
    );
    assert.equal(notFoundRes.ok, false);
    assert.equal(notFoundRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("inspectDatalessFiles reports environment diagnosis", () => {
  const result = inspectDatalessFiles();
  assert.equal(typeof result.isSupported, "boolean");
  assert.equal(typeof result.datalessDetected, "boolean");
  assert.ok(Array.isArray(result.samples));

  if (process.platform === "darwin") {
    assert.equal(result.isSupported, true);
  }
});

test("runRuntimeSmoke detects successful runtime boot and cleans up process", async () => {
  // Find a free port
  const tempServer = net.createServer();
  await new Promise((resolve) => tempServer.listen(0, "127.0.0.1", resolve));
  const targetPort = tempServer.address().port;
  await new Promise((resolve) => tempServer.close(resolve));

  const inlineScript = `
    const http = require("node:http");
    const server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("READY");
    });
    server.listen(${targetPort}, "127.0.0.1");
    setInterval(() => {}, 1000);
  `;

  const smokeResult = await runRuntimeSmoke({
    command: process.execPath,
    args: ["-e", inlineScript],
    port: targetPort,
    host: "127.0.0.1",
    timeoutMs: 4000,
    probeIntervalMs: 100,
    inspectDataless: false,
  });

  assert.equal(smokeResult.success, true);
  assert.equal(smokeResult.portOpened, true);
  assert.equal(smokeResult.httpStatus, 200);
  assert.equal(smokeResult.reason, "ok");

  // Verify that the child process was terminated and port is released
  await new Promise((r) => setTimeout(r, 200));
  const portStillOpen = await checkTcpPortOpen("127.0.0.1", targetPort, 200);
  assert.equal(portStillOpen, false);
});

test("runRuntimeSmoke safely terminates and diagnoses unresponsive process on timeout", async () => {
  // Silent process that does nothing and never opens a port
  const smokeResult = await runRuntimeSmoke({
    command: process.execPath,
    args: ["-e", "setInterval(() => {}, 1000);"],
    port: 59381,
    host: "127.0.0.1",
    timeoutMs: 1500,
    probeIntervalMs: 150,
  });

  assert.equal(smokeResult.success, false);
  assert.equal(smokeResult.reason, "timeout_no_listener");
  assert.equal(smokeResult.portOpened, false);
  assert.equal(smokeResult.httpStatus, null);
  assert.ok(smokeResult.elapsedMs >= 1400);
  assert.ok(smokeResult.diagnostics);
  assert.equal(typeof smokeResult.diagnostics.message, "string");
});

test("runRuntimeSmoke handles premature process exit cleanly", async () => {
  const smokeResult = await runRuntimeSmoke({
    command: process.execPath,
    args: ["-e", "process.stderr.write('Fatal crash\\n'); process.exit(42);"],
    port: 59382,
    host: "127.0.0.1",
    timeoutMs: 3000,
    probeIntervalMs: 100,
  });

  assert.equal(smokeResult.success, false);
  assert.equal(smokeResult.reason, "process_exited_early");
  assert.equal(smokeResult.exitCode, 42);
  assert.equal(smokeResult.portOpened, false);
  assert.ok(smokeResult.stderr.includes("Fatal crash"));
});
