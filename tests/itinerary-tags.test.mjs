import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeItineraryTagName, matchesItineraryTags } from '../lib/itinerary-tags.ts';
import { saveItineraryItem } from '../features/itinerary/mutations.ts';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

test('tag names ignore surrounding and repeated spaces and case', () => {
  assert.equal(normalizeItineraryTagName('  WALMART   Supercenter  '), 'walmart supercenter');
});

test('multiple selected tags match any tag; no selection shows all places', () => {
  assert.equal(matchesItineraryTags([], []), true);
  assert.equal(matchesItineraryTags(['walmart'], ['chick', 'walmart']), true);
  assert.equal(matchesItineraryTags(['target'], ['chick', 'walmart']), false);
});

test('item and tags are submitted to one atomic operation with the version', async () => {
  let call;
  const client = { rpc: async (name, args) => { call = { name, args }; return { error: null }; } };
  const draft = { stopId: 'stop', category: 'shop', title: 'Walmart', plannedOn: '', plannedTime: '', endsOn: '', endsTime: '', locationName: '', address: '', mapUrl: '', locationPrecision: 'unverified', locationSource: '', externalUrl: '', details: '', status: 'idea', durationMinutes: null, travelMinutes: null, priority: 'normal', tagTripId: 'trip', tagIds: ['tag'] };
  await saveItineraryItem(client, draft, 'user', 'item', 'version');
  assert.equal(call.name, 'save_itinerary_item_with_tags');
  assert.equal(call.args.expected_updated_at, 'version');
  assert.equal(call.args.requested_item_id, 'item');
  assert.deepEqual(call.args.requested_tag_ids, ['tag']);
});

test('tag filter presents selected choices and a way to clear a stale selection', async () => {
  const source = await readFile(new URL('../features/itinerary/tags.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  const module = { exports: {} };
  new Function('React', 'require', 'exports', 'module', js)(React, (id) => {
    if (id === 'react') return React;
    if (id === '@/lib/supabase') return { supabase: {} };
    if (id === '@/lib/itinerary-tags') return { normalizeItineraryTagName };
    throw new Error(`Unexpected import ${id}`);
  }, module.exports, module);
  const html = renderToStaticMarkup(React.createElement(module.exports.TagFilter, { tags: [{ id: '1', name: 'Walmart' }, { id: '2', name: 'Chick-fil-A' }], selected: ['1'], onChange() {} }));
  assert.match(html, /Tags \(1\)/);
  assert.match(html, /checked=""/);
  assert.match(html, /Chick-fil-A/);
  const stale = renderToStaticMarkup(React.createElement(module.exports.TagFilter, { tags: [], selected: ['deleted'], onChange() {} }));
  assert.match(stale, /Limpar tags/);
});
