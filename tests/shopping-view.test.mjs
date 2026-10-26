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

const { ShoppingView } = loadModule("app/shopping.tsx");

function item(id, overrides = {}) {
  return {
    id,
    listId: "list-1",
    title: `Item ${id}`,
    description: "",
    category: "electronics",
    status: "ready",
    priority: "medium",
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
    purchasedAt: null,
    position: 0,
    updatedAt: "2026-09-23T12:00:00.000Z",
    sources: [],
    images: [],
    ...overrides,
  };
}

function renderShopping(items) {
  const trip = {
    id: "trip-1",
    title: "EUA/CHILE 2026",
    destination: "Texas",
    dates: "02 a 20 de novembro",
    startsOn: "2026-11-02",
    endsOn: "2026-11-20",
    canEdit: false,
  };
  return renderToStaticMarkup(React.createElement(ShoppingView, {
    trips: [trip],
    lists: [{
      id: "list-1",
      tripId: trip.id,
      title: "Compras da viagem",
      notes: "",
      position: 0,
      canEdit: false,
      items,
    }],
    selectedTripId: trip.id,
    setSelectedTripId() {},
    openDialog() {},
    markPurchased() {},
    registerCost() {},
  }));
}

test("shopping view renders BRL and USD totals in separate currency cards", () => {
  const html = renderShopping([
    item("brl-pending", { currency: "BRL", targetPriceCents: 45000 }),
    item("brl-bought", { currency: "BRL", status: "purchased", targetPriceCents: 5000, actualPriceCents: 4500 }),
    item("usd-pending", { currency: "USD", targetPriceCents: 80000 }),
    item("usd-bought", { currency: "USD", status: "purchased", targetPriceCents: 3500, actualPriceCents: 2999 }),
  ]);
  const brlStart = html.indexOf('aria-label="Resumo em Reais brasileiros"');
  const usdStart = html.indexOf('aria-label="Resumo em Dólares americanos"');

  assert.ok(brlStart >= 0 && usdStart > brlStart, "both currency cards render in order");
  const brlCard = html.slice(brlStart, usdStart);
  const usdCard = html.slice(usdStart);
  assert.match(brlCard, /R\$\s*500,00/);
  assert.match(brlCard, /R\$\s*45,00/);
  assert.match(brlCard, /R\$\s*450,00/);
  assert.match(usdCard, /US\$\s*835,00/);
  assert.match(usdCard, /US\$\s*29,99/);
  assert.match(usdCard, /US\$\s*800,00/);
  assert.doesNotMatch(html, /R\$\s*1\.335,00|US\$\s*1\.335,00/);
});

test("shopping view keeps unknown costs visibly unknown instead of rendering a zero total", () => {
  const html = renderShopping([
    item("unknown-purchase", { currency: "BRL", status: "purchased" }),
  ]);
  const brlStart = html.indexOf('aria-label="Resumo em Reais brasileiros"');
  const usdStart = html.indexOf('aria-label="Resumo em Dólares americanos"');
  const brlCard = html.slice(brlStart, usdStart);

  assert.match(brlCard, /Comprado/);
  assert.match(brlCard, /—/);
  assert.match(brlCard, /1 compra\(s\) sem preço conhecido/);
  assert.doesNotMatch(brlCard, /R\$\s*0,00/);
});

test("shopping view does not present malformed or out-of-range costs as totals", () => {
  const html = renderShopping([
    item("invalid-target", { targetPriceCents: Number.POSITIVE_INFINITY }),
  ]);
  const brlStart = html.indexOf('aria-label="Resumo em Reais brasileiros"');
  const usdStart = html.indexOf('aria-label="Resumo em Dólares americanos"');
  const brlCard = html.slice(brlStart, usdStart);

  assert.match(brlCard, /Total indisponível: há valores inválidos ou fora do limite seguro/);
  assert.doesNotMatch(brlCard, /R\$\s*Infinity|R\$\s*0,00/);
});

test("shopping view labels target-price fallback as an estimate for purchased items", () => {
  const html = renderShopping([
    item("estimated-purchase", { status: "purchased", targetPriceCents: 8750 }),
  ]);
  const brlStart = html.indexOf('aria-label="Resumo em Reais brasileiros"');
  const usdStart = html.indexOf('aria-label="Resumo em Dólares americanos"');
  const brlCard = html.slice(brlStart, usdStart);

  assert.match(brlCard, /Comprado <span>\(real ou estimado\)<\/span>/);
  assert.match(brlCard, /R\$\s*87,50/);
  assert.match(brlCard, /1 compra\(s\) usam o preço-alvo como estimativa/);
});
