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

async function loadSummary() {
  const [money, shopping] = await Promise.all([
    import("../lib/money.ts"),
    import("../lib/shopping.ts"),
  ]);
  const filePath = path.resolve("./features/shopping/currency-summary.tsx");
  const source = await readFile(filePath, "utf8");
  const js = transpileTsx(source);
  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/money") return money;
    if (id === "@/lib/shopping") return shopping;
    throw new Error(`Unknown require in currency summary loader: ${id}`);
  }, moduleObj.exports, moduleObj);
  return moduleObj.exports.ShoppingCurrencySummaryCard;
}

const ShoppingCurrencySummaryCard = await loadSummary();

function totals(overrides = {}) {
  return {
    currency: "BRL",
    itemCount: 2,
    plannedCents: 10000,
    plannedCount: 1,
    purchasedCents: 5000,
    purchasedCount: 1,
    pendingCents: 5000,
    pendingCount: 1,
    missingPlannedCount: 1,
    missingPurchasedCount: 0,
    hasOverflow: false,
    ...overrides,
  };
}

function render(currency, values = totals(), estimatedPurchasedCount = 0) {
  return renderToStaticMarkup(React.createElement(ShoppingCurrencySummaryCard, {
    currency,
    totals: values,
    estimatedPurchasedCount,
  }));
}

test("summary presents known totals in the selected currency without combining currencies", () => {
  const html = render("BRL", totals({ missingPlannedCount: 0 }));
  assert.match(html, /Resumo em Reais brasileiros/);
  assert.match(html, /R\$ 100,00|R\$&nbsp;100,00/);
  assert.match(html, /R\$ 50,00|R\$&nbsp;50,00/);
  assert.match(html, /Moeda mantida separada/);
});

test("estimated purchases and missing known prices are disclosed", () => {
  const html = render("USD", totals({ currency: "USD", missingPurchasedCount: 2 }), 1);
  assert.match(html, /Resumo em Dólares americanos/);
  assert.match(html, /1 compra\(s\) usam o preço-alvo como estimativa/);
  assert.match(html, /2 compra\(s\) sem preço conhecido/);
  assert.doesNotMatch(html, /R\$\s?50,00/);
});

test("empty currency summary does not present zero as a known cost", () => {
  const html = render("USD", totals({
    currency: "USD",
    itemCount: 0,
    plannedCents: 0,
    plannedCount: 0,
    purchasedCents: 0,
    purchasedCount: 0,
    pendingCents: 0,
    pendingCount: 0,
    missingPlannedCount: 0,
    missingPurchasedCount: 0,
  }));
  assert.match(html, /Nenhum item ativo nesta moeda/);
  assert.doesNotMatch(html, /R\$\s?0,00|US\$\s?0,00/);
});

test("invalid aggregate is explicitly unavailable instead of displaying a misleading total", () => {
  const html = render("BRL", totals({
    plannedCents: null,
    purchasedCents: null,
    pendingCents: null,
    hasOverflow: true,
  }));
  assert.equal((html.match(/<dd>—<\/dd>/g) || []).length, 3);
  assert.match(html, /Total indisponível/);
});
