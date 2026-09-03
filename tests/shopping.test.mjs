import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  calculatePurchaseBy,
  validateShoppingDraft,
} from "../lib/shopping.ts";
import {
  formatMoneyCents,
  normalizeShoppingCurrency,
} from "../lib/money.ts";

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
