import type { supabase } from "../../lib/supabase.ts";
import {
  createIdempotently,
  sameIdempotentPayload,
  updateIdempotently,
  type IdempotentRow,
} from "../../lib/idempotent-mutation.ts";
import type { BookingCostStatus, BookingPaymentStatus } from "../../lib/booking-finance.ts";
import type { BookingAttachmentLifecycleStatus } from "./types.ts";

export type { BookingAttachmentLifecycleStatus } from "./types.ts";

type SupabaseClient = typeof supabase;

export type BookingPersistenceDraft = {
  tripId: string;
  category: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  paymentKind: "cash" | "miles";
  costStatus: BookingCostStatus;
  cashAmountCents: number | null;
  milesAmount: number | null;
  mileThousandCostCents: number | null;
  feesCents: number;
  paymentStatus: BookingPaymentStatus;
  refundedAmountCents: number | null;
  disbursedAmountCents: number | null;
  freeCancellationUntil: string | null;
  externalUrl: string | null;
  externalUrlLabel: string | null;
  confirmationCode: string | null;
  cancellationPolicy: string | null;
  notes: string | null;
};

export type BookingAttachmentToRemove = {
  id: string;
  storagePath: string;
};

type BookingAttachmentRow = IdempotentRow & {
  client_request_id: string | null;
  uploaded_by: string;
  storage_path: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  lifecycle_status: BookingAttachmentLifecycleStatus;
};

type AttachmentFile = File;

export type BookingAttachmentSaveResult =
  | { status: "ready" }
  | { status: "pending"; message: string };

function createRequestId() {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function bookingPayload(booking: BookingPersistenceDraft) {
  return {
    trip_id: booking.tripId,
    category: booking.category,
    title: booking.title,
    starts_at: booking.startsAt,
    ends_at: booking.endsAt,
    status: booking.status,
    payment_kind: booking.paymentKind,
    cost_status: booking.costStatus,
    cash_amount_cents: booking.cashAmountCents,
    miles_amount: booking.milesAmount,
    mile_thousand_cost_cents: booking.mileThousandCostCents,
    fees_cents: booking.feesCents,
    payment_status: booking.paymentStatus,
    refunded_amount_cents: booking.refundedAmountCents,
    disbursed_amount_cents: booking.disbursedAmountCents,
    free_cancellation_until: booking.freeCancellationUntil,
    external_url: booking.externalUrl,
    provider: booking.externalUrlLabel,
    confirmation_code: booking.confirmationCode,
    cancellation_policy: booking.cancellationPolicy,
    notes: booking.notes,
  };
}

function isMissingBookingDetailColumn(error: { code?: string; message?: string } | null | undefined) {
  const diagnostic = `${error?.code || ""} ${error?.message || ""}`.toLowerCase();
  return /payment_status|refunded_amount_cents|disbursed_amount_cents|cost_status|confirmation_code|cancellation_policy|\bnotes\b/.test(diagnostic)
    && (diagnostic.includes("42703") || diagnostic.includes("pgrst204") || diagnostic.includes("schema cache") || diagnostic.includes("does not exist"));
}

function legacyBookingPayload(booking: BookingPersistenceDraft) {
  const payload = bookingPayload(booking);
  const {
    payment_status: _paymentStatus,
    refunded_amount_cents: _refundedAmount,
    disbursed_amount_cents: _disbursedAmount,
    cost_status: _costStatus,
    confirmation_code: _confirmationCode,
    cancellation_policy: _cancellationPolicy,
    notes: _notes,
    ...legacy
  } = payload;
  return legacy;
}

export async function saveBookingRecord(
  client: SupabaseClient,
  booking: BookingPersistenceDraft,
  userId: string,
  bookingId?: string,
  expectedUpdatedAt?: string,
  clientRequestId?: string,
) {
  const payload = bookingPayload(booking);

  if (!bookingId) {
    const requestId = clientRequestId || createRequestId();
    const idempotentPayload = {
      ...payload,
      created_by: userId,
      client_request_id: requestId,
    };
    const saved = await createIdempotently<IdempotentRow>(
      async () => {
        let result = await client.from("bookings").insert(idempotentPayload).select("*").single();
        if (isMissingBookingDetailColumn(result.error)) {
          result = await client.from("bookings").insert({
            ...legacyBookingPayload(booking),
            created_by: userId,
            client_request_id: requestId,
          }).select("*").single();
        }
        return { data: result.data as IdempotentRow | null, error: result.error };
      },
      async () => {
        const result = await client
          .from("bookings")
          .select("*")
          .eq("created_by", userId)
          .eq("client_request_id", requestId)
          .maybeSingle();
        return { data: result.data as IdempotentRow | null, error: result.error };
      },
      (existing) => (
        sameIdempotentPayload(existing, idempotentPayload) ||
        sameIdempotentPayload(existing, {
          ...legacyBookingPayload(booking),
          created_by: userId,
          client_request_id: requestId,
        })
      ),
      "Esta reserva já foi salva com outros dados. Atualize a lista e edite a reserva existente.",
    );
    return { id: saved.id, updatedAt: null };
  }

  if (!expectedUpdatedAt) {
    throw new Error("Não foi possível conferir a versão desta reserva. Feche e abra a edição novamente.");
  }

  const saved = await updateIdempotently<IdempotentRow>(
    async () => {
      let update = await client
        .from("bookings")
        .update(payload)
        .eq("id", bookingId)
        .eq("updated_at", expectedUpdatedAt)
        .select("id,updated_at")
        .single();
      if (isMissingBookingDetailColumn(update.error)) {
        update = await client
          .from("bookings")
          .update(legacyBookingPayload(booking))
          .eq("id", bookingId)
          .eq("updated_at", expectedUpdatedAt)
          .select("id,updated_at")
          .single();
      }
      return { data: update.data as IdempotentRow | null, error: update.error };
    },
    async () => {
      const result = await client
        .from("bookings")
        .select("*")
        .eq("id", bookingId)
        .maybeSingle();
      return { data: result.data as IdempotentRow | null, error: result.error };
    },
    (existing) => (
      sameIdempotentPayload(existing, payload) ||
      sameIdempotentPayload(existing, legacyBookingPayload(booking))
    ),
    "Esta reserva já foi alterada por outro usuário ou em outra aba. Atualize a lista antes de tentar novamente.",
  );
  return { id: saved.id, updatedAt: (saved.updated_at as string) || null };
}

export function transitionBookingAttachment(
  client: SupabaseClient,
  attachmentId: string,
  status: BookingAttachmentLifecycleStatus,
) {
  return client.rpc("transition_booking_attachment", {
    requested_attachment_id: attachmentId,
    requested_status: status,
  });
}

async function markBookingAttachmentUploadFailed(
  client: SupabaseClient,
  attachmentId: string,
) {
  try {
    await transitionBookingAttachment(client, attachmentId, "failed");
  } catch {
    // A pending_upload row is also safe to retry with the same request ID.
  }
}

function pendingBookingAttachmentResult(): BookingAttachmentSaveResult {
  return {
    status: "pending",
    message: "A reserva foi salva, mas o envio do comprovante ficou pendente. Reanexe o mesmo arquivo ou remova o pendente na edição da reserva.",
  };
}

export async function markBookingAttachmentPendingDelete(client: SupabaseClient, attachmentId: string) {
  const current = await client
    .from("booking_attachments")
    .select("id,lifecycle_status")
    .eq("id", attachmentId)
    .maybeSingle();
  if (current.error) throw current.error;
  if (!current.data || current.data.lifecycle_status === "pending_delete") return;

  const transition = await transitionBookingAttachment(client, attachmentId, "pending_delete");
  if (transition.error) throw transition.error;
}

export async function saveBookingAttachment(
  client: SupabaseClient,
  args: {
    bookingId: string;
    userId: string;
    file: AttachmentFile;
    clientRequestId?: string;
  },
): Promise<BookingAttachmentSaveResult> {
  const { bookingId, userId, file } = args;
  const extensionByType: Record<string, string> = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
  };
  const extension = extensionByType[file.type] || "bin";
  const attachmentKey = args.clientRequestId || createRequestId();
  const storagePath = `${bookingId}/${userId}/${attachmentKey}.${extension}`;
  const expectedAttachment = {
    booking_id: bookingId,
    uploaded_by: userId,
    storage_path: storagePath,
    file_name: file.name.slice(0, 240),
    content_type: file.type,
    size_bytes: file.size,
    client_request_id: attachmentKey,
  };

  const existingAttachment = await client
    .from("booking_attachments")
    .select("id,client_request_id,uploaded_by,storage_path,file_name,content_type,size_bytes,lifecycle_status")
    .eq("booking_id", bookingId)
    .eq("client_request_id", attachmentKey)
    .maybeSingle();
  if (existingAttachment.error) throw existingAttachment.error;

  let attachmentData = existingAttachment.data as BookingAttachmentRow | null;
  if (!attachmentData) {
    attachmentData = await createIdempotently<BookingAttachmentRow>(
      async () => {
        const result = await client
          .from("booking_attachments")
          .insert({ ...expectedAttachment, lifecycle_status: "pending_upload" })
          .select("id,client_request_id,uploaded_by,storage_path,file_name,content_type,size_bytes,lifecycle_status")
          .single();
        return { data: result.data as BookingAttachmentRow | null, error: result.error };
      },
      async () => {
        const result = await client
          .from("booking_attachments")
          .select("id,client_request_id,uploaded_by,storage_path,file_name,content_type,size_bytes,lifecycle_status")
          .eq("booking_id", bookingId)
          .eq("client_request_id", attachmentKey)
          .maybeSingle();
        return { data: result.data as BookingAttachmentRow | null, error: result.error };
      },
      (existing) => sameIdempotentPayload(existing, expectedAttachment),
      "Este comprovante já foi associado com outros dados. Atualize a reserva antes de tentar novamente.",
    );
  }

  if (attachmentData.uploaded_by !== userId) {
    throw new Error("Este envio foi iniciado por outro viajante. Remova o comprovante pendente e anexe novamente com sua conta.");
  }
  if (
    attachmentData.storage_path !== expectedAttachment.storage_path
    || attachmentData.file_name !== expectedAttachment.file_name
    || attachmentData.content_type !== expectedAttachment.content_type
    || attachmentData.size_bytes !== expectedAttachment.size_bytes
  ) {
    throw new Error("Esta tentativa já está vinculada a outro arquivo. Remova o comprovante pendente e selecione novamente.");
  }

  if (attachmentData.lifecycle_status === "pending_delete") {
    throw new Error("Este comprovante está marcado para remoção. Conclua ou cancele essa remoção antes de enviar outro arquivo com a mesma tentativa.");
  }

  if (attachmentData.lifecycle_status !== "ready") {
    if (attachmentData.lifecycle_status === "failed") {
      const retry = await transitionBookingAttachment(client, attachmentData.id, "pending_upload");
      if (retry.error) throw retry.error;
    }

    let uploadError: { status?: number; statusCode?: string | number; message: string } | null = null;
    try {
      const upload = await client.storage.from("booking-attachments").upload(storagePath, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false,
      });
      uploadError = upload.error as typeof upload.error & { status?: number; statusCode?: string | number } | null;
    } catch {
      await markBookingAttachmentUploadFailed(client, attachmentData.id);
      return pendingBookingAttachmentResult();
    }
    if (uploadError) {
      const alreadyUploaded = Number(uploadError.statusCode ?? uploadError.status) === 409
        || /already exists|resourcealreadyexists|duplicate/i.test(uploadError.message);
      if (!alreadyUploaded) {
        await markBookingAttachmentUploadFailed(client, attachmentData.id);
        return pendingBookingAttachmentResult();
      }
    }

    const ready = await transitionBookingAttachment(client, attachmentData.id, "ready");
    if (ready.error) {
      return {
        status: "pending",
        message: "O arquivo chegou ao Storage, mas a confirmação ficou pendente. Reenvie o mesmo arquivo para concluir sem duplicar.",
      };
    }
  }

  return { status: "ready" };
}

async function removeBookingAttachmentFiles(
  client: SupabaseClient,
  attachments: BookingAttachmentToRemove[],
  failureMessage: string,
) {
  if (!attachments.length) return;

  // Storage can report an empty successful removal when RLS filters the
  // request. Its response (including 404s and lost responses) is not proof
  // that every object is gone, so confirm the persisted state through a
  // narrowly authorized Postgres function before deleting attachment metadata.
  try {
    await client.storage.from("booking-attachments").remove(
      attachments.map((attachment) => attachment.storagePath).filter(Boolean),
    );
  } catch {
    // The request may have committed before its response was lost. The
    // verification below decides whether it is safe to continue.
  }

  for (const attachment of attachments) {
    let storageCleared = false;
    try {
      const verification = await client.rpc("verify_booking_attachment_storage_cleared", {
        requested_attachment_id: attachment.id,
      });
      storageCleared = !verification.error && verification.data === true;
    } catch {
      storageCleared = false;
    }
    if (!storageCleared) throw new Error(failureMessage);
  }
}

export async function removeBookingAttachment(client: SupabaseClient, attachment: BookingAttachmentToRemove) {
  await markBookingAttachmentPendingDelete(client, attachment.id);
  const failureMessage = "A remoção ficou pendente e pode ser retomada pela edição da reserva. O vínculo foi mantido para permitir nova tentativa.";
  await removeBookingAttachmentFiles(client, [attachment], failureMessage);

  const metadataRemoval = await client
    .from("booking_attachments")
    .delete()
    .eq("id", attachment.id)
    .select("id")
    .maybeSingle();
  if (metadataRemoval.error) throw metadataRemoval.error;
  if (!metadataRemoval.data) {
    const stillExists = await client
      .from("booking_attachments")
      .select("id")
      .eq("id", attachment.id)
      .maybeSingle();
    if (stillExists.error) throw stillExists.error;
    if (stillExists.data) {
      throw new Error("O Storage foi removido, mas o vínculo ainda existe. Atualize a reserva e tente novamente.");
    }
  }
}

export async function deleteBookingWithAttachments(
  client: SupabaseClient,
  booking: { id: string; attachments: BookingAttachmentToRemove[] },
) {
  for (const attachment of booking.attachments) {
    await markBookingAttachmentPendingDelete(client, attachment.id);
  }

  await removeBookingAttachmentFiles(
    client,
    booking.attachments,
    "A exclusão ficou pendente: os comprovantes foram marcados para remoção e poderão ser retomados. A reserva foi preservada.",
  );

  // Storage authorization depends on the booking row, so delete its files first.
  let removal: { data: unknown; error: unknown } | null = null;
  let removalThrew = false;
  let removalError: unknown;
  try {
    removal = await client.from("bookings").delete().eq("id", booking.id).select("id").maybeSingle();
  } catch (err) {
    removalThrew = true;
    removalError = err;
  }

  if (removalThrew) {
    let stillExists: { data: unknown; error: unknown } | null = null;
    let checkThrew = false;
    let checkError: unknown;
    try {
      stillExists = await client.from("bookings").select("id").eq("id", booking.id).maybeSingle();
    } catch (err) {
      checkThrew = true;
      checkError = err;
    }
    if (checkThrew) throw checkError;
    if (stillExists?.error) throw stillExists.error;

    // Fail-closed: under RLS, a read returning { data: null, error: null } can be
    // a policy-filtered row rather than confirmation that the record was deleted.
    // When a transport exception occurred on DELETE, an absent row cannot be distinguished
    // from an invisible row; never declare success. Propagate the transport failure.
    throw removalError;
  }

  if (removal?.error) {
    throw removal.error;
  }

  if (!removal?.data) {
    const stillExists = await client.from("bookings").select("id").eq("id", booking.id).maybeSingle();
    if (stillExists.error) throw stillExists.error;
    if (stillExists.data) {
      throw new Error("A reserva não foi excluída; ela ainda existe. Atualize a tela antes de tentar novamente.");
    }
    // A silent zero-row DELETE plus a silent zero-row SELECT is ambiguous under
    // RLS: either the row was deleted, or both operations were policy-filtered.
    // Without a privileged transactional confirmation, never report success.
    throw new Error("Não foi possível confirmar a exclusão da reserva; a leitura pode ter sido filtrada por permissões. Atualize a tela e tente novamente.");
  }
}
