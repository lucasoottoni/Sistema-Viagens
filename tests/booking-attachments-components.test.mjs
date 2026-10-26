import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

async function loadAttachmentsModule() {
  const filePath = path.resolve("./features/bookings/attachments.tsx");
  const code = await readFile(filePath, "utf8");
  const transpiled = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", transpiled.outputText);
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/use-dialog-focus") return { useDialogFocus: () => {} };
      throw new Error(`Unknown require in test loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );
  return { mod: moduleObj.exports, source: code };
}

const { mod, source } = await loadAttachmentsModule();

function sampleAttachment(overrides = {}) {
  return {
    id: "att-test-1",
    bookingId: "booking-1",
    fileName: "comprovante.pdf",
    contentType: "application/pdf",
    sizeBytes: 1024 * 350,
    storagePath: "trips/trip-1/bookings/booking-1/comprovante.pdf",
    clientRequestId: "req-1",
    lifecycleStatus: "ready",
    createdAt: "2026-09-22T10:00:00.000Z",
    ...overrides,
  };
}

test("exports the expected component and utility interface", () => {
  assert.equal(typeof mod.formatFileSize, "function");
  assert.equal(typeof mod.PdfDocumentIcon, "function");
  assert.equal(typeof mod.ImageFallbackIcon, "function");
  assert.equal(typeof mod.AttachmentThumbnail, "function");
  assert.equal(typeof mod.AttachmentCard, "function");
  assert.equal(typeof mod.AttachmentPreviewDialog, "function");

  assert.match(source, /^"use client";/);
  assert.match(source, /useDialogFocus/);
  assert.match(source, /export function formatFileSize\(/);
  assert.match(source, /export function AttachmentCard\(/);
  assert.match(source, /export function AttachmentPreviewDialog\(/);
});

test("formatFileSize formats byte quantities into B, KB, and MB using pt-BR decimal rules", () => {
  // Bytes (< 1024)
  assert.equal(mod.formatFileSize(0), "0 B");
  assert.equal(mod.formatFileSize(512), "512 B");
  assert.equal(mod.formatFileSize(1023), "1023 B");

  // Kilobytes (1024 <= bytes < 1024 * 1024)
  assert.equal(mod.formatFileSize(1024), "1 KB");
  assert.equal(mod.formatFileSize(2048), "2 KB");
  assert.equal(mod.formatFileSize(1024 * 100), "100 KB");
  assert.equal(mod.formatFileSize(250000), "244 KB");
  assert.equal(mod.formatFileSize(1024 * 1024 - 1), "1024 KB");

  // Megabytes (>= 1024 * 1024)
  assert.equal(mod.formatFileSize(1024 * 1024), "1 MB");
  assert.equal(mod.formatFileSize(1024 * 1024 * 2.5), "2,5 MB");
  assert.equal(mod.formatFileSize(1024 * 1024 * 10), "10 MB");
  assert.equal(mod.formatFileSize(1024 * 1024 * 15.75), "15,8 MB");
});

test("renders vector icons with correct dimensions and aria-hidden semantics", () => {
  const pdfSvg = renderToStaticMarkup(React.createElement(mod.PdfDocumentIcon));
  assert.match(pdfSvg, /^<svg[^>]*width="18"[^>]*height="18"/);
  assert.match(pdfSvg, /viewBox="0 0 24 24"/);
  assert.match(pdfSvg, /fill="none"/);
  assert.match(pdfSvg, /aria-hidden="true"/);
  assert.match(pdfSvg, /<path[^>]*stroke="currentColor"/);

  const imgSvg = renderToStaticMarkup(React.createElement(mod.ImageFallbackIcon));
  assert.match(imgSvg, /^<svg[^>]*width="18"[^>]*height="18"/);
  assert.match(imgSvg, /viewBox="0 0 24 24"/);
  assert.match(imgSvg, /fill="none"/);
  assert.match(imgSvg, /aria-hidden="true"/);
  assert.match(imgSvg, /<rect[^>]*width="17"/);
  assert.match(imgSvg, /<circle[^>]*cx="8\.5"/);
});

test("AttachmentThumbnail renders appropriate fallback icon and aria-hidden wrapper during SSR", () => {
  const pdfThumbnail = renderToStaticMarkup(
    React.createElement(mod.AttachmentThumbnail, {
      attachment: sampleAttachment({ contentType: "application/pdf" }),
    }),
  );
  assert.match(pdfThumbnail, /^<span class="file-chip-icon pdf" aria-hidden="true">/);
  assert.match(pdfThumbnail, /<svg/);

  const imgThumbnail = renderToStaticMarkup(
    React.createElement(mod.AttachmentThumbnail, {
      attachment: sampleAttachment({ contentType: "image/jpeg" }),
    }),
  );
  assert.match(imgThumbnail, /^<span class="file-chip-icon image" aria-hidden="true">/);
  assert.match(imgThumbnail, /<rect/);
});

test("AttachmentCard renders complete metadata, accessible buttons and actions for ready attachments", () => {
  const attachment = sampleAttachment({
    fileName: "voucher_hotel.pdf",
    contentType: "application/pdf",
    sizeBytes: 1024 * 250,
    lifecycleStatus: "ready",
  });

  const cardMarkup = renderToStaticMarkup(
    React.createElement(mod.AttachmentCard, {
      attachment,
      previewAttachment: () => {},
      downloadAttachment: () => {},
      removeAction: React.createElement("button", { type: "button", className: "remove-btn" }, "Excluir"),
    }),
  );

  assert.match(cardMarkup, /^<article class="file-chip">/);
  assert.match(cardMarkup, /<div class="file-chip-body">/);
  assert.match(cardMarkup, /<strong title="voucher_hotel\.pdf">voucher_hotel\.pdf<\/strong>/);
  assert.match(cardMarkup, /<span>250 KB · PDF<\/span>/);
  assert.doesNotMatch(cardMarkup, /attachment-lifecycle-status/);

  assert.match(cardMarkup, /<button type="button" aria-label="Visualizar voucher_hotel\.pdf">Ver<\/button>/);
  assert.match(cardMarkup, /<button type="button" aria-label="Baixar voucher_hotel\.pdf">Baixar<\/button>/);
  assert.match(cardMarkup, /<button type="button" class="remove-btn">Excluir<\/button>/);

  // Test Image kindLabel
  const imageCardMarkup = renderToStaticMarkup(
    React.createElement(mod.AttachmentCard, {
      attachment: sampleAttachment({
        fileName: "ingresso.png",
        contentType: "image/png",
        sizeBytes: 1024 * 1024 * 2,
        lifecycleStatus: "ready",
      }),
      previewAttachment: () => {},
      downloadAttachment: () => {},
    }),
  );
  assert.match(imageCardMarkup, /<span>2 MB · Imagem<\/span>/);
});

test("AttachmentCard reflects non-ready lifecycle statuses and suppresses action buttons", () => {
  const statuses = [
    {
      status: "pending_upload",
      expectedLabel: "Envio pendente · selecione novamente para continuar",
    },
    {
      status: "failed",
      expectedLabel: "Envio interrompido · selecione novamente para tentar",
    },
    {
      status: "pending_delete",
      expectedLabel: "Remoção pendente · tente novamente",
    },
  ];

  for (const { status, expectedLabel } of statuses) {
    const markup = renderToStaticMarkup(
      React.createElement(mod.AttachmentCard, {
        attachment: sampleAttachment({
          fileName: "arquivo.pdf",
          lifecycleStatus: status,
        }),
        previewAttachment: () => {},
        downloadAttachment: () => {},
        removeAction: React.createElement("button", { type: "button", "data-action": "remove" }, "Remover"),
      }),
    );

    assert.match(markup, new RegExp(`<small class="attachment-lifecycle-status">${expectedLabel}</small>`));
    assert.doesNotMatch(markup, /aria-label="Visualizar/);
    assert.doesNotMatch(markup, /aria-label="Baixar/);
    assert.match(markup, /data-action="remove"/);
  }
});

test("AttachmentPreviewDialog enforces accessible dialog semantics, focus control, and escape handling", () => {
  const attachment = sampleAttachment({
    fileName: "reserva.pdf",
    contentType: "application/pdf",
    sizeBytes: 1024 * 128,
  });

  const dialogMarkup = renderToStaticMarkup(
    React.createElement(mod.AttachmentPreviewDialog, {
      attachment,
      signedUrl: "https://storage.test/signed/reserva.pdf",
      close: () => {},
      download: () => {},
    }),
  );

  // Dialog accessibility structure
  assert.match(dialogMarkup, /^<div class="attachment-preview-backdrop" role="presentation">/);
  assert.match(dialogMarkup, /<section tabindex="-1" class="attachment-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="attachment-preview-title">/);
  assert.match(dialogMarkup, /<small>COMPROVANTE<\/small>/);
  assert.match(dialogMarkup, /<h2 id="attachment-preview-title">reserva\.pdf<\/h2>/);
  assert.match(dialogMarkup, /<button type="button" data-dialog-initial-focus="true" aria-label="Fechar comprovante">×<\/button>/);

  // Footer
  assert.match(dialogMarkup, /<footer><span>128 KB<\/span><button type="button" class="primary-button">Baixar arquivo<\/button><\/footer>/);

  // Escape key handler wiring
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /window\.addEventListener\("keydown", onKeyDown\)/);
  assert.match(source, /window\.removeEventListener\("keydown", onKeyDown\)/);
});

test("AttachmentPreviewDialog renders iframe for PDF and role='img' container for image previews", () => {
  const pdfDialog = renderToStaticMarkup(
    React.createElement(mod.AttachmentPreviewDialog, {
      attachment: sampleAttachment({
        fileName: "doc.pdf",
        contentType: "application/pdf",
      }),
      signedUrl: "https://storage.test/signed/doc.pdf",
      close: () => {},
      download: () => {},
    }),
  );

  assert.match(pdfDialog, /class="attachment-preview-content pdf"/);
  assert.match(pdfDialog, /<iframe src="https:\/\/storage\.test\/signed\/doc\.pdf" title="Pré-visualização de doc\.pdf"><\/iframe>/);
  assert.doesNotMatch(pdfDialog, /role="img"/);

  const imgDialog = renderToStaticMarkup(
    React.createElement(mod.AttachmentPreviewDialog, {
      attachment: sampleAttachment({
        fileName: "recibo.jpeg",
        contentType: "image/jpeg",
      }),
      signedUrl: "https://storage.test/signed/recibo.jpeg",
      close: () => {},
      download: () => {},
    }),
  );

  assert.match(imgDialog, /class="attachment-preview-content image"/);
  assert.match(imgDialog, /<div style="background-image:url\(&quot;https:\/\/storage\.test\/signed\/recibo\.jpeg&quot;\)" role="img" aria-label="Pré-visualização de recibo\.jpeg"><\/div>/);
  assert.doesNotMatch(imgDialog, /<iframe/);
});
