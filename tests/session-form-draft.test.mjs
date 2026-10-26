import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  clearSessionFormDraft,
  clearSessionFormDraftsForOwner,
  readSessionDraftValue,
  restoreSessionFormDraft,
  serializeSessionFormDraft,
  writeSessionDraftValue,
} from "../lib/session-form-draft.ts";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalNow = Date.now;

function installSessionStorage() {
  const values = new Map();
  const storage = {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { sessionStorage: storage },
  });
  return storage;
}

afterEach(() => {
  Date.now = originalNow;
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else delete globalThis.window;
});

test("session drafts survive a reload and remain isolated by owner and entity", () => {
  installSessionStorage();
  const expected = { title: "Austin", notes: "First day" };

  writeSessionDraftValue("owner-a", "itinerary:item-1", "form", expected);

  assert.deepEqual(readSessionDraftValue("owner-a", "itinerary:item-1", "form"), expected);
  assert.equal(readSessionDraftValue("owner-a", "itinerary:item-2", "form"), undefined);
  assert.equal(readSessionDraftValue("owner-b", "itinerary:item-1", "form"), undefined);
});

test("expired drafts are discarded instead of being restored", () => {
  const storage = installSessionStorage();
  let currentTime = 1_000_000;
  Date.now = () => currentTime;

  writeSessionDraftValue("owner-a", "booking:new", "title", "Flight");
  currentTime += 14 * 24 * 60 * 60 * 1000 + 1;

  assert.equal(readSessionDraftValue("owner-a", "booking:new", "title"), undefined);
  assert.equal(storage.length, 0);
});

test("draft cleanup is scoped to one entity or owner", () => {
  installSessionStorage();
  writeSessionDraftValue("owner-a", "trip:one", "title", "One");
  writeSessionDraftValue("owner-a", "trip:two", "title", "Two");
  writeSessionDraftValue("owner-b", "trip:one", "title", "Other owner");

  clearSessionFormDraft("owner-a", "trip:one");
  assert.equal(readSessionDraftValue("owner-a", "trip:one", "title"), undefined);
  assert.equal(readSessionDraftValue("owner-a", "trip:two", "title"), "Two");
  assert.equal(readSessionDraftValue("owner-b", "trip:one", "title"), "Other owner");

  clearSessionFormDraftsForOwner("owner-a");
  assert.equal(readSessionDraftValue("owner-a", "trip:two", "title"), undefined);
  assert.equal(readSessionDraftValue("owner-b", "trip:one", "title"), "Other owner");
});

test("form serialization omits files, passwords and secret tokens but preserves ordinary fields", () => {
  const storage = installSessionStorage();
  const form = {
    elements: [
      { tagName: "INPUT", name: "title", type: "text", value: "My trip" },
      { tagName: "INPUT", name: "password", type: "password", value: "do-not-save" },
      { tagName: "INPUT", name: "access_token", type: "hidden", value: "do-not-save" },
      { tagName: "INPUT", name: "attachment", type: "file", value: "do-not-save" },
      { tagName: "TEXTAREA", name: "notes", value: "Keep this note" },
      { tagName: "TEXTAREA", name: "api_secret", value: "do-not-save" },
      { tagName: "SELECT", name: "status", value: "planning" },
    ],
  };

  assert.deepEqual(serializeSessionFormDraft(form), {
    title: "My trip",
    notes: "Keep this note",
    status: "planning",
  });

  writeSessionDraftValue("owner-a", "auth", "password", "do-not-save");
  writeSessionDraftValue("owner-a", "auth", "access_token", "do-not-save");
  assert.equal(readSessionDraftValue("owner-a", "auth", "password"), undefined);
  assert.equal(readSessionDraftValue("owner-a", "auth", "access_token"), undefined);
  assert.equal(storage.length, 0);
});

test("restoring a legacy draft ignores passwords, tokens, and file inputs", () => {
  const form = {
    elements: [
      { tagName: "INPUT", name: "title", type: "text", value: "Current title" },
      { tagName: "INPUT", name: "password", type: "text", value: "Current password" },
      { tagName: "INPUT", name: "access_token", type: "hidden", value: "Current token" },
      { tagName: "INPUT", name: "verification_otp", type: "text", value: "Current code" },
      { tagName: "INPUT", name: "attachment", type: "file", value: "" },
      { tagName: "INPUT", name: "paid", type: "checkbox", checked: false },
      { tagName: "TEXTAREA", name: "notes", value: "Current notes" },
      { tagName: "SELECT", name: "status", value: "planned" },
    ],
  };

  restoreSessionFormDraft(form, {
    title: "Recovered title",
    password: "stale secret",
    access_token: "stale token",
    verification_otp: "stale code",
    attachment: "browser-file-path",
    paid: "1",
    notes: "Recovered notes",
    status: "reserved",
  });

  assert.equal(form.elements[0].value, "Recovered title");
  assert.equal(form.elements[1].value, "Current password");
  assert.equal(form.elements[2].value, "Current token");
  assert.equal(form.elements[3].value, "Current code");
  assert.equal(form.elements[4].value, "");
  assert.equal(form.elements[5].checked, true);
  assert.equal(form.elements[6].value, "Recovered notes");
  assert.equal(form.elements[7].value, "reserved");
});

test("troca de usuário: rascunhos são estritamente isolados e não vazam entre contas", () => {
  installSessionStorage();

  const userA = "user-alice-123";
  const userB = "user-bob-456";
  const specialUser = "user:charlie/admin+qa@domain.test";

  // Ambos os usuários editam a mesma entidade ao mesmo tempo
  writeSessionDraftValue(userA, "trip:42", "destination", "Paris");
  writeSessionDraftValue(userB, "trip:42", "destination", "Tokyo");
  writeSessionDraftValue(specialUser, "trip:42", "destination", "Rome");

  // Cada usuário lê apenas seu próprio rascunho
  assert.equal(readSessionDraftValue(userA, "trip:42", "destination"), "Paris");
  assert.equal(readSessionDraftValue(userB, "trip:42", "destination"), "Tokyo");
  assert.equal(readSessionDraftValue(specialUser, "trip:42", "destination"), "Rome");

  // Limpeza de um usuário não afeta os outros
  clearSessionFormDraftsForOwner(userA);
  assert.equal(readSessionDraftValue(userA, "trip:42", "destination"), undefined);
  assert.equal(readSessionDraftValue(userB, "trip:42", "destination"), "Tokyo");
  assert.equal(readSessionDraftValue(specialUser, "trip:42", "destination"), "Rome");
});

test("storage / hidratação falha: erros de quota, modo privado e JSON corrompido não quebram a aplicação", () => {
  // 1. sessionStorage lança exceções (ex.: modo anônimo estrito / SecurityError / QuotaExceededError)
  const throwingStorage = {
    get length() { return 0; },
    key() { return null; },
    getItem() { throw new Error("SecurityError: Access to sessionStorage is denied"); },
    setItem() { throw new Error("QuotaExceededError: Storage quota has been exceeded"); },
    removeItem() { throw new Error("SecurityError: Access to sessionStorage is denied"); },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { sessionStorage: throwingStorage },
  });

  // Leitura, escrita e limpeza degradam suavemente sem lançar exceções
  assert.equal(readSessionDraftValue("owner-a", "trip:1", "title"), undefined);
  assert.doesNotThrow(() => writeSessionDraftValue("owner-a", "trip:1", "title", "Nova Viagem"));
  assert.doesNotThrow(() => clearSessionFormDraft("owner-a", "trip:1"));
  assert.doesNotThrow(() => clearSessionFormDraftsForOwner("owner-a"));

  // 2. Dados corrompidos no sessionStorage
  const storage = installSessionStorage();
  const validKey = "partiu:session-draft:v1:corrupted-owner:test:field";

  // JSON sintaticamente inválido
  storage.setItem(validKey, "{not-valid-json");
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  // JSON representando primitivos ou arrays (não o formato esperado {savedAt, value})
  storage.setItem(validKey, "null");
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  storage.setItem(validKey, "12345");
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  storage.setItem(validKey, '"plain string"');
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  storage.setItem(validKey, "[1, 2, 3]");
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  // savedAt inválido ou ausente
  storage.setItem(validKey, JSON.stringify({ savedAt: "not-a-number", value: "test" }));
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  storage.setItem(validKey, JSON.stringify({ savedAt: NaN, value: "test" }));
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  // Objeto sem propriedade 'value'
  storage.setItem(validKey, JSON.stringify({ savedAt: Date.now() }));
  assert.equal(readSessionDraftValue("corrupted-owner", "test", "field"), undefined);

  // 3. restoreSessionFormDraft e serializeSessionFormDraft toleram formulários e dados nulos/indefinidos
  assert.doesNotThrow(() => restoreSessionFormDraft(null, { title: "Test" }));
  assert.doesNotThrow(() => restoreSessionFormDraft(undefined, { title: "Test" }));
  assert.doesNotThrow(() => restoreSessionFormDraft({}, { title: "Test" }));
  assert.doesNotThrow(() => restoreSessionFormDraft({ elements: [] }, null));
  assert.doesNotThrow(() => restoreSessionFormDraft({ elements: [] }, undefined));
  assert.doesNotThrow(() => restoreSessionFormDraft({ elements: [] }, "not-an-object"));
  assert.doesNotThrow(() => restoreSessionFormDraft({ elements: [] }, [1, 2, 3]));

  assert.deepEqual(serializeSessionFormDraft(null), {});
  assert.deepEqual(serializeSessionFormDraft(undefined), {});
  assert.deepEqual(serializeSessionFormDraft({}), {});
});

test("recarga: formulário persiste edições em sessão e reidrata fielmente todos os campos no reload", () => {
  installSessionStorage();

  const ownerId = "owner-reload-test";
  const draftId = "booking:edit:99";

  // Estado inicial do formulário antes da edição
  const formBeforeReload = {
    elements: [
      { tagName: "INPUT", name: "title", type: "text", value: "Hotel Central" },
      { tagName: "INPUT", name: "password", type: "password", value: "super-secret" },
      { tagName: "INPUT", name: "attachment", type: "file", value: "voucher.pdf" },
      { tagName: "INPUT", name: "paid", type: "checkbox", checked: true },
      { tagName: "INPUT", name: "transport", type: "radio", value: "plane", checked: false },
      { tagName: "INPUT", name: "transport", type: "radio", value: "car", checked: true },
      { tagName: "TEXTAREA", name: "notes", value: "Chegada às 14h" },
      { tagName: "SELECT", name: "status", value: "confirmed" },
    ],
  };

  // 1. Serializa e salva o rascunho
  const serialized = serializeSessionFormDraft(formBeforeReload);
  writeSessionDraftValue(ownerId, draftId, "controls", serialized);

  // Verifica que senhas e arquivos foram omitidos na serialização
  assert.equal(serialized.password, undefined);
  assert.equal(serialized.attachment, undefined);
  assert.equal(serialized.title, "Hotel Central");
  assert.equal(serialized.paid, "1");
  assert.equal(serialized.transport, "car");
  assert.equal(serialized.notes, "Chegada às 14h");
  assert.equal(serialized.status, "confirmed");

  // 2. Simula o reload da página: novo formulário montado no DOM com valores vazios/padrão
  const formAfterReload = {
    elements: [
      { tagName: "INPUT", name: "title", type: "text", value: "" },
      { tagName: "INPUT", name: "password", type: "password", value: "" },
      { tagName: "INPUT", name: "attachment", type: "file", value: "" },
      { tagName: "INPUT", name: "paid", type: "checkbox", checked: false },
      { tagName: "INPUT", name: "transport", type: "radio", value: "plane", checked: false },
      { tagName: "INPUT", name: "transport", type: "radio", value: "car", checked: false },
      { tagName: "TEXTAREA", name: "notes", value: "" },
      { tagName: "SELECT", name: "status", value: "draft" },
    ],
  };

  // Reidratação pós-recarga
  const savedDraft = readSessionDraftValue(ownerId, draftId, "controls");
  assert.ok(savedDraft);
  restoreSessionFormDraft(formAfterReload, savedDraft);

  // Validação: todos os controles seguros recuperaram seus estados exatos
  assert.equal(formAfterReload.elements[0].value, "Hotel Central");
  assert.equal(formAfterReload.elements[1].value, "", "Senha deve permanecer vazia pós-reload");
  assert.equal(formAfterReload.elements[2].value, "", "Input file deve permanecer vazio pós-reload");
  assert.equal(formAfterReload.elements[3].checked, true);
  assert.equal(formAfterReload.elements[4].checked, false);
  assert.equal(formAfterReload.elements[5].checked, true);
  assert.equal(formAfterReload.elements[6].value, "Chegada às 14h");
  assert.equal(formAfterReload.elements[7].value, "confirmed");

  // 3. Descarte do rascunho: no próximo reload nada é restaurado
  clearSessionFormDraft(ownerId, draftId);
  const clearedDraft = readSessionDraftValue(ownerId, draftId, "controls");
  assert.equal(clearedDraft, undefined);
});

