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

async function loadShoppingItemCardModule() {
  const datesMod = await import("../lib/dates.ts");
  const moneyMod = await import("../lib/money.ts");
  const shoppingMod = await import("../lib/shopping.ts");
  const dialogFocusMod = await import("../lib/use-dialog-focus.ts");

  const filePath = path.resolve("./features/shopping/item-card.tsx");
  const code = await readFile(filePath, "utf8");
  const js = transpileTsx(code);

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/dates") return datesMod;
      if (id === "@/lib/money") return moneyMod;
      if (id === "@/lib/shopping") return shoppingMod;
      if (id === "@/lib/use-dialog-focus") return dialogFocusMod;
      throw new Error(`Unknown require in card loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );

  return { mod: moduleObj.exports, source: code };
}

const { mod, source } = await loadShoppingItemCardModule();

function sampleShoppingList(overrides = {}) {
  return {
    id: "list-test-1",
    tripId: "trip-test-1",
    title: "Eletrônicos e Roupas",
    notes: "Lista para viagem ao Texas",
    position: 0,
    canEdit: true,
    items: [],
    ...overrides,
  };
}

function sampleShoppingSource(overrides = {}) {
  return {
    id: "src-test-1",
    itemId: "item-test-1",
    sourceType: "online",
    isPreferred: true,
    storeName: "Amazon US",
    productUrl: "https://www.amazon.com/dp/B0EXAMPLE",
    cityName: "",
    address: "",
    mapUrl: "",
    openingHours: "",
    observedPriceCents: 11999,
    currency: "USD",
    availability: "In stock",
    visitOn: "",
    deliveryDestination: "Hotel Austin",
    acceptsPackagesConfirmed: true,
    acceptanceFrom: "",
    deliverBy: "2026-11-05",
    estimatedDeliveryDays: 3,
    bufferDays: 2,
    purchaseBy: "2026-10-31",
    reminderOn: "",
    trackingCode: "TRK-9988",
    trackingUrl: "https://tracking.carrier.test/TRK-9988",
    notes: "Entrega direta no hotel",
    ...overrides,
  };
}

function sampleShoppingItem(overrides = {}) {
  return {
    id: "item-test-1",
    listId: "list-test-1",
    title: "Fone Bluetooth ANC",
    description: "Cancelamento ativo de ruído para viagem",
    category: "electronics",
    status: "researching",
    priority: "high",
    quantity: 1,
    brand: "Sony",
    model: "WH-1000XM5",
    size: "",
    color: "Prata",
    sku: "SNY-XM5-SLV",
    recipient: "Lucas",
    targetPriceCents: 30000,
    actualPriceCents: null,
    currency: "USD",
    practicalNotes: "Verificar compatibilidade com carregador",
    purchasedAt: null,
    position: 0,
    updatedAt: "2026-09-22T10:00:00Z",
    sources: [sampleShoppingSource()],
    images: [
      {
        id: "img-test-1",
        itemId: "item-test-1",
        storagePath: "shopping/item-test-1/headphone.jpg",
        fileName: "headphone.jpg",
        contentType: "image/jpeg",
        sizeBytes: 180000,
        width: 1000,
        height: 1000,
        isPrimary: true,
        position: 0,
        signedUrl: "https://storage.test/signed/headphone.jpg",
      },
    ],
    ...overrides,
  };
}

test("exports ShoppingItemCard and source utility functions", () => {
  assert.equal(typeof mod.ShoppingItemCard, "function");
  assert.equal(typeof mod.shoppingSourceSummary, "function");
  assert.equal(typeof mod.shoppingSourceLabel, "function");
  assert.equal(typeof mod.orderedShoppingSources, "function");

  assert.match(source, /^"use client";/);
  assert.match(source, /export function ShoppingItemCard\(/);

  // Online source summary and label
  const onlineSource = sampleShoppingSource({
    sourceType: "online",
    storeName: "Best Buy",
    deliveryDestination: "Locker Dallas",
  });
  assert.equal(mod.shoppingSourceSummary(onlineSource), "Best Buy · Locker Dallas");
  assert.equal(mod.shoppingSourceLabel(onlineSource), "Best Buy");

  // Online fallback
  const onlineFallback = sampleShoppingSource({
    sourceType: "online",
    storeName: "",
    deliveryDestination: "",
  });
  assert.equal(mod.shoppingSourceSummary(onlineFallback), "Compra online");
  assert.equal(mod.shoppingSourceLabel(onlineFallback), "Compra online");

  // Physical source summary and label
  const physicalSource = sampleShoppingSource({
    sourceType: "physical",
    storeName: "Apple Store",
    cityName: "Austin",
  });
  assert.equal(mod.shoppingSourceSummary(physicalSource), "Apple Store · Austin");
  assert.equal(mod.shoppingSourceLabel(physicalSource), "Apple Store · Austin");

  // Physical fallback
  const physicalFallback = sampleShoppingSource({
    sourceType: "physical",
    storeName: "",
    cityName: "",
  });
  assert.equal(mod.shoppingSourceSummary(physicalFallback), "Loja física");
  assert.equal(mod.shoppingSourceLabel(physicalFallback), "Loja física");

  // orderedShoppingSources puts isPreferred: true first
  const nonPref = sampleShoppingSource({ id: "s1", isPreferred: false });
  const pref = sampleShoppingSource({ id: "s2", isPreferred: true });
  const ordered = mod.orderedShoppingSources([nonPref, pref]);
  assert.equal(ordered[0].id, "s2");
  assert.equal(ordered[1].id, "s1");
});

test("renders item identity, topline badges, specs, and price/quantity meta in SSR", () => {
  const item = sampleShoppingItem();
  const list = sampleShoppingList();

  const html = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item,
      list,
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );

  // Topline badges
  assert.match(html, /<span class="shopping-list-badge">Eletrônicos e Roupas<\/span>/);
  assert.match(html, /<span class="shopping-status blue">Pesquisando<\/span>/);
  assert.match(html, /<span class="shopping-priority high">! Alta<\/span>/);

  // Title and Description
  assert.match(html, /<h3>Fone Bluetooth ANC<\/h3>/);
  assert.match(html, /<p class="shopping-item-description">Cancelamento ativo de ruído para viagem<\/p>/);

  // Specs: brand · model · color · recipient
  assert.match(html, /<p class="shopping-item-specs">Sony · WH-1000XM5 · Prata · Para Lucas<\/p>/);

  // Meta row: quantity, target price, and preferred where-to-buy summary
  assert.match(html, /<small>Quantidade<\/small><strong>1<\/strong>/);
  assert.match(html, /<small>Preço-alvo<\/small><strong>US\$\s*300,00<\/strong>/);
  assert.match(html, /<small>Onde comprar<\/small><strong>Amazon US · Hotel Austin<\/strong>/);
});

test("renders safe external links with target='_blank' and rel='noopener noreferrer' for sources and tracking", () => {
  const onlineSource = sampleShoppingSource({
    id: "src-online",
    sourceType: "online",
    storeName: "Amazon US",
    productUrl: "https://www.amazon.com/dp/B0EXAMPLE",
    trackingUrl: "https://tracking.carrier.test/TRK-9988",
    isPreferred: true,
  });

  const physicalSource = sampleShoppingSource({
    id: "src-physical",
    sourceType: "physical",
    storeName: "Best Buy",
    cityName: "Austin",
    mapUrl: "https://maps.google.com/?q=Best+Buy+Austin",
    trackingUrl: "",
    isPreferred: false,
  });

  const noLinkSource = sampleShoppingSource({
    id: "src-nolink",
    sourceType: "physical",
    storeName: "Feira de Pulgas",
    cityName: "Austin",
    mapUrl: "",
    trackingUrl: "",
    isPreferred: false,
  });

  const item = sampleShoppingItem({
    sources: [onlineSource, physicalSource, noLinkSource],
  });

  const html = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item,
      list: sampleShoppingList(),
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );

  // Online product link
  assert.match(html, /<a[^>]*class="shopping-source-chip preferred is-link"[^>]*href="https:\/\/www\.amazon\.com\/dp\/B0EXAMPLE"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);

  // Physical map link
  assert.match(html, /<a[^>]*class="shopping-source-chip is-link"[^>]*href="https:\/\/maps\.google\.com\/\?q=Best\+Buy\+Austin"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);

  // Tracking link
  assert.match(html, /<a[^>]*class="shopping-source-tracking"[^>]*href="https:\/\/tracking\.carrier\.test\/TRK-9988"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  assert.match(html, /aria-label="Rastrear pedido em Amazon US"/);

  // Non-link source rendered as span (not a)
  assert.match(html, /<span class="shopping-source-chip"[^>]*title="Sem link cadastrado"/);
  assert.match(html, /Feira de Pulgas · Austin/);
});

test("orders preferred sources first and displays preferred badges/labels", () => {
  const normalSource = sampleShoppingSource({
    id: "s-normal",
    isPreferred: false,
    storeName: "Loja Secundária",
  });
  const preferredSource = sampleShoppingSource({
    id: "s-pref",
    isPreferred: true,
    storeName: "Loja Principal",
  });

  // Passed with non-preferred first in raw array
  const item = sampleShoppingItem({
    sources: [normalSource, preferredSource],
  });

  const html = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item,
      list: sampleShoppingList(),
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );

  const idxPref = html.indexOf("Loja Principal");
  const idxNormal = html.indexOf("Loja Secundária");
  assert.ok(idxPref !== -1 && idxNormal !== -1);
  assert.ok(idxPref < idxNormal, "Preferred source should appear before non-preferred source");

  // Preferred badge inside chip
  assert.match(html, /<span class="shopping-source-chip-preferred" title="Opção preferida">Preferida<\/span>/);
});

test("primary image and media trigger SSR behavior distinguishes from client lightbox", () => {
  // With signed image
  const itemWithImage = sampleShoppingItem({
    images: [
      {
        id: "img-1",
        itemId: "i-1",
        storagePath: "shopping/i-1/front.jpg",
        fileName: "front.jpg",
        contentType: "image/jpeg",
        sizeBytes: 100000,
        width: 600,
        height: 600,
        isPrimary: true,
        position: 0,
        signedUrl: "https://storage.test/signed/front.jpg",
      },
      {
        id: "img-2",
        itemId: "i-1",
        storagePath: "shopping/i-1/back.jpg",
        fileName: "back.jpg",
        contentType: "image/jpeg",
        sizeBytes: 90000,
        width: 600,
        height: 600,
        isPrimary: false,
        position: 1,
        signedUrl: "https://storage.test/signed/back.jpg",
      },
    ],
  });

  const htmlWithImage = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item: itemWithImage,
      list: sampleShoppingList(),
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );

  // SSR renders the media trigger button with accessible attributes
  assert.match(htmlWithImage, /<button[^>]*class="shopping-item-media-trigger"[^>]*aria-label="Ampliar foto de Fone Bluetooth ANC"[^>]*aria-haspopup="dialog"/);
  assert.match(htmlWithImage, /<img src="https:\/\/storage\.test\/signed\/front\.jpg" alt=""\/>/);
  assert.match(htmlWithImage, /<span class="shopping-item-media-zoom" aria-hidden="true">/);
  assert.match(htmlWithImage, /<span class="shopping-item-media-count">2<\/span>/);

  // Lightbox modal is client-only (initial state is closed in SSR)
  assert.doesNotMatch(htmlWithImage, /class="shopping-lightbox-backdrop"/);
  assert.doesNotMatch(htmlWithImage, /role="dialog"/);

  // Without signed images: renders fallback symbol
  const itemNoImages = sampleShoppingItem({ images: [] });
  const htmlNoImages = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item: itemNoImages,
      list: sampleShoppingList(),
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );

  assert.match(htmlNoImages, /<div class="shopping-item-media"><span aria-hidden="true">◇<\/span><\/div>/);
  assert.doesNotMatch(htmlNoImages, /shopping-item-media-trigger/);
});

test("controls edit, buy, and cost registration actions based on canEdit and item status", () => {
  const list = sampleShoppingList();

  // 1. canEdit: true and status !== "purchased"
  const editableHtml = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item: sampleShoppingItem({ status: "researching" }),
      list,
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );
  assert.match(editableHtml, /<button type="button">\+ Opção<\/button>/);
  assert.match(editableHtml, /<button type="button">Editar item<\/button>/);
  assert.match(editableHtml, /<button type="button" class="shopping-buy-button">✓ Comprei<\/button>/);
  assert.match(editableHtml, /<button type="button" class="shopping-source-edit"/);
  assert.doesNotMatch(editableHtml, /shopping-cost-button/);

  // 2. canEdit: false
  const readOnlyHtml = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item: sampleShoppingItem({ status: "researching" }),
      list,
      canEdit: false,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );
  assert.doesNotMatch(readOnlyHtml, /\+ Opção/);
  assert.doesNotMatch(readOnlyHtml, /Editar item/);
  assert.doesNotMatch(readOnlyHtml, /✓ Comprei/);
  assert.doesNotMatch(readOnlyHtml, /class="shopping-source-edit"/);

  // 3. status === "purchased"
  const purchasedHtml = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item: sampleShoppingItem({ status: "purchased" }),
      list,
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );
  assert.match(purchasedHtml, /class="shopping-item-card purchased"/);
  assert.match(purchasedHtml, /<button type="button" class="shopping-cost-button">Registrar em custos<\/button>/);
  assert.doesNotMatch(purchasedHtml, /✓ Comprei/);
});

test("handles empty and edge states gracefully", () => {
  // Empty sources, no specs, no description
  const bareItem = sampleShoppingItem({
    description: "",
    brand: "",
    model: "",
    size: "",
    color: "",
    recipient: "",
    category: "other",
    targetPriceCents: null,
    sources: [],
    images: [],
  });

  const html = renderToStaticMarkup(
    React.createElement(mod.ShoppingItemCard, {
      item: bareItem,
      list: sampleShoppingList(),
      canEdit: true,
      edit: () => {},
      addSource: () => {},
      editSource: () => {},
      markPurchased: () => {},
      registerCost: () => {},
    }),
  );

  // Falls back to categoryLabel
  assert.match(html, /<p class="shopping-item-specs">Outros<\/p>/);
  // Description is omitted
  assert.doesNotMatch(html, /shopping-item-description/);
  // Target price handles null gracefully (rendered as an em-dash "—")
  assert.match(html, /<small>Preço-alvo<\/small><strong>—<\/strong>/);
  // Where to buy fallback
  assert.match(html, /<small>Onde comprar<\/small><strong>A definir<\/strong>/);
  // Sources container omitted
  assert.doesNotMatch(html, /role="list" aria-label="Opções de compra"/);
});
