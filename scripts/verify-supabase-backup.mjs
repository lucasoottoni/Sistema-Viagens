#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { constants as fsConstants, createReadStream } from "node:fs";
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decryptArchive, getReadOnlyNoFollowFlags, readBackupHeader } from "./backup-crypto.mjs";

function fail(message) {
  throw new Error(message);
}

export function sanitizeErrorMessage(message) {
  if (typeof message !== "string") return String(message ?? "");
  return message
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[URL removida]")
    .replace(/https?:\/\/\S+/gi, "[URL removida]")
    .replace(/ey[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[TOKEN removido]")
    .replace(/\b(?:bearer|token|key)\s+[a-zA-Z0-9_\-\.]+/gi, "[TOKEN removido]")
    .replace(/[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/g, "[EMAIL removido]");
}

function parseArgs(argv) {
  const args = { input: "", passphraseFile: "" };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--input") args.input = argv[++index] ?? fail("--input precisa receber um arquivo.");
    else if (value === "--passphrase-file") args.passphraseFile = argv[++index] ?? fail("--passphrase-file precisa receber um caminho.");
    else if (value === "--help" || value === "-h") {
      console.log(`Uso: node scripts/verify-supabase-backup.mjs --input <arquivo> [--passphrase-file <arquivo>]

A passphrase também pode ser informada por PARTIU_BACKUP_PASSPHRASE. O verificador
descriptografa em diretório temporário, valida o manifesto e todos os SHA-256 e
remove o conteúdo restaurado ao terminar; ele não restaura nada no banco.`);
      process.exit(0);
    } else fail(`Opção desconhecida: ${value}`);
  }
  if (!args.input) fail("Informe --input.");
  return args;
}

async function passphrase(args) {
  if (args.passphraseFile) return (await readFile(resolve(args.passphraseFile), "utf8")).trim();
  return process.env.PARTIU_BACKUP_PASSPHRASE?.trim() ?? "";
}

async function sha256File(path) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.byteLength;
  }
  return { bytes, sha256: hash.digest("hex") };
}

export function assertSafePath(entry) {
  if (typeof entry !== "string") {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  const trimmed = entry.trim();
  if (!trimmed) {
    fail("O backup contém entrada insegura: caminho vazio");
  }
  if (entry.includes("\0") || entry.includes("\\") || /[\r\n\t]/.test(entry) || entry !== trimmed) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  if (entry.startsWith("/") || isAbsolute(entry) || /^[a-zA-Z]:/.test(entry)) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  if (entry === "." || entry === "./" || entry === "..") {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  let normalized = entry;
  if (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  if (!normalized || normalized.startsWith("/")) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  if (normalized.endsWith("/")) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  return normalized;
}

export function ensureSafeArchiveEntry(entry) {
  if (typeof entry !== "string") {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  const trimmed = entry.trim();
  if (!trimmed) {
    fail("O backup contém entrada insegura: caminho vazio");
  }
  if (entry.includes("\0") || entry.includes("\\") || /[\r\n\t]/.test(entry) || entry !== trimmed) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  if (entry.startsWith("/") || isAbsolute(entry) || /^[a-zA-Z]:/.test(entry)) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  if (entry === "." || entry === "./") return "";
  if (entry === "..") {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  let normalized = entry;
  if (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  if (!normalized || normalized.startsWith("/")) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  const cleanForSegments = normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  const segments = cleanForSegments.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  return normalized;
}

export function resolveSafePath(baseDir, entry) {
  const safe = assertSafePath(entry);
  const target = resolve(baseDir, safe);
  const rel = relative(baseDir, target);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    fail(`O backup contém entrada insegura: ${entry}`);
  }
  return target;
}

function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: childEnv(), stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", (error) => reject(new Error(`${command} indisponível: ${error.message}`)));
    child.once("close", (code) => code === 0
      ? resolvePromise(stdout)
      : reject(new Error(`${options.label ?? command} falhou${stderr.trim() ? `: ${sanitizeErrorMessage(stderr.trim())}` : ""}`)));
  });
}

export function childEnv(overrides = {}) {
  const env = { ...process.env, ...overrides };
  for (const name of [
    "PARTIU_BACKUP_DATABASE_URL",
    "PARTIU_BACKUP_SERVICE_ROLE_KEY",
    "PARTIU_BACKUP_PASSPHRASE",
    "PARTIU_BACKUP_PASSPHRASE_FILE",
  ]) delete env[name];
  return env;
}

const MANAGED_SCHEMAS = new Set([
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

const ALLOWED_SEARCH_PATH_SCHEMAS = new Set(["public", "pg_catalog", "pg_temp"]);

const MANAGED_SYSTEM_ROLES = new Set([
  "postgres",
  "supabase_admin",
  "authenticator",
  "anon",
  "authenticated",
  "service_role",
  "supabase_auth_admin",
  "supabase_storage_admin",
  "supabase_replication_admin",
]);

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function stripComments(sql) {
  let i = 0;
  const len = sql.length;
  let result = "";

  while (i < len) {
    if (sql[i] === "-" && sql[i + 1] === "-") {
      i += 2;
      while (i < len && sql[i] !== "\n" && sql[i] !== "\r") {
        i++;
      }
      result += "\n";
      continue;
    }

    if (sql[i] === "/" && sql[i + 1] === "*") {
      i += 2;
      let depth = 1;
      while (i < len && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      result += " ";
      continue;
    }

    result += sql[i];
    i++;
  }
  return result;
}

function stripStringLiterals(sql) {
  let i = 0;
  const len = sql.length;
  let result = "";

  while (i < len) {
    if (sql[i] === "'" || ((sql[i] === "e" || sql[i] === "E") && sql[i + 1] === "'")) {
      if (sql[i] === "e" || sql[i] === "E") i++;
      i++;
      result += " '' ";
      while (i < len) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
          } else {
            i++;
            break;
          }
        } else if (sql[i] === "\\") {
          i += 2;
        } else {
          i++;
        }
      }
      continue;
    }

    if (sql[i] === "$") {
      const match = sql.slice(i).match(/^\$([a-zA-Z0-9_]*)\$/);
      if (match) {
        const tag = match[0];
        i += tag.length;
        const closeIdx = sql.indexOf(tag, i);
        if (closeIdx !== -1) {
          i = closeIdx + tag.length;
          result += " '' ";
          continue;
        }
      }
    }

    result += sql[i];
    i++;
  }
  return result;
}

export function validateDumpSqlSecurity(sqlContent) {
  if (typeof sqlContent !== "string") {
    fail("Conteúdo SQL inválido: esperado uma string.");
  }
  const trimmed = sqlContent.trim();
  if (!trimmed) {
    fail("Dump SQL vazio ou inválido.");
  }

  const noComments = stripComments(sqlContent);

  // Inspeciona tentativas de alterar search_path via set_config
  const setConfigMatches = noComments.matchAll(/set_config\(\s*'search_path'\s*,\s*'([^']*)'/gi);
  for (const m of setConfigMatches) {
    const paths = m[1].split(",");
    for (const p of paths) {
      const clean = p.trim().replace(/^["']|["']$/g, "").toLowerCase();
      if (clean && !ALLOWED_SEARCH_PATH_SCHEMAS.has(clean) && MANAGED_SCHEMAS.has(clean)) {
        fail(`Comando SQL perigoso detectado no dump: tentativa de alterar search_path para o schema gerenciado "${clean}".`);
      }
    }
  }

  // Inspeciona tentativas de alterar role de sessão para roles gerenciadas
  const setRoleMatches = noComments.matchAll(/\b(?:SET\s+ROLE|SET\s+SESSION\s+AUTHORIZATION)\s+(?:TO\s+|=)?\s*["']?([a-zA-Z0-9_]+)["']?/gi);
  for (const m of setRoleMatches) {
    const role = m[1].toLowerCase();
    if (MANAGED_SYSTEM_ROLES.has(role)) {
      fail(`Comando SQL perigoso detectado no dump: tentativa de alterar role de sessão para a role gerenciada "${role}".`);
    }
  }

  const sanitized = stripStringLiterals(noComments);
  const statements = sanitized.split(";").map((stmt) => stmt.trim()).filter(Boolean);

  if (statements.length === 0) {
    fail("Dump SQL não contém instruções válidas.");
  }

  for (const rawStmt of statements) {
    const stmt = rawStmt.replace(/\s+/g, " ");

    if (/COPY\s+.*\s+FROM\s+PROGRAM/i.test(stmt)) {
      fail("Comando SQL perigoso detectado no dump: execução de programas externos via COPY FROM PROGRAM.");
    }

    if (/^ALTER\s+SYSTEM\b/i.test(stmt)) {
      fail("Comando SQL perigoso detectado no dump: modificação de parâmetros do sistema via ALTER SYSTEM.");
    }

    const roleMatch = stmt.match(/^(?:ALTER|DROP|CREATE)\s+(?:ROLE|USER)\s+["']?([a-zA-Z0-9_]+)["']?/i);
    if (roleMatch) {
      const role = roleMatch[1].toLowerCase();
      if (MANAGED_SYSTEM_ROLES.has(role)) {
        fail(`Comando SQL perigoso detectado no dump: tentativa de alterar ou remover a role gerenciada "${role}".`);
      }
    }

    if (/^(?:DROP|ALTER)\s+EXTENSION\b/i.test(stmt)) {
      fail("Comando SQL perigoso detectado no dump: tentativa de alterar ou remover extensão gerenciada.");
    }

    const schemaMatch = stmt.match(/^(?:DROP|ALTER|CREATE)\s+SCHEMA\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?([^\s;]+)/i);
    if (schemaMatch) {
      const rawSchemas = schemaMatch[1].split(",");
      for (const raw of rawSchemas) {
        const clean = raw.trim().replace(/^["']|["']$/g, "").toLowerCase();
        if (MANAGED_SCHEMAS.has(clean)) {
          fail(`Comando SQL perigoso detectado no dump: tentativa de alterar, criar ou remover o schema gerenciado "${clean}".`);
        }
      }
    }

    const setSearchPathMatch = stmt.match(/^SET\s+search_path\s*(?:TO|=)\s*(.+)/i);
    if (setSearchPathMatch) {
      const paths = setSearchPathMatch[1].split(",");
      for (const p of paths) {
        const clean = p.trim().replace(/^["']|["']$/g, "").toLowerCase();
        if (clean && !ALLOWED_SEARCH_PATH_SCHEMAS.has(clean) && MANAGED_SCHEMAS.has(clean)) {
          fail(`Comando SQL perigoso detectado no dump: tentativa de alterar search_path para o schema gerenciado "${clean}".`);
        }
      }
    }

    const ddlMatch = stmt.match(
      /^(DROP\s+(?:TABLE|VIEW|MATERIALIZED\s+VIEW|FUNCTION|ROUTINE|PROCEDURE|TRIGGER|SEQUENCE|TYPE|INDEX|RULE)|ALTER\s+(?:TABLE|VIEW|MATERIALIZED\s+VIEW|FUNCTION|ROUTINE|PROCEDURE|TRIGGER|SEQUENCE|TYPE|INDEX|RULE)|CREATE(?:\s+OR\s+REPLACE)?\s+(?:TABLE|VIEW|MATERIALIZED\s+VIEW|FUNCTION|ROUTINE|PROCEDURE|TRIGGER|SEQUENCE|TYPE|INDEX|RULE))\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:ONLY\s+)?["']?([a-zA-Z0-9_]+)["']?\s*\.\s*["']?([a-zA-Z0-9_]+)["']?/i
    );
    if (ddlMatch) {
      const command = ddlMatch[1].toUpperCase();
      const schema = ddlMatch[2].toLowerCase();
      const objectName = ddlMatch[3];
      if (MANAGED_SCHEMAS.has(schema)) {
        fail(`Comando SQL perigoso detectado no dump: instrução ${command} afeta o objeto "${schema}.${objectName}" no schema gerenciado.`);
      }
    }

    const dmlMatch = stmt.match(
      /^(TRUNCATE(?:\s+TABLE)?|DELETE\s+FROM|UPDATE|INSERT\s+INTO)\s+(?:ONLY\s+)?(?:IF\s+EXISTS\s+)?["']?([a-zA-Z0-9_]+)["']?\s*\.\s*["']?([a-zA-Z0-9_]+)["']?/i
    );
    if (dmlMatch) {
      const action = dmlMatch[1].toUpperCase();
      const schema = dmlMatch[2].toLowerCase();
      const objectName = dmlMatch[3];
      if (MANAGED_SCHEMAS.has(schema)) {
        fail(`Comando SQL perigoso detectado no dump: operação ${action} afeta a tabela "${schema}.${objectName}" no schema gerenciado.`);
      }
    }

    if (/^(?:CREATE|DROP|ALTER)\s+(?:POLICY|TRIGGER)\b/i.test(stmt)) {
      const onMatch = stmt.match(/\bON\s+(?:ONLY\s+)?["']?([a-zA-Z0-9_]+)["']?\s*\.\s*["']?([a-zA-Z0-9_]+)["']?/i);
      if (onMatch) {
        const schema = onMatch[1].toLowerCase();
        const objectName = onMatch[2];
        if (MANAGED_SCHEMAS.has(schema)) {
          fail(`Comando SQL perigoso detectado no dump: política ou trigger afeta o objeto "${schema}.${objectName}" no schema gerenciado.`);
        }
      }
    }

    if (/^(?:GRANT|REVOKE)\b/i.test(stmt)) {
      const grantSchemaMatch = stmt.match(
        /\bON\s+(?:(?:TABLE|SEQUENCE|FUNCTION|PROCEDURE|ROUTINE|(?:ALL\s+(?:TABLES|SEQUENCES|FUNCTIONS)\s+IN\s+)?SCHEMA)\s+)?["']?([a-zA-Z0-9_]+)["']?(?:\s*\.|\b)/i
      );
      if (grantSchemaMatch) {
        const schema = grantSchemaMatch[1].toLowerCase();
        if (MANAGED_SCHEMAS.has(schema)) {
          fail(`Comando SQL perigoso detectado no dump: permissão GRANT/REVOKE afeta o schema gerenciado "${schema}".`);
        }
      }
    }
  }

  return {
    valid: true,
    safe: true,
    targetSchema: "public",
    statementsCount: statements.length,
  };
}

function findForbiddenAuthField(obj, path = "") {
  if (!obj || typeof obj !== "object") return null;
  for (const [key, value] of Object.entries(obj)) {
    const currentPath = path ? `${path}.${key}` : key;
    const lowerKey = key.toLowerCase();
    if (
      lowerKey.includes("password") ||
      lowerKey.includes("passwd") ||
      lowerKey.endsWith("_hash") ||
      lowerKey.startsWith("hash_") ||
      lowerKey === "hash" ||
      lowerKey === "salt" ||
      lowerKey.includes("salt") ||
      lowerKey.includes("token") ||
      lowerKey === "session" ||
      lowerKey === "sessions"
    ) {
      return currentPath;
    }
    if (value && typeof value === "object") {
      const nested = findForbiddenAuthField(value, currentPath);
      if (nested) return nested;
    }
  }
  return null;
}

export function validateAuthUsersExport(usersJsonContent, options = {}) {
  let parsed = usersJsonContent;
  if (typeof usersJsonContent === "string") {
    try {
      parsed = JSON.parse(usersJsonContent);
    } catch (error) {
      fail(`Estrutura do inventário Auth inválida: JSON malformado (${error.message}).`);
    }
  }
  if (!parsed || typeof parsed !== "object") {
    fail("Estrutura do inventário Auth inválida: esperado objeto ou array de usuários.");
  }

  const rootForbidden = findForbiddenAuthField(parsed);
  if (rootForbidden) {
    fail(`Campo sensível proibido detectado no inventário Auth ("${rootForbidden}"). Senhas, hashes, salts e tokens de sessão não devem constar no backup.`);
  }

  const userList = Array.isArray(parsed) ? parsed : parsed.users;
  if (!Array.isArray(userList)) {
    fail("Estrutura do inventário Auth inválida: lista de usuários ('users') ausente ou inválida.");
  }

  const seenOriginalIds = new Set();

  for (let i = 0; i < userList.length; i++) {
    const user = userList[i];
    if (!user || typeof user !== "object") {
      fail(`Entrada de usuário inválida no inventário Auth no índice ${i}.`);
    }

    const userForbidden = findForbiddenAuthField(user);
    if (userForbidden) {
      fail(`Campo sensível proibido detectado no usuário ${user.id ?? i} ("${userForbidden}"). Senhas, hashes, salts e tokens de sessão não devem constar no backup.`);
    }

    if (typeof user.id !== "string" || !UUID_V4_REGEX.test(user.id.trim())) {
      fail(`Usuário no índice ${i} possui id inválido: esperava UUID v4 válido (recebido: "${user.id}").`);
    }
    const cleanId = user.id.trim().toLowerCase();
    if (seenOriginalIds.has(cleanId)) {
      fail(`ID duplicado detectado no inventário Auth: "${cleanId}".`);
    }
    seenOriginalIds.add(cleanId);

    if (typeof user.email !== "string" || !EMAIL_REGEX.test(user.email.trim())) {
      fail(`Usuário "${cleanId}" possui email ausente ou inválido.`);
    }
  }

  let idMap;
  const providedMap = options.idMap ?? options.uuidMap;

  if (providedMap) {
    const isMapInstance = providedMap instanceof Map;
    const targetMap = {};
    const usedTargets = new Set();

    for (const user of userList) {
      const cleanId = user.id.trim().toLowerCase();
      const targetId = isMapInstance
        ? (providedMap.get(user.id) ?? providedMap.get(cleanId))
        : (providedMap[user.id] ?? providedMap[cleanId]);
      if (!targetId || typeof targetId !== "string") {
        fail(`Mapa de reatribuição incompleto: usuário "${cleanId}" não possui mapeamento de destino.`);
      }
      if (!UUID_V4_REGEX.test(targetId.trim())) {
        fail(`Mapa de reatribuição inválido: valor para "${cleanId}" não é um UUID v4 válido (recebido: "${targetId}").`);
      }
      const cleanTarget = targetId.trim().toLowerCase();
      if (usedTargets.has(cleanTarget)) {
        fail(`Colisão no mapa de reatribuição: UUID de destino "${cleanTarget}" foi mapeado para mais de um usuário.`);
      }
      usedTargets.add(cleanTarget);
      targetMap[cleanId] = cleanTarget;
    }
    idMap = targetMap;
  } else {
    const generatedMap = {};
    const usedTargets = new Set();

    for (const user of userList) {
      const cleanId = user.id.trim().toLowerCase();
      let syntheticId = randomUUID().toLowerCase();
      while (usedTargets.has(syntheticId) || syntheticId === cleanId) {
        syntheticId = randomUUID().toLowerCase();
      }
      usedTargets.add(syntheticId);
      generatedMap[cleanId] = syntheticId;
    }
    idMap = generatedMap;
  }

  return {
    valid: true,
    userCount: userList.length,
    idMap,
    uuidMap: idMap,
    users: userList.map((u) => ({ id: u.id.trim().toLowerCase(), email: u.email.trim() })),
  };
}

export async function assertSafeRegularFile(payloadDir, relativePath) {
  assertSafePath(relativePath);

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
    fail("Não foi possível validar o diretório de payload.");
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
      if (err?.code === "ENOENT") {
        fail("Arquivo ou diretório referenciado no manifesto não foi encontrado no payload.");
      }
      fail("Não foi possível validar a entrada de arquivo no payload.");
    }

    if (st.isSymbolicLink()) {
      fail("O backup contém links ou tipos de arquivo não suportados.");
    }

    if (i === segments.length - 1) {
      if (!st.isFile()) {
        fail("O backup contém links ou tipos de arquivo não suportados.");
      }
    } else {
      if (!st.isDirectory()) {
        fail("O backup contém links ou tipos de arquivo não suportados.");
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
    fail(`O backup contém entrada insegura: ${relativePath}`);
  }

  return current;
}

export async function openVerifiedPayloadFile(payloadDir, relativePath) {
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
    if (err?.message && (err.message.includes("O backup") || err.message.includes("Diretório de payload"))) {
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
      fail("O backup contém links ou tipos de arquivo não suportados.");
    }
    return handle;
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    if (error?.message && (error.message.includes("O backup") || error.message.includes("Não foi possível") || error.message.includes("Diretório de payload"))) {
      throw error;
    }
    fail("O backup contém links ou tipos de arquivo não suportados.");
  }
}

export async function readVerifiedPayloadFile(payloadDir, relativePath, encoding = "utf8") {
  const handle = await openVerifiedPayloadFile(payloadDir, relativePath);
  try {
    return await handle.readFile(encoding);
  } catch {
    fail("Não foi possível ler com segurança um arquivo do payload.");
  } finally {
    await handle.close().catch(() => {});
  }
}

export async function hashVerifiedPayloadFile(payloadDir, relativePath) {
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

export async function verifyManifest(payloadDir) {
  const manifestPath = join(payloadDir, "manifest.json");
  let manifestStat;
  try {
    manifestStat = await lstat(manifestPath);
  } catch {
    fail("Manifesto de backup não encontrado ou inacessível.");
  }
  if (manifestStat.isSymbolicLink() || !manifestStat.isFile()) {
    fail("O backup contém links ou tipos de arquivo não suportados.");
  }

  const manifestContent = await readVerifiedPayloadFile(payloadDir, "manifest.json", "utf8");
  let manifest;
  try {
    manifest = JSON.parse(manifestContent);
  } catch {
    fail("Manifesto de backup incompatível.");
  }
  if (!manifest || typeof manifest !== "object" || manifest.formatVersion !== 1 || manifest.kind !== "partiu-operational-backup") {
    fail("Manifesto de backup incompatível.");
  }
  if (!manifest.database || typeof manifest.database !== "object") {
    fail("Manifesto de backup incompatível.");
  }
  assertSafePath(manifest.database.file);
  const database = await hashVerifiedPayloadFile(payloadDir, manifest.database.file);
  if (database.bytes !== manifest.database.bytes || database.sha256 !== manifest.database.sha256) {
    fail("Checksum do dump do banco não confere.");
  }
  if (!manifest.auth || typeof manifest.auth !== "object") {
    fail("Manifesto de backup incompatível.");
  }
  assertSafePath(manifest.auth.file);
  const auth = await hashVerifiedPayloadFile(payloadDir, manifest.auth.file);
  if (auth.bytes !== manifest.auth.bytes || auth.sha256 !== manifest.auth.sha256) {
    fail("Checksum do inventário Auth não confere.");
  }
  const authContent = await readVerifiedPayloadFile(payloadDir, manifest.auth.file, "utf8");
  const authValidation = validateAuthUsersExport(authContent);
  for (const migration of manifest.migrations ?? []) {
    if (!migration || typeof migration !== "object") {
      fail("Manifesto de backup incompatível.");
    }
    assertSafePath(migration.file);
    const result = await hashVerifiedPayloadFile(payloadDir, migration.file);
    if (result.bytes !== migration.bytes || result.sha256 !== migration.sha256) {
      fail(`Checksum da migration ${migration.file} não confere.`);
    }
  }
  let objectCount = 0;
  for (const bucket of manifest.storage ?? []) {
    if (!bucket || typeof bucket !== "object") {
      fail("Manifesto de backup incompatível.");
    }
    for (const object of bucket.objects ?? []) {
      if (!object || typeof object !== "object") {
        fail("Manifesto de backup incompatível.");
      }
      assertSafePath(object.archiveFile);
      const result = await hashVerifiedPayloadFile(payloadDir, object.archiveFile);
      if (result.bytes !== object.bytes || result.sha256 !== object.sha256) {
        fail(`Checksum do objeto ${object.bucket}/${object.path} não confere.`);
      }
      objectCount += 1;
    }
  }
  return { manifest, objectCount, migrationCount: manifest.migrations?.length ?? 0, authValidation };
}

export async function verifyBackupArchive({ input: rawInput, passphrase: secret }) {
  if (!secret || secret.length < 16) fail("Informe uma passphrase de backup com pelo menos 16 caracteres.");
  if (typeof rawInput !== "string" || !rawInput.trim()) {
    fail("O arquivo de backup informado não é um arquivo regular.");
  }
  const input = resolve(rawInput);
  const inputLstat = await lstat(input);
  if (inputLstat.isSymbolicLink() || !inputLstat.isFile()) {
    fail("O arquivo de backup informado não é um arquivo regular.");
  }

  const flags = getReadOnlyNoFollowFlags();
  let inputHandle;
  try {
    inputHandle = await open(input, flags);
  } catch {
    fail("O arquivo de backup informado não é um arquivo regular.");
  }

  try {
    const handleStat = await inputHandle.stat();
    if (
      !handleStat.isFile() ||
      handleStat.dev !== inputLstat.dev ||
      handleStat.ino !== inputLstat.ino
    ) {
      fail("O arquivo de backup informado não é um arquivo regular.");
    }

    const header = await readBackupHeader(inputHandle);
    const tempRoot = await mkdtemp(join(tmpdir(), "partiu-backup-verify-"));
    const archive = join(tempRoot, "payload.tar.gz");
    const payloadDir = join(tempRoot, "payload");
    await mkdir(payloadDir, { recursive: true, mode: 0o700 });
    try {
      const decrypted = await decryptArchive({
        inputHandle,
        inputPath: input,
        outputPath: archive,
        passphrase: secret,
      });
      if (header.archiveSha256) {
        const checksum = await sha256File(archive);
        if (checksum.sha256 !== header.archiveSha256) fail("Checksum do arquivo compactado não confere.");
      }
      const listing = await run("tar", ["-tzf", archive], { label: "leitura do arquivo de backup" });
      for (const line of listing.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)) ensureSafeArchiveEntry(line);
      const verboseListing = await run("tar", ["-tvzf", archive], { label: "verificação dos tipos de entrada do backup" });
      for (const line of verboseListing.split(/\r?\n/).filter(Boolean)) {
        const entryType = line.charAt(0);
        if (entryType !== "-" && entryType !== "d") {
          fail("O backup contém links ou tipos de arquivo não suportados.");
        }
      }
      await run("tar", ["-xzf", archive, "-C", payloadDir], { label: "extração temporária do backup" });
      const verified = await verifyManifest(payloadDir);
      return { header, verified, decrypted, input };
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  } finally {
    if (inputHandle) {
      await inputHandle.close().catch(() => {});
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const secret = await passphrase(args);
  const { header, verified, decrypted, input } = await verifyBackupArchive({
    input: args.input,
    passphrase: secret,
  });
  console.log(`Backup íntegro: ${input}`);
  console.log(`Formato ${header.format}; ${verified.migrationCount} migrations; ${verified.objectCount} objetos Storage; ${decrypted.bytes} bytes restaurados temporariamente.`);
  console.log("Nenhum banco ou Storage foi alterado.");
}

const isDirectExecution = Boolean(
  process.argv[1] &&
  (resolve(process.argv[1]) === fileURLToPath(import.meta.url) ||
   import.meta.url === `file://${resolve(process.argv[1])}`)
);

if (isDirectExecution) {
  main().catch((error) => {
    console.error(`Backup inválido: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
