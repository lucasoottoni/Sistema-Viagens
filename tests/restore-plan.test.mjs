import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  MANAGED_SCHEMAS,
  REQUIRED_MANIFEST_FORMAT_VERSION,
  REQUIRED_MANIFEST_KIND,
  RESTORE_PLAN_FORMAT_VERSION,
  RESTORE_PLAN_KIND,
  assertSafeRegularFile,
  buildRestorePlan,
  formatRestorePlanReport,
  isValidByteCount,
  isValidSha256,
  maskEmail,
  normalizeCapturedAt,
  sanitizeReportText,
  validateManifestStructure,
  validateSafeManifestPath,
  validateSchemaTarget,
} from "../scripts/plan-supabase-restore.mjs";

function createValidSyntheticManifest(overrides = {}) {
  return {
    formatVersion: 1,
    kind: "partiu-operational-backup",
    capturedAt: "2026-09-27T12:00:00.000Z",
    projectHost: "127.0.0.1:54321",
    database: {
      file: "database.dump",
      bytes: 1024,
      sha256: "01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b",
    },
    auth: {
      file: "auth-users.json",
      bytes: 256,
      sha256: "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
      count: 2,
    },
    migrations: [
      {
        file: "migrations/202609200001_init.sql",
        bytes: 512,
        sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      },
      {
        file: "migrations/202609210001_trips.sql",
        bytes: 768,
        sha256: "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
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
            path: "trip-1/receipt.pdf",
            archiveFile: "storage/booking-attachments/trip-1/receipt.pdf",
            contentType: "application/pdf",
            bytes: 2048,
            sha256: "4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a",
          },
        ],
      },
      {
        id: "shopping-images",
        name: "shopping-images",
        public: false,
        objects: [
          {
            bucket: "shopping-images",
            path: "item-1/photo.jpg",
            archiveFile: "storage/shopping-images/item-1/photo.jpg",
            contentType: "image/jpeg",
            bytes: 4096,
            sha256: "ef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe39d",
          },
        ],
      },
    ],
    ...overrides,
  };
}

function createSyntheticAuthUsers() {
  return [
    {
      id: "a0000000-0000-4000-8000-000000000001",
      email: "owner.travel@partiu.com",
    },
    {
      id: "b0000000-0000-4000-8000-000000000002",
      email: "editor.guest@external.org",
    },
  ];
}

test("buildRestorePlan gera plano bem-sucedido com todas as 5 etapas estruturadas e sem PII", async () => {
  const manifest = createValidSyntheticManifest();
  const authUsers = createSyntheticAuthUsers();

  const plan = await buildRestorePlan(manifest, { authUsers });

  assert.equal(plan.formatVersion, RESTORE_PLAN_FORMAT_VERSION);
  assert.equal(plan.kind, RESTORE_PLAN_KIND);
  assert.ok(plan.createdAt);
  assert.equal(plan.sourceBackup.databaseBytes, 1024);
  assert.equal(plan.sourceBackup.storageBucketCount, 2);
  assert.equal(plan.sourceBackup.storageObjectCount, 2);
  assert.equal(plan.sourceBackup.projectHost, undefined, "projectHost não deve ser incluído");

  // Check 5 Steps Presence
  const { steps } = plan;
  assert.ok(steps.step1_migrations, "Etapa 1 deve existir");
  assert.ok(steps.step2_database, "Etapa 2 deve existir");
  assert.ok(steps.step3_auth_users, "Etapa 3 deve existir");
  assert.ok(steps.step4_storage, "Etapa 4 deve existir");
  assert.ok(steps.step5_post_restore, "Etapa 5 deve existir");

  // Step 1 assertions
  assert.equal(steps.step1_migrations.count, 2);
  assert.equal(steps.step1_migrations.backupMigrations, undefined, "Nomes de migrations não devem aparecer no plano");
  assert.equal(steps.step1_migrations.missingInTargetCount, 0);
  assert.equal(steps.step1_migrations.targetHasExtraCount, 0);

  // Step 2 assertions: static guidance only, no executable shell string
  assert.equal(steps.step2_database.file, undefined, "Nome/caminho do dump não deve aparecer no plano");
  assert.equal(steps.step2_database.bytes, 1024);
  assert.equal(steps.step2_database.targetSchema, "public");
  assert.equal(steps.step2_database.recommendedCommand, undefined, "Não deve gerar comando dinâmico executável");
  assert.deepEqual(steps.step2_database.staticRestoreGuidance.requiredFlags, [
    "--clean",
    "--if-exists",
    "--no-owner",
    "--no-privileges",
    "--schema=public",
  ]);
  assert.equal(
    steps.step2_database.staticRestoreGuidance.placeholderArgument,
    "<caminho_local_do_dump_verificado>"
  );

  // Step 3 assertions: aggregated user count only, no PII, no UUIDs, no uuidMap
  assert.equal(steps.step3_auth_users.userCount, 2);
  assert.equal(steps.step3_auth_users.inventoryCountVerified, true);
  assert.equal(steps.step3_auth_users.users, undefined, "Array de usuários individuais deve ser omitido");
  assert.equal(steps.step3_auth_users.uuidMap, undefined, "uuidMap deve ser omitido");
  assert.equal(steps.step3_auth_users.passwordRecoveryRequired, true);

  // Step 4 assertions: aggregated bucket metadata only, no individual object paths
  assert.equal(steps.step4_storage.bucketCount, 2);
  assert.equal(steps.step4_storage.totalObjects, 2);
  assert.equal(steps.step4_storage.totalBytes, 6144);
  assert.equal(steps.step4_storage.buckets, undefined, "Nomes e métricas por bucket devem ser omitidos");

  // Step 5 assertions
  assert.ok(steps.step5_post_restore.verificationChecklist.length >= 4);

  // Report generation check
  const report = formatRestorePlanReport(plan);
  assert.ok(report.includes("PLANO DE RESTAURAÇÃO DE BACKUP"));
  assert.ok(report.includes("Etapa 1 — Linha de base e migrations"));
  assert.ok(report.includes("Etapa 2 — Banco de dados relacional"));
  assert.ok(report.includes("Etapa 3 — Usuários de autenticação"));
  assert.ok(report.includes("Etapa 4 — Arquivos do Storage"));
  assert.ok(report.includes("Etapa 5 — Verificação e pós-restauração"));
});

test("manifest-only restore plans do not present an unverified Auth count as factual", async () => {
  const plan = await buildRestorePlan(createValidSyntheticManifest());

  assert.equal(plan.steps.step3_auth_users.userCount, null);
  assert.equal(plan.steps.step3_auth_users.inventoryCountVerified, false);
  assert.equal(plan.sourceBackup.authCount, null);
  const report = formatRestorePlanReport(plan);
  assert.match(report, /Total de usuários no inventário: não verificada/);
  assert.match(report, /Integridade do inventário Auth verificada: Não/);
});

test("managed schema names stay immutable in the exported helper", () => {
  assert.equal(Object.isFrozen(MANAGED_SCHEMAS), true);
  assert.ok(MANAGED_SCHEMAS.includes("auth"));
  assert.throws(() => MANAGED_SCHEMAS.push("public"), TypeError);
  assert.throws(() => validateSchemaTarget("auth"), /schema gerenciado/i);
  assert.equal(validateSchemaTarget("public"), undefined);
});

test("buildRestorePlan rejeita formatos de manifesto desconhecidos ou versões incompatíveis", async () => {
  // Incompatible formatVersion
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ formatVersion: 2 })),
    /Versão de manifesto incompatível/
  );
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ formatVersion: 0 })),
    /Versão de manifesto incompatível/
  );
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ formatVersion: "1" })),
    /Versão de manifesto incompatível/
  );
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ formatVersion: 1.5 })),
    /Versão de manifesto incompatível/
  );

  // Incompatible kind
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ kind: "unknown-backup-type" })),
    /Tipo de manifesto incompatível/
  );

  // Missing sections
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ database: null })),
    /seção 'database' ausente/
  );
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ auth: null })),
    /seção 'auth' ausente/
  );
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ migrations: "not-an-array" })),
    /seção 'migrations' deve ser um array/
  );
  await assert.rejects(
    buildRestorePlan(createValidSyntheticManifest({ storage: "not-an-array" })),
    /seção 'storage' deve ser um array/
  );

  // Non-object or empty input
  await assert.rejects(buildRestorePlan(null), /Entrada inválida/);
  await assert.rejects(buildRestorePlan([]), /Manifesto de backup incompatível/);
});

test("buildRestorePlan valida estritamente tipos, tamanhos em bytes e checksums sem vazar dados arbitrários nos erros", async () => {
  const badManifestBytes = createValidSyntheticManifest();
  badManifestBytes.database.bytes = -100;
  await assert.rejects(
    buildRestorePlan(badManifestBytes),
    /tamanho em bytes inválido/,
    "Deve rejeitar bytes negativos"
  );

  const badManifestFloatBytes = createValidSyntheticManifest();
  badManifestFloatBytes.database.bytes = 1024.5;
  await assert.rejects(
    buildRestorePlan(badManifestFloatBytes),
    /tamanho em bytes inválido/,
    "Deve rejeitar bytes com ponto flutuante"
  );

  const badManifestStringBytes = createValidSyntheticManifest();
  badManifestStringBytes.database.bytes = "1024";
  await assert.rejects(
    buildRestorePlan(badManifestStringBytes),
    /tamanho em bytes inválido/,
    "Deve rejeitar bytes passados como string"
  );

  // Checksum validation
  const injectionSha = "01ba4719c80b6fe9'; DROP TABLE test; --";
  const badManifestSha = createValidSyntheticManifest();
  badManifestSha.database.sha256 = injectionSha;
  await assert.rejects(
    buildRestorePlan(badManifestSha),
    (err) => {
      assert.match(err.message, /checksum SHA-256 inválido/);
      // Ensure the arbitrary injection string is NOT dumped in the error message
      assert.equal(err.message.includes(injectionSha), false, "Erro não deve despejar o payload arbitrário");
      return true;
    }
  );

  const uppercaseSha = "01BA4719C80B6FE911B091A7C05124B64EEECE964E09C058EF8F9805DACA546B";
  const badManifestUpperSha = createValidSyntheticManifest();
  badManifestUpperSha.database.sha256 = uppercaseSha;
  await assert.rejects(
    buildRestorePlan(badManifestUpperSha),
    /checksum SHA-256 inválido/
  );

  // Helper validation directly
  assert.equal(isValidByteCount(0), true);
  assert.equal(isValidByteCount(100), true);
  assert.equal(isValidByteCount(-1), false);
  assert.equal(isValidByteCount(1.5), false);
  assert.equal(isValidByteCount("10"), false);
  assert.equal(isValidByteCount(NaN), false);
  assert.equal(isValidByteCount(Infinity), false);

  assert.equal(isValidSha256("01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b"), true);
  assert.equal(isValidSha256("01ba47"), false);
  assert.equal(isValidSha256("01BA4719C80B6FE911B091A7C05124B64EEECE964E09C058EF8F9805DACA546B"), false);
  assert.equal(isValidSha256(null), false);
});

test("buildRestorePlan não revela caminhos locais ou conteúdo malformado do manifesto em erros", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-private-plan-"));
  const privatePayload = join(directory, "payload-lucas-private-2026");

  try {
    await mkdir(privatePayload, { recursive: true });
    await writeFile(join(privatePayload, "manifest.json"), "{\"private\":\"owner@secret.example\", malformed");

    await assert.rejects(buildRestorePlan(join(directory, "payload-path-secret")), (error) => {
      assert.match(error.message, /Não foi possível acessar o diretório de payload/);
      assert.equal(error.message.includes(directory), false);
      assert.equal(error.message.includes("payload-path-secret"), false);
      return true;
    });
    await assert.rejects(buildRestorePlan(privatePayload), (error) => {
      assert.match(error.message, /não contém JSON válido/);
      assert.equal(error.message.includes("owner@secret.example"), false);
      assert.equal(error.message.includes(privatePayload), false);
      return true;
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("buildRestorePlan rejeita agregados de bytes que excedam o limite inteiro seguro", async () => {
  const manifest = createValidSyntheticManifest({
    storage: [{
      id: "private-bucket",
      name: "private-bucket",
      public: false,
      objects: [
        {
          archiveFile: "storage/private-bucket/a.bin",
          bytes: Number.MAX_SAFE_INTEGER,
          sha256: "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
        },
        {
          archiveFile: "storage/private-bucket/b.bin",
          bytes: 1,
          sha256: "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
        },
      ],
    }],
  });

  await assert.rejects(buildRestorePlan(manifest), /Total de bytes inválido ou fora do limite seguro/);
});

test("buildRestorePlan rejeita path traversal e caminhos absolutos em database.file", async () => {
  const badPaths = [
    "/etc/passwd",
    "../database.dump",
    "../../etc/passwd",
    "./../database.dump",
    "db\\dump.sql",
    "db\0dump.sql",
    "database.dump/",
    "",
    "   ",
    null,
  ];

  for (const badPath of badPaths) {
    const manifest = createValidSyntheticManifest();
    manifest.database.file = badPath;
    await assert.rejects(
      buildRestorePlan(manifest),
      (err) => {
        assert.match(err.message, /entrada insegura/);
        // Error message must NOT dump the untrusted path
        if (typeof badPath === "string" && badPath.length > 3) {
          assert.equal(err.message.includes(badPath), false, "Erro não deve despejar caminho não sanitizado");
        }
        return true;
      },
      `Deveria rejeitar database.file: ${String(badPath)}`
    );
  }
});

test("buildRestorePlan rejeita path traversal e caminhos absolutos em auth.file", async () => {
  const badPaths = [
    "/etc/shadow",
    "../auth-users.json",
    "auth/../../etc/shadow",
    "auth\\users.json",
    "owner@private.example\n[FAKE ERROR]",
    "",
    null,
  ];

  for (const badPath of badPaths) {
    const manifest = createValidSyntheticManifest();
    manifest.auth.file = badPath;
    await assert.rejects(
      buildRestorePlan(manifest),
      /entrada insegura/,
      `Deveria rejeitar auth.file: ${String(badPath)}`
    );
  }
});

test("buildRestorePlan rejeita path traversal e caminhos absolutos em migrations[].file", async () => {
  const badPaths = [
    "/etc/passwd",
    "../migration.sql",
    "migrations/../../etc/passwd",
    "migrations\\01.sql",
    "",
    null,
  ];

  for (const badPath of badPaths) {
    const manifest = createValidSyntheticManifest();
    manifest.migrations[0].file = badPath;
    await assert.rejects(
      buildRestorePlan(manifest),
      /entrada insegura/,
      `Deveria rejeitar migration.file: ${String(badPath)}`
    );
  }
});

test("buildRestorePlan rejeita path traversal e caminhos absolutos em storage[].objects[].archiveFile", async () => {
  const badPaths = [
    "/etc/passwd",
    "../object.png",
    "storage/../../etc/passwd",
    "storage\\object.png",
    "",
    null,
  ];

  for (const badPath of badPaths) {
    const manifest = createValidSyntheticManifest();
    manifest.storage[0].objects[0].archiveFile = badPath;
    await assert.rejects(
      buildRestorePlan(manifest),
      /entrada insegura/,
      `Deveria rejeitar storage archiveFile: ${String(badPath)}`
    );
  }
});

test("buildRestorePlan valida integridade de arquivos em disco e rejeita checksums divergentes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-plan-verify-"));
  const payloadDir = join(directory, "payload");

  try {
    await mkdir(payloadDir, { recursive: true });
    await mkdir(join(payloadDir, "migrations"), { recursive: true });
    await mkdir(join(payloadDir, "storage", "booking-attachments"), { recursive: true });

    const dbContent = Buffer.from("DUMP CONTENT PUBLIC SCHEMA ONLY\n");
    const dbSha = createHash("sha256").update(dbContent).digest("hex");
    await writeFile(join(payloadDir, "database.dump"), dbContent);

    const authContent = JSON.stringify([
      { id: "a0000000-0000-4000-8000-000000000001", email: "user1@partiu.com" },
    ]);
    const authSha = createHash("sha256").update(authContent).digest("hex");
    await writeFile(join(payloadDir, "auth-users.json"), authContent);

    const migContent = Buffer.from("-- migration 1\n");
    const migSha = createHash("sha256").update(migContent).digest("hex");
    await writeFile(join(payloadDir, "migrations", "202609200001_init.sql"), migContent);

    const storContent = Buffer.from("FILE CONTENT\n");
    const storSha = createHash("sha256").update(storContent).digest("hex");
    await writeFile(
      join(payloadDir, "storage", "booking-attachments", "file.pdf"),
      storContent
    );

    const manifest = {
      formatVersion: 1,
      kind: "partiu-operational-backup",
      capturedAt: "2026-09-27T12:00:00.000Z",
      database: {
        file: "database.dump",
        bytes: dbContent.byteLength,
        sha256: dbSha,
      },
      auth: {
        file: "auth-users.json",
        bytes: Buffer.byteLength(authContent),
        sha256: authSha,
        count: 1,
      },
      migrations: [
        {
          file: "migrations/202609200001_init.sql",
          bytes: migContent.byteLength,
          sha256: migSha,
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
              path: "file.pdf",
              archiveFile: "storage/booking-attachments/file.pdf",
              contentType: "application/pdf",
              bytes: storContent.byteLength,
              sha256: storSha,
            },
          ],
        },
      ],
    };

    await writeFile(join(payloadDir, "manifest.json"), JSON.stringify(manifest, null, 2));

    // 1. Success on matching disk verification
    const plan = await buildRestorePlan(payloadDir);
    assert.equal(plan.steps.step2_database.bytes, dbContent.byteLength);
    assert.equal(plan.steps.step3_auth_users.userCount, 1);

    // 2. Failure when database dump checksum diverges
    const badDbManifest = structuredClone(manifest);
    badDbManifest.database.sha256 = "0000000000000000000000000000000000000000000000000000000000000000";
    await writeFile(join(payloadDir, "manifest.json"), JSON.stringify(badDbManifest, null, 2));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Checksum do dump do banco não confere/
    );

    // 3. Failure when auth inventory checksum diverges
    const badAuthManifest = structuredClone(manifest);
    badAuthManifest.auth.sha256 = "0000000000000000000000000000000000000000000000000000000000000000";
    await writeFile(join(payloadDir, "manifest.json"), JSON.stringify(badAuthManifest, null, 2));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Checksum do inventário Auth não confere/
    );

    // 4. Failure when migration checksum diverges
    const badMigManifest = structuredClone(manifest);
    badMigManifest.migrations[0].sha256 = "0000000000000000000000000000000000000000000000000000000000000000";
    await writeFile(join(payloadDir, "manifest.json"), JSON.stringify(badMigManifest, null, 2));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Checksum da migration não confere/
    );

    // 5. Failure when storage object checksum diverges
    const badStorManifest = structuredClone(manifest);
    badStorManifest.storage[0].objects[0].sha256 = "0000000000000000000000000000000000000000000000000000000000000000";
    await writeFile(join(payloadDir, "manifest.json"), JSON.stringify(badStorManifest, null, 2));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Checksum do objeto de storage não confere/
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("buildRestorePlan rejeita symlinks no payloadDir, manifest.json, dump, auth, migrations e storage", async () => {
  const directory = await mkdtemp(join(tmpdir(), "partiu-plan-symlink-"));
  const externalDir = await mkdtemp(join(tmpdir(), "partiu-plan-external-"));
  const payloadDir = join(directory, "payload");

  try {
    await mkdir(payloadDir, { recursive: true });
    await mkdir(join(payloadDir, "migrations"), { recursive: true });
    await mkdir(join(payloadDir, "storage", "booking-attachments"), { recursive: true });

    // Create an external secret file that should NEVER be read or followed
    const externalSecretPath = join(externalDir, "secret.txt");
    await writeFile(externalSecretPath, "EXTERNAL_SECRET_DATA_DO_NOT_READ\n");

    const dbContent = Buffer.from("VALID_DB_DUMP\n");
    const dbSha = createHash("sha256").update(dbContent).digest("hex");
    await writeFile(join(payloadDir, "database.dump"), dbContent);

    const authContent = JSON.stringify([{ id: "a0000000-0000-4000-8000-000000000001", email: "user@partiu.com" }]);
    const authSha = createHash("sha256").update(authContent).digest("hex");
    await writeFile(join(payloadDir, "auth-users.json"), authContent);

    const migContent = Buffer.from("-- mig\n");
    const migSha = createHash("sha256").update(migContent).digest("hex");
    await writeFile(join(payloadDir, "migrations", "202609200001_init.sql"), migContent);

    const storContent = Buffer.from("STOR\n");
    const storSha = createHash("sha256").update(storContent).digest("hex");
    await writeFile(join(payloadDir, "storage", "booking-attachments", "file.pdf"), storContent);

    const validManifest = {
      formatVersion: 1,
      kind: "partiu-operational-backup",
      database: { file: "database.dump", bytes: dbContent.byteLength, sha256: dbSha },
      auth: { file: "auth-users.json", bytes: Buffer.byteLength(authContent), sha256: authSha, count: 1 },
      migrations: [{ file: "migrations/202609200001_init.sql", bytes: migContent.byteLength, sha256: migSha }],
      storage: [
        {
          id: "booking-attachments",
          name: "booking-attachments",
          public: false,
          objects: [
            {
              bucket: "booking-attachments",
              path: "file.pdf",
              archiveFile: "storage/booking-attachments/file.pdf",
              contentType: "application/pdf",
              bytes: storContent.byteLength,
              sha256: storSha,
            },
          ],
        },
      ],
    };

    await writeFile(join(payloadDir, "manifest.json"), JSON.stringify(validManifest, null, 2));

    // Baseline: legitimate payload directory works
    const baseline = await buildRestorePlan(payloadDir);
    assert.ok(baseline);

    // Scenario 1: payloadDir itself is a symlink
    const symlinkPayloadDir = join(directory, "payload-symlink");
    await symlink(payloadDir, symlinkPayloadDir);
    await assert.rejects(
      buildRestorePlan(symlinkPayloadDir),
      /Diretório de payload.*symlink/
    );

    // Scenario 2: manifest.json is a symlink pointing to an external file
    const symlinkManifestDir = join(directory, "payload-symlink-manifest");
    await mkdir(symlinkManifestDir, { recursive: true });
    await symlink(externalSecretPath, join(symlinkManifestDir, "manifest.json"));
    await assert.rejects(
      buildRestorePlan(symlinkManifestDir),
      /Arquivo manifest.json é um symlink/
    );

    // Scenario 3: database.dump is a symlink pointing to external secret file
    await rm(join(payloadDir, "database.dump"));
    await symlink(externalSecretPath, join(payloadDir, "database.dump"));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Symlink detectado no payload de backup/
    );
    // Restore valid database.dump
    await rm(join(payloadDir, "database.dump"));
    await writeFile(join(payloadDir, "database.dump"), dbContent);

    // Scenario 4: auth-users.json is a symlink
    await rm(join(payloadDir, "auth-users.json"));
    await symlink(externalSecretPath, join(payloadDir, "auth-users.json"));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Symlink detectado no payload de backup/
    );
    // Restore valid auth-users.json
    await rm(join(payloadDir, "auth-users.json"));
    await writeFile(join(payloadDir, "auth-users.json"), authContent);

    // Scenario 5: intermediate directory (migrations) is a symlink to external dir
    await rm(join(payloadDir, "migrations"), { recursive: true, force: true });
    await symlink(externalDir, join(payloadDir, "migrations"));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Symlink detectado no payload de backup/
    );
    // Restore valid migrations dir
    await rm(join(payloadDir, "migrations"));
    await mkdir(join(payloadDir, "migrations"), { recursive: true });
    await writeFile(join(payloadDir, "migrations", "202609200001_init.sql"), migContent);

    // Scenario 6: storage object archiveFile is a symlink
    await rm(join(payloadDir, "storage", "booking-attachments", "file.pdf"));
    await symlink(externalSecretPath, join(payloadDir, "storage", "booking-attachments", "file.pdf"));
    await assert.rejects(
      buildRestorePlan(payloadDir),
      /Symlink detectado no payload de backup/
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
    await rm(externalDir, { recursive: true, force: true });
  }
});

test("buildRestorePlan e formatRestorePlanReport garantem redaction total de PII, UUIDs, emails, host e paths no JSON e relatório", async () => {
  const rawUsers = [
    { id: "a0000000-0000-4000-8000-000000000001", email: "secret.owner@vip.org" },
    { id: "b0000000-0000-4000-8000-000000000002", email: "secret.editor@private.com" },
  ];

  const manifest = createValidSyntheticManifest({
    projectHost: "secret-internal-host.supabase.co:5432",
    database: {
      file: "private-dump-for-trip-vip.dump",
      bytes: 1024,
      sha256: "01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b",
    },
    auth: {
      file: "private-auth-for-owner.json",
      bytes: 256,
      sha256: "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
      count: 2,
    },
    migrations: [{
      file: "migrations/private-trip-vip-secret.sql",
      bytes: 512,
      sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    }],
    storage: [
      {
        id: "private-booking-bucket-for-owner-vip",
        name: "private-booking-bucket-for-owner-vip",
        public: false,
        objects: [
          {
            bucket: "private-booking-bucket",
            path: "trip-vip-1234/confidential-passport.pdf",
            archiveFile: "storage/private-booking-bucket-for-owner-vip/trip-vip-1234/confidential-passport.pdf",
            bytes: 5000,
            sha256: "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
          },
        ],
      },
    ],
  });

  const plan = await buildRestorePlan(manifest, { authUsers: rawUsers });

  // 1. In JSON plan object:
  assert.equal(plan.steps.step3_auth_users.users, undefined, "users array must not be in JSON");
  assert.equal(plan.steps.step3_auth_users.uuidMap, undefined, "uuidMap must not be in JSON");
  assert.equal(plan.sourceBackup.projectHost, undefined, "projectHost must not be in JSON");
  assert.equal(plan.steps.step2_database.file, undefined, "database file path must not be in JSON");
  assert.equal(plan.steps.step3_auth_users.inventoryFile, undefined, "auth inventory path must not be in JSON");
  assert.equal(plan.steps.step1_migrations.backupMigrations, undefined, "migration names must not be in JSON");
  assert.equal(plan.steps.step1_migrations.missingInTarget, undefined, "target migration names must not be in JSON");
  assert.equal(plan.steps.step4_storage.buckets, undefined, "bucket IDs and names must not be in JSON");

  const jsonStr = JSON.stringify(plan);

  // Must not contain any user UUIDs
  assert.equal(jsonStr.includes("a0000000-0000-4000-8000-000000000001"), false);
  assert.equal(jsonStr.includes("b0000000-0000-4000-8000-000000000002"), false);

  // Must not contain any emails (raw or masked)
  assert.equal(jsonStr.includes("secret.owner@vip.org"), false);
  assert.equal(jsonStr.includes("secret.editor@private.com"), false);
  assert.equal(jsonStr.includes("s***@vip.org"), false);
  assert.equal(jsonStr.includes("s***@private.com"), false);

  // Must not contain host / project name
  assert.equal(jsonStr.includes("secret-internal-host"), false);
  assert.equal(jsonStr.includes("private-dump-for-trip-vip"), false);
  assert.equal(jsonStr.includes("private-auth-for-owner"), false);
  assert.equal(jsonStr.includes("private-trip-vip-secret"), false);
  assert.equal(jsonStr.includes("private-booking-bucket-for-owner-vip"), false);

  // Must not contain individual storage file paths or names
  assert.equal(jsonStr.includes("trip-vip-1234"), false);
  assert.equal(jsonStr.includes("confidential-passport.pdf"), false);

  // 2. In formatted text report:
  const report = formatRestorePlanReport(plan);

  // Must not contain UUIDs
  assert.equal(report.includes("a0000000-0000-4000-8000-000000000001"), false);
  assert.equal(report.includes("b0000000-0000-4000-8000-000000000002"), false);

  // Must not contain emails
  assert.equal(report.includes("secret.owner@vip.org"), false);
  assert.equal(report.includes("secret.editor@private.com"), false);
  assert.equal(report.includes("@vip.org"), false);
  assert.equal(report.includes("@private.com"), false);

  // Must not contain host
  assert.equal(report.includes("secret-internal-host"), false);
  assert.equal(report.includes("private-dump-for-trip-vip"), false);
  assert.equal(report.includes("private-auth-for-owner"), false);
  assert.equal(report.includes("private-trip-vip-secret"), false);
  assert.equal(report.includes("private-booking-bucket-for-owner-vip"), false);

  // Must not contain individual storage paths
  assert.equal(report.includes("trip-vip-1234"), false);
  assert.equal(report.includes("confidential-passport.pdf"), false);

  // Contains aggregated metrics only
  assert.ok(report.includes("Total de usuários no inventário: 2"));
  assert.ok(report.includes("Buckets envolvidos: 1"));
  assert.ok(report.includes("Total de objetos: 1"));
});

test("buildRestorePlan não gera comandos dinâmicos de shell copiáveis e fornece flags estáticas seguras com placeholder", async () => {
  const maliciousFileManifest = createValidSyntheticManifest({
    database: {
      file: "database.dump",
      bytes: 1024,
      sha256: "01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b",
    },
  });

  const plan = await buildRestorePlan(maliciousFileManifest);

  // Must NOT have executable shell string interpolating file
  assert.equal(plan.steps.step2_database.recommendedCommand, undefined);

  // Must have structured static flags and safe non-executable placeholder
  assert.ok(plan.steps.step2_database.staticRestoreGuidance);
  assert.deepEqual(plan.steps.step2_database.staticRestoreGuidance.requiredFlags, [
    "--clean",
    "--if-exists",
    "--no-owner",
    "--no-privileges",
    "--schema=public",
  ]);
  assert.equal(
    plan.steps.step2_database.staticRestoreGuidance.placeholderArgument,
    "<caminho_local_do_dump_verificado>"
  );

  const report = formatRestorePlanReport(plan);
  assert.ok(report.includes("<caminho_local_do_dump_verificado>"));
  // Report must not have a raw dynamic command line
  assert.equal(report.includes("pg_restore --clean --if-exists --no-owner --no-privileges --schema=public database.dump"), false);
});

test("formatRestorePlanReport sanitiza e neutraliza tentativas de injeção ANSI, quebras de linha e caracteres de controle", async () => {
  const injectionManifest = createValidSyntheticManifest({
    capturedAt: "2026-09-27T12:00:00Z\x1b[31;1m[FAKE HEADER]\x1b[0m",
    storage: [
      {
        id: "bucket-normal",
        name: "bucket-with\r\n[INJECTED STEP] Malicious\x1b[0m",
        public: false,
        objects: [],
      },
    ],
  });

  const plan = await buildRestorePlan(injectionManifest);
  const report = formatRestorePlanReport(plan);

  // Verify that ANSI escape codes were stripped
  assert.equal(report.includes("\x1b["), false, "Códigos ANSI não devem existir no relatório");
  // Verify that injected newlines did not create a new top-level fake step
  assert.equal(report.includes("\r\n[INJECTED STEP]"), false, "Quebras de linha injetadas devem ser removidas");
  assert.equal(report.includes("[FAKE HEADER]"), false, "Timestamp fora do formato permitido deve ser omitido");
  assert.equal(report.includes("bucket-with"), false, "Nome arbitrário de bucket deve ser omitido");
  assert.equal(plan.sourceBackup.capturedAt, "");

  const tampered = await buildRestorePlan(createValidSyntheticManifest(), {
    authUsers: createSyntheticAuthUsers(),
  });
  tampered.createdAt = "owner@private.example\r\n\u001b[31mFAKE STEP\u001b[0m";
  tampered.sourceBackup.capturedAt = "../../private/path\n\u001b[31mINJECTED\u001b[0m";
  tampered.steps.step1_migrations.title = "owner@private.example\n[INJECTED]";
  tampered.steps.step1_migrations.status = "owner@private.example\n[INJECTED]";
  tampered.steps.step1_migrations.guidance = "../../private/path\u001b[31m";
  tampered.steps.step2_database.staticRestoreGuidance.requiredFlags = ["--host=private.example", "\u001b[31m"];
  tampered.steps.step3_auth_users.securityNote = "owner@private.example";
  tampered.steps.step4_storage.reconciliationGuidance = "../../private/path";
  tampered.steps.step5_post_restore.verificationChecklist = [{
    check: "owner@private.example",
    description: "\r\n[INJECTED]",
  }];
  tampered.limitations = ["owner@private.example", "../../private/path"];

  const tamperedReport = formatRestorePlanReport(tampered);
  assert.equal(tamperedReport.includes("owner@private.example"), false);
  assert.equal(tamperedReport.includes("../../private/path"), false);
  assert.equal(tamperedReport.includes("private.example"), false);
  assert.equal(tamperedReport.includes("[INJECTED]"), false);
  assert.equal(tamperedReport.includes("\u001b"), false);
  assert.match(tamperedReport, /Status de compatibilidade: Não verificado/);

  // Direct unit test of sanitizeReportText
  assert.equal(sanitizeReportText("\x1b[32mTexto Verde\x1b[0m"), "Texto Verde");
  assert.equal(sanitizeReportText("Linha 1\r\nLinha 2"), "Linha 1Linha 2");
  assert.equal(sanitizeReportText("Clean text"), "Clean text");
  assert.equal(sanitizeReportText(null), "");
});

test("normalizeCapturedAt conserva apenas timestamps ISO válidos do formato de backup", () => {
  assert.equal(normalizeCapturedAt("2026-09-27T12:00:00.000Z"), "2026-09-27T12:00:00.000Z");
  assert.equal(normalizeCapturedAt("2026-02-30T12:00:00.000Z"), "");
  assert.equal(normalizeCapturedAt("2026-09-27T12:00:00.000Z user@private.com"), "");
  assert.equal(normalizeCapturedAt(null), "");
});

test("buildRestorePlan garante imutabilidade total do manifesto de entrada", async () => {
  const originalManifest = createValidSyntheticManifest();
  const serializedBefore = JSON.stringify(originalManifest);

  // Freeze the input object to guarantee runtime error if any mutation is attempted
  Object.freeze(originalManifest);
  Object.freeze(originalManifest.database);
  Object.freeze(originalManifest.auth);
  Object.freeze(originalManifest.migrations);
  Object.freeze(originalManifest.storage);

  const plan = await buildRestorePlan(originalManifest, {
    authUsers: createSyntheticAuthUsers(),
  });

  assert.ok(plan);
  const serializedAfter = JSON.stringify(originalManifest);
  assert.equal(serializedBefore, serializedAfter, "Manifesto de entrada foi mutado!");
});

test("buildRestorePlan rejeita tentativas de restauração em schemas gerenciados", async () => {
  const manifest = createValidSyntheticManifest();

  // Test individual managed schemas
  const forbidden = ["auth", "storage", "vault", "realtime", "extensions", "graphql"];

  for (const schema of forbidden) {
    await assert.rejects(
      buildRestorePlan(manifest, { targetSchema: schema }),
      /Tentativa de restaurar no schema gerenciado.*é proibida/,
      `Deveria proibir targetSchema: ${schema}`
    );

    await assert.rejects(
      buildRestorePlan(manifest, { targetSchemas: ["public", schema] }),
      /Tentativa de restaurar no schema gerenciado.*é proibida/,
      `Deveria proibir targetSchemas contendo: ${schema}`
    );

    await assert.rejects(
      buildRestorePlan(manifest, { allowedSchemas: [schema] }),
      /Tentativa de restaurar no schema gerenciado.*é proibida/,
      `Deveria proibir allowedSchemas contendo: ${schema}`
    );
  }

  // Permitted schemas should not throw
  assert.doesNotThrow(() => validateSchemaTarget("public"));
  assert.doesNotThrow(() => validateSchemaTarget("app_data"));
  assert.throws(() => validateSchemaTarget("auth"), /Tentativa de restaurar no schema gerenciado/);
});

test("buildRestorePlan compara migrations do backup com migrations alvo", async () => {
  const manifest = createValidSyntheticManifest();

  // 1. Identical migrations -> compatible
  const planSame = await buildRestorePlan(manifest, {
    targetMigrations: [
      "migrations/202609200001_init.sql",
      "migrations/202609210001_trips.sql",
    ],
  });
  assert.equal(planSame.steps.step1_migrations.status, "compatible");
  assert.equal(planSame.steps.step1_migrations.missingInTargetCount, 0);
  assert.equal(planSame.steps.step1_migrations.targetHasExtraCount, 0);

  // 2. Target missing migration -> divergent
  const planMissing = await buildRestorePlan(manifest, {
    targetMigrations: ["migrations/202609200001_init.sql"],
  });
  assert.equal(planMissing.steps.step1_migrations.status, "divergent");
  assert.equal(planMissing.steps.step1_migrations.missingInTargetCount, 1);
  assert.equal(JSON.stringify(planMissing).includes("202609210001_trips.sql"), false);

  // 3. Target has newer migration -> target_ahead
  const planAhead = await buildRestorePlan(manifest, {
    targetMigrations: [
      "migrations/202609200001_init.sql",
      "migrations/202609210001_trips.sql",
      "migrations/202609220001_extra.sql",
    ],
  });
  assert.equal(planAhead.steps.step1_migrations.status, "target_ahead");
  assert.equal(planAhead.steps.step1_migrations.targetHasExtraCount, 1);
  assert.equal(JSON.stringify(planAhead).includes("202609220001_extra.sql"), false);

  // 4. Order divergence -> divergent
  const planDivergent = await buildRestorePlan(manifest, {
    targetMigrations: [
      "migrations/202609210001_trips.sql",
      "migrations/202609200001_init.sql",
    ],
  });
  assert.equal(planDivergent.steps.step1_migrations.status, "divergent");
  assert.equal(planDivergent.steps.step1_migrations.orderDivergence, true);
});

test("buildRestorePlan rejeita inventário Auth sem vazar identificadores, emails ou valores sensíveis", async () => {
  const manifest = createValidSyntheticManifest();

  const taintedUsers = [
    {
      id: "a0000000-0000-4000-8000-000000000001",
      email: "user@partiu.com",
      encrypted_password: "supersecretpasswordhash",
    },
  ];

  await assert.rejects(buildRestorePlan(manifest, { authUsers: taintedUsers }), (error) => {
    assert.match(error.message, /Inventário Auth inválido ou com campos sensíveis proibidos/);
    assert.equal(error.message.includes(taintedUsers[0].id), false);
    assert.equal(error.message.includes(taintedUsers[0].email), false);
    assert.equal(error.message.includes(taintedUsers[0].encrypted_password), false);
    return true;
  });
});
