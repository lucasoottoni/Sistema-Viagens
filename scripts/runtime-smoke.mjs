#!/usr/bin/env node

/**
 * scripts/runtime-smoke.mjs
 *
 * Programmatic smoke test to verify local server and runtime initialization
 * with strict, safe timeouts (max 20s), port listener probing, and HTTP validation.
 *
 * Exits cleanly without leaving background or orphaned processes.
 * When the server fails to open a port, captures exact system and runtime diagnostics.
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_SAFE_TIMEOUT_MS = 20000;
export const DEFAULT_TIMEOUT_MS = 20000;
export const DEFAULT_PORT = 3000;
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PROBE_INTERVAL_MS = 250;

/**
 * Parse CLI arguments into runtime smoke configuration.
 *
 * @param {string[]} argv
 * @returns {Record<string, any>}
 */
export function parseSmokeOptions(argv = []) {
  const options = {
    command: "npm",
    args: ["run", "dev"],
    host: DEFAULT_HOST,
    port: DEFAULT_PORT,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    probeIntervalMs: DEFAULT_PROBE_INTERVAL_MS,
    httpPath: "/",
    expectedHttpStatus: 200,
    json: false,
    inspectDataless: true,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--timeout" && argv[i + 1]) {
      options.timeoutMs = Math.min(
        Math.max(1000, Number.parseInt(argv[++i], 10) || DEFAULT_TIMEOUT_MS),
        MAX_SAFE_TIMEOUT_MS
      );
    } else if (arg === "--port" && argv[i + 1]) {
      options.port = Number.parseInt(argv[++i], 10) || DEFAULT_PORT;
    } else if (arg === "--host" && argv[i + 1]) {
      options.host = argv[++i];
    } else if (arg === "--path" && argv[i + 1]) {
      options.httpPath = argv[++i];
    } else if (arg === "--cmd" && argv[i + 1]) {
      const fullCmd = argv[++i].trim();
      const parts = fullCmd.split(/\s+/);
      options.command = parts[0];
      options.args = parts.slice(1);
    } else if (arg === "--json") {
      options.json = true;
    }
  }

  // Enforce safety cap
  options.timeoutMs = Math.min(options.timeoutMs, MAX_SAFE_TIMEOUT_MS);
  return options;
}

/**
 * Checks if a TCP port is actively accepting connections.
 *
 * @param {string} host
 * @param {number} port
 * @param {number} [timeoutMs=500]
 * @returns {Promise<boolean>}
 */
export function checkTcpPortOpen(host, port, timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let isSettled = false;

    const cleanup = () => {
      if (!isSettled) {
        isSettled = true;
        socket.destroy();
      }
    };

    socket.setTimeout(timeoutMs);

    socket.once("connect", () => {
      cleanup();
      resolve(true);
    });

    socket.once("timeout", () => {
      cleanup();
      resolve(false);
    });

    socket.once("error", () => {
      cleanup();
      resolve(false);
    });

    try {
      socket.connect(port, host);
    } catch {
      cleanup();
      resolve(false);
    }
  });
}

/**
 * Checks an HTTP endpoint and returns status code and response validity.
 *
 * @param {string} url
 * @param {number} [timeoutMs=2000]
 * @param {number} [expectedStatus=200]
 * @returns {Promise<{ ok: boolean, status: number|null, error: string|null }>}
 */
export function checkHttpEndpoint(url, timeoutMs = 2000, expectedStatus = 200) {
  return new Promise((resolve) => {
    let client = http;
    try {
      if (url.startsWith("https:")) client = https;
    } catch {
      // default to http
    }

    const req = client.get(url, { timeout: timeoutMs }, (res) => {
      const statusCode = res.statusCode ?? 0;
      res.resume(); // drain response
      resolve({
        ok: statusCode === expectedStatus,
        status: statusCode,
        error: null,
      });
    });

    req.once("timeout", () => {
      req.destroy();
      resolve({ ok: false, status: null, error: "HTTP request timed out" });
    });

    req.once("error", (err) => {
      resolve({ ok: false, status: null, error: err.message });
    });
  });
}

/**
 * Inspects known dependency files for macOS APFS SF_DATALESS flag (0x40000000).
 *
 * @param {string} [projectRoot=process.cwd()]
 * @returns {{ isSupported: boolean, datalessDetected: boolean, samples: Array<{ file: string, dataless: boolean, flagHex: string }> }}
 */
export function inspectDatalessFiles(projectRoot = process.cwd()) {
  if (process.platform !== "darwin") {
    return { isSupported: false, datalessDetected: false, samples: [] };
  }

  const candidateFiles = [
    "node_modules/vinext/dist/cache.d.ts",
    "node_modules/vinext/dist/init-platform.d.ts",
    "node_modules/next/dist/shared/lib/constants.d.ts",
    "node_modules/vite/dist/node/index.d.ts",
  ];

  const samples = [];
  let datalessDetected = false;

  for (const rel of candidateFiles) {
    const fullPath = path.join(projectRoot, rel);
    if (fs.existsSync(fullPath)) {
      try {
        const out = execFileSync("stat", ["-f", "%f", fullPath], {
          encoding: "utf-8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        const flag = Number.parseInt(out, 10);
        const isDataless = (flag & 0x40000000) !== 0;
        if (isDataless) datalessDetected = true;
        samples.push({
          file: rel,
          dataless: isDataless,
          flagHex: `0x${flag.toString(16)}`,
        });
      } catch {
        // ignore individual stat errors
      }
    }
  }

  return { isSupported: true, datalessDetected, samples };
}

/**
 * Terminates a spawned child process and its entire process tree cleanly.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @param {number} [gracePeriodMs=600]
 * @returns {Promise<void>}
 */
export async function terminateProcessTree(child, gracePeriodMs = 600) {
  if (!child || child.killed || child.exitCode !== null) {
    return;
  }

  const pid = child.pid;
  if (!pid) return;

  // 1. Try SIGTERM to process group (if detached) or single PID
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already dead
      return;
    }
  }

  // 2. Wait up to gracePeriodMs for graceful shutdown
  const start = Date.now();
  while (Date.now() - start < gracePeriodMs) {
    if (child.exitCode !== null) return;
    try {
      process.kill(pid, 0); // check if alive
      await new Promise((r) => setTimeout(r, 50));
    } catch {
      // ESRCH -> dead
      return;
    }
  }

  // 3. Force SIGKILL if still alive
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // ignore
    }
  }
}

/**
 * Runs the runtime smoke test against the configured command and port.
 *
 * @param {Record<string, any>} [userOptions={}]
 * @returns {Promise<{
 *   success: boolean,
 *   reason: string,
 *   elapsedMs: number,
 *   port: number,
 *   host: string,
 *   portOpened: boolean,
 *   httpStatus: number|null,
 *   stdout: string,
 *   stderr: string,
 *   exitCode: number|null,
 *   diagnostics: Record<string, any>
 * }>}
 */
export async function runRuntimeSmoke(userOptions = {}) {
  const options = {
    command: userOptions.command ?? "npm",
    args: userOptions.args ?? ["run", "dev"],
    cwd: userOptions.cwd ?? process.cwd(),
    env: { ...process.env, ...userOptions.env },
    host: userOptions.host ?? DEFAULT_HOST,
    port: userOptions.port ?? DEFAULT_PORT,
    timeoutMs: Math.min(
      Math.max(1000, userOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      MAX_SAFE_TIMEOUT_MS
    ),
    probeIntervalMs: userOptions.probeIntervalMs ?? DEFAULT_PROBE_INTERVAL_MS,
    httpPath: userOptions.httpPath ?? "/",
    expectedHttpStatus: userOptions.expectedHttpStatus ?? 200,
    inspectDataless: userOptions.inspectDataless ?? true,
  };

  const startTime = Date.now();
  let stdoutData = "";
  let stderrData = "";
  let childExited = false;
  let exitCode = null;
  let exitSignal = null;

  // Check if port is already occupied before starting
  const initiallyOccupied = await checkTcpPortOpen(options.host, options.port, 300);
  if (initiallyOccupied) {
    return {
      success: false,
      reason: "port_already_in_use",
      elapsedMs: Date.now() - startTime,
      port: options.port,
      host: options.host,
      portOpened: true,
      httpStatus: null,
      stdout: "",
      stderr: "",
      exitCode: null,
      diagnostics: {
        message: `Port ${options.port} is already in use before starting the server.`,
      },
    };
  }

  // Spawn child process detached so we can cleanly kill the entire process group
  let child;
  try {
    child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    return {
      success: false,
      reason: "spawn_error",
      elapsedMs: Date.now() - startTime,
      port: options.port,
      host: options.host,
      portOpened: false,
      httpStatus: null,
      stdout: "",
      stderr: err.message,
      exitCode: null,
      diagnostics: {
        error: err.message,
      },
    };
  }

  child.stdout?.on("data", (chunk) => {
    stdoutData += chunk.toString();
    if (stdoutData.length > 32768) {
      stdoutData = stdoutData.slice(-32768);
    }
  });

  child.stderr?.on("data", (chunk) => {
    stderrData += chunk.toString();
    if (stderrData.length > 32768) {
      stderrData = stderrData.slice(-32768);
    }
  });

  child.on("exit", (code, signal) => {
    childExited = true;
    exitCode = code;
    exitSignal = signal;
  });

  let portOpened = false;
  let httpResult = { ok: false, status: null, error: null };
  let timedOut = false;

  try {
    while (Date.now() - startTime < options.timeoutMs) {
      if (childExited) {
        break;
      }

      // Probe TCP port
      const isOpen = await checkTcpPortOpen(options.host, options.port, 200);
      if (isOpen) {
        portOpened = true;
        // Verify HTTP endpoint
        const targetUrl = `http://${options.host === "0.0.0.0" ? "127.0.0.1" : options.host}:${options.port}${options.httpPath}`;
        httpResult = await checkHttpEndpoint(targetUrl, 2000, options.expectedHttpStatus);
        break;
      }

      await new Promise((r) => setTimeout(r, options.probeIntervalMs));
    }

    if (!portOpened && !childExited && Date.now() - startTime >= options.timeoutMs) {
      timedOut = true;
    }
  } finally {
    // Always terminate the child process safely
    await terminateProcessTree(child);
  }

  const elapsedMs = Date.now() - startTime;

  // Evaluate outcome
  if (portOpened && httpResult.ok) {
    return {
      success: true,
      reason: "ok",
      elapsedMs,
      port: options.port,
      host: options.host,
      portOpened: true,
      httpStatus: httpResult.status,
      stdout: stdoutData,
      stderr: stderrData,
      exitCode,
      diagnostics: {
        message: `Server successfully opened port ${options.port} and responded with HTTP ${httpResult.status} in ${elapsedMs}ms.`,
      },
    };
  }

  if (portOpened && !httpResult.ok) {
    return {
      success: false,
      reason: "http_status_mismatch",
      elapsedMs,
      port: options.port,
      host: options.host,
      portOpened: true,
      httpStatus: httpResult.status,
      stdout: stdoutData,
      stderr: stderrData,
      exitCode,
      diagnostics: {
        message: `Port ${options.port} opened, but HTTP check failed: expected ${options.expectedHttpStatus}, got ${httpResult.status} (error: ${httpResult.error})`,
      },
    };
  }

  if (childExited && !timedOut) {
    return {
      success: false,
      reason: "process_exited_early",
      elapsedMs,
      port: options.port,
      host: options.host,
      portOpened: false,
      httpStatus: null,
      stdout: stdoutData,
      stderr: stderrData,
      exitCode,
      diagnostics: {
        message: `Process exited prematurely with code ${exitCode} and signal ${exitSignal} without opening port ${options.port}.`,
        stderr: stderrData.trim(),
        stdout: stdoutData.trim(),
      },
    };
  }

  // Timeout reached without opening port
  const datalessInfo = options.inspectDataless
    ? inspectDatalessFiles(options.cwd)
    : { isSupported: false, datalessDetected: false, samples: [] };

  const lockfilePath = path.join(options.cwd, ".vinext", "dev", "lock.json");
  const lockfilePresent = fs.existsSync(lockfilePath);

  return {
    success: false,
    reason: "timeout_no_listener",
    elapsedMs,
    port: options.port,
    host: options.host,
    portOpened: false,
    httpStatus: null,
    stdout: stdoutData,
    stderr: stderrData,
    exitCode,
    diagnostics: {
      message: `Server timed out after ${elapsedMs}ms without opening a listener on ${options.host}:${options.port}.`,
      platform: process.platform,
      nodeVersion: process.version,
      lockfilePresent,
      datalessFilesDetected: datalessInfo.datalessDetected,
      datalessSamples: datalessInfo.samples,
      stdoutSnippet: stdoutData.slice(-500).trim(),
      stderrSnippet: stderrData.slice(-500).trim(),
      rootCauseSummary: datalessInfo.datalessDetected
        ? "APFS dataless files (iCloud Drive sync eviction) detected in node_modules causing blocking uv_fs_read syscalls during module resolution."
        : "Process remained inactive or blocked in I/O without binding the requested port.",
    },
  };
}

// Direct execution CLI runner
if (
  process.argv[1] &&
  (process.argv[1] === fileURLToPath(import.meta.url) ||
    process.argv[1].endsWith("runtime-smoke.mjs"))
) {
  const options = parseSmokeOptions(process.argv.slice(2));

  console.log(`[runtime-smoke] Initiating smoke test: ${options.command} ${options.args.join(" ")}`);
  console.log(`[runtime-smoke] Target: ${options.host}:${options.port}${options.httpPath} (timeout: ${options.timeoutMs}ms)`);

  runRuntimeSmoke(options).then((result) => {
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.success) {
      console.log(`\n[runtime-smoke] SUCCESS: Port ${result.port} opened, HTTP ${result.httpStatus} received (${result.elapsedMs}ms)`);
    } else {
      console.error(`\n[runtime-smoke] FAILURE: ${result.reason} (${result.elapsedMs}ms)`);
      console.error(`[runtime-smoke] Diagnostics:`);
      console.error(`  - Port opened: ${result.portOpened}`);
      console.error(`  - Message: ${result.diagnostics?.message}`);
      if (result.diagnostics?.rootCauseSummary) {
        console.error(`  - Root cause: ${result.diagnostics.rootCauseSummary}`);
      }
      if (result.diagnostics?.datalessFilesDetected) {
        console.error(`  - Dataless files detected: Yes (iCloud/APFS eviction in node_modules)`);
      }
      if (result.stdout.trim()) {
        console.error(`  - Stdout: ${result.stdout.trim().slice(0, 300)}`);
      }
      if (result.stderr.trim()) {
        console.error(`  - Stderr: ${result.stderr.trim().slice(0, 300)}`);
      }
    }
    process.exit(result.success ? 0 : 1);
  }).catch((err) => {
    console.error("[runtime-smoke] Fatal runner error:", err);
    process.exit(1);
  });
}
