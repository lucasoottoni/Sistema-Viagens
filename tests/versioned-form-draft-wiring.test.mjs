import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pageSource = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");

test("trip and booking editors resolve drafts against the record version captured when the dialog opens", () => {
  assert.match(pageSource, /const \[versionedRecordSnapshot\] = useState<FormDrafts\[string\]>\(\(\) =>/);
  assert.match(pageSource, /resolveVersionedFormDraft\(sourceDraft, savedDraft, expectedUpdatedAt\)/);
  assert.match(pageSource, /staleVersionedFormDraftKey\(draftKey, versionedResolution\.staleDraft\)/);
  assert.match(pageSource, /getVersionedFormDraftChanges\(versionedRecordSnapshot, staleDraft\)/);
});

test("stale edit drafts are reviewed explicitly before either editor can save", () => {
  const noticeCount = pageSource.match(/<VersionedDraftNotice\b/g)?.length ?? 0;
  assert.equal(noticeCount, 2, "Both the trip and booking editor must expose the recovery notice");
  assert.equal((pageSource.match(/disabled=\{busy \|\| hasStaleDraft\}/g) || []).length, 1);
  assert.match(pageSource, /disabled=\{busy \|\| !trips\.length \|\| hasStaleDraft\}/);
  assert.match(pageSource, /function acknowledgeStaleDrafts\(\)/);
  assert.match(pageSource, /if \(key\.startsWith\(staleDraftPrefix\)\) delete next\[key\]/);
});

test("an explicit form discard clears current and preserved versions without affecting other drafts", () => {
  const clearDraft = pageSource.match(/const clearDraft = useCallback\(\(\) => \{([\s\S]*?)\n  \}, \[draftKey, draftOwnerId\]\);/)?.[1];
  assert.ok(clearDraft, "Modal clearDraft callback must exist");
  assert.match(clearDraft, /delete next\[draftKey\]/);
  assert.match(clearDraft, /key\.startsWith\(`\$\{draftKey\}:stale:`\)/);
  assert.doesNotMatch(clearDraft, /clearSessionFormDraftsForOwner/);
});

test("drafts are strictly bound to session.user.id to prevent cross-user leakage on user switch", () => {
  assert.match(pageSource, /draftOwnerId=\{session\.user\.id\}/);
  assert.match(pageSource, /readFormDrafts\(draftOwnerId\)/);
  assert.match(pageSource, /persistFormDrafts\(draftOwnerId,\s*next\)/);
});

