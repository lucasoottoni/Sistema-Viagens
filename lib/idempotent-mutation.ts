type MutationError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
  cause?: unknown;
  [key: string]: unknown;
};

type MutationResult<T> = {
  data: T | null;
  error: MutationError | Error | unknown | null;
};

export type IdempotentRow = Record<string, unknown> & { id: string };

/**
 * Checks whether an error represents a PostgreSQL unique constraint violation (code 23505).
 */
export function isUniqueViolation(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object") {
    const err = error as Record<string, unknown>;
    const code = String(err.code || "");
    if (code === "23505") return true;
    const message = String(err.message || "");
    const details = String(err.details || "");
    const combined = `${code} ${message} ${details}`.toLowerCase();
    if (
      combined.includes("23505") ||
      combined.includes("duplicate key") ||
      combined.includes("unique constraint") ||
      combined.includes("violates unique constraint") ||
      combined.includes("already exists")
    ) {
      return true;
    }
    if (err.cause && isUniqueViolation(err.cause)) {
      return true;
    }
    if (err.originalError && isUniqueViolation(err.originalError)) {
      return true;
    }
  }
  if (typeof error === "string") {
    const lower = error.toLowerCase();
    return (
      lower.includes("23505") ||
      lower.includes("duplicate key") ||
      lower.includes("unique constraint") ||
      lower.includes("violates unique constraint") ||
      lower.includes("already exists")
    );
  }
  return false;
}

/**
 * Checks whether an error represents PostgREST PGRST116 (0 rows returned when exactly 1 was expected).
 */
export function isNoRowsError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object") {
    const err = error as Record<string, unknown>;
    const code = String(err.code || "");
    if (code === "PGRST116") return true;
    const message = String(err.message || "");
    const details = String(err.details || "");
    const combined = `${code} ${message} ${details}`.toLowerCase();
    if (
      combined.includes("pgrst116") ||
      combined.includes("contains 0 rows") ||
      combined.includes("contains no rows") ||
      combined.includes("multiple (or no) rows returned") ||
      combined.includes("no rows returned") ||
      combined.includes("0 rows")
    ) {
      return true;
    }
    if (err.cause && isNoRowsError(err.cause)) {
      return true;
    }
    if (err.originalError && isNoRowsError(err.originalError)) {
      return true;
    }
  }
  if (typeof error === "string") {
    const lower = error.toLowerCase();
    return (
      lower.includes("pgrst116") ||
      lower.includes("contains 0 rows") ||
      lower.includes("contains no rows") ||
      lower.includes("multiple (or no) rows returned") ||
      lower.includes("no rows returned") ||
      lower.includes("0 rows")
    );
  }
  return false;
}

/**
 * Recover a create whose response may have been lost after the database commit.
 * The caller supplies an owner-scoped lookup using the same request key.
 *
 * Scenarios handled:
 * 1. Pre-commit timeout/network failure:
 *    insert() throws or returns a timeout/network error, findExisting() confirms
 *    that the row does not exist (data: null). The original failure is re-thrown intact,
 *    without attempting any spurious update or masking the error.
 * 2. Post-commit lost response / double failure recovered by retry:
 *    - On attempt 1, the insert committed in the DB, but connection dropped before ack.
 *      Immediate recovery also failed (lookupError / network down), so the failure is
 *      thrown while the caller preserves client_request_id.
 *    - On attempt 2 with the same client_request_id, insert() receives a 23505 unique violation.
 *      createIdempotently intercepts the unique violation (via code 23505, duplicate key message,
 *      or isUniqueViolation), fetches the existing row via findExisting(), validates that the
 *      payload matches via sameIdempotentPayload(existing, payload), and returns the row
 *      without creating duplicates.
 *    - If payload differs on retry, a clear conflict error is raised.
 */
export async function createIdempotently<T>(
  insert: () => PromiseLike<MutationResult<T>>,
  findExisting: () => PromiseLike<MutationResult<T>>,
  matchesPayload?: (existing: T) => boolean,
  conflictMessage = "Esta solicitação já foi salva com outros dados. Atualize a tela e edite o registro existente.",
): Promise<T> {
  let created: MutationResult<T> | null = null;
  let insertThrew = false;
  let insertFailure: unknown;
  try {
    created = await insert();
  } catch (error) {
    // A fetch timeout can reject after the database committed. Still look up
    // the owner-scoped request key before asking the caller to retry.
    insertThrew = true;
    insertFailure = error;
  }
  if (created && !created.error && created.data) return created.data;

  let recovered: MutationResult<T>;
  try {
    recovered = await findExisting();
  } catch (lookupError) {
    if (insertThrew) throw insertFailure;
    if (created?.error) throw created.error;
    throw lookupError;
  }

  if (!recovered.error && recovered.data) {
    if (matchesPayload && !matchesPayload(recovered.data)) {
      throw new Error(conflictMessage);
    }
    return recovered.data;
  }

  if (insertThrew) throw insertFailure;
  if (created?.error) throw created.error;
  if (recovered.error) throw recovered.error;
  throw new Error("Não foi possível confirmar se o cadastro foi salvo. Atualize a tela antes de tentar novamente.");
}

/**
 * Recover an update whose response may have been lost after the database commit,
 * or where an optimistic lock check failed because the row was already updated to
 * the expected payload.
 *
 * Scenarios handled:
 * 1. Post-commit lost response / network timeout:
 *    update() throws or returns a timeout/network error, or returns PGRST116 (0 rows matched)
 *    because updated_at already advanced in Postgres during an earlier attempt.
 *    findExisting() fetches the current row by ID.
 *    If matchesPayload(existing) is true, the database already contains the target state;
 *    the update is recovered cleanly and returned.
 * 2. True stale update / concurrent modification:
 *    If update() returns PGRST116 or fails, and findExisting() reveals that the row's
 *    payload does NOT match expectedPayload (meaning someone else modified it or it was never updated),
 *    the optimistic lock conflict error is raised to prevent overwriting concurrent changes.
 * 3. Pre-commit failure:
 *    If update() threw and the row does not match the payload, the original failure is re-thrown.
 */
export async function updateIdempotently<T>(
  update: () => PromiseLike<MutationResult<T>>,
  findExisting: () => PromiseLike<MutationResult<T>>,
  matchesPayload?: (existing: T) => boolean,
  staleMessage = "Esta alteração não pôde ser salva porque o registro foi alterado em outro local. Atualize a tela e tente novamente.",
): Promise<T> {
  let updated: MutationResult<T> | null = null;
  let updateThrew = false;
  let updateFailure: unknown;
  try {
    updated = await update();
  } catch (error) {
    updateThrew = true;
    updateFailure = error;
  }

  if (updated && !updated.error && updated.data) {
    return updated.data;
  }

  let recovered: MutationResult<T>;
  try {
    recovered = await findExisting();
  } catch (lookupError) {
    if (updateThrew) throw updateFailure;
    if (updated?.error) throw updated.error;
    throw lookupError;
  }

  if (!recovered.error && recovered.data) {
    if (matchesPayload && matchesPayload(recovered.data)) {
      return recovered.data;
    }
  }

  if (updateThrew) throw updateFailure;
  if (updated?.error) throw updated.error;
  if (recovered.error) throw recovered.error;
  throw new Error(staleMessage);
}

function valuesMatch(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;

  // Number vs numeric string parity
  if (
    (typeof a === "number" && typeof b === "string") ||
    (typeof a === "string" && typeof b === "number")
  ) {
    if (String(a).trim() !== "" && String(b).trim() !== "" && Number(a) === Number(b)) {
      return true;
    }
  }

  // Deep comparison for nested JSON objects / arrays
  if (a && b && typeof a === "object" && typeof b === "object") {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }

  return false;
}

function normalizePayloadValue(key: string, value: unknown) {
  if (value === undefined) return null;
  if (value === 0) return 0;
  if (
    (key === "starts_at" || key === "ends_at" || key === "free_cancellation_until" || key.endsWith("_at") || key.endsWith("_until"))
    && typeof value === "string"
  ) {
    const timestamp = Date.parse(value);
    if (!Number.isNaN(timestamp)) return new Date(timestamp).toISOString();
  }
  if (
    (key === "starts_on" || key === "ends_on" || key.endsWith("_on"))
    && typeof value === "string"
  ) {
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
      return value.slice(0, 10);
    }
  }
  return value;
}

/** Compare only fields sent by this mutation, normalizing timestamptz and date round-trips. */
export function sameIdempotentPayload(
  existing: Record<string, unknown>,
  expected: Record<string, unknown>,
) {
  if (!existing || typeof existing !== "object" || !expected || typeof expected !== "object") {
    return false;
  }
  return Object.entries(expected).every(([key, value]) => (
    valuesMatch(
      normalizePayloadValue(key, existing[key]),
      normalizePayloadValue(key, value),
    )
  ));
}
