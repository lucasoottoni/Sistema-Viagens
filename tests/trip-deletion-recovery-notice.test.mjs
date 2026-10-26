import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const componentPath = path.resolve("./features/trips/deletion-recovery-notice.tsx");
const componentSource = await readFile(componentPath, "utf8");
const pageSource = await readFile(path.resolve("./app/page.tsx"), "utf8");
const javascript = ts.transpileModule(componentSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React,
  },
}).outputText;
const moduleObject = { exports: {} };
new Function("React", "exports", "module", javascript)(React, moduleObject.exports, moduleObject);
const { TripDeletionRecoveryNotice } = moduleObject.exports;

function render(overrides = {}) {
  return renderToStaticMarkup(React.createElement(TripDeletionRecoveryNotice, {
    message: "A limpeza de arquivos continua pendente.",
    busy: false,
    disabled: false,
    onRetry: () => {},
    onDismiss: () => {},
    ...overrides,
  }));
}

test("recovery notice exposes the pending state and a retry action accessibly", () => {
  const html = render();

  assert.match(html, /role="status" aria-live="polite"/);
  assert.match(html, /A limpeza de arquivos continua pendente\./);
  assert.match(html, /<button type="button" class="secondary-button notice-toast-retry">Tentar limpeza novamente<\/button>/);
  assert.match(html, /aria-label="Fechar aviso de limpeza pendente"/);
  assert.match(componentSource, /onClick=\{onRetry\}/);
});

test("retry action is disabled in read-only mode and while a retry is running", () => {
  const readOnly = render({ disabled: true });
  const busy = render({ busy: true });

  assert.match(readOnly, /notice-toast-retry" disabled="">Tentar limpeza novamente/);
  assert.match(busy, /notice-toast-retry" disabled="">Tentando novamente…/);
  assert.match(busy, /notice-toast-dismiss" disabled=""/);
});

test("page retries the persisted cleanup through its recovery helper, not by restarting trip deletion", () => {
  const retryHandler = pageSource.match(/async function retryPendingTripDeletionCleanup\(\) \{([\s\S]*?)\n  \}/)?.[1];

  assert.ok(retryHandler, "page must provide an explicit retry handler");
  assert.match(retryHandler, /resumePendingTripDeletions\(supabase, currentUserId\)/);
  assert.doesNotMatch(retryHandler, /deleteTripWithPrivateFiles/);
  assert.match(pageSource, /onRetry=\{\(\) => void retryPendingTripDeletionCleanup\(\)\}/);
  assert.match(pageSource, /disabled=\{showReadOnlyNotice\}/);
});

test("criterion 2: action calls only resumePendingTripDeletions, handles busy state, completed/pending results, and recoverable errors", () => {
  const retryHandler = pageSource.match(/async function retryPendingTripDeletionCleanup\(\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(retryHandler, "retryPendingTripDeletionCleanup must exist");

  // 1. Calls only resumePendingTripDeletions; does not call deleteTripWithPrivateFiles or delete/send trip data
  assert.match(retryHandler, /await resumePendingTripDeletions\(supabase, currentUserId\)/);
  assert.doesNotMatch(retryHandler, /deleteTripWithPrivateFiles/);
  assert.doesNotMatch(retryHandler, /supabase\.from\(["']trips["']\)\.delete/);
  assert.doesNotMatch(retryHandler, /prepare_trip_deletion/);

  // 2. Shows busy state
  assert.match(retryHandler, /setTripDeletionRecoveryBusy\(true\)/);
  assert.match(retryHandler, /finally \{[\s\S]*?setTripDeletionRecoveryBusy\(false\)/);
  const busyHtml = render({ busy: true });
  assert.match(busyHtml, /Tentando novamente…/);
  assert.match(busyHtml, /notice-toast-retry" disabled=""/);
  assert.match(busyHtml, /notice-toast-dismiss" disabled=""/);

  // 3. Handles completed vs pending results
  assert.match(retryHandler, /cleanup\.pendingTripIds\.length/);
  assert.match(retryHandler, /setTripDeletionRecovery\("A limpeza ainda está pendente/);
  assert.match(retryHandler, /setTripDeletionRecovery\(""\)/);
  assert.match(retryHandler, /setNotice\(cleanup\.completedTripIds\.length/);

  // 4. Handles recoverable errors
  assert.match(retryHandler, /catch \(error\) \{[\s\S]*?explainAppError\(error,/);
});

test("both exclusion cleanupPending and session recovery pendingTripIds trigger notice with explicit action and no automatic retry claims", () => {
  // 1. Exclusion cleanupPending triggers recovery notice
  const deletionSnippet = pageSource.match(/const deletion = await deleteTripWithPrivateFiles\([\s\S]*?setTripToDelete\(null\);/)?.[0];
  assert.ok(deletionSnippet, "deletion handler must exist in page");
  assert.match(deletionSnippet, /deletion\.cleanupPending/);
  assert.match(deletionSnippet, /setTripDeletionRecovery\(/);
  assert.doesNotMatch(deletionSnippet, /automaticamente/i);

  // 2. Session recovery pendingTripIds triggers recovery notice
  const sessionSnippet = pageSource.match(/const cleanup = await resumePendingTripDeletions\([\s\S]*?setTripDeletionRecovery\(showReadOnlyNotice/)?.[0];
  assert.ok(sessionSnippet, "session bootstrap must check pendingTripIds in page");
  assert.match(sessionSnippet, /cleanup\.pendingTripIds\.length/);
  assert.match(sessionSnippet, /setTripDeletionRecovery\(/);
  assert.doesNotMatch(sessionSnippet, /automaticamente/i);

  // 3. Notice provides the explicit action label "Tentar limpeza novamente"
  assert.match(componentSource, /Tentar limpeza novamente/);

  // 4. Component rendered HTML preserves accessibility
  const html = render();
  assert.match(html, /role="status"/);
  assert.match(html, /aria-live="polite"/);
});

test("notice action triggers onRetry callback when clicked and dismiss triggers onDismiss", () => {
  let retried = 0;
  let dismissed = 0;
  const tree = TripDeletionRecoveryNotice({
    message: "A limpeza de arquivos continua pendente.",
    busy: false,
    disabled: false,
    onRetry: () => { retried += 1; },
    onDismiss: () => { dismissed += 1; },
  });

  const actionsDiv = tree.props.children[1];
  const retryButton = actionsDiv.props.children[0];
  const dismissButton = actionsDiv.props.children[1];

  assert.equal(retryButton.props.className, "secondary-button notice-toast-retry");
  assert.equal(retryButton.props.children, "Tentar limpeza novamente");
  assert.equal(retryButton.props.disabled, false);

  retryButton.props.onClick();
  assert.equal(retried, 1);

  dismissButton.props.onClick();
  assert.equal(dismissed, 1);
});

test("notice action disables retry and dismiss buttons when busy, updating label to feedback state", () => {
  const tree = TripDeletionRecoveryNotice({
    message: "A limpeza de arquivos continua pendente.",
    busy: true,
    disabled: false,
    onRetry: () => {},
    onDismiss: () => {},
  });

  const actionsDiv = tree.props.children[1];
  const retryButton = actionsDiv.props.children[0];
  const dismissButton = actionsDiv.props.children[1];

  assert.equal(retryButton.props.children, "Tentando novamente…");
  assert.equal(retryButton.props.disabled, true);
  assert.equal(dismissButton.props.disabled, true);
});
