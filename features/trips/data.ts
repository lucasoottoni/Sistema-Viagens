import type { supabase } from "@/lib/supabase";
import type { SupabaseReadResult } from "@/lib/supabase-read-result";
import type { BookingAttachmentLifecycleStatus } from "@/features/bookings/types";
import { normalizeTripIds } from "../../lib/trip-data-scope.ts";

type SupabaseClient = typeof supabase;

export type TripMemberRow = {
  user_id: string;
  role: "owner" | "editor" | "viewer";
};

export type BookingAttachmentRow = {
  id: string;
  client_request_id?: string | null;
  uploaded_by: string;
  storage_path: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
  lifecycle_status?: BookingAttachmentLifecycleStatus;
};

export type BookingRow = {
  id: string;
  category: string;
  title: string;
  provider: string | null;
  starts_at: string | null;
  ends_at: string | null;
  status: string;
  payment_kind: "cash" | "miles";
  cost_status?: string | null;
  cash_amount_cents: number | null;
  miles_amount: number | null;
  mile_thousand_cost_cents: number | null;
  fees_cents: number | null;
  payment_status?: string | null;
  refunded_amount_cents?: number | null;
  disbursed_amount_cents?: number | null;
  free_cancellation_until: string | null;
  external_url?: string | null;
  confirmation_code?: string | null;
  cancellation_policy?: string | null;
  notes?: string | null;
  updated_at: string;
  booking_attachments: BookingAttachmentRow[];
};

export type TripRow = {
  id: string;
  owner_id: string;
  title: string;
  destination: string;
  description: string | null;
  starts_on: string;
  ends_on: string;
  status: string;
  budget_cents: number | null;
  updated_at: string;
  trip_members: TripMemberRow[];
  bookings: BookingRow[];
};

type BookingSchemaCompatibility = {
  externalUrl: boolean;
  paymentStatus: boolean;
  costStatus: boolean;
  refundAmount: boolean;
  disbursedAmount: boolean;
  bookingDetails: boolean;
  attachmentRequestId: boolean;
  attachmentLifecycle: boolean;
};

function tripSelect(compatibility: BookingSchemaCompatibility) {
  const attachmentFields = [
    "id",
    ...(compatibility.attachmentRequestId ? ["client_request_id"] : []),
    "uploaded_by",
    "storage_path",
    "file_name",
    "content_type",
    "size_bytes",
    "created_at",
    ...(compatibility.attachmentLifecycle ? ["lifecycle_status"] : []),
  ];
  const bookingFields = [
    "id",
    "category",
    "title",
    "provider",
    "starts_at",
    "ends_at",
    "status",
    "payment_kind",
    ...(compatibility.costStatus ? ["cost_status"] : []),
    "cash_amount_cents",
    "miles_amount",
    "mile_thousand_cost_cents",
    "fees_cents",
    ...(compatibility.paymentStatus ? ["payment_status"] : []),
    ...(compatibility.refundAmount ? ["refunded_amount_cents"] : []),
    ...(compatibility.disbursedAmount ? ["disbursed_amount_cents"] : []),
    "free_cancellation_until",
    ...(compatibility.externalUrl ? ["external_url"] : []),
    ...(compatibility.bookingDetails ? ["confirmation_code", "cancellation_policy", "notes"] : []),
    "updated_at",
    `booking_attachments(${attachmentFields.join(",")})`,
  ];

  return `id,owner_id,title,destination,description,starts_on,ends_on,status,budget_cents,updated_at,trip_members(user_id,role),bookings(${bookingFields.join(",")})`;
}

export async function fetchTripsWithBookings(
  client: SupabaseClient,
  tripIds?: (string | null | undefined)[] | null,
  signal?: AbortSignal,
): Promise<SupabaseReadResult<TripRow>> {
  const normalizedTripIds = normalizeTripIds(tripIds);
  const compatibility: BookingSchemaCompatibility = {
    externalUrl: true,
    paymentStatus: true,
    costStatus: true,
    refundAmount: true,
    disbursedAmount: true,
    bookingDetails: true,
    attachmentRequestId: true,
    attachmentLifecycle: true,
  };
  const runQuery = () => {
    const trips = client.from("trips").select(tripSelect(compatibility));
    const scopedTrips = normalizedTripIds?.length ? trips.in("id", normalizedTripIds) : trips;
    const abortableTrips = signal ? scopedTrips.abortSignal(signal) : scopedTrips;
    return abortableTrips.order("starts_on", { ascending: true });
  };

  let result = await runQuery();
  while (result.error) {
    if (signal?.aborted) break;
    const message = result.error.message || "";
    if (compatibility.externalUrl && /external_url/i.test(message)) {
      compatibility.externalUrl = false;
    } else if (compatibility.paymentStatus && /payment_status/i.test(message)) {
      compatibility.paymentStatus = false;
    } else if (compatibility.costStatus && /cost_status/i.test(message)) {
      compatibility.costStatus = false;
    } else if (compatibility.refundAmount && /refunded_amount_cents/i.test(message)) {
      compatibility.refundAmount = false;
    } else if (compatibility.disbursedAmount && /disbursed_amount_cents/i.test(message)) {
      compatibility.disbursedAmount = false;
    } else if (compatibility.bookingDetails && /confirmation_code|cancellation_policy|\bnotes\b/i.test(message)) {
      compatibility.bookingDetails = false;
    } else if (compatibility.attachmentRequestId && /client_request_id/i.test(message)) {
      compatibility.attachmentRequestId = false;
    } else if (compatibility.attachmentLifecycle && /lifecycle_status/i.test(message)) {
      compatibility.attachmentLifecycle = false;
    } else {
      break;
    }

    result = await runQuery();
  }

  // Keep the dynamic-select assertion at this adapter boundary. Supabase
  // exposes GenericStringError[] here because the projection is composed at
  // runtime, so don't assign the asserted rows back to that inferred result.
  const rows = result.data as unknown as TripRow[] | null;

  // Ensure trip scope isolation: if scoped to specific trips, filter out any rogue trips.
  if (rows && normalizedTripIds?.length) {
    const allowedTripIds = new Set(normalizedTripIds);
    const filteredRows = rows.filter((trip) => allowedTripIds.has(trip.id));
    if (filteredRows.length !== rows.length) {
      return { ...result, data: filteredRows } as unknown as SupabaseReadResult<TripRow>;
    }
  }

  // The nested select is composed dynamically for older hosted schemas, so
  // Supabase cannot infer its relation shape. Keep that boundary assertion here.
  return result as unknown as SupabaseReadResult<TripRow>;
}
