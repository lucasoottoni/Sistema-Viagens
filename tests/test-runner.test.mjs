import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { discoverUnitTests, listUnitTests, DEFAULT_EXCLUDE } from "../scripts/run-unit-tests.mjs";

test("discovers root unit tests and excludes rendered-html.test.mjs and integration files", () => {
  const tests = discoverUnitTests();

  assert.ok(Array.isArray(tests), "discoverUnitTests should return an array");
  assert.ok(tests.length > 0, "should discover unit tests in the tests/ directory");

  // 1. Validates that rendered-html.test.mjs is excluded
  assert.equal(
    tests.includes("tests/rendered-html.test.mjs"),
    false,
    "rendered-html.test.mjs must be explicitly excluded",
  );
  assert.equal(
    tests.some((file) => file.includes("rendered-html")),
    false,
    "No rendered-html test file should be present in unit tests",
  );

  // 2. Validates that no file from tests/integration/ is included
  assert.equal(
    tests.some((file) => file.startsWith("tests/integration/")),
    false,
    "Files from tests/integration/ must not be included",
  );
  assert.equal(
    tests.some((file) => file.toLowerCase().includes("integration")),
    false,
    "No file with 'integration' in the name should be included",
  );

  // 3. Validates that all returned files are shallow root tests
  for (const file of tests) {
    assert.equal(
      path.dirname(file).replace(/\\/g, "/"),
      "tests",
      `Expected shallow root file, found nested path: ${file}`,
    );
    assert.ok(
      file.endsWith(".test.mjs"),
      `Expected *.test.mjs file extension, found: ${file}`,
    );
  }

  // 4. Validates that root unit tests are included
  assert.ok(
    tests.includes("tests/reliability.test.mjs"),
    "tests/reliability.test.mjs should be included",
  );
  assert.ok(
    tests.includes("tests/dates.test.mjs"),
    "tests/dates.test.mjs should be included",
  );
  assert.ok(
    tests.includes("tests/validation.test.mjs"),
    "tests/validation.test.mjs should be included",
  );
  assert.ok(
    tests.includes("tests/bookings.test.mjs"),
    "tests/bookings.test.mjs should be included",
  );
  assert.ok(
    tests.includes("tests/itinerary.test.mjs"),
    "tests/itinerary.test.mjs should be included",
  );
  assert.ok(
    tests.includes("tests/test-runner.test.mjs"),
    "tests/test-runner.test.mjs should be included",
  );

  // 5. Validates that sorting is deterministic and strictly ascending
  for (let i = 1; i < tests.length; i += 1) {
    assert.ok(
      tests[i - 1] < tests[i],
      `Tests must be sorted in strictly ascending alphabetical order: '${tests[i - 1]}' should precede '${tests[i]}'`,
    );
  }

  // 6. Validates determinism across multiple runs
  const repeatRun = discoverUnitTests();
  assert.deepEqual(repeatRun, tests, "Repeated discoveries must produce identical results");
});

test("supports custom directory with mocks, including money.test.mjs, subdirectories, and exclusions", (t) => {
  const tempDir = fs.mkdtempSync(path.join(tmpdir(), "unit-test-runner-mock-"));
  t.after(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  // Create mock files at root
  fs.writeFileSync(path.join(tempDir, "money.test.mjs"), "// money test");
  fs.writeFileSync(path.join(tempDir, "reliability.test.mjs"), "// reliability test");
  fs.writeFileSync(path.join(tempDir, "dates.test.mjs"), "// dates test");
  fs.writeFileSync(path.join(tempDir, "rendered-html.test.mjs"), "// rendered-html test (excluded)");
  fs.writeFileSync(path.join(tempDir, "api.integration.test.mjs"), "// integration test (excluded)");
  fs.writeFileSync(path.join(tempDir, "helper.mjs"), "// not a test");
  fs.writeFileSync(path.join(tempDir, "readme.txt"), "// text file");

  // Create subdirectories with test files (must NOT be discovered)
  const nestedIntegrationDir = path.join(tempDir, "integration");
  fs.mkdirSync(nestedIntegrationDir, { recursive: true });
  fs.writeFileSync(path.join(nestedIntegrationDir, "database.test.mjs"), "// nested integration test");

  const nestedSubDir = path.join(tempDir, "subfolder");
  fs.mkdirSync(nestedSubDir, { recursive: true });
  fs.writeFileSync(path.join(nestedSubDir, "nested.test.mjs"), "// nested test");

  // Run discovery on mock directory
  const discovered = discoverUnitTests({ testsDir: tempDir });

  const normalize = (p) => p.replace(/\\/g, "/");
  const expectedMoney = normalize(path.join(tempDir, "money.test.mjs"));
  const expectedReliability = normalize(path.join(tempDir, "reliability.test.mjs"));
  const expectedDates = normalize(path.join(tempDir, "dates.test.mjs"));

  // Check expected inclusions
  assert.ok(discovered.includes(expectedMoney), "money.test.mjs must be included");
  assert.ok(discovered.includes(expectedReliability), "reliability.test.mjs must be included");
  assert.ok(discovered.includes(expectedDates), "dates.test.mjs must be included");

  // Check expected exclusions
  assert.equal(
    discovered.some((f) => f.includes("rendered-html")),
    false,
    "rendered-html.test.mjs must be excluded",
  );
  assert.equal(
    discovered.some((f) => f.toLowerCase().includes("integration")),
    false,
    "files with integration in name must be excluded",
  );
  assert.equal(
    discovered.some((f) => f.includes("database.test.mjs")),
    false,
    "subfolder tests/integration/ files must not be included",
  );
  assert.equal(
    discovered.some((f) => f.includes("nested.test.mjs")),
    false,
    "subfolder files must not be included",
  );
  assert.equal(
    discovered.some((f) => f.includes("helper.mjs")),
    false,
    "non-test files must not be included",
  );

  // Check strictly ascending order
  assert.deepEqual(discovered, [expectedDates, expectedMoney, expectedReliability]);

  // Test custom exclusion
  const withCustomExclude = discoverUnitTests({
    testsDir: tempDir,
    exclude: ["money.test.mjs"],
  });
  assert.equal(
    withCustomExclude.includes(expectedMoney),
    false,
    "money.test.mjs must be excluded when specified in exclude",
  );
  assert.ok(
    withCustomExclude.includes(expectedReliability),
    "reliability.test.mjs must remain included",
  );
  assert.ok(
    withCustomExclude.includes(expectedDates),
    "dates.test.mjs must remain included",
  );
});

test("returns empty array when tests directory does not exist", () => {
  const result = discoverUnitTests({ testsDir: "non-existent-directory-xyz-123" });
  assert.deepEqual(result, []);
});

test("exports listUnitTests as an alias for discoverUnitTests and exports DEFAULT_EXCLUDE", () => {
  assert.equal(typeof listUnitTests, "function");
  assert.deepEqual(listUnitTests(), discoverUnitTests());
  assert.ok(Array.isArray(DEFAULT_EXCLUDE));
  assert.ok(DEFAULT_EXCLUDE.includes("rendered-html.test.mjs"));
});
