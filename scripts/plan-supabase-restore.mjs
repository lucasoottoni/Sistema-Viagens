#!/usr/bin/env node

/**
 * scripts/plan-supabase-restore.mjs
 *
 * Offline, read-only and immutable Supabase restore planner.
 *
 * Validates operational backup manifests and payloads, generating a safe,
 * deterministic, 5-step restoration plan without executing any database mutations,
 * network calls, or subprocess writes.
 *
 * Enforces strict security guardrails:
 * 1. Symlink rejection on payloadDir, manifest.json, and every path component.
 * 2. Complete PII redaction: no UUIDs, no emails (even masked), no host/project, no individual object paths.
 * 3. Static restore guidance only: no dynamic shell commands interpolating untrusted manifest data.
 * 4. Strict type, size, and checksum validation without leaking arbitrary manifest content in error messages.
 * 5. Report sanitization against ANSI escape sequences and control characters.
 */

import { createHash } from "node:crypto";
import { constants as fsConstants, createReadStream } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { getReadOnlyNoFollowFlags } from "./backup-crypto.mjs";
import { validateAuthUsersExport } from "./verify-supabase-backup.mjs";

export const RESTORE_PLAN_FORMAT_VERSION = 1;
export const RESTORE_PLAN_KIND = "partiu-restore-plan";
export const REQUIRED_MANIFEST_FORMAT_VERSION = 1;
export const REQUIRED_MANIFEST_KIND = "partiu-operational-backup";

export const MANAGED_SCHEMAS = Object.freeze([
    "auth",
    "storage",
    "vault",
    "realtime",
    "graphql",
    "graphql_public",
    "extensions",
    "pgsodium",
    "pgsodium_masks",
    "supabase_functions",
    "supabase_migrations",
    "pg_catalog",
    "information_schema",
    "cron",
    "net",
    "pg_toast",
]);
const managedSchemaSet = new Set(MANAGED_SCHEMAS);

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

function fail(message) {
  throw new Error(message);
}

/**
 * Validates that an entry is a safe relative path without directory traversal,
 * null bytes, backslashes, newlines, or absolute path markers.
 * Does NOT echo arbitrary untrusted input into error messages.
 *
 * @param {unknown} entry
 * @returns {string}
 */
export function validateSafeManifestPath(entry) {
  if (typeof entry !== "string") {
    fail("Manifesto de backup contém entrada insegura: caminho não é uma string.");
  }
  const trimmed = entry.trim();
  if (
    !trimmed ||
    trimmed !== entry ||
    entry.includes("\0") ||
    entry.includes("\\") ||
    /[\r\n\t]/.test(entry)
  ) {
    fail("Manifesto de backup contém entrada insegura: caminho com caracteres inválidos.");
  }
  if (entry.startsWith("/") || isAbsolute(entry) || /^[a-zA-Z]:/.test(entry)) {
    fail("Manifesto de backup contém entrada insegura: caminho absoluto não permitido.");
  }
  if (entry === "." || entry === ".." || entry.startsWith("./") || entry.endsWith("/")) {
    fail("Manifesto de backup contém entrada insegura: caminho relativo inválido.");
  }
  const segments = entry.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    fail("Manifesto de backup contém entrada insegura: componentes de caminho não permitidos.");
  }
  return entry;
}

/**
 * Legacy compatibility alias for validateSafeManifestPath.
 */
export function assertSafePath(entry) {
  return validateSafeManifestPath(entry);
}

/**
 * Validates that a byte count is a safe, non-negative integer.
 *
 * @param {unknown} val
 * @returns {boolean}
 */
export function isValidByteCount(val) {
  return typeof val === "number" && Number.isSafeInteger(val) && val >= 0;
}

/**
 * Validates that a string is a 64-character lowercase hexadecimal sha256 digest.
 *
 * @param {unknown} val
 * @returns {boolean}
 */
export function isValidSha256(val) {
  return typeof val === "string" && SHA256_HEX_REGEX.test(val);
}

/**
 * Accepts only the ISO timestamp format emitted by the backup creator.
 * Arbitrary manifest strings are never copied into the plan or report.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeCapturedAt(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    return "";
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? value : "";
}

function sumSafeByteCounts(values) {
  let total = 0;
  for (const value of values) {
    if (!isValidByteCount(value) || total > Number.MAX_SAFE_INTEGER - value) {
      fail("Total de bytes inválido ou fora do limite seguro.");
    }
    total += value;
  }
  return total;
}

function validateAuthUsersForPlanning(input) {
  try {
    return validateAuthUsersExport(input);
  } catch {
    // The Auth validator's detailed errors intentionally include user IDs and
    // email values for interactive workflows. A restore plan must not echo them.
    fail("Inventário Auth inválido ou com campos sensíveis proibidos; detalhes omitidos por privacidade.");
  }
}

/**
 * Sanitizes text against ANSI escape codes, control characters, and newlines.
 * Prevents log forging and escape sequence injection in CLI reports.
 *
 * @param {unknown} str
 * @returns {string}
 */
export function sanitizeReportText(str) {
  if (typeof str !== "string") return "";
  return str
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "")
    .replace(/[\x00-\x1f\x7f-\x9f]/g, "")
    .trim();
}

/**
 * Masks an email address to protect PII.
 * Provided for utility/legacy exports; PII is excluded entirely from the restore plan.
 *
 * @param {string} email
 * @returns {string}
 */
export function maskEmail(email) {
  if (typeof email !== "string" || !email.includes("@")) {
    return "***";
  }
  const [localPart, domain] = email.split("@");
  if (!domain) return "***";
  const firstChar = localPart.length > 0 ? localPart[0] : "";
  return `${firstChar}***@${domain}`;
}

/**
 * Verifies that a target path within a payload directory is a regular file and
 * that neither the payload directory nor any component in the path is a symlink.
 * Also verifies realpath boundaries so files cannot escape payloadDir.
 *
 * @param {string} payloadDir
 * @param {string} relativePath
 * @returns {Promise<string>} Fully verified target path
 */
export async function assertSafeRegularFile(payloadDir, relativePath) {
  validateSafeManifestPath(relativePath);

  let baseStat;
  try {
    baseStat = await lstat(payloadDir);
  } catch {
    fail("Não foi possível validar o diretório de payload.");
  }
  if (baseStat.isSymbolicLink()) {
    fail("Diretório de payload não pode ser um symlink.");
  }
  if (!baseStat.isDirectory()) {
    fail("Diretório de payload deve ser um diretório existente.");
  }

  let realBase;
  try {
    realBase = await realpath(payloadDir);
  } catch {
    fail("Não foi possível validar o caminho real do arquivo no payload.");
  }
  let realBaseStat;
  try {
    realBaseStat = await lstat(realBase);
  } catch {
    fail("Não foi possível validar o diretório de payload.");
  }
  if (realBaseStat.isSymbolicLink() || !realBaseStat.isDirectory() || realBaseStat.dev !== baseStat.dev || realBaseStat.ino !== baseStat.ino) {
    fail("Diretório de payload inválido ou substituído.");
  }

  const segments = relativePath.split("/").filter(Boolean);
  let current = payloadDir;

  for (let i = 0; i < segments.length; i++) {
    current = join(current, segments[i]);
    let st;
    try {
      st = await lstat(current);
    } catch (err) {
      if (err.code === "ENOENT") {
        fail("Arquivo ou diretório referenciado no manifesto não foi encontrado no payload.");
      }
      fail("Não foi possível validar a entrada de arquivo no payload.");
    }

    if (st.isSymbolicLink()) {
      fail("Symlink detectado no payload de backup. Symlinks são estritamente proibidos.");
    }

    if (i === segments.length - 1) {
      if (!st.isFile()) {
        fail("Entrada de arquivo no payload deve ser um arquivo regular.");
      }
    } else {
      if (!st.isDirectory()) {
        fail("Componente intermediário do caminho deve ser um diretório.");
      }
    }
  }

  let realTarget;
  try {
    realTarget = await realpath(current);
  } catch {
    fail("Não foi possível validar o caminho real do arquivo no payload.");
  }

  let verifyBaseStat;
  let verifyBaseReal;
  try {
    verifyBaseStat = await lstat(payloadDir);
    verifyBaseReal = await realpath(payloadDir);
  } catch {
    fail("Não foi possível validar o diretório de payload.");
  }
  if (
    verifyBaseStat.dev !== baseStat.dev ||
    verifyBaseStat.ino !== baseStat.ino ||
    verifyBaseReal !== realBase
  ) {
    fail("Diretório de payload foi alterado durante a validação.");
  }

  if (!realTarget.startsWith(realBase + sep) && realTarget !== realBase) {
    fail("Caminho resolvido escapa dos limites do diretório de payload.");
  }

  return current;
}

/**
 * Opens a previously validated payload file without following a final symlink,
 * then confirms that the opened inode still matches the path inside payloadDir.
 * Hashes and reads must use this handle rather than reopening the pathname.
 */
async function openVerifiedPayloadFile(payloadDir, relativePath) {
  let baseStat;
  let baseRealPath;
  try {
    baseStat = await lstat(payloadDir);
    if (baseStat.isSymbolicLink() || !baseStat.isDirectory()) {
      fail("Diretório de payload não pode ser um symlink.");
    }
    baseRealPath = await realpath(payloadDir);
    const realBaseStat = await lstat(baseRealPath);
    if (realBaseStat.dev !== baseStat.dev || realBaseStat.ino !== baseStat.ino) {
      fail("Diretório de payload inválido ou substituído.");
    }
  } catch (err) {
    if (err?.message && (err.message.includes("Diretório de payload") || err.message.includes("Symlink"))) {
      throw err;
    }
    fail("Não foi possível validar o diretório de payload.");
  }

  const filePath = await assertSafeRegularFile(payloadDir, relativePath);
  let handle;
  try {
    const flags = getReadOnlyNoFollowFlags();
    handle = await open(filePath, flags);
    const openedStat = await handle.stat();
    const [currentBaseStat, currentBaseReal, fileRealPath, pathStat] = await Promise.all([
      lstat(payloadDir),
      realpath(payloadDir),
      realpath(filePath),
      lstat(filePath),
    ]);

    if (
      currentBaseStat.dev !== baseStat.dev ||
      currentBaseStat.ino !== baseStat.ino ||
      currentBaseReal !== baseRealPath
    ) {
      fail("Diretório de payload foi substituído durante a validação.");
    }

    const insidePayload = fileRealPath.startsWith(baseRealPath + sep);
    if (
      !openedStat.isFile() ||
      openedStat.nlink !== 1 ||
      pathStat.isSymbolicLink() ||
      !pathStat.isFile() ||
      openedStat.dev !== pathStat.dev ||
      openedStat.ino !== pathStat.ino ||
      !insidePayload
    ) {
      fail("A entrada de arquivo mudou durante a verificação do payload.");
    }
    return handle;
  } catch {
    if (handle) await handle.close().catch(() => {});
    fail("Não foi possível abrir com segurança um arquivo do payload.");
  }
}

async function readVerifiedPayloadFile(payloadDir, relativePath, encoding = "utf8") {
  const handle = await openVerifiedPayloadFile(payloadDir, relativePath);
  try {
    return await handle.readFile(encoding);
  } catch {
    fail("Não foi possível ler com segurança um arquivo do payload.");
  } finally {
    await handle.close().catch(() => {});
  }
}

async function hashVerifiedPayloadFile(payloadDir, relativePath) {
  const handle = await openVerifiedPayloadFile(payloadDir, relativePath);
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      if (bytes > Number.MAX_SAFE_INTEGER - chunk.byteLength) {
        fail("Arquivo do payload excede o limite seguro de tamanho.");
      }
      hash.update(chunk);
      bytes += chunk.byteLength;
    }
  } catch {
    fail("Não foi possível verificar a integridade de um arquivo do payload.");
  } finally {
    await handle.close().catch(() => {});
  }
  return { bytes, sha256: hash.digest("hex") };
}

/**
 * Safely computes bytes count and SHA-256 hex digest of a verified file.
 *
 * @param {string} filePath
 * @returns {Promise<{ bytes: number, sha256: string }>}
 */
export async function sha256File(filePath) {
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    for await (const chunk of createReadStream(filePath)) {
      if (bytes > Number.MAX_SAFE_INTEGER - chunk.byteLength) {
        fail("Arquivo do payload excede o limite seguro de tamanho.");
      }
      hash.update(chunk);
      bytes += chunk.byteLength;
    }
  } catch {
    fail("Não foi possível verificar a integridade de um arquivo do payload.");
  }
  return { bytes, sha256: hash.digest("hex") };
}

/**
 * Validates that a target schema is permitted and not a Supabase-managed schema.
 *
 * @param {string} schema
 */
export function validateSchemaTarget(schema) {
  if (typeof schema !== "string") {
    fail("Schema de destino inválido: esperado uma string.");
  }
  const normalized = schema.trim().toLowerCase();
  if (managedSchemaSet.has(normalized)) {
    fail(
      "Tentativa de restaurar no schema gerenciado é proibida. " +
        `Schemas gerenciados pelo Supabase devem ser administrados pela plataforma e não restaurados diretamente via dump.`
    );
  }
}

/**
 * Validates manifest format, version, types, sizes, checksums, and entry path safety.
 * Does not dump arbitrary manifest data into error messages.
 *
 * @param {Record<string, any>} manifest
 */
export function validateManifestStructure(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    fail("Manifesto de backup incompatível: esperado um objeto JSON válido.");
  }

  if (
    typeof manifest.formatVersion !== "number" ||
    !Number.isInteger(manifest.formatVersion) ||
    manifest.formatVersion !== REQUIRED_MANIFEST_FORMAT_VERSION
  ) {
    fail(
      `Versão de manifesto incompatível (esperada: ${REQUIRED_MANIFEST_FORMAT_VERSION}).`
    );
  }

  if (typeof manifest.kind !== "string" || manifest.kind !== REQUIRED_MANIFEST_KIND) {
    fail(
      `Tipo de manifesto incompatível (esperado: "${REQUIRED_MANIFEST_KIND}").`
    );
  }

  // Validate database entry
  if (
    !manifest.database ||
    typeof manifest.database !== "object" ||
    Array.isArray(manifest.database)
  ) {
    fail("Manifesto de backup incompatível: seção 'database' ausente ou inválida.");
  }
  validateSafeManifestPath(manifest.database.file);
  if (!isValidByteCount(manifest.database.bytes)) {
    fail("Manifesto de backup contém tamanho em bytes inválido na seção database.");
  }
  if (!isValidSha256(manifest.database.sha256)) {
    fail("Manifesto de backup contém checksum SHA-256 inválido na seção database.");
  }

  // Validate auth entry
  if (
    !manifest.auth ||
    typeof manifest.auth !== "object" ||
    Array.isArray(manifest.auth)
  ) {
    fail("Manifesto de backup incompatível: seção 'auth' ausente ou inválida.");
  }
  validateSafeManifestPath(manifest.auth.file);
  if (!isValidByteCount(manifest.auth.bytes)) {
    fail("Manifesto de backup contém tamanho em bytes inválido na seção auth.");
  }
  if (!isValidSha256(manifest.auth.sha256)) {
    fail("Manifesto de backup contém checksum SHA-256 inválido na seção auth.");
  }
  if (manifest.auth.count !== undefined) {
    if (
      typeof manifest.auth.count !== "number" ||
      !Number.isSafeInteger(manifest.auth.count) ||
      manifest.auth.count < 0
    ) {
      fail("Manifesto de backup contém contagem de usuários inválida na seção auth.");
    }
  }

  // Validate migrations entries
  if (!Array.isArray(manifest.migrations)) {
    fail("Manifesto de backup incompatível: seção 'migrations' deve ser um array.");
  }
  for (let i = 0; i < manifest.migrations.length; i++) {
    const migration = manifest.migrations[i];
    if (!migration || typeof migration !== "object" || Array.isArray(migration)) {
      fail(`Manifesto de backup incompatível: migration no índice ${i} inválida.`);
    }
    validateSafeManifestPath(migration.file);
    if (!isValidByteCount(migration.bytes)) {
      fail(`Manifesto de backup contém tamanho em bytes inválido em migration.`);
    }
    if (!isValidSha256(migration.sha256)) {
      fail(`Manifesto de backup contém checksum SHA-256 inválido em migration.`);
    }
  }

  // Validate storage entries
  if (!Array.isArray(manifest.storage)) {
    fail("Manifesto de backup incompatível: seção 'storage' deve ser um array.");
  }
  for (let b = 0; b < manifest.storage.length; b++) {
    const bucket = manifest.storage[b];
    if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) {
      fail(`Manifesto de backup incompatível: bucket de storage no índice ${b} inválido.`);
    }
    if (typeof bucket.id !== "string" || !bucket.id.trim()) {
      fail(`Manifesto de backup incompatível: bucket de storage com identificador inválido.`);
    }
    if (typeof bucket.name !== "string" || !bucket.name.trim()) {
      fail(`Manifesto de backup incompatível: bucket de storage com nome inválido.`);
    }
    if (typeof bucket.public !== "boolean") {
      fail("Manifesto de backup contém visibilidade inválida em bucket de storage.");
    }
    if (!Array.isArray(bucket.objects)) {
      fail(`Manifesto de backup incompatível: objetos do bucket de storage devem ser um array.`);
    }
    for (let o = 0; o < bucket.objects.length; o++) {
      const obj = bucket.objects[o];
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        fail(`Manifesto de backup incompatível: objeto no índice ${o} do bucket inválido.`);
      }
      validateSafeManifestPath(obj.archiveFile);
      if (!isValidByteCount(obj.bytes)) {
        fail(`Manifesto de backup contém tamanho em bytes inválido em objeto de storage.`);
      }
      if (!isValidSha256(obj.sha256)) {
        fail(`Manifesto de backup contém checksum SHA-256 inválido em objeto de storage.`);
      }
    }
  }
}

/**
 * Builds an offline, safe, deterministic restore plan.
 * Redacts all PII and sensitive infrastructure data.
 *
 * @param {string|Record<string, any>} input Directory path containing payload OR manifest object.
 * @param {Record<string, any>} [options={}]
 * @returns {Promise<Record<string, any>>}
 */
export async function buildRestorePlan(input, options = {}) {
  // Validate allowed / target schemas if explicitly supplied
  if (options.targetSchema) {
    validateSchemaTarget(options.targetSchema);
  }
  if (Array.isArray(options.targetSchemas)) {
    for (const schema of options.targetSchemas) {
      validateSchemaTarget(schema);
    }
  }
  if (Array.isArray(options.allowedSchemas)) {
    for (const schema of options.allowedSchemas) {
      validateSchemaTarget(schema);
    }
  }

  let payloadDir = null;
  let rawManifest = null;

  if (typeof input === "string") {
    payloadDir = resolve(input);

    // 1. Verify payloadDir is not a symlink
    let dirStat;
    try {
      dirStat = await lstat(payloadDir);
    } catch {
      fail("Não foi possível acessar o diretório de payload informado.");
    }
    if (dirStat.isSymbolicLink()) {
      fail("Diretório de payload é um symlink. Symlinks são estritamente proibidos.");
    }
    if (!dirStat.isDirectory()) {
      fail("Diretório de payload deve ser um diretório existente.");
    }

    // 2. Verify manifest.json is not a symlink and is a regular file
    const manifestPath = join(payloadDir, "manifest.json");
    let manifestStat;
    try {
      manifestStat = await lstat(manifestPath);
    } catch {
      fail("Não foi possível localizar o manifesto no diretório de payload.");
    }
    if (manifestStat.isSymbolicLink()) {
      fail("Arquivo manifest.json é um symlink. Symlinks são estritamente proibidos.");
    }
    if (!manifestStat.isFile()) {
      fail("Arquivo manifest.json deve ser um arquivo regular.");
    }

    // Verify realpath boundary
    let realBase;
    let realManifest;
    try {
      realBase = await realpath(payloadDir);
      realManifest = await realpath(manifestPath);
    } catch {
      fail("Não foi possível validar o caminho real do manifesto de backup.");
    }
    if (!realManifest.startsWith(realBase + sep) && realManifest !== realBase) {
      fail("Arquivo manifest.json escapa dos limites do diretório de payload.");
    }

    let content;
    try {
      content = await readVerifiedPayloadFile(payloadDir, "manifest.json", "utf8");
    } catch {
      fail("Não foi possível ler o manifesto do diretório de payload.");
    }
    try {
      rawManifest = JSON.parse(content);
    } catch {
      fail("O manifesto do diretório de payload não contém JSON válido.");
    }
  } else if (input && typeof input === "object") {
    rawManifest = input;
    if (options.payloadDir) {
      payloadDir = resolve(options.payloadDir);
    }
  } else {
    fail("Entrada inválida para buildRestorePlan: esperado caminho de diretório ou objeto de manifesto.");
  }

  // Ensure input immutability: deep-clone the manifest before any inspection
  const manifest = structuredClone(rawManifest);

  // Validate manifest structure, types, checksums, and entry path safety
  validateManifestStructure(manifest);

  // If a payload directory is provided, verify on-disk checksums and lengths
  let authUserCount = null;
  let authInventoryVerified = false;
  if (payloadDir) {
    // 1. Verify database dump (symlinks checked before reading/hashing)
    const dbActual = await hashVerifiedPayloadFile(payloadDir, manifest.database.file);
    if (
      dbActual.bytes !== manifest.database.bytes ||
      dbActual.sha256 !== manifest.database.sha256
    ) {
      fail("Checksum do dump do banco não confere.");
    }

    // 2. Verify auth inventory (symlinks checked before reading/hashing)
    const authActual = await hashVerifiedPayloadFile(payloadDir, manifest.auth.file);
    if (
      authActual.bytes !== manifest.auth.bytes ||
      authActual.sha256 !== manifest.auth.sha256
    ) {
      fail("Checksum do inventário Auth não confere.");
    }
    let authContent;
    try {
      authContent = await readVerifiedPayloadFile(payloadDir, manifest.auth.file, "utf8");
    } catch {
      fail("Não foi possível ler o inventário Auth do payload.");
    }
    const validatedAuth = validateAuthUsersForPlanning(authContent);
    if (validatedAuth && Array.isArray(validatedAuth.users)) {
      authUserCount = validatedAuth.users.length;
      authInventoryVerified = true;
    }

    // 3. Verify migrations (symlinks checked before reading/hashing)
    for (const migration of manifest.migrations) {
      const migActual = await hashVerifiedPayloadFile(payloadDir, migration.file);
      if (
        migActual.bytes !== migration.bytes ||
        migActual.sha256 !== migration.sha256
      ) {
        fail(`Checksum da migration não confere.`);
      }
    }

    // 4. Verify storage files (symlinks checked before reading/hashing)
    for (const bucket of manifest.storage) {
      for (const obj of bucket.objects) {
        const objActual = await hashVerifiedPayloadFile(payloadDir, obj.archiveFile);
        if (
          objActual.bytes !== obj.bytes ||
          objActual.sha256 !== obj.sha256
        ) {
          fail(`Checksum do objeto de storage não confere.`);
        }
      }
    }
  } else if (options.authUsers) {
    const validatedAuth = validateAuthUsersForPlanning(options.authUsers);
    if (validatedAuth && Array.isArray(validatedAuth.users)) {
      authUserCount = validatedAuth.users.length;
      authInventoryVerified = true;
    }
  }

  // --- ETAPA 1: Linha de base e migrations ---
  const backupMigrationFiles = manifest.migrations.map((m) => m.file);
  const targetMigrations = options.targetMigrations
    ? (Array.isArray(options.targetMigrations)
        ? options.targetMigrations
        : []
      ).map((m) => (typeof m === "string" ? m : m?.file ?? String(m)))
    : [];

  const missingInTarget = [];
  const targetHasExtra = [];

  if (targetMigrations.length > 0) {
    const targetSet = new Set(targetMigrations);
    const backupSet = new Set(backupMigrationFiles);

    for (const file of backupMigrationFiles) {
      if (!targetSet.has(file)) missingInTarget.push(file);
    }
    for (const file of targetMigrations) {
      if (!backupSet.has(file)) targetHasExtra.push(file);
    }
  }

  let orderDivergence = false;
  if (targetMigrations.length > 0 && missingInTarget.length === 0 && targetHasExtra.length === 0) {
    for (let i = 0; i < backupMigrationFiles.length; i++) {
      if (backupMigrationFiles[i] !== targetMigrations[i]) {
        orderDivergence = true;
        break;
      }
    }
  }

  const step1_migrations = {
    title: "Etapa 1 — Linha de base e migrations",
    count: backupMigrationFiles.length,
    targetComparisonProvided: targetMigrations.length > 0,
    missingInTargetCount: missingInTarget.length,
    targetHasExtraCount: targetHasExtra.length,
    orderDivergence,
    status:
      targetMigrations.length === 0
        ? "unverified_target"
        : missingInTarget.length > 0 || orderDivergence
        ? "divergent"
        : targetHasExtra.length > 0
        ? "target_ahead"
        : "compatible",
    guidance:
      "As migrations do backup devem ser validadas contra o banco alvo. " +
      "Caso o banco alvo não possua todas as migrations do backup, aplique as migrations pendentes antes de prosseguir com os dados relacionais.",
  };

  // --- ETAPA 2: Banco de dados relacional ---
  // Static guidance only: no dynamic executable shell command interpolating untrusted manifest data
  const step2_database = {
    title: "Etapa 2 — Banco de dados relacional",
    bytes: manifest.database.bytes,
    payloadIntegrityVerified: Boolean(payloadDir),
    targetSchema: "public",
    prohibitedSchemas: [...MANAGED_SCHEMAS],
    staticRestoreGuidance: {
      tool: "pg_restore",
      requiredFlags: [
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-privileges",
        "--schema=public",
      ],
      placeholderArgument: "<caminho_local_do_dump_verificado>",
      executionNote:
        "Não execute comandos copiados diretamente de strings do manifesto. " +
        "Passe os argumentos como array em subprocessos sem shell ou execute pg_restore informando manualmente as flags estáticas e o caminho local verificado.",
    },
    safetyRules: [
      "A restauração é estritamente limitada ao schema 'public'.",
      "É proibido restaurar ou modificar schemas gerenciados (auth, storage, vault, extensions, realtime).",
      "A restauração deve ser realizada sem sobrescrever proprietários ou privilégios de sistema.",
    ],
  };

  // --- ETAPA 3: Usuários de autenticação ---
  // Redacted: only aggregated count; no UUIDs, no uuidMap, no emails (even masked)
  const step3_auth_users = {
    title: "Etapa 3 — Usuários de autenticação",
    userCount: authUserCount,
    inventoryCountVerified: authInventoryVerified,
    passwordRecoveryRequired: true,
    securityNote:
      "Por design de segurança, senhas, hashes e tokens de sessão não são exportados no backup. " +
      "Após a recriação das contas no serviço Auth alvo, os usuários deverão receber um convite ou link de recuperação (magic link / password reset). " +
      "Identificadores de usuário (UUIDs), e-mails e mapeamentos são omitidos do plano e do relatório para proteção de privacidade.",
  };

  // --- ETAPA 4: Arquivos do Storage ---
  // Redacted: aggregated bucket counts and sizes only; no individual object paths or archiveFiles
  const totalStorageBytes = sumSafeByteCounts(
    manifest.storage.flatMap((bucket) => bucket.objects.map((object) => object.bytes))
  );
  const totalStorageObjects = manifest.storage.reduce((total, bucket) => total + bucket.objects.length, 0);

  const step4_storage = {
    title: "Etapa 4 — Arquivos do Storage",
    bucketCount: manifest.storage.length,
    totalObjects: totalStorageObjects,
    totalBytes: totalStorageBytes,
    payloadIntegrityVerified: Boolean(payloadDir),
    reconciliationGuidance:
      "Os arquivos devem ser restaurados para seus respectivos buckets preservando os caminhos e tipos MIME. " +
      "Os registros de metadados em public.booking_attachments e public.shopping_items devem ser reconciliados para garantir consistência referencial.",
  };

  // --- ETAPA 5: Verificação e pós-restauração ---
  const step5_post_restore = {
    title: "Etapa 5 — Verificação e pós-restauração",
    verificationChecklist: [
      {
        check: "Validação de contagem de linhas",
        description:
          "Conferir a contagem de registros em public.trips, public.trip_members, public.bookings, public.itinerary_items e public.shopping_items.",
      },
      {
        check: "Integridade de chaves estrangeiras de Auth",
        description:
          "Verificar se não existem registros em trips ou trip_members apontando para UUIDs não remapeados ou inexistentes.",
      },
      {
        check: "Conformidade e aplicação de RLS",
        description:
          "Garantir que Row Level Security (RLS) permaneça ATIVADO em todas as tabelas públicas e que as políticas limitem acessos estritamente aos membros autorizados.",
      },
      {
        check: "Validação de sincronização de Storage",
        description:
          "Executar checagens de integridade referencial de anexos de reserva e imagens de compras, garantindo ausência de órfãos no bucket ou metadados sem arquivo.",
      },
      {
        check: "Teste operacional em stack descartável",
        description:
          "Nenhuma restauração deve ser realizada em produção sem homologação prévia bem-sucedida em ambiente local descartável.",
      },
    ],
  };

  return {
    formatVersion: RESTORE_PLAN_FORMAT_VERSION,
    kind: RESTORE_PLAN_KIND,
    createdAt: new Date().toISOString(),
    sourceBackup: {
      capturedAt: normalizeCapturedAt(manifest.capturedAt),
      databaseBytes: manifest.database.bytes,
      authCount: authUserCount,
      migrationCount: manifest.migrations.length,
      storageBucketCount: manifest.storage.length,
      storageObjectCount: totalStorageObjects,
    },
    steps: {
      step1_migrations,
      step2_database,
      step3_auth_users,
      step4_storage,
      step5_post_restore,
    },
    limitations: [
      "Senhas, hashes e tokens de sessão não são restaurados (exige redefinição de senha ou magic link pelos usuários).",
      "A restauração do banco é estritamente limitada ao schema public; schemas gerenciados pelo Supabase (auth, storage, vault) não devem ser sobrescritos.",
      "As chaves estrangeiras que apontam para auth.users devem ser atualizadas para as novas contas criadas no Auth alvo.",
    ],
  };
}

/**
 * Formats a restore plan into an informative text report without leaking PII,
 * raw SQL, individual object paths, or executable shell commands.
 * Sanitizes against ANSI escape sequences and control characters.
 *
 * @param {Record<string, any>} plan
 * @returns {string}
 */
export function formatRestorePlanReport(plan) {
  if (
    !plan ||
    typeof plan !== "object" ||
    plan.formatVersion !== RESTORE_PLAN_FORMAT_VERSION ||
    plan.kind !== RESTORE_PLAN_KIND
  ) {
    fail("Plano de restauração inválido.");
  }
  const steps = plan.steps && typeof plan.steps === "object" ? plan.steps : {};
  const migrations = steps.step1_migrations && typeof steps.step1_migrations === "object"
    ? steps.step1_migrations
    : {};
  const database = steps.step2_database && typeof steps.step2_database === "object"
    ? steps.step2_database
    : {};
  const auth = steps.step3_auth_users && typeof steps.step3_auth_users === "object"
    ? steps.step3_auth_users
    : {};
  const storage = steps.step4_storage && typeof steps.step4_storage === "object"
    ? steps.step4_storage
    : {};
  const count = (value) => Number.isSafeInteger(value) && value >= 0 ? String(value) : "não verificado";
  const verified = (value) => value === true ? "Sim" : "Não (somente manifesto)";
  const migrationStatuses = {
    unverified_target: "Alvo sem comparação",
    divergent: "Divergente",
    target_ahead: "Alvo à frente",
    compatible: "Compatível",
  };
  const migrationStatus = migrationStatuses[migrations.status] ?? "Não verificado";
  const createdAt = normalizeCapturedAt(plan.createdAt) || "não disponível";
  const capturedAt = normalizeCapturedAt(plan.sourceBackup?.capturedAt);
  const lines = [];
  lines.push("================================================================================");
  lines.push("            PLANO DE RESTAURAÇÃO DE BACKUP — PARTIU OPERATIONAL");
  lines.push("================================================================================");
  lines.push(`Gerado em: ${createdAt}`);
  if (capturedAt) {
    lines.push(`Backup capturado em: ${capturedAt}`);
  }
  lines.push("");

  // Step 1
  lines.push("[1] Etapa 1 — Linha de base e migrations");
  lines.push(`    - Total de migrations no backup: ${count(migrations.count)}`);
  lines.push(`    - Status de compatibilidade: ${migrationStatus}`);
  if (Number.isSafeInteger(migrations.missingInTargetCount) && migrations.missingInTargetCount > 0) {
    lines.push(`    - ALERTA: ${count(migrations.missingInTargetCount)} migration(s) ausentes no alvo (nomes omitidos por privacidade).`);
  }
  if (Number.isSafeInteger(migrations.targetHasExtraCount) && migrations.targetHasExtraCount > 0) {
    lines.push(`    - Migrations adicionais no alvo: ${count(migrations.targetHasExtraCount)} (nomes omitidos por privacidade).`);
  }
  lines.push("    - Orientações: valide as migrations do backup contra o banco alvo e aplique as pendentes antes dos dados relacionais.");
  lines.push("");

  // Step 2
  lines.push("[2] Etapa 2 — Banco de dados relacional");
  lines.push(`    - Dump relacional: ${count(database.bytes)} bytes`);
  lines.push(`    - Integridade do payload verificada: ${verified(database.payloadIntegrityVerified)}`);
  lines.push("    - Schema alvo restrito: public");
  lines.push("    - Ferramenta prevista: pg_restore (orientação, não executar a partir deste relatório)");
  lines.push("    - Flags estáticas obrigatórias: --clean --if-exists --no-owner --no-privileges --schema=public");
  lines.push("    - Argumento de entrada: <caminho_local_do_dump_verificado>");
  lines.push("    - Orientação de execução: passe argumentos como array sem shell e use somente o dump local verificado.");
  lines.push("    - Regras de segurança:");
  lines.push("        * A restauração é estritamente limitada ao schema public.");
  lines.push("        * Não sobrescreva schemas gerenciados pelo Supabase.");
  lines.push("        * Não sobrescreva proprietários ou privilégios de sistema.");
  lines.push("");

  // Step 3
  lines.push("[3] Etapa 3 — Usuários de autenticação");
  const authCount = auth.inventoryCountVerified === true ? count(auth.userCount) : "não verificada";
  lines.push(`    - Total de usuários no inventário: ${authCount}`);
  lines.push(`    - Integridade do inventário Auth verificada: ${verified(auth.inventoryCountVerified)}`);
  lines.push(`    - Reatribuição de credenciais: Obrigatória (contas deverão receber convite ou magic link / redefinição de senha).`);
  lines.push(`    - Privacidade: Identificadores (UUIDs) e e-mails foram omitidos do relatório.`);
  lines.push("    - Nota de segurança: senhas, hashes e tokens não são exportados; usuários precisarão recuperar o acesso.");
  lines.push("");

  // Step 4
  lines.push("[4] Etapa 4 — Arquivos do Storage");
  lines.push(`    - Buckets envolvidos: ${count(storage.bucketCount)}`);
  lines.push(`    - Total de objetos: ${count(storage.totalObjects)} (${count(storage.totalBytes)} bytes)`);
  lines.push(`    - Integridade do payload verificada: ${verified(storage.payloadIntegrityVerified)}`);
  lines.push("    - Orientações: preserve caminhos e tipos MIME; reconcilie anexos e imagens com os metadados relacionais.");
  lines.push("");

  // Step 5
  lines.push("[5] Etapa 5 — Verificação e pós-restauração");
  lines.push("    - Checklist pós-restauração:");
  lines.push("        [ ] Conferir contagens das tabelas de viagens, membros, reservas, roteiro e compras.");
  lines.push("        [ ] Verificar referências a auth.users após remapeamento.");
  lines.push("        [ ] Confirmar RLS e permissões dos papéis de colaboração.");
  lines.push("        [ ] Conferir anexos e imagens no Storage contra seus metadados.");
  lines.push("        [ ] Homologar em stack descartável antes de qualquer produção.");
  lines.push("");

  lines.push("--------------------------------------------------------------------------------");
  lines.push("LIMITAÇÕES OPERACIONAIS:");
  lines.push("  * Senhas, hashes e tokens não são restaurados; os usuários precisam redefinir a senha ou receber magic link.");
  lines.push("  * A restauração é limitada ao schema public; schemas gerenciados não devem ser sobrescritos.");
  lines.push("  * Chaves estrangeiras para auth.users precisam apontar às contas recriadas no destino.");
  lines.push("================================================================================");

  return lines.join("\n");
}

// CLI Execution Handler
async function main() {
  const argv = process.argv.slice(2);
  let inputDir = "";
  let jsonMode = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--input" && argv[i + 1]) {
      inputDir = argv[++i];
    } else if (arg === "--json") {
      jsonMode = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`Uso: node scripts/plan-supabase-restore.mjs --input <diretório-payload> [--json]

Gera um plano determinístico, seguro e somente-leitura para restauração de backup do Supabase.
Não realiza nenhuma alteração no banco de dados ou no Storage.`);
      process.exit(0);
    }
  }

  if (!inputDir) {
    fail("Informe o diretório do payload de backup com --input.");
  }

  const plan = await buildRestorePlan(inputDir);
  if (jsonMode) {
    console.log(JSON.stringify(plan, null, 2));
  } else {
    console.log(formatRestorePlanReport(plan));
  }
}

const isDirectExecution = Boolean(
  process.argv[1] &&
    (resolve(process.argv[1]) === fileURLToPath(import.meta.url) ||
      import.meta.url === `file://${resolve(process.argv[1])}`)
);

if (isDirectExecution) {
  main().catch((err) => {
    console.error(`Erro ao planejar restauração: ${err.message}`);
    process.exit(1);
  });
}
