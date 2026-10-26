import type { supabase } from "@/lib/supabase";

type SupabaseClient = typeof supabase;

export type TripInvitationDraft = {
  tripId: string;
  email: string;
  role: "viewer" | "editor";
};

export type TripInvitationDecision = "accepted" | "declined";

export async function createTripInvitation(
  client: SupabaseClient,
  invitation: TripInvitationDraft,
) {
  if (!invitation?.tripId || !invitation?.email || !invitation?.role) {
    throw new Error("Dados de convite incompletos: tripId, email e role são obrigatórios.");
  }
  const normalizedEmail = invitation.email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new Error("Email de convite inválido.");
  }
  if (invitation.role !== "viewer" && invitation.role !== "editor") {
    throw new Error("Papel de convite inválido: somente 'viewer' ou 'editor' são permitidos.");
  }
  const { error } = await client.rpc("invite_user_to_trip", {
    requested_trip_id: invitation.tripId,
    requested_email: normalizedEmail,
    requested_role: invitation.role,
  });
  if (error) throw error;
}

export async function respondToTripInvitation(
  client: SupabaseClient,
  invitationId: string,
  decision: TripInvitationDecision,
) {
  if (!invitationId) {
    throw new Error("Identificador do convite obrigatório.");
  }
  if (decision !== "accepted" && decision !== "declined") {
    throw new Error("Decisão de convite inválida: somente 'accepted' ou 'declined' são permitidos.");
  }
  const functionName = decision === "accepted"
    ? "accept_trip_invitation"
    : "decline_trip_invitation";
  const { error } = await client.rpc(functionName, {
    requested_invitation_id: invitationId,
  });
  if (error) throw error;
}

export async function revokeTripInvitation(
  client: SupabaseClient,
  invitationId: string,
) {
  if (!invitationId) {
    throw new Error("Identificador do convite obrigatório.");
  }
  const { error } = await client.rpc("revoke_trip_invitation", {
    requested_invitation_id: invitationId,
  });
  if (error) throw error;
}

