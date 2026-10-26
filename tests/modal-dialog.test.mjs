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

async function loadModalDialogModule() {
  const filePath = path.resolve("./components/modal-dialog.tsx");
  const code = await readFile(filePath, "utf8");
  const js = transpileTsx(code);

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/use-dialog-focus" || id === "../lib/use-dialog-focus") {
        return { useDialogFocus: () => {} };
      }
      throw new Error(`Unknown require in loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );

  return { ModalDialog: moduleObj.exports.ModalDialog, source: code };
}

const { ModalDialog, source } = await loadModalDialogModule();

test("renders container with role='dialog', aria-modal='true' and aria-labelledby corresponding to title", () => {
  const htmlDefaultId = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Título de Teste",
      onClose() {},
    }, React.createElement("p", null, "Conteúdo interno")),
  );

  assert.match(htmlDefaultId, /<div class="modal-backdrop" role="presentation">/);
  assert.match(htmlDefaultId, /<section[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="modal-title"/);
  assert.match(htmlDefaultId, /<h2 id="modal-title">Título de Teste<\/h2>/);

  const htmlCustomId = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Título com ID Customizado",
      titleId: "custom-dialog-title",
      onClose() {},
    }, React.createElement("p", null, "Conteúdo")),
  );

  assert.match(htmlCustomId, /aria-labelledby="custom-dialog-title"/);
  assert.match(htmlCustomId, /<h2 id="custom-dialog-title">Título com ID Customizado<\/h2>/);
});

test("renders eyebrow, title and close button with modal-close class and proper aria-label", () => {
  const html = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Criar nova viagem",
      eyebrow: "UM NOVO DESTINO",
      closeAriaLabel: "Fechar janela",
      onClose() {},
    }, React.createElement("span", null, "Body")),
  );

  assert.match(html, /<p class="eyebrow">UM NOVO DESTINO<\/p>/);
  assert.match(html, /<h2 id="modal-title">Criar nova viagem<\/h2>/);
  assert.match(html, /<button type="button" class="modal-close"[^>]*aria-label="Fechar janela">×<\/button>/);
});

test("omits eyebrow paragraph when eyebrow prop is not provided", () => {
  const html = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Sem Eyebrow",
      onClose() {},
    }, React.createElement("div", null, "Sem eyebrow")),
  );

  assert.doesNotMatch(html, /class="eyebrow"/);
  assert.match(html, /<h2 id="modal-title">Sem Eyebrow<\/h2>/);
});

test("includes custom cardClassName on dialog section", () => {
  const htmlBooking = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Adicionar reserva",
      cardClassName: "modal-card-booking",
      onClose() {},
    }, React.createElement("div", null, "Formulário")),
  );

  assert.match(htmlBooking, /class="modal-card modal-card-booking"/);

  const htmlDanger = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Ação de risco",
      cardClassName: "modal-card-danger custom-modifier",
      onClose() {},
    }, React.createElement("div", null, "Aviso")),
  );

  assert.match(htmlDanger, /class="modal-card modal-card-danger custom-modifier"/);
});

test("renders children correctly within the card section", () => {
  const html = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Com Filhos",
      onClose() {},
    }, React.createElement("div", { className: "modal-body" },
      React.createElement("input", { name: "testInput", placeholder: "Escreva algo" }),
      React.createElement("button", { type: "submit" }, "Enviar"),
    )),
  );

  assert.match(html, /<div class="modal-body"><input[^>]*name="testInput"[^>]*\/><button type="submit">Enviar<\/button><\/div>/);
  assert.match(html, /placeholder="Escreva algo"/);
});

test("disables close button when busy=true", () => {
  const htmlBusy = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Salvando Dados",
      busy: true,
      onClose() {},
    }, React.createElement("div", null, "Aguarde...")),
  );

  assert.match(htmlBusy, /<button type="button" class="modal-close"[^>]*disabled=""[^>]*aria-label="Fechar">×<\/button>/);

  const htmlNotBusy = renderToStaticMarkup(
    React.createElement(ModalDialog, {
      title: "Pronto",
      busy: false,
      onClose() {},
    }, React.createElement("div", null, "Pronto")),
  );

  assert.doesNotMatch(htmlNotBusy, /<button type="button" class="modal-close"[^>]*disabled/);
});

test("source code ensures client directive, focus management, body scroll lock, and escape handling", () => {
  assert.match(source, /^"use client";/);
  assert.match(source, /useDialogFocus\(/);
  assert.match(source, /document\.body\.style\.overflow\s*=\s*"hidden"/);
  assert.match(source, /document\.documentElement\.style\.overflow\s*=\s*"hidden"/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /!busy/);
  assert.match(source, /window\.addEventListener\("keydown"/);
  assert.match(source, /window\.removeEventListener\("keydown"/);
});
