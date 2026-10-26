import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";

// This is a destructive-guarded, local-only recovery rehearsal. It refuses to
// run against a source stack that contains any application records, users or
// Storage objects, and restores only synthetic data into a disposable stack.
const root = process.cwd();
const telemetryDisabledEnv = { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" };
const authOptions = {
  auth: {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    persistSession: false,
  },
};
const requestTimeoutMs = 20_000;
const commandTimeoutMs = 45_000;
const storageBucket = "booking-attachments";
const imageBytes = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  0, 0, 0, 11, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2, 0, 0,
  5, 0, 1, 167, 69, 161, 198, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);
const targetProjectId = `partiu-restore-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const sourceConfig = await readFile(join(root, "supabase", "config.toml"), "utf8");
const sourceProjectId = sourceConfig.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1];
const latestMigration = (await readdir(join(root, "supabase", "migrations")))
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .at(-1);

if (!sourceProjectId || !latestMigration) {
  throw new Error("Não encontrei o identificador local do Supabase ou as migrations do projeto.");
}

function run(command, args, options = {}) {
  const timeout = options.timeout ?? commandTimeoutMs;
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    env: options.env ?? telemetryDisabledEnv,
    input: options.input,
    encoding: Object.hasOwn(options, "encoding") ? options.encoding : "utf8",
    maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
    timeout,
  });
  if (result.error || result.status !== 0) {
    if (result.error?.code === "ETIMEDOUT") {
      throw new Error(`${options.label ?? `${command} ${args[0] ?? ""}`} excedeu o prazo local de ${Math.round(timeout / 1000)} segundos.`);
    }
    const details = options.includeStderr && result.stderr ? `: ${String(result.stderr).trim()}` : "";
    throw new Error(`${options.label ?? `${command} ${args[0] ?? ""}`} falhou${details}`);
  }
  return result.stdout;
}

function runSupabase(args, workdir = root, options = {}) {
  return run("npx", ["supabase", ...args, "--workdir", workdir], {
    cwd: root,
    env: telemetryDisabledEnv,
    label: options.label ?? `Supabase CLI (${args[0]})`,
    timeout: options.timeout ?? (args[0] === "start" ? 180_000 : commandTimeoutMs),
    // CLI output from `start`/`status` contains local credentials. Keep it in
    // memory and never print it, including if the command fails.
  });
}

function parseEnvAssignments(output) {
  const values = new Map();
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const raw = match[2];
    let value = raw;
    if (raw.startsWith('"') && raw.endsWith('"')) {
      try {
        value = JSON.parse(raw);
      } catch {
        value = raw.slice(1, -1);
      }
    } else if (raw.startsWith("'") && raw.endsWith("'")) {
      value = raw.slice(1, -1);
    }
    values.set(match[1], value);
  }
  return values;
}

function assertLocalApiUrl(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} não contém uma URL local válida.`);
  }
  if (url.protocol !== "http:" || !new Set(["localhost", "127.0.0.1", "[::1]"]).has(url.hostname)) {
    throw new Error(`${label} precisa ser HTTP em localhost; ambientes remotos são recusados.`);
  }
  return url;
}

function localSupabaseStatus(workdir) {
  const status = parseEnvAssignments(runSupabase(["status", "--output", "env"], workdir, {
    label: "leitura do estado local do Supabase",
    includeStderr: true,
  }));
  const apiUrl = status.get("API_URL");
  const anonKey = status.get("ANON_KEY");
  const serviceRoleKey = status.get("SERVICE_ROLE_KEY");
  if (!apiUrl || !anonKey || !serviceRoleKey) {
    throw new Error("A stack local não forneceu as credenciais temporárias necessárias.");
  }
  assertLocalApiUrl(apiUrl, "A API do Supabase");
  return { apiUrl, anonKey, serviceRoleKey };
}

function localClient(apiUrl, key) {
  return createClient(apiUrl, key, {
    ...authOptions,
    global: {
      fetch: async (input, init = {}) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
        const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
        try {
          return await fetch(input, { ...init, signal });
        } finally {
          clearTimeout(timer);
        }
      },
    },
  });
}

function unwrap(result, label) {
  if (result.error) {
    const detail = String(result.error.message ?? "")
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[credencial removida]")
      .replace(/https?:\/\/\S+/g, "[URL removida]");
    throw new Error(`${label} falhou${result.error.code ? ` (${result.error.code})` : ""}${detail ? `: ${detail}` : ""}`);
  }
  return result.data;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function getDbContainer(projectId) {
  const names = run("docker", ["ps", "--format", "{{.Names}}"], { label: "inspeção da stack Docker local" })
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
  const matches = names.filter((name) =>
    name.toLowerCase().startsWith("supabase_db_")
    && name.toLowerCase().endsWith(projectId.toLowerCase()),
  );
  if (matches.length !== 1) {
    throw new Error(`Não consegui identificar uma única instância Postgres local para ${projectId}.`);
  }
  return matches[0];
}

function dbQuery(container, sql) {
  return run("docker", ["exec", container, "psql", "-X", "-U", "postgres", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], {
    label: "consulta do banco local",
    includeStderr: true,
  }).trim();
}

function assertSourceHasNoUserData(container) {
  const publicTables = dbQuery(
    container,
    "select tablename from pg_tables where schemaname = 'public' order by tablename",
  ).split(/\r?\n/).filter(Boolean);
  for (const table of publicTables) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(table)) {
      throw new Error("O banco local contém um identificador inesperado; por segurança, a verificação foi interrompida.");
    }
    const count = Number(dbQuery(container, `select count(*) from public."${table}"`));
    if (count !== 0) {
      throw new Error(`A tabela public.${table} já tem dados locais. O ensaio abortou sem alterá-los.`);
    }
  }

  for (const table of ["users", "identities"]) {
    const count = Number(dbQuery(container, `select count(*) from auth."${table}"`));
    if (count !== 0) {
      throw new Error(`auth.${table} já contém dados locais. O ensaio abortou sem alterá-los.`);
    }
  }
}

async function assertStorageIsEmpty(admin) {
  const buckets = unwrap(await admin.storage.listBuckets(), "inventário dos buckets locais");
  const bucketNames = new Set((buckets ?? []).map((bucket) => bucket.name));
  for (const required of ["booking-attachments", "shopping-images"]) {
    assert.ok(bucketNames.has(required), `O bucket ${required} não existe; confira as migrations locais.`);
  }
  for (const bucket of buckets ?? []) {
    const objects = unwrap(await admin.storage.from(bucket.name).list("", { limit: 1, offset: 0 }), `verificação do bucket ${bucket.name}`);
    if (objects?.length) {
      throw new Error(`O bucket ${bucket.name} já contém objetos locais. O ensaio abortou sem alterá-los.`);
    }
  }
  return buckets.map(({ id, name, public: isPublic, file_size_limit: fileSizeLimit, allowed_mime_types: allowedMimeTypes }) => ({
    id,
    name,
    public: isPublic,
    fileSizeLimit,
    allowedMimeTypes,
  }));
}

async function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

async function availablePortBase() {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const base = 55000 + Math.floor(Math.random() * 8000);
    const ports = Array.from({ length: 11 }, (_, offset) => base - 1 + offset);
    const checks = await Promise.all(ports.map(isPortAvailable));
    if (checks.every(Boolean)) return base;
  }
  throw new Error("Não encontrei um intervalo local de portas livres para o ambiente temporário.");
}

function configureDisposableProject(config, projectId, basePort) {
  let next = config.replace(/^project_id\s*=\s*"[^"]+"/m, `project_id = "${projectId}"`);
  next = next.replace(/^(\s*(?:port|shadow_port)\s*=\s*)(5432[0-9])(\s*(?:#.*)?)$/gm, (_line, prefix, originalPort, suffix) => {
    return `${prefix}${basePort + Number(originalPort) - 54321}${suffix}`;
  });
  next = next.replace(/^(\s*inspector_port\s*=\s*)8083(\s*(?:#.*)?)$/gm, (_line, prefix, suffix) => `${prefix}${basePort + 9}${suffix}`);
  return next;
}

let tempRoot = "";
let targetWorkdir = "";
let targetStartAttempted = false;
let targetStopped = true;
let sourceAdmin;
let sourceDbContainer = "";
let sourceUserId = "";
const sourceActors = [];
let sourceTripId = "";
let sourceBookingId = "";
let sourceEditorBookingId = "";
let sourceAttachmentId = "";
let sourceInvitationId = "";
let sourceObjectPath = "";
let sourceObjectUploaded = false;
let runError;
let cleanupError;

try {
  console.log("↻ verificando as condições locais do ensaio de backup/restauração");
  const sourceStatus = localSupabaseStatus(root);
  console.log("✓ status da stack local lido");
  const sourceUrl = assertLocalApiUrl(sourceStatus.apiUrl, "A API de origem");
  const sourceDb = getDbContainer(sourceProjectId);
  sourceDbContainer = sourceDb;
  const sourceAdminKey = sourceStatus.serviceRoleKey;
  sourceAdmin = localClient(sourceStatus.apiUrl, sourceAdminKey);

  console.log("↻ confirmando que a origem não contém dados de usuário");
  assertSourceHasNoUserData(sourceDb);
  console.log("✓ banco local vazio para o ensaio sintético");
  console.log("↻ verificando buckets e objetos locais");
  const bucketManifest = await assertStorageIsEmpty(sourceAdmin);
  console.log("✓ origem local sem dados de usuário; nenhum dado preexistente será exportado");

  tempRoot = await mkdtemp(join(tmpdir(), "partiu-backup-restore-"));
  targetWorkdir = join(tempRoot, "target-project");
  const targetSupabaseDir = join(targetWorkdir, "supabase");
  const targetMigrationsDir = join(targetSupabaseDir, "migrations");
  const backupDir = join(tempRoot, "backup");
  await mkdir(targetMigrationsDir, { recursive: true });
  await mkdir(backupDir, { recursive: true, mode: 0o700 });

  const basePort = await availablePortBase();
  const migrationNames = (await readdir(join(root, "supabase", "migrations")))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const backupMigrationsDir = join(backupDir, "migrations");
  await mkdir(backupMigrationsDir, { recursive: true, mode: 0o700 });
  const migrationManifest = [];
  for (const name of migrationNames) {
    const sourceMigrationPath = join(root, "supabase", "migrations", name);
    const backupMigrationPath = join(backupMigrationsDir, name);
    await copyFile(sourceMigrationPath, backupMigrationPath);
    migrationManifest.push({ file: `migrations/${name}`, sha256: sha256(await readFile(backupMigrationPath)) });
  }
  await writeFile(
    join(targetSupabaseDir, "config.toml"),
    configureDisposableProject(sourceConfig, targetProjectId, basePort),
    { mode: 0o600 },
  );
  for (const migration of migrationManifest) {
    await copyFile(join(backupDir, migration.file), join(targetMigrationsDir, migration.file.split("/").at(-1)));
  }

  const suffix = randomUUID();
  const sourceActorsByRole = new Map();
  for (const role of ["owner", "editor", "viewer", "outsider", "pending"]) {
    const email = `partiu-backup-${role}-${suffix}@example.test`;
    const password = `Backup-QA-${suffix}-${role}-!a8X`;
    const fullName = `Backup restore QA ${role}`;
    const created = unwrap(await sourceAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    }), `criação da conta sintética ${role}`);
    const actor = { role, id: created.user.id, email, password, fullName };
    sourceActors.push(actor);
    sourceActorsByRole.set(role, actor);
  }
  const sourceOwner = sourceActorsByRole.get("owner");
  const sourceEditor = sourceActorsByRole.get("editor");
  const sourceViewer = sourceActorsByRole.get("viewer");
  const sourcePending = sourceActorsByRole.get("pending");
  sourceUserId = sourceOwner.id;

  const trip = unwrap(await sourceAdmin.from("trips").insert({
    owner_id: sourceUserId,
    title: `Viagem QA ${suffix.slice(0, 8)}`,
    destination: "Ensaio local descartável",
    starts_on: "2031-01-10",
    ends_on: "2031-01-15",
    status: "planning",
  }).select("id").single(), "criação da viagem sintética");
  sourceTripId = trip.id;

  unwrap(await sourceAdmin.from("trip_members").insert([
    { trip_id: sourceTripId, user_id: sourceEditor.id, role: "editor" },
    { trip_id: sourceTripId, user_id: sourceViewer.id, role: "viewer" },
  ]), "criação dos vínculos sintéticos de colaboração");

  const sourceInvitation = unwrap(await sourceAdmin.from("trip_invitations").insert({
    trip_id: sourceTripId,
    invited_by: sourceOwner.id,
    invited_user_id: sourcePending.id,
    invited_email: sourcePending.email,
    role: "viewer",
    status: "pending",
  }).select("id").single(), "criação do convite pendente sintético");
  sourceInvitationId = sourceInvitation.id;

  const booking = unwrap(await sourceAdmin.from("bookings").insert({
    trip_id: sourceTripId,
    created_by: sourceUserId,
    category: "lodging",
    title: "Hospedagem QA de backup",
    status: "reserved",
    payment_kind: "cash",
    cash_amount_cents: 12345,
    fees_cents: 0,
  }).select("id").single(), "criação da reserva sintética");
  sourceBookingId = booking.id;

  const editorBooking = unwrap(await sourceAdmin.from("bookings").insert({
    trip_id: sourceTripId,
    created_by: sourceEditor.id,
    category: "other",
    title: "Reserva do editor QA de backup",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 7654,
    fees_cents: 0,
  }).select("id").single(), "criação da reserva sintética do editor");
  sourceEditorBookingId = editorBooking.id;

  const fileId = randomUUID();
  sourceObjectPath = `${sourceBookingId}/${sourceUserId}/${fileId}.png`;
  sourceAttachmentId = fileId;
  unwrap(await sourceAdmin.from("booking_attachments").insert({
    id: sourceAttachmentId,
    booking_id: sourceBookingId,
    uploaded_by: sourceUserId,
    storage_path: sourceObjectPath,
    file_name: "comprovante-qa.png",
    content_type: "image/png",
    size_bytes: imageBytes.byteLength,
    client_request_id: randomUUID(),
    lifecycle_status: "ready",
  }), "criação do metadado sintético do anexo");

  // Treat an interrupted response as an ambiguous upload and always attempt
  // removal during cleanup, even if the API reports an error.
  sourceObjectUploaded = true;
  unwrap(await sourceAdmin.storage.from(storageBucket).upload(sourceObjectPath, imageBytes, {
    contentType: "image/png",
    upsert: false,
  }), "upload do arquivo sintético de origem");

  const sourceFile = unwrap(await sourceAdmin.storage.from(storageBucket).download(sourceObjectPath), "leitura do arquivo sintético de origem");
  const sourceFileBytes = Buffer.from(await sourceFile.arrayBuffer());
  assert.equal(sha256(sourceFileBytes), sha256(imageBytes), "O arquivo da origem deve ser idêntico ao fixture enviado.");

  const applicationSql = run("docker", [
    "exec", sourceDb, "pg_dump", "-U", "postgres", "-d", "postgres",
    "--data-only", "--column-inserts", "--no-owner", "--no-acl",
    "--schema=public", "--exclude-table=public.profiles", "--exclude-table=public.trip_members",
  ], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    label: "backup local dos dados sintéticos da aplicação sem profiles",
    includeStderr: true,
  });
  assert.ok(applicationSql.trim().length > 0, "O dump SQL da aplicação está vazio.");
  const applicationChecksum = sha256(Buffer.from(applicationSql));
  const applicationSqlPath = join(backupDir, "application-data.sql");
  await writeFile(applicationSqlPath, applicationSql, { mode: 0o600 });

  const storageRelativePath = join("storage", storageBucket, ...sourceObjectPath.split("/"));
  const storageBackupPath = join(backupDir, storageRelativePath);
  await mkdir(dirname(storageBackupPath), { recursive: true, mode: 0o700 });
  await writeFile(storageBackupPath, sourceFileBytes, { mode: 0o600 });

  const sourceMemberships = unwrap(await sourceAdmin.from("trip_members")
    .select("trip_id,user_id,role")
    .eq("trip_id", sourceTripId), "captura dos vínculos de colaboração sintéticos");
  const sourceInvitationRow = unwrap(await sourceAdmin.from("trip_invitations")
    .select("id,trip_id,invited_by,invited_user_id,invited_email,role,status")
    .eq("id", sourceInvitationId)
    .single(), "captura do convite pendente sintético");
  const collaborationPayload = {
    memberships: sourceMemberships,
    invitation: sourceInvitationRow,
  };
  const collaborationJson = `${JSON.stringify(collaborationPayload, null, 2)}\n`;
  const collaborationPath = join(backupDir, "collaboration.json");
  await writeFile(collaborationPath, collaborationJson, { mode: 0o600 });

  const manifest = {
    formatVersion: 2,
    scope: "local-synthetic-backup-restore-rehearsal",
    capturedAt: new Date().toISOString(),
    sourceProjectId,
    targetProjectId,
    schemaVersion: latestMigration,
    migrations: migrationManifest,
    users: sourceActors.map(({ role, id, email, fullName }) => ({ role, sourceId: id, email, fullName })),
    database: {
      format: "PostgreSQL SQL data-only; public schema without profiles/trip_members (profiles and owner membership are recreated by supported Auth/trip creation paths)",
      file: "application-data.sql",
      bytes: Buffer.byteLength(applicationSql),
      sha256: applicationChecksum,
    },
    collaboration: {
      file: "collaboration.json",
      bytes: Buffer.byteLength(collaborationJson),
      sha256: sha256(Buffer.from(collaborationJson)),
      extraMembershipsRestoredThroughSupabaseAdminApi: true,
    },
    storage: {
      buckets: bucketManifest,
      objects: [{
        bucket: storageBucket,
        path: sourceObjectPath,
        contentType: "image/png",
        bytes: sourceFileBytes.byteLength,
        sha256: sha256(sourceFileBytes),
        backupFile: storageRelativePath,
      }],
    },
    exclusions: [
      "Auth identities, passwords, sessions and tokens are not exported; synthetic accounts are reprovisioned through the Supabase Auth Admin API and all public references are mapped to the new user IDs.",
      "The owner membership is recreated by the existing trip-creation database trigger; additional membership roles are kept in collaboration.json and restored through the local Supabase Admin API.",
      "Segredos e configuração de OAuth/SMTP não são copiados pelo dump; devem ser inventariados e reconfigurados separadamente.",
      "Perfis criados pelos metadados de Auth são reprovisionados; alterações manuais de perfis continuam fora deste ensaio.",
    ],
  };
  const manifestPath = join(backupDir, "manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });

  const restoredManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const restoredApplicationSql = await readFile(applicationSqlPath, "utf8");
  const restoredCollaborationJson = await readFile(join(backupDir, restoredManifest.collaboration.file), "utf8");
  const restoredCollaboration = JSON.parse(restoredCollaborationJson);
  assert.equal(sha256(Buffer.from(restoredApplicationSql)), restoredManifest.database.sha256, "Checksum dos dados da aplicação deve corresponder ao manifesto.");
  assert.equal(Buffer.byteLength(restoredCollaborationJson), restoredManifest.collaboration.bytes, "Tamanho do snapshot de colaboração deve corresponder ao manifesto.");
  assert.equal(sha256(Buffer.from(restoredCollaborationJson)), restoredManifest.collaboration.sha256, "Checksum do snapshot de colaboração deve corresponder ao manifesto.");
  for (const migration of restoredManifest.migrations) {
    assert.equal(sha256(await readFile(join(backupDir, migration.file))), migration.sha256, `Checksum da migration ${migration.file} deve corresponder ao manifesto.`);
  }
  const restoredFileBytes = await readFile(join(backupDir, restoredManifest.storage.objects[0].backupFile));
  assert.equal(sha256(restoredFileBytes), restoredManifest.storage.objects[0].sha256, "Checksum do arquivo deve corresponder ao manifesto.");

  console.log("↻ iniciando uma stack temporária com portas próprias para validar a restauração");
  targetStartAttempted = true;
  targetStopped = false;
  runSupabase(["start"], targetWorkdir, { label: "inicialização do Supabase descartável" });
  const targetStatus = localSupabaseStatus(targetWorkdir);
  const targetUrl = assertLocalApiUrl(targetStatus.apiUrl, "A API temporária de restauração");
  assert.notEqual(targetUrl.port, sourceUrl.port, "A restauração precisa usar uma porta diferente da origem.");
  const targetDb = getDbContainer(targetProjectId);
  assert.equal(dbQuery(sourceDb, "select current_setting('server_version_num')::int / 10000"), dbQuery(targetDb, "select current_setting('server_version_num')::int / 10000"), "A origem e o destino precisam usar a mesma versão principal do Postgres.");
  const targetAdmin = localClient(targetStatus.apiUrl, targetStatus.serviceRoleKey);
  assert.deepEqual(
    restoredManifest.users.map((user) => user.role).sort(),
    ["editor", "outsider", "owner", "pending", "viewer"],
    "O manifesto deve inventariar os papéis sintéticos sem exportar credenciais.",
  );
  const targetIdBySourceId = new Map();
  const targetIdByRole = new Map();
  const targetClientByRole = new Map();
  for (const identity of restoredManifest.users) {
    const sourceActor = sourceActors.find((actor) => actor.role === identity.role);
    assert.ok(sourceActor, `A conta sintética ${identity.role} deve estar disponível em memória para reprovisionamento.`);
    assert.equal(identity.sourceId, sourceActor.id);
    assert.equal(identity.email, sourceActor.email);
    assert.equal(identity.fullName, sourceActor.fullName);
    const created = unwrap(await targetAdmin.auth.admin.createUser({
      email: identity.email,
      password: sourceActor.password,
      email_confirm: true,
      user_metadata: { full_name: identity.fullName },
    }), `recriação da conta sintética ${identity.role} pela API Auth suportada`);
    assert.notEqual(created.user.id, sourceActor.id, `A conta ${identity.role} precisa ser remapeada para um ID novo.`);
    targetIdBySourceId.set(sourceActor.id, created.user.id);
    targetIdByRole.set(identity.role, created.user.id);
  }

  let remappedSql = restoredApplicationSql;
  const userIdPlaceholders = sourceActors.map((actor, index) => ({
    sourceId: actor.id,
    placeholder: `__PARTIU_RESTORE_USER_${index}__`,
    targetId: targetIdBySourceId.get(actor.id),
  }));
  for (const entry of userIdPlaceholders) remappedSql = remappedSql.replaceAll(entry.sourceId, entry.placeholder);
  for (const entry of userIdPlaceholders) remappedSql = remappedSql.replaceAll(entry.placeholder, entry.targetId);
  run("docker", ["exec", "-i", targetDb, "psql", "-X", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "--single-transaction"], {
    input: Buffer.from(remappedSql),
    encoding: null,
    maxBuffer: 16 * 1024 * 1024,
    label: "restauração isolada dos dados sintéticos da aplicação",
    includeStderr: true,
  });

  const restoredExtraMemberships = restoredCollaboration.memberships
    .filter((membership) => membership.user_id !== sourceUserId)
    .map((membership) => ({
      ...membership,
      user_id: targetIdBySourceId.get(membership.user_id),
    }));
  assert.ok(restoredExtraMemberships.every((membership) => membership.user_id), "Todos os vínculos devem apontar para contas reprovisionadas.");
  unwrap(await targetAdmin.from("trip_members").insert(restoredExtraMemberships), "restauração dos vínculos adicionais pela API Supabase local");
  const targetInvitation = unwrap(await targetAdmin.from("trip_invitations")
    .select("id,trip_id,invited_by,invited_user_id,invited_email,role,status")
    .eq("id", sourceInvitationId)
    .single(), "verificação do convite restaurado");
  assert.deepEqual(targetInvitation, {
    ...restoredCollaboration.invitation,
    invited_by: targetIdBySourceId.get(restoredCollaboration.invitation.invited_by),
    invited_user_id: targetIdBySourceId.get(restoredCollaboration.invitation.invited_user_id),
  }, "O convite deve manter estado/papel e apontar aos usuários remapeados.");

  const targetOwnerId = targetIdByRole.get("owner");
  const targetObjectPath = sourceObjectPath.replace(sourceUserId, targetOwnerId);

  const restoredUpload = unwrap(await targetAdmin.storage.from(storageBucket).upload(
    targetObjectPath,
    restoredFileBytes,
    { contentType: restoredManifest.storage.objects[0].contentType, upsert: true },
  ), "restauração do comprovante no Storage temporário");
  assert.ok(restoredUpload, "O Storage temporário deve aceitar o objeto restaurado.");

  for (const actor of sourceActors) {
    const client = localClient(targetStatus.apiUrl, targetStatus.anonKey);
    const signedIn = unwrap(await client.auth.signInWithPassword({ email: actor.email, password: actor.password }), `login restaurado do usuário ${actor.role}`);
    assert.equal(signedIn.user?.id, targetIdByRole.get(actor.role), `A conta ${actor.role} deve autenticar com o ID remapeado.`);
    targetClientByRole.set(actor.role, client);
    const profile = unwrap(await client.from("profiles").select("id,display_name").eq("id", targetIdByRole.get(actor.role)).maybeSingle(), `leitura RLS do perfil ${actor.role}`);
    assert.equal(profile?.display_name, actor.fullName, `O perfil Auth do usuário ${actor.role} deve ser reprovisionado.`);
  }

  const targetOwnerClient = targetClientByRole.get("owner");
  const targetEditorClient = targetClientByRole.get("editor");
  const targetViewerClient = targetClientByRole.get("viewer");
  const targetOutsiderClient = targetClientByRole.get("outsider");
  const targetPendingClient = targetClientByRole.get("pending");
  for (const [role, expected] of [["owner", true], ["editor", true], ["viewer", true], ["outsider", false], ["pending", false]]) {
    const visibleTrip = unwrap(await targetClientByRole.get(role).from("trips").select("id").eq("id", sourceTripId).maybeSingle(), `RLS restaurada da viagem para ${role}`);
    assert.equal(Boolean(visibleTrip), expected, `A restauração deve preservar o acesso de ${role}.`);
  }

  const restoredTrip = unwrap(await targetOwnerClient.from("trips").select("id,title").eq("id", sourceTripId).maybeSingle(), "leitura RLS da viagem restaurada");
  assert.equal(restoredTrip?.id, sourceTripId);
  const restoredBookings = unwrap(await targetOwnerClient.from("bookings").select("id,created_by,cash_amount_cents").eq("trip_id", sourceTripId), "leitura RLS das reservas restauradas");
  assert.equal(restoredBookings.length, 2, "A restauração deve incluir reservas criadas por owner e editor.");
  const restoredOwnerBooking = restoredBookings.find((item) => item.id === sourceBookingId);
  const restoredEditorBooking = restoredBookings.find((item) => item.id === sourceEditorBookingId);
  assert.equal(restoredOwnerBooking?.cash_amount_cents, 12345);
  assert.equal(restoredOwnerBooking?.created_by, targetIdByRole.get("owner"));
  assert.equal(restoredEditorBooking?.created_by, targetIdByRole.get("editor"));
  const editorBookingVisible = unwrap(await targetEditorClient.from("bookings").select("id").eq("id", sourceEditorBookingId).maybeSingle(), "leitura da reserva criada pelo editor restaurado");
  assert.equal(editorBookingVisible?.id, sourceEditorBookingId);

  const restoredAttachment = unwrap(await targetOwnerClient.from("booking_attachments").select("id,lifecycle_status,storage_path").eq("id", sourceAttachmentId).maybeSingle(), "leitura RLS do anexo restaurado");
  assert.equal(restoredAttachment?.lifecycle_status, "ready");
  assert.equal(restoredAttachment?.storage_path, targetObjectPath, "O caminho do anexo deve referenciar o usuário reprovisionado.");

  const viewerSignedUrl = unwrap(await targetViewerClient.storage.from(storageBucket).createSignedUrl(targetObjectPath, 60), "URL assinada do viewer após restaurar o vínculo");
  assert.ok(viewerSignedUrl.signedUrl, "Viewer membro deve acessar o comprovante restaurado.");
  const outsiderSignedUrl = await targetOutsiderClient.storage.from(storageBucket).createSignedUrl(targetObjectPath, 60);
  assert.ok(outsiderSignedUrl.error, "Usuário externo não deve obter URL do comprovante restaurado.");
  const pendingSignedUrl = await targetPendingClient.storage.from(storageBucket).createSignedUrl(targetObjectPath, 60);
  assert.ok(pendingSignedUrl.error, "Convite pendente não deve obter URL do comprovante restaurado.");
  const restoredDownload = unwrap(await targetViewerClient.storage.from(storageBucket).download(targetObjectPath), "download autenticado do comprovante pelo viewer restaurado");
  assert.equal(sha256(Buffer.from(await restoredDownload.arrayBuffer())), restoredManifest.storage.objects[0].sha256, "Checksum após restauração deve ser idêntico ao backup.");

  const editorCreatedBooking = unwrap(await targetEditorClient.from("bookings").insert({
    trip_id: sourceTripId,
    created_by: targetIdByRole.get("editor"),
    client_request_id: randomUUID(),
    category: "other",
    title: "Permissão de editor após restore",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 0,
    fees_cents: 0,
  }).select("id").single(), "criação permitida ao editor após restore");
  unwrap(await targetEditorClient.from("bookings").delete().eq("id", editorCreatedBooking.id).select("id").single(), "limpeza da gravação sintética do editor restaurado");
  const viewerWrite = await targetViewerClient.from("bookings").insert({
    trip_id: sourceTripId,
    created_by: targetIdByRole.get("viewer"),
    client_request_id: randomUUID(),
    category: "other",
    title: "Viewer não pode gravar após restore",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 0,
    fees_cents: 0,
  }).select("id").maybeSingle();
  assert.ok(viewerWrite.error || !viewerWrite.data, "Viewer deve continuar sem permissão de escrita após restore.");

  unwrap(await targetPendingClient.rpc("accept_trip_invitation", { requested_invitation_id: sourceInvitationId }), "aceitação do convite no ambiente restaurado");
  const pendingAfterAcceptance = unwrap(await targetPendingClient.from("trips").select("id").eq("id", sourceTripId).maybeSingle(), "leitura após aceitar convite restaurado");
  assert.equal(pendingAfterAcceptance?.id, sourceTripId);
  const pendingWriteAfterAcceptance = await targetPendingClient.from("bookings").insert({
    trip_id: sourceTripId,
    created_by: targetIdByRole.get("pending"),
    client_request_id: randomUUID(),
    category: "other",
    title: "Viewer convidado não pode gravar após restore",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 0,
    fees_cents: 0,
  }).select("id").maybeSingle();
  assert.ok(pendingWriteAfterAcceptance.error || !pendingWriteAfterAcceptance.data, "Aceitar convite de leitura não deve elevar a permissão.");

  console.log("✓ dados PostgreSQL, migrations, manifesto de colaboração e checksums restaurados em stack local distinta");
  console.log("✓ 5 contas reprovisionadas; owner/editor/viewer, usuário externo e convite pendente remapeados");
  console.log("✓ reservas, vínculos, convite, profiles e permissões RLS conferidos após restore");
  console.log("✓ comprovante restaurado no Storage, acesso por membro validado e checksum conferido");
} catch (error) {
  runError = error instanceof Error ? error : new Error("Falha desconhecida no ensaio local.");
} finally {
  if (sourceAdmin && sourceObjectUploaded && sourceObjectPath) {
    const removed = await sourceAdmin.storage.from(storageBucket).remove([sourceObjectPath]);
    if (removed.error) cleanupError = new Error("Não consegui remover o objeto sintético da origem; os registros vinculados foram preservados.");
    else sourceObjectUploaded = false;
  }

  if (sourceAdmin && sourceTripId && !sourceObjectUploaded) {
    const removedTrip = await sourceAdmin.from("trips").delete().eq("id", sourceTripId);
    if (removedTrip.error) cleanupError ??= new Error("Não consegui remover a viagem sintética da origem.");
    else sourceTripId = "";
  }

  if (sourceAdmin && sourceActors.length && !sourceObjectUploaded && !sourceTripId) {
    for (const actor of [...sourceActors].reverse()) {
      const removedUser = await sourceAdmin.auth.admin.deleteUser(actor.id);
      if (removedUser.error) cleanupError ??= new Error("Não consegui remover todas as contas sintéticas da origem.");
    }
  }

  if (sourceAdmin && sourceDbContainer && !sourceObjectUploaded && !sourceTripId) {
    try {
      assertSourceHasNoUserData(sourceDbContainer);
      await assertStorageIsEmpty(sourceAdmin);
    } catch {
      cleanupError ??= new Error("A origem local não voltou ao estado vazio esperado após remover os fixtures sintéticos.");
    }
  }

  if (targetStartAttempted && targetWorkdir) {
    try {
      runSupabase(["stop", "--project-id", targetProjectId, "--no-backup", "--yes"], targetWorkdir, {
        label: "parada da stack descartável de restauração",
      });
      targetStopped = true;
    } catch {
      cleanupError ??= new Error(`Não consegui parar a stack temporária ${targetProjectId}; ela foi preservada para limpeza manual.`);
      targetStopped = false;
    }
  }

  if (tempRoot && targetStopped) {
    await rm(tempRoot, { recursive: true, force: true });
  } else if (tempRoot && !targetStopped) {
    console.error(`Artefatos privados temporários preservados em ${tempRoot} para permitir a limpeza da stack.`);
  }
}

if (cleanupError) {
  console.error(`✗ Limpeza: ${cleanupError.message}`);
  process.exitCode = 1;
}
if (runError) {
  console.error(`✗ Ensaio de backup/restauração local: ${runError.message}`);
  process.exitCode = 1;
}
