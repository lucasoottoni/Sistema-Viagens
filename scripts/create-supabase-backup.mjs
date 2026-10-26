#!/usr/bin/env node

import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import {
  chmod,
  constants as fsConstants,
  copyFile,
  link,
  lstat,
  mkdtemp,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { encryptArchive, getReadOnlyNoFollowFlags } from "./backup-crypto.mjs";

const root = resolve(new URL("..", import.meta.url).pathname);
const migrationDir = join(root, "supabase", "migrations");
const requiredConfirm = "CREATE_ENCRYPTED_BACKUP";
const defaultOutput = join(root, "backups", "partiu-supabase.partiu-backup");
const maxStoragePage = 1000;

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

export function parseArgs(argv) {
  const args = { output: defaultOutput, confirm: "", passphraseFile: "" };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--output") {
      args.output = argv[++index] ?? fail("--output precisa receber um caminho.");
      if (!args.output.trim()) {
        fail("--output precisa receber um caminho válido.");
      }
    } else if (value === "--confirm") {
      args.confirm = argv[++index] ?? fail("--confirm precisa receber CREATE_ENCRYPTED_BACKUP.");
    } else if (value === "--passphrase-file") {
      args.passphraseFile = argv[++index] ?? fail("--passphrase-file precisa receber um caminho.");
    } else if (value === "--help" || value === "-h") {
      console.log(`Uso: node scripts/create-supabase-backup.mjs --confirm ${requiredConfirm} [opções]

Variáveis obrigatórias:
  PARTIU_BACKUP_DATABASE_URL       URL usada pelo pg_dump
  PARTIU_BACKUP_SUPABASE_URL        URL da API Supabase
  PARTIU_BACKUP_SERVICE_ROLE_KEY    chave administrativa, somente no ambiente local
  PARTIU_BACKUP_PASSPHRASE           passphrase (>= 16 caracteres), ou --passphrase-file

Opções:
  --output <arquivo>                destino cifrado (padrão: backups/partiu-supabase.partiu-backup)
  --passphrase-file <arquivo>       lê a passphrase sem colocá-la na linha de comando
  --confirm ${requiredConfirm}       confirmação explícita para iniciar uma leitura completa

O comando é somente leitura na origem, exige HTTPS para Supabase remoto e não envia o
artefato para GitHub, Vercel ou qualquer armazenamento externo.`);
      process.exit(0);
    } else {
      fail(`Opção desconhecida: ${value}`);
    }
  }
  return args;
}

export function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) fail(`Variável obrigatória ausente: ${name}.`);
  return value;
}

export function sanitizeHost(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${label} não contém uma URL válida.`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    fail(`${label} deve usar HTTP(S).`);
  }
  if (url.username || url.password) {
    fail(`${label} não deve conter credenciais na URL.`);
  }
  const local = new Set(["localhost", "127.0.0.1", "[::1]"]).has(url.hostname);
  if (!local && url.protocol !== "https:") {
    fail(`${label} remoto deve usar HTTPS.`);
  }
  return { url, local };
}

export function readPassphrase(args) {
  const source = args.passphraseFile || process.env.PARTIU_BACKUP_PASSPHRASE_FILE;
  if (source) {
    const path = resolve(source);
    return readFile(path, "utf8").then((value) => value.trim());
  }
  return Promise.resolve(process.env.PARTIU_BACKUP_PASSPHRASE?.trim() || "");
}

export function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? root,
      env: options.env ?? childEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", (error) => reject(new Error(`${command} indisponível: ${error.message}`)));
    child.once("close", (code) => {
      if (code !== 0) {
        const detail = sanitizeErrorMessage(stderr.trim());
        reject(new Error(`${options.label ?? command} falhou${detail ? `: ${detail}` : ` (código ${code})`}`));
      } else {
        resolvePromise(stdout);
      }
    });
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

async function sha256File(path) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.byteLength;
  }
  return { bytes, sha256: hash.digest("hex") };
}

export function databaseDumpArgs(path) {
  return [
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "--schema=public",
    `--file=${path}`,
  ];
}

export function safeRelativePath(value, label) {
  if (typeof value !== "string") {
    fail(`${label} contém um caminho inválido.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    fail(`${label} contém um caminho vazio.`);
  }
  if (value.includes("\0") || value.includes("\\") || /[\r\n\t]/.test(value) || value !== trimmed) {
    fail(`${label} contém um caminho inválido.`);
  }
  if (value.startsWith("/") || isAbsolute(value) || /^[a-zA-Z]:/.test(value)) {
    fail(`${label} contém um caminho inseguro.`);
  }
  if (value === "." || value === "./" || value === "..") {
    fail(`${label} contém um caminho inseguro.`);
  }
  let normalized = value;
  if (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  if (!normalized || normalized.startsWith("/") || normalized.endsWith("/")) {
    fail(`${label} contém um caminho inseguro.`);
  }
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    fail(`${label} contém um caminho inseguro.`);
  }
  return normalized;
}

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

export function databaseEnv(databaseUrl) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    fail("PARTIU_BACKUP_DATABASE_URL não contém uma URL PostgreSQL válida.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    fail("PARTIU_BACKUP_DATABASE_URL deve usar postgres:// ou postgresql://.");
  }
  const env = { ...process.env };
  env.PGHOST = url.hostname;
  env.PGPORT = url.port || "5432";
  env.PGUSER = decodeURIComponent(url.username);
  env.PGPASSWORD = decodeURIComponent(url.password);
  env.PGDATABASE = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  for (const name of [
    "PARTIU_BACKUP_DATABASE_URL",
    "PARTIU_BACKUP_SERVICE_ROLE_KEY",
    "PARTIU_BACKUP_PASSPHRASE",
    "PARTIU_BACKUP_PASSPHRASE_FILE",
  ]) delete env[name];
  return env;
}

async function dumpDatabase(stagingDir, databaseUrl) {
  const path = join(stagingDir, "database.dump");
  await run("pg_dump", databaseDumpArgs(path), {
    env: databaseEnv(databaseUrl),
    label: "pg_dump do banco",
  });
  return { file: "database.dump", ...(await sha256File(path)) };
}

function adminClient(supabaseUrl, serviceRoleKey) {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
}

function unwrap(result, label) {
  if (result.error) {
    const raw = typeof result.error === "string"
      ? result.error
      : String(result.error.message || result.error.details || result.error.hint || "");
    const message = sanitizeErrorMessage(raw);
    fail(`${label} falhou${message ? `: ${message}` : "."}`);
  }
  return result.data;
}

export function sanitizeAuthMetadata(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeAuthMetadata);
  const clean = {};
  for (const [key, value] of Object.entries(obj)) {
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
      continue;
    }
    clean[key] = typeof value === "object" && value !== null ? sanitizeAuthMetadata(value) : value;
  }
  return clean;
}

export async function captureAuthUsers(client, stagingDir) {
  const users = [];
  for (let page = 1; ; page += 1) {
    const data = unwrap(await client.auth.admin.listUsers({ page, perPage: maxStoragePage }), "inventário de usuários Auth");
    for (const user of data.users ?? []) {
      users.push({
        id: user.id,
        email: user.email ?? null,
        phone: user.phone ?? null,
        created_at: user.created_at ?? null,
        updated_at: user.updated_at ?? null,
        last_sign_in_at: user.last_sign_in_at ?? null,
        confirmed_at: user.confirmed_at ?? null,
        email_confirmed_at: user.email_confirmed_at ?? null,
        role: user.role ?? null,
        aud: user.aud ?? null,
        is_anonymous: user.is_anonymous ?? false,
        user_metadata: sanitizeAuthMetadata(user.user_metadata ?? {}),
        app_metadata: sanitizeAuthMetadata(user.app_metadata ?? {}),
        identities: (user.identities ?? []).map((identity) => ({
          provider: identity.provider ?? null,
          identity_id: identity.identity_id ?? null,
          created_at: identity.created_at ?? null,
          updated_at: identity.updated_at ?? null,
          last_sign_in_at: identity.last_sign_in_at ?? null,
        })),
      });
    }
    if (!data.users || data.users.length < maxStoragePage) break;
  }
  await writeJson(join(stagingDir, "auth-users.json"), { exportedAt: new Date().toISOString(), users });
  return { file: "auth-users.json", count: users.length, ...(await sha256File(join(stagingDir, "auth-users.json"))) };
}

async function listBucketObjects(client, bucketName) {
  const objects = [];
  async function visit(prefix) {
    for (let offset = 0; ; offset += maxStoragePage) {
      const entries = unwrap(await client.storage.from(bucketName).list(prefix, {
        limit: maxStoragePage,
        offset,
        sortBy: { column: "name", order: "asc" },
      }), `inventário do Storage ${bucketName}`);
      for (const entry of entries ?? []) {
        const name = safeRelativePath(entry.name, `objeto do bucket ${bucketName}`);
        const path = prefix ? `${prefix}/${name}` : name;
        if (!entry.id && !entry.metadata) {
          await visit(path);
        } else {
          objects.push({ path, contentType: entry.metadata?.mimetype ?? null, size: entry.metadata?.size ?? null });
        }
      }
      if (!entries || entries.length < maxStoragePage) break;
    }
  }
  await visit("");
  return objects;
}

export async function captureStorage(client, stagingDir) {
  const buckets = unwrap(await client.storage.listBuckets(), "inventário de buckets");
  const bucketManifest = [];
  for (const bucket of buckets ?? []) {
    const bucketName = safeRelativePath(bucket.name, "nome do bucket");
    const objects = await listBucketObjects(client, bucketName);
    const objectManifest = [];
    for (const object of objects) {
      const downloaded = unwrap(await client.storage.from(bucketName).download(object.path), `download do objeto ${bucketName}/${object.path}`);
      const bytes = Buffer.from(await downloaded.arrayBuffer());
      const archiveFile = `storage/${bucketName}/${safeRelativePath(object.path, "caminho do objeto")}`;
      const target = join(stagingDir, archiveFile);
      const targetRelative = relative(stagingDir, target);
      if (targetRelative.startsWith("..") || isAbsolute(targetRelative)) fail("Caminho de Storage escapou do diretório de staging.");
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(target, bytes, { mode: 0o600 });
      objectManifest.push({
        bucket: bucketName,
        path: object.path,
        archiveFile,
        contentType: object.contentType,
        bytes: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }
    bucketManifest.push({
      id: bucket.id,
      name: bucketName,
      public: bucket.public,
      fileSizeLimit: bucket.file_size_limit ?? null,
      allowedMimeTypes: bucket.allowed_mime_types ?? null,
      objects: objectManifest,
    });
  }
  return bucketManifest;
}

export async function captureMigrations(stagingDir, baseMigrationDir = migrationDir) {
  let baseStat;
  try {
    baseStat = await lstat(baseMigrationDir);
  } catch {
    fail("Diretório de migrations não encontrado ou inacessível.");
  }
  if (baseStat.isSymbolicLink() || !baseStat.isDirectory()) {
    fail("Diretório de migrations é um link simbólico ou tipo inválido.");
  }
  const baseRealPath = await realpath(baseMigrationDir);
  const realBaseStat = await lstat(baseRealPath);
  if (realBaseStat.isSymbolicLink() || !realBaseStat.isDirectory() || realBaseStat.dev !== baseStat.dev || realBaseStat.ino !== baseStat.ino) {
    fail("Diretório de migrations é um link simbólico ou tipo inválido.");
  }

  const names = (await readdir(baseMigrationDir)).filter((name) => name.endsWith(".sql")).sort();
  const migrations = [];
  for (const name of names) {
    const safeName = safeRelativePath(name, "migration");
    const sourceFile = join(baseMigrationDir, safeName);

    let sourceHandle;
    try {
      const flags = getReadOnlyNoFollowFlags();
      sourceHandle = await open(sourceFile, flags);
      const handleStat = await sourceHandle.stat();
      const [sourceRealPath, sourceLstat, currentBaseStat, currentBaseReal] = await Promise.all([
        realpath(sourceFile),
        lstat(sourceFile),
        lstat(baseMigrationDir),
        realpath(baseMigrationDir),
      ]);

      if (
        currentBaseStat.dev !== baseStat.dev ||
        currentBaseStat.ino !== baseStat.ino ||
        currentBaseReal !== baseRealPath
      ) {
        fail("Diretório de migrations foi modificado durante a captura.");
      }

      if (
        !handleStat.isFile() ||
        handleStat.nlink !== 1 ||
        sourceLstat.isSymbolicLink() ||
        !sourceLstat.isFile() ||
        handleStat.dev !== sourceLstat.dev ||
        handleStat.ino !== sourceLstat.ino ||
        (!sourceRealPath.startsWith(baseRealPath + "/") && sourceRealPath !== baseRealPath)
      ) {
        fail(`Migration ${name} é um link simbólico ou tipo de arquivo inválido.`);
      }

      const destination = join(stagingDir, "migrations", safeName);
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });

      let destHandle;
      const hash = createHash("sha256");
      let bytes = 0;
      try {
        destHandle = await open(destination, "wx", 0o600);
        for await (const chunk of sourceHandle.createReadStream({ autoClose: false })) {
          hash.update(chunk);
          bytes += chunk.byteLength;
          await destHandle.write(chunk);
        }
      } finally {
        if (destHandle) await destHandle.close().catch(() => {});
      }

      migrations.push({
        file: `migrations/${name}`,
        bytes,
        sha256: hash.digest("hex"),
      });
    } catch (error) {
      if (sourceHandle) await sourceHandle.close().catch(() => {});
      if (error?.message && error.message.includes("Migration ")) {
        throw error;
      }
      fail(`Migration ${name} é um link simbólico ou tipo de arquivo inválido.`);
    } finally {
      if (sourceHandle) await sourceHandle.close().catch(() => {});
    }
  }
  return migrations;
}

export async function createTarball(stagingDir, archivePath) {
  await run("tar", ["-czf", archivePath, "-C", stagingDir, "."], { label: "criação do arquivo de backup" });
  return sha256File(archivePath);
}

export async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.confirm !== requiredConfirm) fail(`Para iniciar, informe --confirm ${requiredConfirm}.`);
  const databaseUrl = requiredEnv("PARTIU_BACKUP_DATABASE_URL");
  const supabaseUrl = requiredEnv("PARTIU_BACKUP_SUPABASE_URL");
  const serviceRoleKey = requiredEnv("PARTIU_BACKUP_SERVICE_ROLE_KEY");
  const { url: supabaseParsed, local: localSupabase } = sanitizeHost(supabaseUrl, "PARTIU_BACKUP_SUPABASE_URL");
  if (!localSupabase && process.env.PARTIU_BACKUP_ALLOW_REMOTE !== "1") {
    fail("Backup remoto exige PARTIU_BACKUP_ALLOW_REMOTE=1; isso evita uma captura acidental de produção.");
  }
  const passphrase = await readPassphrase(args);
  if (passphrase.length < 16) fail("Informe PARTIU_BACKUP_PASSPHRASE ou --passphrase-file com pelo menos 16 caracteres.");

  const output = resolve(args.output);
  if (args.output.endsWith("/") || args.output.endsWith("\\")) {
    fail("--output deve apontar para um arquivo, não um diretório.");
  }
  await mkdir(dirname(output), { recursive: true, mode: 0o700 });
  let outputExists = false;
  try {
    await lstat(output);
    outputExists = true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code !== "ENOENT") throw error;
    if (!(error instanceof Error && "code" in error)) throw error;
  }
  if (outputExists) {
    fail(`O arquivo de destino já existe: ${output}. Escolha outro caminho para não sobrescrevê-lo.`);
  }
  const temporaryRoot = await mkdtemp(join(tmpdir(), "partiu-backup-"));
  const stagingDir = join(temporaryRoot, "payload");
  const plainArchive = join(temporaryRoot, "payload.tar.gz");
  let encrypted = "";
  await mkdir(stagingDir, { recursive: true, mode: 0o700 });
  try {
    const migrations = await captureMigrations(stagingDir);
    const database = await dumpDatabase(stagingDir, databaseUrl);
    const auth = await captureAuthUsers(adminClient(supabaseUrl, serviceRoleKey), stagingDir);
    const storage = await captureStorage(adminClient(supabaseUrl, serviceRoleKey), stagingDir);
    const manifest = {
      formatVersion: 1,
      kind: "partiu-operational-backup",
      capturedAt: new Date().toISOString(),
      projectHost: supabaseParsed.host,
      database: { ...database, restore: "pg_restore --clean --if-exists --no-owner --no-privileges database.dump" },
      auth: { ...auth, note: "Somente metadados; senhas, hashes, sessões e tokens não são exportados." },
      migrations,
      storage,
      safety: {
        sourceReadOnly: true,
        encryptedWith: "AES-256-GCM",
        offsiteUploadRequired: true,
        productionRestoreRequiresIsolatedRehearsal: true,
      },
    };
    await writeJson(join(stagingDir, "manifest.json"), manifest);
    const archive = await createTarball(stagingDir, plainArchive);
    encrypted = `${output}.tmp-${process.pid}`;
    await encryptArchive({
      archivePath: plainArchive,
      outputPath: encrypted,
      passphrase,
      metadata: { archiveSha256: archive.sha256, projectHost: supabaseParsed.host, createdAt: manifest.capturedAt },
    });
    await chmod(encrypted, 0o600);
    let destOccupied = false;
    try {
      await lstat(output);
      destOccupied = true;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code !== "ENOENT") throw error;
    }
    if (destOccupied) {
      fail(`O arquivo de destino já existe: ${output}. Escolha outro caminho para não sobrescrevê-lo.`);
    }
    try {
      await link(encrypted, output);
      await unlink(encrypted);
    } catch (linkError) {
      if (linkError?.code === "EEXIST") {
        fail(`O arquivo de destino já existe: ${output}. Escolha outro caminho para não sobrescrevê-lo.`);
      }
      await copyFile(encrypted, output, fsConstants.COPYFILE_EXCL);
      await unlink(encrypted);
    }
    encrypted = "";
    console.log(`Backup cifrado criado: ${output}`);
    console.log(`Banco: ${database.bytes} bytes; usuários Auth: ${auth.count}; objetos Storage: ${storage.reduce((sum, bucket) => sum + bucket.objects.length, 0)}.`);
    console.log("O artefato não foi enviado para nenhum serviço externo. Faça a cópia offsite manualmente e execute o verificador antes de considerar a captura válida.");
  } finally {
    if (encrypted) await rm(encrypted, { force: true });
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

const isDirectExecution = Boolean(
  process.argv[1] &&
  (resolve(process.argv[1]) === fileURLToPath(import.meta.url) ||
   import.meta.url === `file://${resolve(process.argv[1])}`)
);

if (isDirectExecution) {
  main().catch((error) => {
    console.error(`Backup não criado: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
