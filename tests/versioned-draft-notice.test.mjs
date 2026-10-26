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
      esModuleInterop: true,
    },
  }).outputText;
}

async function loadVersionedDraftNoticeModule() {
  const filePath = path.resolve("./features/forms/versioned-draft-notice.tsx");
  const code = await readFile(filePath, "utf8");
  const js = transpileTsx(code);

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(
    React,
    (id) => {
      if (id === "react") return { ...React, default: React };
      throw new Error(`Unknown require in loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );

  return {
    VersionedDraftNotice: moduleObj.exports.VersionedDraftNotice,
    source: code,
  };
}

const { VersionedDraftNotice, source } = await loadVersionedDraftNoticeModule();

function findInTree(node, predicate) {
  if (!node || typeof node !== "object") return null;
  if (predicate(node)) return node;
  const children = node.props?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findInTree(child, predicate);
      if (found) return found;
    }
  } else if (children && typeof children === "object") {
    return findInTree(children, predicate);
  }
  return null;
}

test("VersionedDraftNotice renders accessible SSR notice explaining preserved draft and latest data", () => {
  const html = renderToStaticMarkup(
    React.createElement(VersionedDraftNotice, {
      changes: [
        { field: "Destino", savedValue: "Roma Antiga", currentValue: "Roma Moderna" },
      ],
      onAcknowledge: () => {},
    })
  );

  assert.match(html, /role="status"/, "Notice must include role='status'");
  assert.match(html, /aria-live="polite"/, "Notice must include aria-live='polite'");
  assert.match(html, /Rascunho de versão anterior preservado/, "Title must explain preserved previous draft");
  assert.match(html, /dados mais recentes salvos/, "Description must explain that latest data is being used");
});

test("VersionedDraftNotice renders details and summary listing differences field by field", () => {
  const changes = [
    { field: "Título", savedValue: "Férias de Inverno", currentValue: "Férias de Verão" },
    { field: "Orçamento", savedValue: "R$ 3.000", currentValue: "R$ 4.500" },
  ];

  const html = renderToStaticMarkup(
    React.createElement(VersionedDraftNotice, {
      changes,
      onAcknowledge: () => {},
    })
  );

  assert.match(html, /<details\b/, "Must render a <details> element");
  assert.match(html, /<summary\b/, "Must render a <summary> element");
  assert.match(html, /Ver 2 diferenças campo a campo/, "Summary must indicate number of differences");
  assert.match(html, /Título/, "Must list field name");
  assert.match(html, /Férias de Inverno/, "Must list saved value");
  assert.match(html, /Férias de Verão/, "Must list current value");
  assert.match(html, /Orçamento/, "Must list second field name");
  assert.match(html, /R\$ 3\.000/, "Must list second saved value");
  assert.match(html, /R\$ 4\.500/, "Must list second current value");
});

test("VersionedDraftNotice safely escapes content and does not leak unescaped HTML", () => {
  const maliciousChanges = [
    {
      field: '<b id="injected-field">Nome</b>',
      savedValue: '<script>alert("xss-saved")</script>',
      currentValue: '<img src="x" onerror="alert(\'xss-current\')" />',
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(VersionedDraftNotice, {
      changes: maliciousChanges,
      onAcknowledge: () => {},
    })
  );

  assert.doesNotMatch(html, /<script>/, "Must not leak unescaped <script> tag");
  assert.doesNotMatch(html, /<img src="x"/, "Must not leak unescaped <img> tag");
  assert.doesNotMatch(html, /<b id="injected-field">/, "Must not leak unescaped <b> tag");

  assert.match(html, /&lt;script&gt;alert\(&quot;xss-saved&quot;\)&lt;\/script&gt;/, "Saved value must be escaped");
  assert.match(html, /&lt;img src=&quot;x&quot; onerror=&quot;alert\(&#x27;xss-current&#x27;\)&quot; \/&gt;/, "Current value must be escaped");
  assert.match(html, /&lt;b id=&quot;injected-field&quot;&gt;Nome&lt;\/b&gt;/, "Field name must be escaped");
});

test("VersionedDraftNotice renders button with exact Portuguese label and handles disabled in SSR", () => {
  const enabledHtml = renderToStaticMarkup(
    React.createElement(VersionedDraftNotice, {
      changes: [],
      onAcknowledge: () => {},
      disabled: false,
    })
  );

  assert.match(
    enabledHtml,
    /<button[^>]*>Descartar rascunho anterior e continuar<\/button>/,
    "Button must have exact label 'Descartar rascunho anterior e continuar'"
  );
  assert.doesNotMatch(enabledHtml, /disabled=""/, "Enabled button must not have disabled attribute in SSR");

  const disabledHtml = renderToStaticMarkup(
    React.createElement(VersionedDraftNotice, {
      changes: [],
      onAcknowledge: () => {},
      disabled: true,
    })
  );
  assert.match(disabledHtml, /disabled=""/, "Disabled button must have disabled attribute in SSR");
});

test("VersionedDraftNotice React tree inspection verifies button callback and disabled prop", () => {
  let acknowledged = false;
  const onAcknowledge = () => {
    acknowledged = true;
  };

  const enabledTree = VersionedDraftNotice({
    changes: [],
    onAcknowledge,
    disabled: false,
  });

  const enabledButton = findInTree(enabledTree, (node) => node?.type === "button");
  assert.ok(enabledButton, "Button must exist in React tree");
  assert.equal(enabledButton.props.disabled, false, "Button disabled prop must be false");
  assert.equal(enabledButton.props.children, "Descartar rascunho anterior e continuar", "Button text in React tree");

  enabledButton.props.onClick();
  assert.equal(acknowledged, true, "onAcknowledge callback must be called when onClick is fired");

  const disabledTree = VersionedDraftNotice({
    changes: [],
    onAcknowledge: () => {},
    disabled: true,
  });

  const disabledButton = findInTree(disabledTree, (node) => node?.type === "button");
  assert.ok(disabledButton, "Disabled button must exist in React tree");
  assert.equal(disabledButton.props.disabled, true, "Button disabled prop must be true when disabled prop is passed");
});
