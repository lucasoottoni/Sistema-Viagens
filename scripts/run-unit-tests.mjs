#!/usr/bin/env node

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_EXCLUDE = Object.freeze(["rendered-html.test.mjs"]);

/**
 * Discovers unit test files strictly located at the root of `testsDir`.
 * Does NOT recurse into subdirectories (e.g. tests/integration/).
 * Excludes rendered-html.test.mjs and any file containing "integration".
 * Sorts the resulting list deterministically in ascending order.
 *
 * @param {Object} [options]
 * @param {string} [options.testsDir="tests"]
 * @param {Array<string|RegExp>} [options.exclude=DEFAULT_EXCLUDE]
 * @returns {string[]} Array of test file paths relative to `testsDir`
 */
export function discoverUnitTests({
  testsDir = "tests",
  exclude = DEFAULT_EXCLUDE,
} = {}) {
  const resolvedDir = path.resolve(process.cwd(), testsDir);
  if (!fs.existsSync(resolvedDir)) {
    return [];
  }

  // Shallow read of testsDir - withFileTypes avoids recursing
  const entries = fs.readdirSync(resolvedDir, { withFileTypes: true });

  const normalizedExcludes = new Set(
    (Array.isArray(exclude) ? exclude : [exclude]).map((item) =>
      typeof item === "string" ? path.basename(item) : item
    )
  );

  const cleanPrefix = testsDir.replace(/[/\\]+$/, "");
  const matched = [];

  for (const entry of entries) {
    let isFile = false;
    if (entry.isFile()) {
      isFile = true;
    } else if (entry.isSymbolicLink()) {
      try {
        isFile = fs.statSync(path.join(resolvedDir, entry.name)).isFile();
      } catch {
        isFile = false;
      }
    }

    // Do NOT recurse into subdirectories (shallow reading only)
    if (!isFile) {
      continue;
    }

    const name = entry.name;

    // Discover *.test.mjs files only
    if (!name.endsWith(".test.mjs")) {
      continue;
    }

    // Exclude any file containing "integration"
    if (name.toLowerCase().includes("integration")) {
      continue;
    }

    // Explicitly exclude rendered-html.test.mjs
    if (name === "rendered-html.test.mjs") {
      continue;
    }

    // Exclude items in exclude list
    if (normalizedExcludes.has(name)) {
      continue;
    }

    const relativePath = cleanPrefix ? `${cleanPrefix}/${name}`.replace(/\\/g, "/") : name;
    if (Array.isArray(exclude) && (exclude.includes(relativePath) || exclude.includes(name))) {
      continue;
    }

    let regexMatched = false;
    for (const ex of normalizedExcludes) {
      if (ex instanceof RegExp && ex.test(name)) {
        regexMatched = true;
        break;
      }
    }
    if (regexMatched) {
      continue;
    }

    matched.push(relativePath);
  }

  // Deterministic ascending alphabetical sort
  matched.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return matched;
}

export const listUnitTests = discoverUnitTests;

/**
 * Runs the unit tests via node --test as a CLI command.
 * Spawns child process with stdio: 'inherit' and propagates the exit code.
 */
export function runUnitTestsCli(options = {}) {
  const testFiles = discoverUnitTests(options);
  if (testFiles.length === 0) {
    console.error("Nenhum teste unitário encontrado.");
    process.exit(1);
  }

  const cliArgs = process.argv.slice(2);
  const child = spawn(process.execPath, ["--test", ...testFiles, ...cliArgs], {
    stdio: "inherit",
  });

  child.on("error", (error) => {
    console.error(`Falha ao executar node --test: ${error.message}`);
    process.exit(1);
  });

  child.on("close", (code) => {
    process.exit(code ?? 1);
  });

  return child;
}

const isDirectExecution = Boolean(
  process.argv[1] &&
  (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) ||
   (fs.existsSync(process.argv[1]) &&
    fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))))
);

if (isDirectExecution) {
  runUnitTestsCli();
}
