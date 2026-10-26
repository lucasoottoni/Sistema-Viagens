import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function transpileTsx(code) {
  return ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
}

async function loadInvitesViewModule() {
  const filePath = path.resolve("./features/collaboration/view.tsx");
  const code = await readFile(filePath, "utf8");
  const js = transpileTsx(code);

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in InvitesView loader: ${id}`);
  }, moduleObj.exports, moduleObj);

  return { InvitesView: moduleObj.exports.InvitesView, source: code };
}

const { InvitesView, source } = await loadInvitesViewModule();

function sampleInvitation(overrides = {}) {
  return {
    id: "inv-test-1",
    tripTitle: "Férias no Chile",
    destination: "Santiago e Atacama",
    dates: "10/11 a 20/11",
    email: "viajante@email.com",
    role: "editor",
    status: "pending",
    direction: "received",
    ...overrides,
  };
}

test("exports InvitesView component", () => {
  assert.equal(typeof InvitesView, "function");
  assert.match(source, /export function InvitesView\(/);
});

test("renders pending received invitations with trip details, role permissions, and action controls in SSR", () => {
  const receivedEditor = sampleInvitation({
    id: "inv-rec-1",
    tripTitle: "Expedição Patagônia",
    destination: "Torres del Paine",
    dates: "01/12 a 15/12",
    role: "editor",
    status: "pending",
    direction: "received",
  });

  const receivedViewer = sampleInvitation({
    id: "inv-rec-2",
    tripTitle: "Fim de Semana em Paraty",
    destination: "Paraty, RJ",
    dates: "15/10 a 18/10",
    role: "viewer",
    status: "pending",
    direction: "received",
  });

  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [receivedEditor, receivedViewer],
      openInvite: () => {},
      respond: async () => {},
    }),
  );

  // First received invite (editor)
  assert.match(html, /<article class="received-invite">/);
  assert.match(html, /<div class="invite-ticket">PARTIU <span>✦<\/span><\/div>/);
  assert.match(html, /<span class="soft-pill">CONVITE RECEBIDO<\/span>/);
  assert.match(html, /<p>Você foi convidado para<\/p><h2>Expedição Patagônia<\/h2>/);
  assert.match(html, /<span>◇ 01\/12 a 15\/12<\/span>/);
  assert.match(html, /<span>⌖ Torres del Paine<\/span>/);
  assert.match(html, /<span>✎ Pode editar<\/span>/);

  // Action buttons
  assert.match(html, /<button class="primary-button">Aceitar convite<\/button>/);
  assert.match(html, /<button class="secondary-button">Recusar<\/button>/);

  // Second received invite (viewer)
  assert.match(html, /<h2>Fim de Semana em Paraty<\/h2>/);
  assert.match(html, /<span>✎ Pode visualizar<\/span>/);
});

test("filters out non-pending received invitations from the received section", () => {
  // Received invitations that have already been accepted or declined should not appear in the received pending list
  const acceptedReceived = sampleInvitation({
    id: "inv-acc",
    tripTitle: "Viagem Aceita Anteriormente",
    status: "accepted",
    direction: "received",
  });
  const declinedReceived = sampleInvitation({
    id: "inv-dec",
    tripTitle: "Viagem Recusada Anteriormente",
    status: "declined",
    direction: "received",
  });

  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [acceptedReceived, declinedReceived],
      openInvite: () => {},
      respond: async () => {},
    }),
  );

  // Neither non-pending received invite should be rendered
  assert.doesNotMatch(html, /Viagem Aceita Anteriormente/);
  assert.doesNotMatch(html, /Viagem Recusada Anteriormente/);

  // Empty state for received section is shown instead
  assert.match(html, /<article class="received-invite empty-invite">/);
  assert.match(html, /<h2>Nenhum convite pendente<\/h2>/);
});

test("renders received empty state when there are no pending received invitations", () => {
  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [],
      openInvite: () => {},
      respond: async () => {},
    }),
  );

  assert.match(html, /<article class="received-invite empty-invite">/);
  assert.match(html, /<span class="soft-pill">TUDO CERTO<\/span>/);
  assert.match(html, /<h2>Nenhum convite pendente<\/h2>/);
  assert.match(html, /<p>Quando alguém compartilhar uma viagem com você, ela aparecerá aqui\.<\/p>/);
});

test("renders sent invitations with initials avatar, permissions, and status pills in SSR", () => {
  const sentPending = sampleInvitation({
    id: "inv-sent-1",
    email: "ana.paula@email.com",
    tripTitle: "Praias do Nordeste",
    role: "viewer",
    status: "pending",
    direction: "sent",
    isOwner: true,
  });

  const sentAccepted = sampleInvitation({
    id: "inv-sent-2",
    email: "carlos.eduardo@email.com",
    tripTitle: "Deserto do Atacama",
    role: "editor",
    status: "accepted",
    direction: "sent",
  });

  const sentDeclined = sampleInvitation({
    id: "inv-sent-3",
    email: "marina@email.com",
    tripTitle: "Serra Gaúcha",
    role: "viewer",
    status: "declined",
    direction: "sent",
  });

  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [sentPending, sentAccepted, sentDeclined],
      openInvite: () => {},
      respond: async () => {},
      revoke: async () => {},
    }),
  );

  // Sent invite 1: initials 'AN', viewer (view class), pending status has Revogar convite action
  assert.match(html, /<span class="avatar avatar-ana">AN<\/span>/);
  assert.match(html, /<strong>ana\.paula@email\.com<\/strong><small>Praias do Nordeste<\/small>/);
  assert.match(html, /<span class="permission-pill view">Somente leitura<\/span>/);
  assert.match(html, /<span class="status-pill pending-status">Pendente<\/span>/);
  assert.match(html, /<button type="button" class="text-button" aria-label="Revogar convite" title="Revogar convite">Revogar convite<\/button>/);

  // Sent invite 2: initials 'CA', editor, accepted status has fallback
  assert.match(html, /<span class="avatar avatar-ana">CA<\/span>/);
  assert.match(html, /<strong>carlos\.eduardo@email\.com<\/strong><small>Deserto do Atacama<\/small>/);
  assert.match(html, /<span class="permission-pill ">Pode editar<\/span>/);
  assert.match(html, /<span class="status-pill ">Aceito<\/span>/);

  // Sent invite 3: initials 'MA', viewer, declined status has fallback
  assert.match(html, /<span class="avatar avatar-ana">MA<\/span>/);
  assert.match(html, /<strong>marina@email\.com<\/strong><small>Serra Gaúcha<\/small>/);
  assert.match(html, /<span class="status-pill ">Recusado<\/span>/);

  // Only the 1 pending invite has the Revogar convite button; accepted/declined have fallback
  const revokeButtons = html.match(/<button [^>]*aria-label="Revogar convite"/g) ?? [];
  assert.equal(revokeButtons.length, 1);
  const fallbackButtons = html.match(/<button [^>]*aria-label="Mais opções de convite \(em desenvolvimento\)"/g) ?? [];
  assert.equal(fallbackButtons.length, 2);
});

test("renders Revogar convite button only for pending sent invitations and hides it for non-pending or non-owner", () => {
  const pendingOwner = sampleInvitation({
    id: "inv-pending-owner",
    direction: "sent",
    status: "pending",
    isOwner: true,
  });
  const pendingNonOwner = sampleInvitation({
    id: "inv-pending-non-owner",
    direction: "sent",
    status: "pending",
    isOwner: false,
  });
  const pendingWithoutOwnerProof = sampleInvitation({
    id: "inv-pending-owner-unknown",
    direction: "sent",
    status: "pending",
  });
  const acceptedInvite = sampleInvitation({
    id: "inv-accepted",
    direction: "sent",
    status: "accepted",
    isOwner: true,
  });

  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [pendingOwner, pendingNonOwner, pendingWithoutOwnerProof, acceptedInvite],
      openInvite: () => {},
      respond: async () => {},
      revoke: async () => {},
    }),
  );

  // Pending invitation where user is owner has the button
  assert.match(html, /<button type="button" class="text-button" aria-label="Revogar convite" title="Revogar convite">Revogar convite<\/button>/);
  // Total revoke buttons must be exactly 1 (only the pending owner invite)
  const revokeMatches = html.match(/<button [^>]*aria-label="Revogar convite"/g) ?? [];
  assert.equal(revokeMatches.length, 1);
});

test("fails closed when owner permission is missing from a pending sent invitation", () => {
  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [sampleInvitation({ direction: "sent", status: "pending" })],
      openInvite: () => {},
      respond: async () => {},
      revoke: async () => {},
    }),
  );

  assert.doesNotMatch(html, /aria-label="Revogar convite"/);
});

test("matrix of statuses and permissions: Revogar convite rendered only for pending owner invitations", () => {
  const statuses = ["pending", "accepted", "declined", "revoked", "expired"];

  // 1. Status matrix for owner
  for (const status of statuses) {
    const invite = sampleInvitation({
      id: `inv-${status}`,
      direction: "sent",
      status,
      isOwner: true,
    });
    const html = renderToStaticMarkup(
      React.createElement(InvitesView, {
        invitations: [invite],
        openInvite: () => {},
        respond: async () => {},
        revoke: async () => {},
      }),
    );
    if (status === "pending") {
      assert.match(html, /<button [^>]*aria-label="Revogar convite"/, `status ${status} should render Revogar convite for owner`);
      assert.doesNotMatch(html, /Mais opções de convite/);
    } else {
      assert.doesNotMatch(html, /aria-label="Revogar convite"/, `status ${status} must NOT render Revogar convite`);
      assert.match(html, /Mais opções de convite \(em desenvolvimento\)/, `status ${status} must render fallback button`);
    }
  }

  // 2. Permission matrix for pending status (owner vs editor/viewer vs received)
  const pendingEditor = sampleInvitation({
    id: "inv-p-editor",
    direction: "sent",
    status: "pending",
    role: "editor",
    isOwner: false,
  });
  const pendingViewer = sampleInvitation({
    id: "inv-p-viewer",
    direction: "sent",
    status: "pending",
    role: "viewer",
    isOwner: false,
  });
  const receivedGuest = sampleInvitation({
    id: "inv-p-guest",
    direction: "received",
    status: "pending",
    isOwner: false,
  });

  const htmlPermissions = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [pendingEditor, pendingViewer, receivedGuest],
      openInvite: () => {},
      respond: async () => {},
      revoke: async () => {},
    }),
  );

  // Neither editor nor viewer nor guest receives Revogar convite
  assert.equal((htmlPermissions.match(/aria-label="Revogar convite"/g) ?? []).length, 0);
  // Guest has accept/decline buttons
  assert.match(htmlPermissions, /Aceitar convite/);
  assert.match(htmlPermissions, /Recusar/);
  // Sent non-owner rows have fallback buttons
  assert.equal((htmlPermissions.match(/Mais opções de convite \(em desenvolvimento\)/g) ?? []).length, 2);
});

test("renders disabled busy state when busyInvitationId matches the pending invitation", () => {
  const pendingInvite = sampleInvitation({
    id: "inv-busy-1",
    direction: "sent",
    status: "pending",
    isOwner: true,
  });

  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [pendingInvite],
      openInvite: () => {},
      respond: async () => {},
      revoke: async () => {},
      busyInvitationId: "inv-busy-1",
    }),
  );

  assert.match(html, /<button type="button" class="text-button" aria-label="Revogar convite" title="Revogar convite" disabled="">Revogando…<\/button>/);
});

test("renders expired and revoked sent invitations as terminal statuses, not pending", () => {
  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [
        sampleInvitation({ id: "expired", status: "expired", direction: "sent" }),
        sampleInvitation({ id: "revoked", status: "revoked", direction: "sent" }),
        sampleInvitation({ id: "unknown", status: "unexpected", direction: "sent" }),
      ],
      openInvite: () => {},
      respond: async () => {},
      revoke: async () => {},
    }),
  );

  assert.match(html, /<span class="status-pill expired-status">Expirado<\/span>/);
  assert.match(html, /<span class="status-pill revoked-status">Revogado<\/span>/);
  assert.match(html, /<span class="status-pill ">Status desconhecido<\/span>/);
  assert.equal((html.match(/>Pendente<\/span>/g) ?? []).length, 0);
  assert.equal((html.match(/Revogar convite/g) ?? []).length, 0);
});

test("renders Convidar action button in sent section header", () => {
  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [],
      openInvite: () => {},
      respond: async () => {},
    }),
  );

  assert.match(html, /<p class="eyebrow">ENVIADOS POR VOCÊ<\/p>/);
  assert.match(html, /<h2>Companheiros de viagem<\/h2>/);
  assert.match(html, /<button class="primary-button small">＋ Convidar<\/button>/);
});

test("renders sent empty state when no sent invitations exist", () => {
  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: [
        sampleInvitation({ id: "inv-rec", direction: "received", status: "pending" }),
      ],
      openInvite: () => {},
      respond: async () => {},
    }),
  );

  assert.match(html, /<p class="empty-inline">Você ainda não enviou convites\.<\/p>/);
  assert.doesNotMatch(html, /class="sent-invite-row"/);
});

test("SSR execution guarantees: inert callbacks are not invoked during server rendering", () => {
  let openInviteCalls = 0;
  let respondCalls = 0;
  let revokeCalls = 0;

  const invitations = [
    sampleInvitation({ id: "inv-r", direction: "received", status: "pending" }),
    sampleInvitation({ id: "inv-s", direction: "sent", status: "pending", isOwner: true }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations,
      openInvite: () => { openInviteCalls++; },
      respond: async () => { respondCalls++; },
      revoke: async () => { revokeCalls++; },
    }),
  );

  assert.ok(html.length > 0);
  assert.equal(openInviteCalls, 0, "openInvite must not be invoked during SSR rendering");
  assert.equal(respondCalls, 0, "respond must not be invoked during SSR rendering");
  assert.equal(revokeCalls, 0, "revoke must not be invoked during SSR rendering");

  // Verify that interactive actions are wired via onClick props in component source
  assert.match(source, /onClick=\{openInvite\}/);
  assert.match(source, /onClick=\{\(\) => void respond\(invitation\.id, "accepted"\)\}/);
  assert.match(source, /onClick=\{\(\) => void respond\(invitation\.id, "declined"\)\}/);
  assert.match(source, /revoke\(invitation\.id\)/);
});

test("matriz completa de compartilhamento: cobre status (pendente/aceito/recusado/revogado) e papéis (owner/editor/viewer/não membro)", () => {
  // 1. Cenário: Não membro recebe convite pendente para ser editor
  const guestInviteEditor = sampleInvitation({
    id: "inv-guest-ed",
    tripTitle: "Viagem dos Sonhos",
    direction: "received",
    status: "pending",
    role: "editor",
    isOwner: false,
  });

  // 2. Cenário: Não membro recebe convite pendente para ser viewer
  const guestInviteViewer = sampleInvitation({
    id: "inv-guest-vw",
    tripTitle: "Viagem dos Sonhos 2",
    direction: "received",
    status: "pending",
    role: "viewer",
    isOwner: false,
  });

  // 3. Cenários terminais de convite recebido: aceito, recusado, revogado
  const guestInviteAccepted = sampleInvitation({ id: "inv-g-acc", direction: "received", status: "accepted" });
  const guestInviteDeclined = sampleInvitation({ id: "inv-g-dec", direction: "received", status: "declined" });
  const guestInviteRevoked = sampleInvitation({ id: "inv-g-rev", direction: "received", status: "revoked" });

  // 4. Cenários enviados: Owner visualiza convites pendentes e terminais
  const ownerSentPending = sampleInvitation({
    id: "inv-o-pend",
    direction: "sent",
    status: "pending",
    role: "editor",
    isOwner: true,
    email: "convidado.editor@test.com",
  });
  const ownerSentAccepted = sampleInvitation({
    id: "inv-o-acc",
    direction: "sent",
    status: "accepted",
    role: "viewer",
    isOwner: true,
    email: "convidado.viewer@test.com",
  });
  const ownerSentDeclined = sampleInvitation({
    id: "inv-o-dec",
    direction: "sent",
    status: "declined",
    role: "editor",
    isOwner: true,
    email: "convidado.recusou@test.com",
  });
  const ownerSentRevoked = sampleInvitation({
    id: "inv-o-rev",
    direction: "sent",
    status: "revoked",
    role: "viewer",
    isOwner: true,
    email: "convidado.revogado@test.com",
  });

  // 5. Cenários enviados: Membro Editor ou Viewer visualiza convite enviado (não é owner)
  const nonOwnerSentPending = sampleInvitation({
    id: "inv-no-pend",
    direction: "sent",
    status: "pending",
    role: "viewer",
    isOwner: false,
    email: "outro.convidado@test.com",
  });

  const allInvitations = [
    guestInviteEditor,
    guestInviteViewer,
    guestInviteAccepted,
    guestInviteDeclined,
    guestInviteRevoked,
    ownerSentPending,
    ownerSentAccepted,
    ownerSentDeclined,
    ownerSentRevoked,
    nonOwnerSentPending,
  ];

  const html = renderToStaticMarkup(
    React.createElement(InvitesView, {
      invitations: allInvitations,
      openInvite: () => {},
      respond: async () => {},
      revoke: async () => {},
    }),
  );

  // Não membro vê os 2 convites recebidos pendentes com suas respectivas permissões
  assert.match(html, /Viagem dos Sonhos<\/h2>/);
  assert.match(html, /<span>✎ Pode editar<\/span>/);
  assert.match(html, /Viagem dos Sonhos 2<\/h2>/);
  assert.match(html, /<span>✎ Pode visualizar<\/span>/);

  // Não membro NÃO vê convites recebidos aceitos, recusados ou revogados na fila de pendentes
  assert.doesNotMatch(html, /inv-g-acc/);
  assert.doesNotMatch(html, /inv-g-dec/);
  assert.doesNotMatch(html, /inv-g-rev/);

  // Seção de enviados: exibe status de todos os 5 convites enviados
  assert.match(html, /<strong>convidado\.editor@test\.com<\/strong>/);
  assert.match(html, /<span class="status-pill pending-status">Pendente<\/span>/);

  assert.match(html, /<strong>convidado\.viewer@test\.com<\/strong>/);
  assert.match(html, /<span class="status-pill ">Aceito<\/span>/);

  assert.match(html, /<strong>convidado\.recusou@test\.com<\/strong>/);
  assert.match(html, /<span class="status-pill ">Recusado<\/span>/);

  assert.match(html, /<strong>convidado\.revogado@test\.com<\/strong>/);
  assert.match(html, /<span class="status-pill revoked-status">Revogado<\/span>/);

  assert.match(html, /<strong>outro\.convidado@test\.com<\/strong>/);

  // Apenas o owner para convite pendente tem o botão "Revogar convite" (exatamente 1)
  const revokeButtons = html.match(/aria-label="Revogar convite"/g) ?? [];
  assert.equal(revokeButtons.length, 1, "Somente o convite pendente do owner deve renderizar o botão Revogar");
});

