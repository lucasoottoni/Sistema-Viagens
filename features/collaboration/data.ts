import type { supabase } from "@/lib/supabase";
import type { SupabaseReadResult } from "@/lib/supabase-read-result";

type SupabaseClient = typeof supabase;

export type InvitationTripRow = {
  owner_id: string;
  title: string;
  destination: string;
  starts_on: string;
  ends_on: string;
};

export type InvitationStatus = "pending" | "accepted" | "declined" | "revoked" | "expired";
export type MemberRole = "owner" | "editor" | "viewer";

export function isPendingInvitation(status: string): boolean {
  return status === "pending";
}

export function canManageInvitation(role: MemberRole | string, status: string): boolean {
  return role === "owner" && status === "pending";
}

export type InvitationRow = {
  id: string;
  invited_email: string;
  role: "viewer" | "editor";
  status: string;
  invited_by: string;
  invited_user_id: string;
  trips: InvitationTripRow | InvitationTripRow[] | null;
};

export async function fetchTripInvitations(
  client: SupabaseClient,
  signal?: AbortSignal,
): Promise<[
  SupabaseReadResult<InvitationRow>,
  Awaited<ReturnType<SupabaseClient["auth"]["getUser"]>>,
]> {
  if (!signal?.aborted) await client.rpc("expire_stale_trip_invitations");
  let query = client
    .from("trip_invitations")
    .select("id,invited_email,role,status,invited_by,invited_user_id,trips(owner_id,title,destination,starts_on,ends_on)");
  if (signal) query = query.abortSignal(signal);
  const [invitationResult, userResult] = await Promise.all([
    query.order("created_at", { ascending: false }),
    client.auth.getUser(),
  ]);
  // PostgREST relation inference is unavailable for this selected join.
  return [invitationResult as unknown as SupabaseReadResult<InvitationRow>, userResult];
}
