import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  calculatePurchaseBy,
  calculateShoppingTotals,
  validateShoppingDraft,
} from "../lib/shopping.ts";
import {
  formatMoneyCents,
  normalizeShoppingCurrency,
} from "../lib/money.ts";
import {
  createShoppingList,
  deleteShoppingItem,
  deleteShoppingSource,
  markShoppingItemPurchased,
  saveShoppingItem,
  saveShoppingSource,
} from "../features/shopping/mutations.ts";

function mutationClient({ rpcResult, queryResult } = {}) {
  const calls = [];
  const result = queryResult || { data: { id: "row-1" }, error: null };
  const query = {
    insert(payload) { calls.push(["insert", payload]); return query; },
    update(payload) { calls.push(["update", payload]); return query; },
    delete() { calls.push(["delete"]); return query; },
    eq(column, value) { calls.push(["eq", column, value]); return query; },
    select(columns) { calls.push(["select", columns]); return query; },
    single() { calls.push(["single"]); return Promise.resolve(result); },
    maybeSingle() { calls.push(["maybeSingle"]); return Promise.resolve(result); },
  };
  return {
    calls,
    client: {
      from(table) { calls.push(["from", table]); return query; },
      async rpc(name, args) {
        calls.push(["rpc", name, args]);
        return rpcResult || { data: { id: "source-1" }, error: null };
      },
    },
  };
}

function shoppingSource(overrides = {}) {
  return {
    sourceType: "physical",
    isPreferred: true,
    storeName: "Loja local",
    productUrl: "",
    cityName: "Austin",
    address: "100 Main St",
    mapUrl: "https://maps.google.com/?q=100+Main+St",
    openingHours: "",
    observedPriceCents: 1599,
    currency: "USD",
    availability: "Disponível",
    visitOn: "2026-11-02",
    deliveryDestination: "",
    acceptsPackagesConfirmed: null,
    acceptanceFrom: "",
    deliverBy: "",
    estimatedDeliveryDays: null,
    bufferDays: 2,
    reminderOn: "",
    trackingCode: "",
    trackingUrl: "",
    notes: "",
    ...overrides,
  };
}

function validDraft() {
  return {
    listId: "list-1",
    title: "Fone de ouvido",
    description: "",
    category: "electronics",
    status: "ready",
    priority: "high",
    quantity: 1,
    brand: "",
    model: "",
    size: "",
    color: "",
    sku: "",
    recipient: "",
    targetPriceCents: 10000,
    actualPriceCents: null,
    currency: "BRL",
    practicalNotes: "",
    source: {
      sourceType: "online",
      isPreferred: true,
      storeName: "Loja",
      productUrl: "https://example.com/item",
      cityName: "",
      address: "",
      mapUrl: "",
      openingHours: "",
      observedPriceCents: 9500,
      currency: "BRL",
      availability: "",
      visitOn: "",
      deliveryDestination: "Hotel",
      acceptsPackagesConfirmed: true,
      acceptanceFrom: "2026-11-02",
      deliverBy: "2026-11-05",
      estimatedDeliveryDays: 5,
      bufferDays: 2,
      reminderOn: "2026-10-29",
      trackingCode: "",
      trackingUrl: "",
      notes: "",
    },
    imageFiles: [],
    legibilityMode: false,
  };
}

test("calculates the online purchase deadline with delivery time and safety buffer", () => {
  assert.equal(calculatePurchaseBy("2026-11-05", 5, 2), "2026-10-29");
  assert.equal(calculatePurchaseBy("", 5, 2), "");
});
test("validates shopping links, delivery windows and image limits", () => {
  assert.equal(validateShoppingDraft(validDraft()), null);

  const invalidWindow = validDraft();
  invalidWindow.source.acceptanceFrom = "2026-11-06";
  assert.match(validateShoppingDraft(invalidWindow), /data limite de entrega/i);

  const invalidLink = validDraft();
  invalidLink.source.productUrl = "example.com/item";
  assert.match(validateShoppingDraft(invalidLink), /http/i);

  const tooManyImages = validDraft();
  tooManyImages.imageFiles = Array.from({ length: 6 }, () => ({}));
  assert.match(validateShoppingDraft(tooManyImages), /5 imagens/i);

  const oversizedImage = validDraft();
  oversizedImage.imageFiles = [{ name: "foto.jpg", type: "image/jpeg", size: 21 * 1024 * 1024 }];
  assert.match(validateShoppingDraft(oversizedImage), /20 MB/i);

  const invalidPrice = validDraft();
  invalidPrice.targetPriceCents = -1;
  assert.match(validateShoppingDraft(invalidPrice), /preços válidos/i);
});

test("accepts BRL and USD on shopping drafts and rejects unknown currencies", () => {
  const usdDraft = validDraft();
  usdDraft.currency = "USD";
  usdDraft.source.currency = "USD";
  usdDraft.targetPriceCents = 4599;
  usdDraft.source.observedPriceCents = 3999;
  assert.equal(validateShoppingDraft(usdDraft), null);

  const mixedDraft = validDraft();
  mixedDraft.currency = "USD";
  mixedDraft.source.currency = "BRL";
  assert.equal(validateShoppingDraft(mixedDraft), null);

  const invalidItemCurrency = validDraft();
  invalidItemCurrency.currency = "EUR";
  assert.match(validateShoppingDraft(invalidItemCurrency), /moeda/i);

  const invalidSourceCurrency = validDraft();
  invalidSourceCurrency.source.currency = "JPY";
  assert.match(validateShoppingDraft(invalidSourceCurrency), /moeda/i);
});

test("allows item edit drafts without a source payload", () => {
  const editOnly = validDraft();
  delete editOnly.source;
  assert.equal(validateShoppingDraft(editOnly, { requireSource: false }), null);
  assert.match(validateShoppingDraft(editOnly, { requireSource: true }), /opção de compra/i);
});

test("formats shopping money in BRL and USD and normalizes currency codes", () => {
  assert.equal(normalizeShoppingCurrency("usd"), "USD");
  assert.equal(normalizeShoppingCurrency("BRL"), "BRL");
  assert.equal(normalizeShoppingCurrency("eur"), "BRL");
  assert.match(formatMoneyCents(2795, "BRL"), /27,95/);
  assert.match(formatMoneyCents(2795, "USD"), /27,95/);
  assert.equal(formatMoneyCents(null, "USD"), "—");
});

test("creates shopping lists with normalized input through the feature mutation boundary", async () => {
  const { calls, client } = mutationClient();
  const id = await createShoppingList(client, "trip-1", "user-1", "  Mercado  ", "  Compras da viagem  ");

  assert.equal(id, "row-1");
  assert.deepEqual(calls[1], ["insert", {
    trip_id: "trip-1",
    created_by: "user-1",
    title: "Mercado",
    notes: "Compras da viagem",
  }]);
  await assert.rejects(createShoppingList(client, "trip-1", "user-1", " ", ""), /2 caracteres/i);
});

test("persists a shopping source and preferred-source switch through one atomic RPC", async () => {
  const { calls, client } = mutationClient();
  const id = await saveShoppingSource(client, "item-1", shoppingSource());

  assert.equal(id, "source-1");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 2), ["rpc", "save_shopping_item_source"]);
  assert.deepEqual(calls[0][2], {
    p_item_id: "item-1",
    p_source_id: null,
    p_source_payload: {
      source_type: "physical",
      is_preferred: true,
      store_name: "Loja local",
      product_url: null,
      city_name: "Austin",
      address: "100 Main St",
      map_url: "https://maps.google.com/?q=100+Main+St",
      opening_hours: null,
      observed_price_cents: 1599,
      currency: "USD",
      availability: "Disponível",
      visit_on: "2026-11-02",
      delivery_destination: null,
      accepts_packages_confirmed: null,
      acceptance_from: null,
      deliver_by: null,
      estimated_delivery_days: null,
      buffer_days: 2,
      reminder_on: null,
      tracking_code: null,
      tracking_url: null,
      notes: null,
    },
  });
});

test("shopping source edits preserve the source ID in the atomic write", async () => {
  const { calls, client } = mutationClient({ rpcResult: { data: { id: "source-existing" }, error: null } });
  const editing = { id: "source-existing", itemId: "item-1", isPreferred: false };

  await saveShoppingSource(client, "item-1", shoppingSource({ isPreferred: false }), editing);

  assert.equal(calls[0][2].p_source_id, "source-existing");
  assert.equal(calls[0][2].p_source_payload.is_preferred, false);
});

test("stale purchase and source deletion are reported instead of false success", async () => {
  const stalePurchase = mutationClient({ queryResult: { data: null, error: null } });
  await assert.rejects(
    markShoppingItemPurchased(stalePurchase.client, "item-1", "2026-09-21T10:00:00Z", "2026-09-21T11:00:00Z"),
    /alterado em outra janela/i,
  );
  assert.ok(stalePurchase.calls.some((call) => call[0] === "eq" && call[1] === "updated_at"));

  const staleSource = mutationClient({ queryResult: { data: null, error: null } });
  await assert.rejects(deleteShoppingSource(staleSource.client, "source-old"), /não existe mais/i);
  assert.ok(staleSource.calls.some((call) => call[0] === "eq" && call[1] === "id" && call[2] === "source-old"));
});

test("keeps shopping data and private images protected by trip membership", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202607290001_shopping.sql", import.meta.url),
    "utf8",
  );

  assert.match(migration, /alter table public\.shopping_lists enable row level security/i);
  assert.match(migration, /alter table public\.shopping_items enable row level security/i);
  assert.match(migration, /public\.is_trip_member/i);
  assert.match(migration, /public\.can_edit_trip/i);
  assert.match(migration, /'shopping-images'/i);
  assert.match(migration, /false,\s*2097152/i);
  assert.match(migration, /array\['image\/webp', 'image\/jpeg', 'image\/png'\]/i);
});

test("keeps shopping item cards and private image preview inside the shopping feature", async () => {
  const [screen, itemCard] = await Promise.all([
    readFile(new URL("../app/shopping.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/shopping/item-card.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(screen, /ShoppingItemCard[\s\S]*from "@\/features\/shopping\/item-card"/);
  assert.match(screen, /<ShoppingItemCard/);
  assert.doesNotMatch(screen, /function ShoppingItemCard\(/);
  assert.match(itemCard, /export function ShoppingItemCard\(/);
  assert.match(itemCard, /role="dialog"/);
  assert.match(itemCard, /event\.key === "Escape"/);
  assert.match(itemCard, /current\.signedUrl/);
  assert.match(itemCard, /useDialogFocus\(dialogRef, true\)/);
  assert.match(itemCard, /purchaseBy < todayDateOnly\(\)/);
  assert.match(itemCard, /preferredSource\?\.deliverBy/);
  assert.match(itemCard, /formatShortDate\(purchaseBy\)/);
  assert.doesNotMatch(itemCard, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
  assert.doesNotMatch(itemCard, /const closeRef = useRef/);
});

test("explains that selected shopping photos must be reattached after a reload or closing the form", async () => {
  const screen = await readFile(new URL("../app/shopping.tsx", import.meta.url), "utf8");

  assert.match(screen, /Fotos escolhidas não ficam no rascunho/);
  assert.match(screen, /fechar este formulário ou recarregar antes de salvar/);
  assert.match(screen, /selecione-as novamente/);
});

function shoppingItemMockClient(options = {}) {
  const operations = [];
  let imageIdCounter = 1;
  let uploadCounter = 0;

  const storage = {
    from(bucket) {
      operations.push(["storage.from", bucket]);
      return {
        async upload(path, file, opts) {
          uploadCounter += 1;
          operations.push(["storage.upload", path, file, opts]);
          if (options.failUploadOnIndex === uploadCounter) {
            return { data: null, error: new Error(`Upload failed at image ${uploadCounter}`) };
          }
          if (options.uploadError) {
            return { data: null, error: options.uploadError };
          }
          return { data: { path }, error: null };
        },
        async remove(paths) {
          operations.push(["storage.remove", paths]);
          if (options.storageRemoveResult) {
            return options.storageRemoveResult;
          }
          return { data: paths.map((p) => ({ name: p })), error: null };
        },
        async exists(path) {
          operations.push(["storage.exists", path]);
          return options.storageExistsResult || { data: false, error: { status: 404 } };
        },
      };
    },
  };

  const client = {
    storage,
    from(table) {
      operations.push(["from", table]);
      let lastInValues = null;
      const query = {
        insert(payload) {
          operations.push(["insert", table, payload]);
          return query;
        },
        update(payload) {
          operations.push(["update", table, payload]);
          return query;
        },
        delete() {
          operations.push(["delete", table]);
          return query;
        },
        select(columns) {
          operations.push(["select", table, columns]);
          return query;
        },
        eq(column, value) {
          operations.push(["eq", table, column, value]);
          return query;
        },
        in(column, values) {
          lastInValues = values;
          operations.push(["in", table, column, values]);
          return query;
        },
        async single() {
          operations.push(["single", table]);
          if (table === "shopping_items") {
            return { data: { id: options.itemId || "item-123" }, error: null };
          }
          if (table === "shopping_item_images") {
            return { data: { id: `img-${imageIdCounter++}` }, error: null };
          }
          return { data: { id: "row-1" }, error: null };
        },
        async maybeSingle() {
          operations.push(["maybeSingle", table]);
          if (table === "shopping_items") {
            return options.shoppingItemDeleteResult || { data: { id: options.itemId || "item-123" }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          if (table === "shopping_item_images") {
            if (options.imageMetadataDeleteResult !== undefined) {
              return Promise.resolve(options.imageMetadataDeleteResult).then(resolve, reject);
            }
            if (lastInValues) {
              return Promise.resolve({
                data: lastInValues.map((id) => ({ id })),
                error: null,
              }).then(resolve, reject);
            }
          }
          return Promise.resolve({ data: null, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };

  return { client, operations };
}

test("inserts shopping_item_images row before binary storage upload with matching storage_path", async () => {
  const { client, operations } = shoppingItemMockClient({ itemId: "item-abc" });
  const draft = validDraft();
  draft.imageFiles = [{ name: "item1.jpg", type: "image/jpeg", size: 1000 }];

  const dummyProcessor = async (file) => ({
    file: { name: file.name, type: "image/webp", size: 400 },
    width: 640,
    height: 480,
  });

  const returnedId = await saveShoppingItem(client, "user-owner", "trip-xyz", draft, null, dummyProcessor);
  assert.equal(returnedId, "item-abc");

  // Verify order: shopping_item_images insert happens BEFORE storage.upload
  const imageInsertIndex = operations.findIndex((op) => op[0] === "insert" && op[1] === "shopping_item_images");
  const uploadIndex = operations.findIndex((op) => op[0] === "storage.upload");

  assert.ok(imageInsertIndex !== -1, "shopping_item_images insert was called");
  assert.ok(uploadIndex !== -1, "storage.upload was called");
  assert.ok(imageInsertIndex < uploadIndex, "shopping_item_images insert must precede storage.upload");

  // Verify that storage_path in metadata matches the path used in storage.upload
  const imageInsertPayload = operations[imageInsertIndex][2];
  const uploadedPath = operations[uploadIndex][1];
  assert.equal(imageInsertPayload.storage_path, uploadedPath);
  assert.match(uploadedPath, /^trip-xyz\/item-abc\/user-owner\/[a-f0-9-]+\.webp$/);
});

test("shopping image upload failure attempts idempotent cleanup before rolling back the item", async () => {
  const { client, operations } = shoppingItemMockClient({
    itemId: "item-roll",
    uploadError: new Error("Network upload error"),
  });
  const draft = validDraft();
  draft.imageFiles = [{ name: "fail.jpg", type: "image/jpeg", size: 1000 }];

  const dummyProcessor = async (file) => ({
    file: { name: file.name, type: "image/webp", size: 400 },
    width: 640,
    height: 480,
  });

  await assert.rejects(
    saveShoppingItem(client, "user-1", "trip-1", draft, null, dummyProcessor),
    /Network upload error/,
  );

  // The client cannot know whether a lost error response happened before or
  // after the object was committed, so it must safely attempt removal.
  const attemptedUpload = operations.find((op) => op[0] === "storage.upload");
  const cleanup = operations.find((op) => op[0] === "storage.remove");
  assert.ok(cleanup, "storage.remove must be attempted for an ambiguous upload result");
  assert.deepEqual(cleanup[1], [attemptedUpload[1]]);

  // Created item must be rolled back
  assert.ok(
    operations.some((op) => op[0] === "delete" && op[1] === "shopping_items"),
    "partial shopping_items row must be deleted on failure",
  );
  assert.ok(
    operations.some((op) => op[0] === "eq" && op[1] === "shopping_items" && op[2] === "id" && op[3] === "item-roll"),
    "deleted shopping_items row must match created item id",
  );
});

test("detects silent storage rollback denial and preserves records for safe retry", async () => {
  // Scenario: 1st image uploads, 2nd image fails to upload.
  // Storage remove is invoked for 1st image, but Storage returns empty data [] (silent RLS denial).
  const { client, operations } = shoppingItemMockClient({
    itemId: "item-silent",
    failUploadOnIndex: 2,
    storageRemoveResult: { data: [], error: null },
    storageExistsResult: { data: true, error: null },
  });

  const draft = validDraft();
  draft.imageFiles = [
    { name: "img1.jpg", type: "image/jpeg", size: 1000 },
    { name: "img2.jpg", type: "image/jpeg", size: 1000 },
  ];

  const dummyProcessor = async (file) => ({
    file: { name: file.name, type: "image/webp", size: 400 },
    width: 640,
    height: 480,
  });

  await assert.rejects(
    saveShoppingItem(client, "user-1", "trip-1", draft, null, dummyProcessor),
    /arquivos enviados não puderam ser desfeitos/,
  );

  // Storage remove was attempted
  assert.ok(operations.some((op) => op[0] === "storage.remove"), "storage.remove was attempted");

  // Item was NOT deleted because rollback failed and records must be preserved for safe retry
  assert.ok(
    !operations.some((op) => op[0] === "delete" && op[1] === "shopping_items"),
    "shopping_items must NOT be deleted when storage rollback fails silently",
  );
});

test("saveShoppingItem on existing item cleans up storage, removes new image metadata, and preserves shopping_items on upload failure", async () => {
  const { client, operations } = shoppingItemMockClient({
    itemId: "item-existing-1",
    uploadError: new Error("Network upload failed during edit"),
  });

  const existingItem = {
    id: "item-existing-1",
    listId: "list-1",
    title: "Item Existente",
    description: "",
    category: "other",
    status: "planned",
    priority: false,
    quantity: 1,
    brand: "",
    model: "",
    size: "",
    color: "",
    sku: "",
    recipient: "",
    targetPriceCents: null,
    actualPriceCents: null,
    currency: "BRL",
    practicalNotes: "",
    updatedAt: "2026-09-23T12:00:00.000Z",
    purchasedAt: null,
    images: [{ id: "img-old-1", storagePath: "trip-1/item-existing-1/user-1/old.webp", position: 0 }],
    sources: [],
  };

  const draft = validDraft();
  draft.imageFiles = [{ name: "new-photo.jpg", type: "image/jpeg", size: 1000 }];

  const dummyProcessor = async (file) => ({
    file: { name: file.name, type: "image/webp", size: 400 },
    width: 640,
    height: 480,
  });

  await assert.rejects(
    saveShoppingItem(client, "user-1", "trip-1", draft, existingItem, dummyProcessor),
    /Network upload failed during edit/,
  );

  // (1) Tenta limpar o caminho possivelmente enviado
  const attemptedUpload = operations.find((op) => op[0] === "storage.upload");
  assert.ok(attemptedUpload, "storage.upload was attempted");
  const cleanup = operations.find((op) => op[0] === "storage.remove");
  assert.ok(cleanup, "storage.remove must be attempted for the possibly uploaded path");
  assert.deepEqual(cleanup[1], [attemptedUpload[1]], "cleaned-up path matches attempted upload path");

  // (2) Remove os metadados de imagem recém-inseridos com confirmação dos IDs retornados
  const imageInsert = operations.find((op) => op[0] === "insert" && op[1] === "shopping_item_images");
  assert.ok(imageInsert, "shopping_item_images metadata row was inserted");
  const metadataDelete = operations.find((op) => op[0] === "delete" && op[1] === "shopping_item_images");
  assert.ok(metadataDelete, "shopping_item_images metadata row was deleted");
  const inFilter = operations.find((op) => op[0] === "in" && op[1] === "shopping_item_images");
  assert.ok(inFilter, "in filter was called on shopping_item_images");
  assert.equal(inFilter[2], "id");
  assert.deepEqual(inFilter[3], ["img-1"], "in filter targets newly inserted image metadata id");
  const selectFilter = operations.find((op) => op[0] === "select" && op[1] === "shopping_item_images");
  assert.ok(selectFilter, "select was called on shopping_item_images");
  assert.equal(selectFilter[2], "id", "select('id') confirms returned deleted rows");

  // (3) Não exclui shopping_items do item preexistente
  assert.equal(
    operations.some((op) => op[0] === "delete" && op[1] === "shopping_items"),
    false,
    "shopping_items of pre-existing item must NOT be deleted",
  );
});

test("saveShoppingItem on existing item returns specific rollback error when image metadata deletion is not confirmed", async () => {
  const { client, operations } = shoppingItemMockClient({
    itemId: "item-existing-2",
    uploadError: new Error("Network upload failed during edit"),
    imageMetadataDeleteResult: { data: [], error: null },
  });

  const existingItem = {
    id: "item-existing-2",
    listId: "list-1",
    title: "Item Existente 2",
    description: "",
    category: "other",
    status: "planned",
    priority: false,
    quantity: 1,
    brand: "",
    model: "",
    size: "",
    color: "",
    sku: "",
    recipient: "",
    targetPriceCents: null,
    actualPriceCents: null,
    currency: "BRL",
    practicalNotes: "",
    updatedAt: "2026-09-23T12:00:00.000Z",
    purchasedAt: null,
    images: [{ id: "img-old-1", storagePath: "trip-1/item-existing-2/user-1/old.webp", position: 0 }],
    sources: [],
  };

  const draft = validDraft();
  draft.imageFiles = [{ name: "new-photo.jpg", type: "image/jpeg", size: 1000 }];

  const dummyProcessor = async (file) => ({
    file: { name: file.name, type: "image/webp", size: 400 },
    width: 640,
    height: 480,
  });

  // (4) Se o rollback dos metadados não for confirmado, retorna o erro de rollback específico
  await assert.rejects(
    saveShoppingItem(client, "user-1", "trip-1", draft, existingItem, dummyProcessor),
    /O salvamento falhou e os metadados das novas imagens não puderam ser desfeitos\. Recarregue a lista antes de tentar novamente\./,
  );

  // Garante que o item preexistente não foi tocado
  assert.equal(
    operations.some((op) => op[0] === "delete" && op[1] === "shopping_items"),
    false,
    "shopping_items must NOT be deleted",
  );
});

test("migration locks trip row for key share and validates image metadata in storage policy", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202609230005_shopping_image_upload_deletion_lock.sql", import.meta.url),
    "utf8",
  );

  assert.match(migration, /create or replace function public\.can_upload_shopping_image/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /for key share/i);
  assert.match(migration, /from public\.trips/i);
  assert.match(migration, /deletion_requested_at/i);
  assert.match(migration, /from public\.shopping_item_images/i);
  assert.match(migration, /join public\.shopping_items/i);
  assert.match(migration, /join public\.shopping_lists/i);
  assert.match(migration, /drop policy if exists "editors upload shopping images" on storage\.objects/i);
  assert.match(migration, /create policy "editors upload shopping images"/i);
  assert.match(migration, /public\.can_upload_shopping_image\(name\)/i);
});

test("deleteShoppingItem detects silent storage removal denial and preserves item in database", async () => {
  const { client, operations } = shoppingItemMockClient({
    storageRemoveResult: { data: [], error: null },
    storageExistsResult: { data: true, error: null },
  });

  const itemToDelete = {
    id: "item-delete-test",
    images: [{ storagePath: "trip-1/item-delete-test/user-1/image1.webp" }],
  };

  await assert.rejects(
    deleteShoppingItem(client, itemToDelete),
    /Não foi possível remover as imagens deste item/,
  );

  // Storage remove was attempted
  assert.ok(operations.some((op) => op[0] === "storage.remove"), "storage.remove was attempted");

  // Database row for shopping_items was NOT deleted, preserving item for retry
  assert.ok(
    !operations.some((op) => op[0] === "delete" && op[1] === "shopping_items"),
    "shopping_items must NOT be deleted when storage removal fails silently",
  );
});

test("deleteShoppingItem does not report success when the database returns no deleted row", async () => {
  const { client, operations } = shoppingItemMockClient({
    shoppingItemDeleteResult: { data: null, error: null },
  });

  await assert.rejects(
    deleteShoppingItem(client, { id: "item-not-deleted", images: [] }),
    /A exclusão não foi confirmada pelo banco/,
  );

  assert.ok(operations.some((op) => op[0] === "select" && op[1] === "shopping_items" && op[2] === "id"));
  assert.ok(operations.some((op) => op[0] === "maybeSingle" && op[1] === "shopping_items"));
});

test("enforces metadata existence at upload time and rolls back on upload failure", async () => {
  const insertedPaths = new Set();
  const deletedTables = [];

  function makeClient() {
    return {
      from(table) {
        const query = {
          insert(payload) {
            if (table === "shopping_item_images") {
              insertedPaths.add(payload.storage_path);
            }
            return query;
          },
          update() { return query; },
          delete() {
            deletedTables.push(table);
            return query;
          },
          select() { return query; },
          eq() { return query; },
          in() { return query; },
          async single() {
            return { data: { id: "item-focus-test" }, error: null };
          },
          async maybeSingle() {
            return { data: { id: "item-focus-test" }, error: null };
          },
          then(resolve, reject) {
            return Promise.resolve({ data: null, error: null }).then(resolve, reject);
          },
        };
        return query;
      },
      storage: {
        from() {
          return {
            async upload(path) {
              // Proves metadata-before-upload: if metadata was not inserted first, upload fails.
              // This strictly fails on the old implementation where upload preceded insert!
              if (!insertedPaths.has(path)) {
                return {
                  data: null,
                  error: new Error("Policy check failed: shopping_item_images metadata row does not exist"),
                };
              }
              return { data: { path }, error: null };
            },
            async remove(paths) {
              return { data: paths.map((p) => ({ name: p })), error: null };
            },
          };
        },
      },
    };
  }

  const draft = validDraft();
  draft.imageFiles = [{ name: "img.jpg", type: "image/jpeg", size: 1000 }];
  const processor = async (file) => ({
    file: { name: file.name, type: "image/webp", size: 400 },
    width: 640,
    height: 480,
  });

  // 1. Success case: proves metadata was inserted before upload (fails on old implementation)
  const successClient = makeClient();
  const createdId = await saveShoppingItem(successClient, "user-1", "trip-1", draft, null, processor);
  assert.equal(createdId, "item-focus-test");
  assert.equal(insertedPaths.size, 1);

  // 2. Failure & rollback case: proves rollback cleans up partial item on upload failure
  insertedPaths.clear();
  deletedTables.length = 0;
  let targetPath = null;
  const failClient = {
    ...makeClient(),
    storage: {
      from() {
        return {
          async upload(path) {
            targetPath = path;
            if (!insertedPaths.has(path)) {
              return { data: null, error: new Error("Policy check failed: metadata does not exist") };
            }
            return { data: null, error: new Error("Storage upload failed") };
          },
          async remove() {
            return { data: [], error: null };
          },
          async exists() {
            return { data: false, error: { status: 404 } };
          },
        };
      },
    },
  };

  await assert.rejects(
    saveShoppingItem(failClient, "user-1", "trip-1", draft, null, processor),
    /Storage upload failed/,
  );
  assert.ok(insertedPaths.has(targetPath), "metadata was inserted before upload attempt");
  assert.ok(deletedTables.includes("shopping_items"), "shopping_items row was rolled back on upload failure");
});

test("shopping totals: só BRL calcula planejados e comprados e mantém USD zerado", () => {
  const items = [
    { title: "Mochila", currency: "BRL", status: "ready", targetPriceCents: 25000, actualPriceCents: null },
    { title: "Tênis", currency: "BRL", status: "purchased", targetPriceCents: 35000, actualPriceCents: 32000 },
    { title: "Protetor solar", currency: "BRL", status: "purchased", targetPriceCents: 6000, actualPriceCents: null },
    { title: "Item descartado", currency: "BRL", status: "skipped", targetPriceCents: 50000, actualPriceCents: null },
  ];

  const totals = calculateShoppingTotals(items);

  // BRL:
  // Planned: 25000 + 35000 + 6000 = 66000 (R$ 660,00); skipped is ignored
  assert.equal(totals.BRL.plannedCents, 66000);
  // Purchased: 32000 (actual price) + 6000 (fallback to target price) = 38000 (R$ 380,00)
  assert.equal(totals.BRL.purchasedCents, 38000);
  assert.equal(totals.BRL.actualPurchasedCents, 32000);
  assert.equal(totals.BRL.pendingCents, 25000);
  assert.equal(totals.BRL.itemCount, 3);
  assert.equal(totals.BRL.plannedCount, 3);
  assert.equal(totals.BRL.purchasedCount, 2);
  assert.equal(totals.BRL.missingPlannedCount, 0);
  assert.equal(totals.BRL.missingPurchasedCount, 0);
  assert.equal(totals.BRL.hasOverflow, false);

  // USD remains completely zeroed / empty
  assert.equal(totals.USD.plannedCents, 0);
  assert.equal(totals.USD.purchasedCents, 0);
  assert.equal(totals.USD.itemCount, 0);
  assert.equal(totals.USD.hasOverflow, false);
  assert.equal(totals.hasOverflow, false);

  // Direct currency query
  const brlOnly = calculateShoppingTotals(items, "BRL");
  assert.equal(brlOnly.plannedCents, 66000);
  assert.equal(brlOnly.purchasedCents, 38000);
});

test("shopping totals: só USD calcula planejados e comprados e mantém BRL zerado", () => {
  const items = [
    { title: "Headphone", currency: "USD", status: "ready", targetPriceCents: 15000, actualPriceCents: null },
    { title: "Kindle", currency: "USD", status: "purchased", targetPriceCents: 12000, actualPriceCents: 9900 },
  ];

  const totals = calculateShoppingTotals(items);

  // USD:
  // Planned: 15000 + 12000 = 27000 (US$ 270.00)
  assert.equal(totals.USD.plannedCents, 27000);
  // Purchased: 9900 (US$ 99.00)
  assert.equal(totals.USD.purchasedCents, 9900);
  assert.equal(totals.USD.itemCount, 2);
  assert.equal(totals.USD.plannedCount, 2);
  assert.equal(totals.USD.purchasedCount, 1);
  assert.equal(totals.USD.hasOverflow, false);

  // BRL remains completely zeroed / empty
  assert.equal(totals.BRL.plannedCents, 0);
  assert.equal(totals.BRL.purchasedCents, 0);
  assert.equal(totals.BRL.itemCount, 0);
  assert.equal(totals.BRL.hasOverflow, false);
  assert.equal(totals.hasOverflow, false);

  const usdOnly = calculateShoppingTotals(items, "USD");
  assert.equal(usdOnly.plannedCents, 27000);
  assert.equal(usdOnly.purchasedCents, 9900);
});

test("shopping totals: ambas as moedas são estritamente segregadas sem somar nem converter", () => {
  const items = [
    { title: "Mala de viagem", currency: "BRL", status: "ready", targetPriceCents: 45000, actualPriceCents: null },
    { title: "Adaptador tomada", currency: "BRL", status: "purchased", targetPriceCents: 5000, actualPriceCents: 4500 },
    { title: "Camera lens", currency: "USD", status: "ready", targetPriceCents: 80000, actualPriceCents: null },
    { title: "Memory card", currency: "USD", status: "purchased", targetPriceCents: 3500, actualPriceCents: 2999 },
  ];

  const totals = calculateShoppingTotals(items);

  // BRL totals only reflect BRL items
  assert.equal(totals.BRL.plannedCents, 50000); // 45000 + 5000
  assert.equal(totals.BRL.purchasedCents, 4500);
  assert.equal(totals.BRL.pendingCents, 45000);
  assert.equal(totals.BRL.itemCount, 2);

  // USD totals only reflect USD items
  assert.equal(totals.USD.plannedCents, 83500); // 80000 + 3500
  assert.equal(totals.USD.purchasedCents, 2999);
  assert.equal(totals.USD.pendingCents, 80000);
  assert.equal(totals.USD.itemCount, 2);

  // Zero crosstalk
  assert.notEqual(totals.BRL.plannedCents, totals.USD.plannedCents);
  assert.equal(totals.hasOverflow, false);
});

test("shopping totals: custo ausente é contabilizado explicitamente sem virar zero nem corromper soma", () => {
  const items = [
    { title: "Lembrancinha", currency: "BRL", status: "idea", targetPriceCents: null, actualPriceCents: null },
    { title: "Vinho", currency: "BRL", status: "purchased", targetPriceCents: null, actualPriceCents: null },
    { title: "Queijo", currency: "BRL", status: "ready", targetPriceCents: 4500, actualPriceCents: null },
    { title: "Souvenir", currency: "USD", status: "ready", targetPriceCents: null, actualPriceCents: null },
    { title: "Magnet", currency: "USD", status: "purchased", targetPriceCents: 800, actualPriceCents: null },
  ];

  const totals = calculateShoppingTotals(items);

  // BRL: Queijo has 4500 known; Lembrancinha and Vinho have missing target cost
  assert.equal(totals.BRL.plannedCents, 4500);
  assert.equal(totals.BRL.plannedCount, 1);
  assert.equal(totals.BRL.missingPlannedCount, 2);
  // Vinho is purchased without any actual or target price
  assert.equal(totals.BRL.purchasedCents, 0);
  assert.equal(totals.BRL.missingPurchasedCount, 1);

  // USD: Souvenir has missing target; Magnet has 800 known target used as purchased fallback
  assert.equal(totals.USD.plannedCents, 800);
  assert.equal(totals.USD.plannedCount, 1);
  assert.equal(totals.USD.missingPlannedCount, 1);
  assert.equal(totals.USD.purchasedCents, 800);
  assert.equal(totals.USD.missingPurchasedCount, 0);
  assert.equal(totals.hasOverflow, false);
});

test("shopping totals: overflow detecta estouro de Number.MAX_SAFE_INTEGER e valores inseguros isolando moedas", () => {
  // BRL has valid amounts, USD has an amount exceeding safe integer bounds
  const items = [
    { title: "Item BRL válido", currency: "BRL", status: "ready", targetPriceCents: 10000, actualPriceCents: null },
    { title: "Item USD overflow", currency: "USD", status: "ready", targetPriceCents: Number.MAX_SAFE_INTEGER + 1, actualPriceCents: null },
  ];

  const totals = calculateShoppingTotals(items);

  // BRL remains intact and valid despite USD overflow
  assert.equal(totals.BRL.plannedCents, 10000);
  assert.equal(totals.BRL.hasOverflow, false);

  // USD safely flags overflow and sets planned total to null
  assert.equal(totals.USD.plannedCents, null);
  assert.equal(totals.USD.hasOverflow, true);
  assert.equal(totals.hasOverflow, true);

  // Overflow during sum of two valid safe integers
  const sumOverflowItems = [
    { title: "Item A", currency: "BRL", status: "ready", targetPriceCents: Number.MAX_SAFE_INTEGER - 50, actualPriceCents: null },
    { title: "Item B", currency: "BRL", status: "ready", targetPriceCents: 51, actualPriceCents: null },
  ];
  const sumTotals = calculateShoppingTotals(sumOverflowItems);
  assert.equal(sumTotals.BRL.plannedCents, null);
  assert.equal(sumTotals.BRL.hasOverflow, true);

  // Also works with nested ShoppingList[] input
  const lists = [
    {
      id: "l1",
      tripId: "t1",
      title: "Lista 1",
      items: [
        { title: "Item 1", currency: "BRL", status: "ready", targetPriceCents: 2000, actualPriceCents: null },
        { title: "Item 2", currency: "USD", status: "purchased", targetPriceCents: 1500, actualPriceCents: 1200 },
      ],
    },
  ];
  const listTotals = calculateShoppingTotals(lists);
  assert.equal(listTotals.BRL.plannedCents, 2000);
  assert.equal(listTotals.USD.purchasedCents, 1200);
  assert.equal(listTotals.hasOverflow, false);
});
