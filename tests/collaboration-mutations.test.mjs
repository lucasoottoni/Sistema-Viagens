import assert from "node:assert/strict";
import test from "node:test";
import {
  createTripInvitation,
  respondToTripInvitation,
  revokeTripInvitation,
} from "../features/collaboration/mutations.ts";

function fakeClient(rpcResult = { error: null }) {
  const calls = [];
  return {
    calls,
    client: {
      async rpc(name, args) {
        calls.push({ name, args });
        if (typeof rpcResult === "function") return rpcResult(name, args);
        return rpcResult;
      },
    },
  };
}

test("revokes an invitation through the owner-only RPC with its exact ID", async () => {
  const { client, calls } = fakeClient();

  await revokeTripInvitation(client, "invite-123");

  assert.deepEqual(calls, [{
    name: "revoke_trip_invitation",
    args: { requested_invitation_id: "invite-123" },
  }]);
});

test("surfaces RPC errors so the UI can report failed revocation", async () => {
  const expected = { message: "Somente o proprietário pode revogar convites" };
  const { client, calls } = fakeClient({ error: expected });

  await assert.rejects(revokeTripInvitation(client, "invite-123"), (error) => error === expected);
  assert.equal(calls.length, 1);
});

test("a retry uses the same invitation identifier so server-side idempotence applies", async () => {
  const { client, calls } = fakeClient();

  await revokeTripInvitation(client, "invite-same-on-retry");
  await revokeTripInvitation(client, "invite-same-on-retry");

  assert.deepEqual(calls.map((call) => call.args.requested_invitation_id), [
    "invite-same-on-retry",
    "invite-same-on-retry",
  ]);
});

test("createTripInvitation: cria convite com role editor e viewer normalizando o email", async () => {
  const { client, calls } = fakeClient();

  // 1. Criar convite como editor
  await createTripInvitation(client, {
    tripId: "trip-uuid-1",
    email: "  Viajante.Editor@Exemplo.Com  ",
    role: "editor",
  });

  assert.deepEqual(calls[0], {
    name: "invite_user_to_trip",
    args: {
      requested_trip_id: "trip-uuid-1",
      requested_email: "viajante.editor@exemplo.com",
      requested_role: "editor",
    },
  });

  // 2. Criar convite como viewer
  await createTripInvitation(client, {
    tripId: "trip-uuid-1",
    email: "amigo@exemplo.com",
    role: "viewer",
  });

  assert.deepEqual(calls[1], {
    name: "invite_user_to_trip",
    args: {
      requested_trip_id: "trip-uuid-1",
      requested_email: "amigo@exemplo.com",
      requested_role: "viewer",
    },
  });
});

test("createTripInvitation: valida campos no cliente e rejeita dados inválidos antes da RPC", async () => {
  const { client, calls } = fakeClient();

  // Dados incompletos
  await assert.rejects(
    createTripInvitation(client, null),
    /Dados de convite incompletos/,
  );
  await assert.rejects(
    createTripInvitation(client, { tripId: "", email: "a@b.com", role: "editor" }),
    /Dados de convite incompletos/,
  );
  await assert.rejects(
    createTripInvitation(client, { tripId: "trip-1", email: "", role: "editor" }),
    /Dados de convite incompletos/,
  );
  await assert.rejects(
    createTripInvitation(client, { tripId: "trip-1", email: "a@b.com", role: "" }),
    /Dados de convite incompletos/,
  );

  // Email inválido
  await assert.rejects(
    createTripInvitation(client, { tripId: "trip-1", email: "sem-arroba", role: "viewer" }),
    /Email de convite inválido/,
  );

  // Role inválida (ex.: tentar convidar como 'owner' ou 'admin')
  await assert.rejects(
    createTripInvitation(client, { tripId: "trip-1", email: "user@test.com", role: "owner" }),
    /Papel de convite inválido/,
  );
  await assert.rejects(
    createTripInvitation(client, { tripId: "trip-1", email: "user@test.com", role: "admin" }),
    /Papel de convite inválido/,
  );

  assert.equal(calls.length, 0, "Nenhuma RPC deve ser disparada quando a validação cliente falhar");
});

test("createTripInvitation: propaga erro da RPC quando usuário não é owner, já participa ou não existe", async () => {
  // Erro 1: Não-proprietário tentando convidar
  const nonOwnerError = { message: "Somente o proprietário pode convidar viajantes" };
  const { client: clientNonOwner } = fakeClient({ error: nonOwnerError });
  await assert.rejects(
    createTripInvitation(clientNonOwner, { tripId: "trip-1", email: "a@b.com", role: "editor" }),
    (err) => err === nonOwnerError,
  );

  // Erro 2: Usuário já cadastrado na viagem
  const alreadyMemberError = { message: "Usuário já participa desta viagem" };
  const { client: clientAlreadyMember } = fakeClient({ error: alreadyMemberError });
  await assert.rejects(
    createTripInvitation(clientAlreadyMember, { tripId: "trip-1", email: "a@b.com", role: "editor" }),
    (err) => err === alreadyMemberError,
  );

  // Erro 3: Usuário ainda não cadastrado no Supabase Auth
  const notRegisteredError = { message: "Usuário ainda não cadastrado" };
  const { client: clientNotRegistered } = fakeClient({ error: notRegisteredError });
  await assert.rejects(
    createTripInvitation(clientNotRegistered, { tripId: "trip-1", email: "a@b.com", role: "viewer" }),
    (err) => err === notRegisteredError,
  );
});

test("respondToTripInvitation: aceita convite via accept_trip_invitation e recusa via decline_trip_invitation", async () => {
  const { client, calls } = fakeClient();

  // 1. Aceitar convite
  await respondToTripInvitation(client, "inv-accept-123", "accepted");
  assert.deepEqual(calls[0], {
    name: "accept_trip_invitation",
    args: { requested_invitation_id: "inv-accept-123" },
  });

  // 2. Recusar convite
  await respondToTripInvitation(client, "inv-decline-456", "declined");
  assert.deepEqual(calls[1], {
    name: "decline_trip_invitation",
    args: { requested_invitation_id: "inv-decline-456" },
  });
});

test("respondToTripInvitation: valida argumentos no cliente e propaga erro do banco se convite for inválido/expirado/revogado", async () => {
  const { client, calls } = fakeClient();

  // Validação cliente de ID e decisão
  await assert.rejects(
    respondToTripInvitation(client, "", "accepted"),
    /Identificador do convite obrigatório/,
  );
  await assert.rejects(
    respondToTripInvitation(client, "inv-1", "invalid-decision"),
    /Decisão de convite inválida/,
  );
  assert.equal(calls.length, 0);

  // Propagação de erro da RPC quando convite está revogado, expirado ou usuário não é o convidado
  const expiredError = { message: "Convite inválido ou expirado" };
  const { client: clientExpired } = fakeClient({ error: expiredError });
  await assert.rejects(
    respondToTripInvitation(clientExpired, "inv-revoked-or-expired", "accepted"),
    (err) => err === expiredError,
  );
});

test("revokeTripInvitation: valida ID no cliente e rejeita chamada vazia", async () => {
  const { client, calls } = fakeClient();

  await assert.rejects(
    revokeTripInvitation(client, ""),
    /Identificador do convite obrigatório/,
  );
  assert.equal(calls.length, 0);
});

