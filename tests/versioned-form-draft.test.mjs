import assert from "node:assert/strict";
import test from "node:test";
import {
  getVersionedFormDraftChanges,
  resolveVersionedFormDraft,
  staleVersionedFormDraftKey,
} from "../lib/versioned-form-draft.ts";

test("draft from the version opened in the editor is restored over the current record", () => {
  const result = resolveVersionedFormDraft(
    { title: "Current title", notes: "Current notes" },
    { title: "Draft title", notes: "Current notes", __baseUpdatedAt: "v2", __requestId: "request-1" },
    "v2",
  );

  assert.deepEqual(result, {
    draft: { title: "Draft title", notes: "Current notes", __baseUpdatedAt: "v2", __requestId: "request-1" },
    staleDraft: null,
  });
});

test("draft based on an older record never replaces current values and remains available for review", () => {
  const savedDraft = {
    title: "Unsaved title",
    notes: "Keep this note",
    __baseUpdatedAt: "v1",
    __requestId: "request-1",
  };
  const currentRecord = { title: "Latest title", notes: "Latest note" };
  const result = resolveVersionedFormDraft(currentRecord, savedDraft, "v2");

  assert.deepEqual(result.draft, { ...currentRecord, __baseUpdatedAt: "v2" });
  assert.deepEqual(result.staleDraft, savedDraft);
  assert.deepEqual(getVersionedFormDraftChanges(result.draft, result.staleDraft), [
    { field: "title", savedValue: "Unsaved title", currentValue: "Latest title" },
    { field: "notes", savedValue: "Keep this note", currentValue: "Latest note" },
  ]);
});

test("unversioned legacy edit drafts with user changes are preserved instead of silently rebased", () => {
  const legacyDraft = { title: "Legacy unsaved title" };
  const result = resolveVersionedFormDraft({ title: "Persisted title" }, legacyDraft, "v3");

  assert.deepEqual(result.draft, { title: "Persisted title", __baseUpdatedAt: "v3" });
  assert.deepEqual(result.staleDraft, legacyDraft);
});

test("changed drafts are not restored when the current edit has no trustworthy version", () => {
  const legacyDraft = { title: "Unsaved title", __baseUpdatedAt: "v1" };
  const result = resolveVersionedFormDraft({ title: "Persisted title" }, legacyDraft, "");

  assert.deepEqual(result.draft, { title: "Persisted title", __baseUpdatedAt: "" });
  assert.deepEqual(result.staleDraft, legacyDraft);
});

test("unchanged fields and internal request metadata do not create a false conflict", () => {
  const result = resolveVersionedFormDraft(
    { title: "Persisted title" },
    { title: "Persisted title", __baseUpdatedAt: "v1", __requestId: "request-1" },
    "v2",
  );

  assert.equal(result.staleDraft, null);
  assert.equal(result.draft.title, "Persisted title");
  assert.equal(result.draft.__baseUpdatedAt, "v2");
});

test("stale draft key is scoped by both entity and original version", () => {
  assert.equal(
    staleVersionedFormDraftKey("booking:edit:42", { __baseUpdatedAt: "2026-09-23T12:00:00Z" }),
    "booking:edit:42:stale:2026-09-23T12%3A00%3A00Z",
  );
  assert.equal(staleVersionedFormDraftKey("trip:edit:42", {}), "trip:edit:42:stale:legacy");
});

test("rascunho obsoleto: getVersionedFormDraftChanges calcula diff preciso ignorando campos internos e inalterados", () => {
  const currentRecord = {
    title: "Viagem Atualizada",
    destination: "Salvador",
    notes: "Anotações do servidor",
    status: "planning",
  };

  const staleDraft = {
    title: "Viagem Antiga do Rascunho",
    destination: "Salvador", // inalterado
    notes: "Anotações locais não salvas",
    status: "planning", // inalterado
    __baseUpdatedAt: "2026-09-20T10:00:00Z",
    __requestId: "client-req-99",
  };

  const changes = getVersionedFormDraftChanges(currentRecord, staleDraft);

  assert.equal(changes.length, 2, "Apenas os campos efetivamente alterados devem constar no diff");
  assert.deepEqual(changes, [
    { field: "title", savedValue: "Viagem Antiga do Rascunho", currentValue: "Viagem Atualizada" },
    { field: "notes", savedValue: "Anotações locais não salvas", currentValue: "Anotações do servidor" },
  ]);
});

test("recarga com atualização concorrente no servidor: rascunho obsoleto não sobrescreve versão mais recente", () => {
  // Cenário: Usuário editou na aba, fechou/recarregou após outro usuário atualizar o registro no banco
  const serverVersion2 = {
    title: "Título alterado por outro membro",
    destination: "Recife",
    __baseUpdatedAt: "2026-09-23T18:00:00Z",
  };

  const userDraftFromVersion1 = {
    title: "Minha edição não salva",
    destination: "Recife",
    __baseUpdatedAt: "2026-09-23T10:00:00Z",
  };

  const resolution = resolveVersionedFormDraft(serverVersion2, userDraftFromVersion1, "2026-09-23T18:00:00Z");

  // O formulário ativo mantém a versão mais recente do servidor
  assert.equal(resolution.draft.title, "Título alterado por outro membro");
  assert.equal(resolution.draft.__baseUpdatedAt, "2026-09-23T18:00:00Z");

  // O rascunho do usuário fica isolado em staleDraft para revisão explícita
  assert.ok(resolution.staleDraft);
  assert.equal(resolution.staleDraft.title, "Minha edição não salva");
  assert.equal(resolution.staleDraft.__baseUpdatedAt, "2026-09-23T10:00:00Z");

  // Se o rascunho for igual ao registro atual, não há conflito mesmo se __baseUpdatedAt for mais antigo
  const noDiffDraft = {
    title: "Título alterado por outro membro",
    destination: "Recife",
    __baseUpdatedAt: "2026-09-23T10:00:00Z",
  };
  const cleanResolution = resolveVersionedFormDraft(serverVersion2, noDiffDraft, "2026-09-23T18:00:00Z");
  assert.equal(cleanResolution.staleDraft, null);
  assert.equal(cleanResolution.draft.title, "Título alterado por outro membro");
});

test("hidratação falha: funções de rascunho versionado toleram entradas nulas ou indefinidas", () => {
  assert.doesNotThrow(() => resolveVersionedFormDraft(null, null, ""));
  assert.doesNotThrow(() => resolveVersionedFormDraft(undefined, undefined, ""));
  assert.doesNotThrow(() => staleVersionedFormDraftKey("trip:1", null));
  assert.doesNotThrow(() => staleVersionedFormDraftKey("trip:1", undefined));
  assert.doesNotThrow(() => getVersionedFormDraftChanges(null, null));
  assert.doesNotThrow(() => getVersionedFormDraftChanges(undefined, undefined));

  const nullResult = resolveVersionedFormDraft(null, null, "v1");
  assert.deepEqual(nullResult, { draft: { __baseUpdatedAt: "v1" }, staleDraft: null });

  assert.equal(staleVersionedFormDraftKey("item:1", null), "item:1:stale:legacy");
  assert.deepEqual(getVersionedFormDraftChanges(null, null), []);
});

