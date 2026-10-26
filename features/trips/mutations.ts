import {
  createIdempotently,
  sameIdempotentPayload,
  updateIdempotently,
  type IdempotentRow,
} from "../../lib/idempotent-mutation.ts";
import type { supabase } from "../../lib/supabase.ts";

type SupabaseClient = typeof supabase;

export type TripPersistenceDraft = {
  title: string;
  destination: string;
  description: string;
  startsOn: string;
  endsOn: string;
  status: "draft" | "planning" | "confirmed" | "completed" | "cancelled";
  budgetCents: number | null;
};

function tripPayload(trip: TripPersistenceDraft) {
  return {
    title: trip.title,
    destination: trip.destination,
    description: trip.description || null,
    starts_on: trip.startsOn,
    ends_on: trip.endsOn,
    budget_cents: trip.budgetCents,
    status: trip.status,
  };
}

export async function saveTripRecord(
  client: SupabaseClient,
  trip: TripPersistenceDraft,
  userId: string,
  tripId?: string,
  expectedUpdatedAt?: string,
  clientRequestId?: string,
) {
  const payload = tripPayload(trip);

  if (tripId) {
    if (!expectedUpdatedAt) {
      throw new Error("Não foi possível conferir a versão desta viagem. Feche e abra a edição novamente.");
    }
    const saved = await updateIdempotently<IdempotentRow>(
      async () => {
        const update = await client
          .from("trips")
          .update(payload)
          .eq("id", tripId)
          .eq("updated_at", expectedUpdatedAt)
          .select("id")
          .single();
        return { data: update.data as IdempotentRow | null, error: update.error };
      },
      async () => {
        const result = await client
          .from("trips")
          .select("*")
          .eq("id", tripId)
          .maybeSingle();
        return { data: result.data as IdempotentRow | null, error: result.error };
      },
      (existing) => sameIdempotentPayload(existing, payload),
      "Esta viagem já foi alterada por outro usuário ou em outra aba. Atualize a lista antes de tentar novamente.",
    );
    return { id: saved.id };
  }

  if (!clientRequestId) {
    throw new Error("Não foi possível identificar esta tentativa de cadastro. Reabra o formulário e tente novamente.");
  }
  const idempotentPayload = {
    ...payload,
    owner_id: userId,
    client_request_id: clientRequestId,
  };
  const saved = await createIdempotently<IdempotentRow>(
    async () => {
      const result = await client.from("trips").insert(idempotentPayload).select("*").single();
      return { data: result.data as IdempotentRow | null, error: result.error };
    },
    async () => {
      const result = await client
        .from("trips")
        .select("*")
        .eq("owner_id", userId)
        .eq("client_request_id", clientRequestId)
        .maybeSingle();
      return { data: result.data as IdempotentRow | null, error: result.error };
    },
    (existing) => sameIdempotentPayload(existing, idempotentPayload),
    "Esta viagem já foi salva com outros dados. Atualize a lista e edite a viagem existente.",
  );
  return { id: saved.id };
}

export async function deleteTripWithPrivateFiles(
  client: SupabaseClient,
  tripId: string,
) {
  // The manifest is captured transactionally by Postgres from current metadata,
  // not from possibly stale UI state. Its Storage policy remains valid after
  // the cascading trip delete, so cleanup can be safely retried after timeouts.
  const job = await prepareTripDeletion(client, tripId);
  const result = await processTripDeletionJob(client, job);
  if (result.status === "database_pending") {
    throw new Error("A exclusão ficou preparada, mas o banco ainda não confirmou a remoção. A viagem foi preservada; tente novamente para concluir.");
  }
  return { id: tripId, cleanupPending: result.status === "cleanup_pending" };
}

type TripDeletionJob = {
  trip_id: string;
  owner_id: string;
  booking_attachment_paths: string[];
  shopping_image_paths: string[];
  status: "prepared" | "database_deleted";
};

type TripDeletionJobResult =
  | { status: "complete" }
  | { status: "cleanup_pending" }
  | { status: "database_pending" };

const tripDeletionJobColumns = "trip_id,owner_id,booking_attachment_paths,shopping_image_paths,status";

function normalizeStoragePaths(paths: string[] | null | undefined) {
  return [...new Set((paths || []).filter((path) => typeof path === "string" && path.length > 0))];
}

function readTripDeletionJob(data: unknown): TripDeletionJob | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const candidate = row as Partial<TripDeletionJob>;
  if (
    typeof candidate.trip_id !== "string"
    || typeof candidate.owner_id !== "string"
    || (candidate.status !== "prepared" && candidate.status !== "database_deleted")
  ) return null;
  return {
    trip_id: candidate.trip_id,
    owner_id: candidate.owner_id,
    booking_attachment_paths: normalizeStoragePaths(candidate.booking_attachment_paths),
    shopping_image_paths: normalizeStoragePaths(candidate.shopping_image_paths),
    status: candidate.status,
  };
}

async function fetchTripDeletionJob(client: SupabaseClient, tripId: string) {
  const result = await client
    .from("trip_deletion_jobs")
    .select(tripDeletionJobColumns)
    .eq("trip_id", tripId)
    .maybeSingle();
  if (result.error) throw result.error;
  return readTripDeletionJob(result.data);
}

async function prepareTripDeletion(client: SupabaseClient, tripId: string) {
  let prepared: { data: unknown; error: unknown };
  try {
    prepared = await client.rpc("prepare_trip_deletion", { requested_trip_id: tripId });
  } catch (error) {
    prepared = { data: null, error };
  }
  let job = readTripDeletionJob(prepared.data);
  if (!job) {
    // Recover the job if the RPC committed but its response was lost.
    job = await fetchTripDeletionJob(client, tripId);
  }
  if (!job) {
    throw new Error(prepared.error
      ? "Não foi possível preparar a exclusão segura da viagem. Nenhum dado foi removido; tente novamente."
      : "O banco não retornou o manifesto necessário para excluir esta viagem.");
  }
  return job;
}

function isMissingStorageObjectError(error: unknown) {
  const visited = new Set<unknown>();
  let current = error;
  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const candidate = current as {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      originalError?: unknown;
    };
    const status = Number(candidate.status ?? candidate.statusCode);
    if (status === 404) return true;
    const codes = [candidate.code, candidate.statusCode]
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.toLowerCase());
    if (codes.some((code) => ["nosuchkey", "notfound", "objectnotfound"].includes(code))) return true;
    current = candidate.originalError;
  }
  return false;
}

async function processTripDeletionJob(client: SupabaseClient, initialJob: TripDeletionJob): Promise<TripDeletionJobResult> {
  let job = initialJob;

  if (job.status === "prepared") {
    let deletionError: unknown = null;
    try {
      const deletion = await client.rpc("delete_trip_with_prepared_cleanup", {
        requested_trip_id: job.trip_id,
      });
      deletionError = deletion.error;
    } catch (error) {
      deletionError = error;
    }
    if (deletionError) {
      try {
        const persisted = await fetchTripDeletionJob(client, job.trip_id);
        if (persisted) job = persisted;
      } catch {
        return { status: "database_pending" };
      }
      if (job.status !== "database_deleted") return { status: "database_pending" };
    } else {
      job = { ...job, status: "database_deleted" };
    }
  }

  const failures: string[] = [];
  const removeBucket = async (bucket: string, paths: string[]) => {
    if (!paths.length) return;
    try {
      const result = await client.storage.from(bucket).remove(paths);
      // A retry may target an object removed before a prior response was lost.
      // Treat explicit not-found errors as idempotent, but still require the
      // database finish RPC to verify every manifest path is truly absent.
      if (result.error && !isMissingStorageObjectError(result.error)) failures.push(bucket);
    } catch {
      failures.push(bucket);
    }
  };

  // Attempt both buckets even if one fails; the persisted manifest makes every
  // completed or partial removal safe to retry on the next session.
  await removeBucket("booking-attachments", job.booking_attachment_paths);
  await removeBucket("shopping-images", job.shopping_image_paths);
  if (failures.length) return { status: "cleanup_pending" };

  try {
    const finished = await client.rpc("finish_trip_deletion_cleanup", {
      requested_trip_id: job.trip_id,
    });
    if (!finished.error) return { status: "complete" };
  } catch {
    // Query the persisted job below; the RPC may have committed before timeout.
  }

  try {
    const persisted = await fetchTripDeletionJob(client, job.trip_id);
    return persisted ? { status: "cleanup_pending" } : { status: "complete" };
  } catch {
    return { status: "cleanup_pending" };
  }
}

export async function resumePendingTripDeletions(
  client: SupabaseClient,
  ownerId: string,
  tripId?: string,
) {
  let query = client
    .from("trip_deletion_jobs")
    .select(tripDeletionJobColumns)
    .eq("owner_id", ownerId);
  if (tripId) {
    query = query.eq("trip_id", tripId);
  }
  const jobs = await query.order("created_at", { ascending: true });
  if (jobs.error) throw jobs.error;

  const completedTripIds: string[] = [];
  const deletedTripIds: string[] = [];
  const pendingTripIds: string[] = [];
  for (const row of Array.isArray(jobs.data) ? jobs.data : []) {
    const job = readTripDeletionJob(row);
    if (!job) continue;
    let result: TripDeletionJobResult;
    try {
      result = await processTripDeletionJob(client, job);
    } catch {
      result = { status: job.status === "database_deleted" ? "cleanup_pending" : "database_pending" };
    }
    if (result.status !== "database_pending") deletedTripIds.push(job.trip_id);
    if (result.status === "complete") completedTripIds.push(job.trip_id);
    else pendingTripIds.push(job.trip_id);
  }
  return { completedTripIds, deletedTripIds, pendingTripIds };
}

export async function resumeTripDeletionCleanup(
  client: SupabaseClient,
  ownerId: string,
  tripId?: string,
) {
  return resumePendingTripDeletions(client, ownerId, tripId);
}
