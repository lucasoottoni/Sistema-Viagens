import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { constants as fsConstants, createWriteStream } from "node:fs";
import { lstat, open, rename, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const BACKUP_FORMAT = "partiu-supabase-backup-v1";
export const BACKUP_AUTH_TAG_BYTES = 16;
const MAGIC = `${BACKUP_FORMAT}\n`;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MAX_HEADER_BYTES = 64 * 1024;

export function getReadOnlyNoFollowFlags() {
  if ((process.platform === "darwin" || process.platform === "linux") && !fsConstants.O_NOFOLLOW) {
    throw new Error("Proteção O_NOFOLLOW é obrigatória no macOS/Linux mas não está disponível.");
  }
  return fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
}

export function getExclusiveNoFollowFlags() {
  if ((process.platform === "darwin" || process.platform === "linux") && !fsConstants.O_NOFOLLOW) {
    throw new Error("Proteção O_NOFOLLOW é obrigatória no macOS/Linux mas não está disponível.");
  }
  return fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_RDWR | (fsConstants.O_NOFOLLOW ?? 0);
}

function assertSafeDestinationPath(outputPath) {
  if (typeof outputPath !== "string" || !outputPath.trim()) {
    throw new Error("Caminho de destino do backup não informado ou inválido.");
  }
  if (outputPath.endsWith("/") || outputPath.endsWith("\\")) {
    throw new Error("Caminho de destino do backup deve ser um arquivo, não um diretório.");
  }
}

async function assertSafeDestinationTarget(outputPath) {
  try {
    const destStat = await lstat(outputPath);
    if (destStat.isDirectory()) {
      throw new Error("O caminho de destino do backup aponta para um diretório existente.");
    }
    if (destStat.isSymbolicLink()) {
      throw new Error("O caminho de destino do backup aponta para um link simbólico.");
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
}

function deriveKey(passphrase, salt) {
  if (typeof passphrase !== "string" || passphrase.length < 16) {
    throw new Error("A passphrase do backup precisa ter pelo menos 16 caracteres.");
  }
  return scryptSync(passphrase, salt, KEY_BYTES, {
    N: 2 ** 15,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

function assertSafeHeader(header) {
  if (!header || header.format !== BACKUP_FORMAT || header.algorithm !== "aes-256-gcm") {
    throw new Error("Formato de backup desconhecido ou incompatível.");
  }
  if (header.authTagBytes !== BACKUP_AUTH_TAG_BYTES) {
    throw new Error("Tamanho de autenticação do backup incompatível.");
  }
  if (!Number.isSafeInteger(header.ciphertextBytes) || header.ciphertextBytes < 0) {
    throw new Error("Tamanho cifrado inválido no manifesto do backup.");
  }
  if (typeof header.salt !== "string" || !/^[a-f\d]{32}$/i.test(header.salt) ||
      typeof header.iv !== "string" || !/^[a-f\d]{24}$/i.test(header.iv)) {
    throw new Error("Salt ou IV ausente ou inválido no cabeçalho do backup.");
  }
  if (!Number.isSafeInteger(header.archiveBytes) || header.archiveBytes < 0) {
    throw new Error("Tamanho do arquivo original inválido no cabeçalho do backup.");
  }
}

async function readExactly(handle, length, position, message) {
  const buffer = Buffer.alloc(length);
  let totalRead = 0;
  while (totalRead < length) {
    const { bytesRead } = await handle.read(
      buffer,
      totalRead,
      length - totalRead,
      position + totalRead,
    );
    if (bytesRead === 0) throw new Error(message);
    totalRead += bytesRead;
  }
  return buffer;
}

async function readEnvelope(input) {
  const isHandle = Boolean(input && typeof input === "object" && typeof input.read === "function");
  const handle = isHandle ? input : await open(input, getReadOnlyNoFollowFlags());
  try {
    const handleStat = await handle.stat();
    if (!handleStat.isFile()) {
      throw new Error("O arquivo não é um backup Partiu reconhecido.");
    }
    const size = handleStat.size;
    const magic = Buffer.from(MAGIC, "utf8");
    if (size < magic.length) {
      throw new Error("O arquivo não é um backup Partiu reconhecido.");
    }
    const fileMagic = await readExactly(handle, magic.length, 0, "Cabeçalho do backup incompleto.");
    if (fileMagic.compare(magic) !== 0) {
      throw new Error("O arquivo não é um backup Partiu reconhecido.");
    }
    const availableHeaderBytes = Math.min(MAX_HEADER_BYTES + 1, size - magic.length);
    const headerBytes = await readExactly(
      handle,
      availableHeaderBytes,
      magic.length,
      "Cabeçalho do backup incompleto.",
    );
    const headerEnd = headerBytes.indexOf(0x0a);
    if (headerEnd < 0) {
      throw new Error(availableHeaderBytes > MAX_HEADER_BYTES
        ? "Cabeçalho do backup excede o tamanho permitido."
        : "Cabeçalho do backup incompleto.");
    }
    if (headerEnd > MAX_HEADER_BYTES) {
      throw new Error("Cabeçalho do backup excede o tamanho permitido.");
    }
    let header;
    try {
      header = JSON.parse(headerBytes.subarray(0, headerEnd).toString("utf8"));
    } catch {
      throw new Error("Cabeçalho JSON do backup inválido.");
    }
    assertSafeHeader(header);
    const ciphertextOffset = magic.length + headerEnd + 1;
    if (size !== ciphertextOffset + header.ciphertextBytes + header.authTagBytes) {
      throw new Error("Tamanho do payload não corresponde ao cabeçalho do backup.");
    }
    const authTag = await readExactly(
      handle,
      header.authTagBytes,
      ciphertextOffset + header.ciphertextBytes,
      "Tamanho do payload não corresponde ao cabeçalho do backup.",
    );
    return { header, ciphertextOffset, authTag };
  } finally {
    if (!isHandle) {
      await handle.close();
    }
  }
}

export async function encryptArchive({ archivePath, outputPath, passphrase, metadata = {} }) {
  assertSafeDestinationPath(outputPath);
  await assertSafeDestinationTarget(outputPath);

  const flags = getReadOnlyNoFollowFlags();
  const exclusiveFlags = getExclusiveNoFollowFlags();
  const archiveHandle = await open(archivePath, flags);

  const temporaryCiphertext = `${outputPath}.cipher-${process.pid}-${randomUUID()}`;
  const temporaryOutput = `${outputPath}.tmp-${process.pid}-${randomUUID()}`;

  let cipherHandle = null;
  let temporaryOutputHandle = null;

  try {
    const archiveStats = await archiveHandle.stat();
    if (!archiveStats.isFile()) {
      throw new Error("O arquivo original não é um arquivo regular.");
    }
    const salt = randomBytes(SALT_BYTES);
    const iv = randomBytes(IV_BYTES);
    const key = deriveKey(passphrase, salt);
    const cipher = createCipheriv("aes-256-gcm", key, iv);

    const cipherWriteStream = createWriteStream(temporaryCiphertext, { flags: exclusiveFlags, mode: 0o600 });
    await pipeline(
      archiveHandle.createReadStream({ autoClose: false }),
      cipher,
      cipherWriteStream,
    );

    cipherHandle = await open(temporaryCiphertext, flags);
    const cipherStats = await cipherHandle.stat();
    if (!cipherStats.isFile()) {
      throw new Error("O arquivo cifrado temporário não é um arquivo regular.");
    }

    const authTag = cipher.getAuthTag();
    const header = {
      format: BACKUP_FORMAT,
      algorithm: "aes-256-gcm",
      kdf: "scrypt",
      salt: salt.toString("hex"),
      iv: iv.toString("hex"),
      authTagBytes: authTag.byteLength,
      archiveBytes: archiveStats.size,
      archiveSha256: metadata.archiveSha256 ?? null,
      ciphertextBytes: cipherStats.size,
      createdAt: metadata.createdAt ?? new Date().toISOString(),
      projectHost: metadata.projectHost ?? null,
    };

    temporaryOutputHandle = await open(temporaryOutput, exclusiveFlags, 0o600);
    const headerBuffer = Buffer.from(`${MAGIC}${JSON.stringify(header)}\n`, "utf8");
    await temporaryOutputHandle.write(headerBuffer);

    const copyBuffer = Buffer.allocUnsafe(64 * 1024);
    let position = 0;
    while (position < cipherStats.size) {
      const bytesToRead = Math.min(copyBuffer.length, cipherStats.size - position);
      const { bytesRead } = await cipherHandle.read(copyBuffer, 0, bytesToRead, position);
      if (bytesRead === 0) break;
      await temporaryOutputHandle.write(copyBuffer, 0, bytesRead, headerBuffer.byteLength + position);
      position += bytesRead;
    }

    await temporaryOutputHandle.write(authTag, 0, authTag.byteLength, headerBuffer.byteLength + cipherStats.size);

    await cipherHandle.close();
    cipherHandle = null;

    const outputStats = await temporaryOutputHandle.stat();
    if (outputStats.size !== headerBuffer.byteLength + cipherStats.size + authTag.byteLength) {
      throw new Error("Tamanho final do payload temporário não corresponde ao esperado.");
    }

    await temporaryOutputHandle.close();
    temporaryOutputHandle = null;

    await assertSafeDestinationTarget(outputPath);
    await rename(temporaryOutput, outputPath);
    return { header, bytes: (await stat(outputPath)).size };
  } finally {
    if (cipherHandle) {
      await cipherHandle.close().catch(() => {});
    }
    if (temporaryOutputHandle) {
      await temporaryOutputHandle.close().catch(() => {});
    }
    await archiveHandle.close().catch(() => {});
    await rm(temporaryCiphertext, { force: true });
    await rm(temporaryOutput, { force: true });
  }
}

export async function decryptArchive({ inputPath, inputHandle, outputPath, passphrase }) {
  assertSafeDestinationPath(outputPath);
  await assertSafeDestinationTarget(outputPath);

  const isExternalHandle = Boolean(inputHandle && typeof inputHandle.read === "function");
  let handle = isExternalHandle ? inputHandle : null;
  let closeHandleOnFinish = !isExternalHandle;

  if (!handle) {
    if (!inputPath || typeof inputPath !== "string") {
      throw new Error("Caminho de entrada do backup não informado.");
    }
    const pathStat = await lstat(inputPath);
    if (pathStat.isSymbolicLink() || !pathStat.isFile()) {
      throw new Error("O arquivo de backup informado não é um arquivo regular.");
    }
    const flags = getReadOnlyNoFollowFlags();
    handle = await open(inputPath, flags);
    const handleStat = await handle.stat();
    if (!handleStat.isFile() || handleStat.dev !== pathStat.dev || handleStat.ino !== pathStat.ino) {
      await handle.close();
      throw new Error("O arquivo de backup informado não é um arquivo regular.");
    }
  }

  const temporaryOutput = `${outputPath}.tmp-${process.pid}-${randomUUID()}`;

  try {
    const handleStat = await handle.stat();
    if (!handleStat.isFile()) {
      throw new Error("O arquivo de backup informado não é um arquivo regular.");
    }
    const { header, ciphertextOffset, authTag } = await readEnvelope(handle);
    const salt = Buffer.from(header.salt, "hex");
    const iv = Buffer.from(header.iv, "hex");
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
    decipher.setAuthTag(authTag);
    const ciphertextStream = header.ciphertextBytes === 0
      ? Readable.from([])
      : handle.createReadStream({
        start: ciphertextOffset,
        end: ciphertextOffset + header.ciphertextBytes - 1,
        autoClose: false,
      });
    try {
      const outputWriteStream = createWriteStream(temporaryOutput, { flags: getExclusiveNoFollowFlags(), mode: 0o600 });
      try {
        await pipeline(
          ciphertextStream,
          decipher,
          outputWriteStream,
        );
      } catch (cause) {
        if (/authenticate|bad decrypt/i.test(cause instanceof Error ? cause.message : String(cause))) {
          throw new Error("Falha na autenticação ou descriptografia do backup (chave incorreta ou dados corrompidos).", { cause });
        }
        throw cause;
      }
      const archiveStats = await stat(temporaryOutput);
      if (archiveStats.size !== header.archiveBytes) {
        throw new Error("Tamanho do arquivo restaurado não confere com o backup.");
      }

      await assertSafeDestinationTarget(outputPath);
      await rename(temporaryOutput, outputPath);
      return { header, bytes: archiveStats.size };
    } finally {
      await rm(temporaryOutput, { force: true });
    }
  } finally {
    if (closeHandleOnFinish && handle) {
      await handle.close().catch(() => {});
    }
  }
}

export async function readBackupHeader(pathOrHandle) {
  return (await readEnvelope(pathOrHandle)).header;
}
