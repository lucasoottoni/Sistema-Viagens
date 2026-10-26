import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = process.cwd();
const moduleCache = new Map();

function resolveModule(fromFile, specifier) {
  const basePath = specifier.startsWith("@/")
    ? path.resolve(root, specifier.slice(2))
    : path.resolve(path.dirname(fromFile), specifier);
  const candidates = path.extname(basePath)
    ? [basePath]
    : [`${basePath}.tsx`, `${basePath}.ts`, `${basePath}.jsx`, `${basePath}.js`];
  for (const candidate of candidates) {
    try {
      readFileSync(candidate);
      return candidate;
    } catch {}
  }
  throw new Error(`Module not found: ${specifier} imported from ${fromFile}`);
}

function loadModule(filePath) {
  const absolutePath = path.resolve(filePath);
  if (moduleCache.has(absolutePath)) return moduleCache.get(absolutePath).exports;

  const loadedModule = { exports: {} };
  moduleCache.set(absolutePath, loadedModule);
  const source = readFileSync(absolutePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });
  const localRequire = (specifier) => {
    if (specifier === "react") return React;
    return loadModule(resolveModule(absolutePath, specifier));
  };
  const execute = new Function("React", "require", "exports", "module", transpiled.outputText);
  execute(React, localRequire, loadedModule.exports, loadedModule);
  return loadedModule.exports;
}

const { ShoppingDialog } = loadModule("features/shopping/dialog.tsx");
const appShopping = loadModule("app/shopping.tsx");

function sampleTrip(overrides = {}) {
  return {
    id: "trip-texas-2026",
    title: "EUA/CHILE 2026",
    destination: "Texas",
    dates: "02 a 20 de novembro",
    startsOn: "2026-11-02",
    endsOn: "2026-11-20",
    canEdit: true,
    ...overrides,
  };
}

function sampleList(tripId, overrides = {}) {
  return {
    id: "list-1",
    tripId,
    title: "Eletrônicos",
    notes: "Compras planejadas de tecnologia",
    position: 0,
    canEdit: true,
    items: [],
    ...overrides,
  };
}

function sampleItem(overrides = {}) {
  return {
    id: "item-ipad",
    listId: "list-1",
    title: "iPad Air M2",
    description: "Para estudo e anotações",
    category: "electronics",
    status: "ready",
    priority: "high",
    quantity: 1,
    brand: "Apple",
    model: "Air 11 polegadas",
    size: "128GB",
    color: "Azul Estelar",
    sku: "MU9A3LL/A",
    recipient: "Lucas",
    targetPriceCents: 59900,
    actualPriceCents: 57900,
    currency: "USD",
    practicalNotes: "Verificar compatibilidade com Apple Pencil Pro",
    purchasedAt: null,
    position: 0,
    updatedAt: "2026-09-24T10:00:00.000Z",
    sources: [
      {
        id: "source-bestbuy",
        itemId: "item-ipad",
        sourceType: "online",
        isPreferred: true,
        storeName: "Best Buy",
        productUrl: "https://bestbuy.com/ipad",
        deliveryDestination: "Hotel Austin",
        acceptsPackagesConfirmed: true,
        acceptanceFrom: "2026-11-03",
        deliverBy: "2026-11-06",
        estimatedDeliveryDays: 2,
        bufferDays: 2,
        reminderOn: "2026-11-02",
        purchaseBy: "2026-11-02",
        trackingCode: "1Z999999",
        trackingUrl: "https://ups.com/track",
        notes: "Retirar na portaria",
        cityName: "",
        address: "",
        mapUrl: "",
        openingHours: "",
        availability: "",
        visitOn: "",
        observedPriceCents: 57900,
        currency: "USD",
      },
    ],
    images: [],
    ...overrides,
  };
}

test("re-exports ShoppingDialog from app/shopping.tsx for backward compatibility", () => {
  assert.equal(typeof ShoppingDialog, "function");
  assert.equal(appShopping.ShoppingDialog, ShoppingDialog);
});

test("modo kind: 'list' renders dialog for creating a new shopping list with trip, title, notes, and actions", () => {
  const trip = sampleTrip();
  const html = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "list", trip },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
    }),
  );

  // Accessible dialog attributes
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /aria-labelledby="shopping-dialog-title"/);
  assert.match(html, /<h2 id="shopping-dialog-title">Nova lista de compras<\/h2>/);
  assert.match(html, /COMPRAS DA VIAGEM/);

  // Form controls
  assert.match(html, /name="tripId"/);
  assert.match(html, /value="trip-texas-2026"/);
  assert.match(html, /EUA\/CHILE 2026/);
  assert.match(html, /name="title"/);
  assert.match(html, /data-dialog-initial-focus/);
  assert.match(html, /placeholder="Eletrônicos, presentes, enxoval…"/);
  assert.match(html, /name="notes"/);
  assert.match(html, /maxlength="2000"/i);

  // Dialog buttons
  assert.match(html, /<button class="secondary-button" type="button">Cancelar<\/button>/);
  assert.match(html, /<button class="primary-button">Salvar<\/button>/);
  assert.match(html, /<button class="modal-close" type="button" aria-label="Fechar">×<\/button>/);
  // No item/source delete button in list mode
  assert.doesNotMatch(html, /Excluir/);
});

test("modo kind: 'item' criação renders item fields, initial focus, status, priority, and inline source fields", () => {
  const trip = sampleTrip();
  const list = sampleList(trip.id);
  const html = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "item", trip, list },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [list],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
    }),
  );

  // Title and header
  assert.match(html, /<h2 id="shopping-dialog-title">Novo item<\/h2>/);

  // Currency bar and scope info
  assert.match(html, /Moeda deste cadastro/);
  assert.match(html, /A moeda vale para todos os preços deste cadastro \(item e primeira opção de loja\)\./);
  assert.match(html, /class="shopping-currency-toggle"/);

  // Item form fields
  assert.match(html, /name="listId"/);
  assert.match(html, /data-dialog-initial-focus/);
  assert.match(html, /name="title"/);
  assert.match(html, /placeholder="Nome do produto"/);
  assert.match(html, /name="category"/);
  assert.match(html, /name="description"/);
  assert.match(html, /name="status"/);
  assert.match(html, /name="priority"/);
  assert.match(html, /name="quantity"/);
  assert.match(html, /name="brand"/);
  assert.match(html, /name="model"/);
  assert.match(html, /name="sku"/);
  assert.match(html, /name="size"/);
  assert.match(html, /name="color"/);
  assert.match(html, /name="recipient"/);
  assert.match(html, /name="targetPrice"/);
  assert.match(html, /name="actualPrice"/);
  assert.match(html, /name="practicalNotes"/);

  // Inline source creation fields for first store
  assert.match(html, /class="shopping-source-toggle"/);
  assert.match(html, /↗ Online/);
  assert.match(html, /⌖ Loja física/);
  assert.match(html, /name="storeName"/);
  assert.match(html, /name="observedPrice"/);
  assert.match(html, /name="productUrl"/);
  assert.match(html, /name="deliveryDestination"/);
  assert.match(html, /name="isPreferred"/);

  // Reference photos fieldset
  assert.match(html, /Fotos de referência/);
  assert.match(html, /name="images"/);
  assert.match(html, /name="legibilityMode"/);

  // No delete button when creating new item
  assert.doesNotMatch(html, /Excluir item/);
});

test("modo kind: 'item' edição renders pre-filled values, registered sources, save button, and delete confirmation", () => {
  const trip = sampleTrip();
  const list = sampleList(trip.id);
  const item = sampleItem();

  // 1. Initial edit mode with deleteItem callback
  const htmlEdit = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "item", trip, list, item },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [list],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
      deleteItem: async () => {},
    }),
  );

  // Title and currency explanation for editing
  assert.match(htmlEdit, /<h2 id="shopping-dialog-title">Editar item<\/h2>/);
  assert.match(htmlEdit, /A moeda vale para preço-alvo e preço pago deste item\. Opções de loja se editam separadamente\./);

  // Pre-filled fields
  assert.match(htmlEdit, /value="iPad Air M2"/);
  assert.match(htmlEdit, /Apple/);
  assert.match(htmlEdit, /Air 11 polegadas/);
  assert.match(htmlEdit, /MU9A3LL\/A/);
  assert.match(htmlEdit, /Lucas/);
  assert.match(htmlEdit, /599,00/);
  assert.match(htmlEdit, /579,00/);

  // List selector is disabled in item editing mode
  assert.match(htmlEdit, /<select name="listId" disabled=""/);

  // Registered sources panel
  assert.match(htmlEdit, /class="shopping-edit-sources-panel"/);
  assert.match(htmlEdit, /1 cadastrada/);
  assert.match(htmlEdit, /Best Buy/);
  assert.match(htmlEdit, /<em>Preferida<\/em>/);
  assert.match(htmlEdit, /\+ Nova opção de compra/);

  // Delete button rendered as initial danger link button
  assert.match(htmlEdit, /<button type="button" class="danger-link-button">Excluir item<\/button>/);

  // 2. Edit mode with confirmDelete state active
  const htmlConfirmDelete = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "item", trip, list, item },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [list],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
      deleteItem: async () => {},
      confirmDelete: true,
    }),
  );

  assert.match(htmlConfirmDelete, /<button type="button" class="danger-button">Confirmar exclusão<\/button>/);
  assert.doesNotMatch(htmlConfirmDelete, /class="danger-link-button">Excluir item<\/button>/);
});

test("modo kind: 'source' renders online vs physical store fields, dates, tracking, and preferred switch", () => {
  const trip = sampleTrip();
  const list = sampleList(trip.id);
  const item = sampleItem();
  const onlineSource = item.sources[0];

  // 1. Online source editing
  const htmlOnline = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "source", trip, list, item, source: onlineSource },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [list],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
      deleteSource: async () => {},
    }),
  );

  assert.match(htmlOnline, /<h2 id="shopping-dialog-title">Editar opção · iPad Air M2<\/h2>/);
  assert.match(htmlOnline, /A moeda vale para o preço observado desta opção de compra\./);
  assert.match(htmlOnline, /Compra e entrega online/);
  assert.match(htmlOnline, /name="storeName"/);
  assert.match(htmlOnline, /value="Best Buy"/);
  assert.match(htmlOnline, /name="productUrl"/);
  assert.match(htmlOnline, /value="https:\/\/bestbuy\.com\/ipad"/);
  assert.match(htmlOnline, /name="deliveryDestination"/);
  assert.match(htmlOnline, /name="acceptsPackagesConfirmed"/);
  assert.match(htmlOnline, /name="acceptanceFrom"/);
  assert.match(htmlOnline, /name="deliverBy"/);
  assert.match(htmlOnline, /name="estimatedDeliveryDays"/);
  assert.match(htmlOnline, /name="bufferDays"/);
  assert.match(htmlOnline, /name="reminderOn"/);
  assert.match(htmlOnline, /name="trackingCode"/);
  assert.match(htmlOnline, /name="trackingUrl"/);
  assert.match(htmlOnline, /name="isPreferred"/);
  assert.match(htmlOnline, /Opção preferida/);
  assert.match(htmlOnline, /<button type="button" class="danger-link-button">Excluir opção<\/button>/);

  // 2. Physical store source
  const physicalSource = {
    id: "source-store-austin",
    itemId: item.id,
    sourceType: "physical",
    isPreferred: false,
    storeName: "Apple The Domain",
    productUrl: "",
    deliveryDestination: "",
    acceptsPackagesConfirmed: null,
    acceptanceFrom: "",
    deliverBy: "",
    estimatedDeliveryDays: null,
    bufferDays: 2,
    reminderOn: "",
    purchaseBy: "",
    trackingCode: "",
    trackingUrl: "",
    notes: "Consultar estoque antes",
    cityName: "Austin",
    address: "3300 Esperanza Crossing",
    mapUrl: "https://maps.google.com/?q=Apple+The+Domain",
    openingHours: "10:00 - 21:00",
    availability: "Pronta entrega",
    visitOn: "2026-11-05",
    observedPriceCents: 59900,
    currency: "USD",
  };

  const htmlPhysical = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "source", trip, list, item, source: physicalSource },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [list],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
      deleteSource: async () => {},
      confirmDelete: true,
    }),
  );

  assert.match(htmlPhysical, /Loja física/);
  assert.match(htmlPhysical, /name="cityName"/);
  assert.match(htmlPhysical, /value="Austin"/);
  assert.match(htmlPhysical, /name="visitOn"/);
  assert.match(htmlPhysical, /value="2026-11-05"/);
  assert.match(htmlPhysical, /name="address"/);
  assert.match(htmlPhysical, /name="mapUrl"/);
  assert.match(htmlPhysical, /name="openingHours"/);
  assert.match(htmlPhysical, /name="availability"/);
  assert.match(htmlPhysical, /<button type="button" class="danger-button">Confirmar exclusão<\/button>/);
});

test("renders error banner when error prop is present and disables buttons when busy", () => {
  const trip = sampleTrip();
  const list = sampleList(trip.id);
  const item = sampleItem();

  // 1. Idle state without error
  const htmlIdle = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "item", trip, list, item },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [list],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
      deleteItem: async () => {},
      busy: false,
    }),
  );

  assert.doesNotMatch(htmlIdle, /form-error/);
  assert.match(htmlIdle, /<button class="secondary-button" type="button">Cancelar<\/button>/);
  assert.match(htmlIdle, /<button class="primary-button">Salvar<\/button>/);
  assert.match(htmlIdle, /<button type="button" class="danger-link-button">Excluir item<\/button>/);

  // 2. Busy state with error message
  const errorMessage = "Preço observado: informe um valor válido e não negativo.";
  const htmlBusy = renderToStaticMarkup(
    React.createElement(ShoppingDialog, {
      dialog: { kind: "item", trip, list, item },
      draftOwnerId: "user-test",
      trips: [trip],
      lists: [list],
      close: () => {},
      openDialog: () => {},
      saveList: async () => {},
      saveItem: async () => {},
      saveSource: async () => {},
      deleteItem: async () => {},
      busy: true,
      error: errorMessage,
    }),
  );

  // Error message rendered
  assert.match(htmlBusy, /<p class="form-error">Preço observado: informe um valor válido e não negativo\.<\/p>/);

  // Buttons disabled and label updated
  assert.match(htmlBusy, /<button class="secondary-button" type="button" disabled="">Cancelar<\/button>/);
  assert.match(htmlBusy, /<button class="primary-button" disabled="">Salvando…<\/button>/);
  assert.match(htmlBusy, /<button type="button" class="danger-link-button" disabled="">Excluir item<\/button>/);
  assert.doesNotMatch(htmlBusy, />Salvar</);
});
