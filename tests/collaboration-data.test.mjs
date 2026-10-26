import assert from "node:assert/strict";
import test from "node:test";
import {
  canManageInvitation,
  fetchTripInvitations,
  isPendingInvitation,
} from "../features/collaboration/data.ts";

function createFakeSupabaseClient({
  queryResult = { data: [], error: null },
  userResult = { data: { user: { id: "user-test-1", email: "teste@example.com" } }, error: null },
  rpcResult = { data: null, error: null },
} = {}) {
  const calls = [];

  const client = {
    async rpc(fn, args) {
      calls.push({ type: "rpc", fn, args });
      return rpcResult;
    },
    from(table) {
      calls.push({ type: "from", table });
      return {
        select(fields) {
          calls.push({ type: "select", table, fields });
          const query = {
            abortSignal(signal) {
              calls.push({ type: "abortSignal", signal });
              return query;
            },
            async order(column, options) {
              calls.push({ type: "order", column, options });
              return queryResult;
            },
          };
          return query;
        },
      };
    },
    auth: {
      async getUser() {
        calls.push({ type: "auth.getUser" });
        return userResult;
      },
    },
  };

  return { client, calls };
}

test("invokes expiry RPC before querying trip_invitations when signal is not aborted", async () => {
  const { client, calls } = createFakeSupabaseClient();

  await fetchTripInvitations(client);

  assert.equal(calls[0].type, "rpc");
  assert.equal(calls[0].fn, "expire_stale_trip_invitations");

  const rpcIndex = calls.findIndex((c) => c.type === "rpc");
  const fromIndex = calls.findIndex((c) => c.type === "from");
  assert.ok(rpcIndex !== -1 && fromIndex !== -1);
  assert.ok(rpcIndex < fromIndex, "Expiry RPC must complete before constructing from query");
});

test("selects exact trip_invitations fields and orders by created_at descending", async () => {
  const { client, calls } = createFakeSupabaseClient();

  await fetchTripInvitations(client);

  const fromCall = calls.find((c) => c.type === "from");
  assert.equal(fromCall?.table, "trip_invitations");

  const selectCall = calls.find((c) => c.type === "select");
  assert.equal(
    selectCall?.fields,
    "id,invited_email,role,status,invited_by,invited_user_id,trips(owner_id,title,destination,starts_on,ends_on)",
  );

  const orderCall = calls.find((c) => c.type === "order");
  assert.equal(orderCall?.column, "created_at");
  assert.deepEqual(orderCall?.options, { ascending: false });
});

test("forwards a live AbortSignal to query.abortSignal", async () => {
  const { client, calls } = createFakeSupabaseClient();
  const controller = new AbortController();

  await fetchTripInvitations(client, controller.signal);

  const abortCall = calls.find((c) => c.type === "abortSignal");
  assert.ok(abortCall, "query.abortSignal should be called when signal is provided");
  assert.equal(abortCall.signal, controller.signal);

  // When live (not aborted), expiry RPC is also called
  assert.ok(calls.some((c) => c.type === "rpc" && c.fn === "expire_stale_trip_invitations"));
});

test("retrieves current authenticated user and returns [queryResult, userResult] tuple", async () => {
  const expectedQueryResult = {
    data: [
      {
        id: "inv-1",
        invited_email: "amigo@test.com",
        role: "viewer",
        status: "pending",
        invited_by: "user-1",
        invited_user_id: "user-2",
        trips: { title: "Santiago 2026", destination: "Chile", starts_on: "2026-11-10", ends_on: "2026-11-20" },
      },
    ],
    error: null,
  };

  const expectedUserResult = {
    data: { user: { id: "user-current", email: "current@test.com" } },
    error: null,
  };

  const { client, calls } = createFakeSupabaseClient({
    queryResult: expectedQueryResult,
    userResult: expectedUserResult,
  });

  const [queryResult, userResult] = await fetchTripInvitations(client);

  assert.deepEqual(queryResult, expectedQueryResult);
  assert.deepEqual(userResult, expectedUserResult);
  assert.ok(calls.some((c) => c.type === "auth.getUser"));
});

test("already-aborted signal skips expiry RPC but still forwards the signal and builds the query", async () => {
  const { client, calls } = createFakeSupabaseClient();
  const controller = new AbortController();
  controller.abort();

  await fetchTripInvitations(client, controller.signal);

  // Expiry RPC must NOT be called when signal is already aborted
  const rpcCall = calls.find((c) => c.type === "rpc");
  assert.equal(rpcCall, undefined, "Expiry RPC must be skipped when signal is already aborted");

  // Query construction and signal forwarding must still execute
  const fromCall = calls.find((c) => c.type === "from");
  assert.equal(fromCall?.table, "trip_invitations");

  const abortCall = calls.find((c) => c.type === "abortSignal");
  assert.ok(abortCall, "query.abortSignal must be called even when signal was pre-aborted");
  assert.equal(abortCall.signal, controller.signal);

  const orderCall = calls.find((c) => c.type === "order");
  assert.equal(orderCall?.column, "created_at");

  const getUserCall = calls.find((c) => c.type === "auth.getUser");
  assert.ok(getUserCall, "client.auth.getUser must still be executed");
});

test("does not invoke abortSignal when no signal is provided", async () => {
  const { client, calls } = createFakeSupabaseClient();

  await fetchTripInvitations(client);

  const abortCall = calls.find((c) => c.type === "abortSignal");
  assert.equal(abortCall, undefined, "query.abortSignal should not be called when signal is omitted");
});

test("isPendingInvitation identifica corretamente status pendente", () => {
  assert.equal(isPendingInvitation("pending"), true);
  assert.equal(isPendingInvitation("accepted"), false);
  assert.equal(isPendingInvitation("declined"), false);
  assert.equal(isPendingInvitation("revoked"), false);
  assert.equal(isPendingInvitation("expired"), false);
  assert.equal(isPendingInvitation("unknown"), false);
});

test("canManageInvitation permite gerenciar somente se role for owner e status for pending", () => {
  // Owner com convite pendente pode gerenciar
  assert.equal(canManageInvitation("owner", "pending"), true);

  // Owner com convite não pendente não pode gerenciar (já terminal)
  assert.equal(canManageInvitation("owner", "accepted"), false);
  assert.equal(canManageInvitation("owner", "declined"), false);
  assert.equal(canManageInvitation("owner", "revoked"), false);
  assert.equal(canManageInvitation("owner", "expired"), false);

  // Editor, viewer e não membro nunca podem gerenciar convites
  assert.equal(canManageInvitation("editor", "pending"), false);
  assert.equal(canManageInvitation("viewer", "pending"), false);
  assert.equal(canManageInvitation("guest", "pending"), false);
  assert.equal(canManageInvitation("", "pending"), false);
});

test("fetchTripInvitations retorna registros com múltiplos status e papéis de colaboração", async () => {
  const invitationsFixture = [
    {
      id: "inv-1",
      invited_email: "editor@example.com",
      role: "editor",
      status: "pending",
      invited_by: "user-owner",
      invited_user_id: "user-editor",
      trips: { owner_id: "user-owner", title: "Viagem 1", destination: "Floripa", starts_on: "2026-10-01", ends_on: "2026-10-10" },
    },
    {
      id: "inv-2",
      invited_email: "viewer@example.com",
      role: "viewer",
      status: "accepted",
      invited_by: "user-owner",
      invited_user_id: "user-viewer",
      trips: { owner_id: "user-owner", title: "Viagem 1", destination: "Floripa", starts_on: "2026-10-01", ends_on: "2026-10-10" },
    },
    {
      id: "inv-3",
      invited_email: "recusado@example.com",
      role: "viewer",
      status: "declined",
      invited_by: "user-owner",
      invited_user_id: "user-declined",
      trips: { owner_id: "user-owner", title: "Viagem 1", destination: "Floripa", starts_on: "2026-10-01", ends_on: "2026-10-10" },
    },
    {
      id: "inv-4",
      invited_email: "revogado@example.com",
      role: "editor",
      status: "revoked",
      invited_by: "user-owner",
      invited_user_id: "user-revoked",
      trips: { owner_id: "user-owner", title: "Viagem 1", destination: "Floripa", starts_on: "2026-10-01", ends_on: "2026-10-10" },
    },
  ];

  const { client } = createFakeSupabaseClient({
    queryResult: { data: invitationsFixture, error: null },
    userResult: { data: { user: { id: "user-owner", email: "owner@example.com" } }, error: null },
  });

  const [queryResult, userResult] = await fetchTripInvitations(client);
  assert.equal(queryResult.data.length, 4);
  assert.equal(userResult.data.user.id, "user-owner");

  const statuses = queryResult.data.map((i) => i.status);
  assert.deepEqual(statuses, ["pending", "accepted", "declined", "revoked"]);

  const roles = queryResult.data.map((i) => i.role);
  assert.deepEqual(roles, ["editor", "viewer", "viewer", "editor"]);
});

