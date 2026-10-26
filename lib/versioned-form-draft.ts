export type VersionedFormDraft = Record<string, string>;

export type VersionedFormDraftResolution = {
  draft: VersionedFormDraft;
  staleDraft: VersionedFormDraft | null;
};

const INTERNAL_DRAFT_FIELD_PREFIX = "__";

/**
 * Applies a saved edit draft only when it was created from the same persisted
 * version currently being edited. Otherwise the latest record stays in the
 * form and the old draft is returned separately for explicit review.
 */
export function resolveVersionedFormDraft(
  currentRecord: VersionedFormDraft = {},
  savedDraft: VersionedFormDraft = {},
  expectedUpdatedAt = "",
): VersionedFormDraftResolution {
  const safeRecord = currentRecord || {};
  const safeDraft = savedDraft || {};
  const hasUserChanges = Object.entries(safeDraft).some(([field, value]) => (
    !field.startsWith(INTERNAL_DRAFT_FIELD_PREFIX)
    && value !== safeRecord[field]
  ));
  const savedVersion = safeDraft.__baseUpdatedAt || "";
  const hasVersionConflict = hasUserChanges && (!expectedUpdatedAt || savedVersion !== expectedUpdatedAt);

  if (hasVersionConflict) {
    return {
      draft: { ...safeRecord, __baseUpdatedAt: expectedUpdatedAt },
      staleDraft: { ...safeDraft },
    };
  }

  return {
    draft: { ...safeRecord, ...safeDraft, __baseUpdatedAt: expectedUpdatedAt },
    staleDraft: null,
  };
}

export function staleVersionedFormDraftKey(draftId: string, draft: VersionedFormDraft = {}) {
  const version = draft?.__baseUpdatedAt || "legacy";
  return `${draftId}:stale:${encodeURIComponent(version)}`;
}

export function getVersionedFormDraftChanges(
  currentRecord: VersionedFormDraft = {},
  staleDraft: VersionedFormDraft = {},
) {
  const safeRecord = currentRecord || {};
  const safeDraft = staleDraft || {};
  return Object.entries(safeDraft)
    .filter(([field, savedValue]) => (
      !field.startsWith(INTERNAL_DRAFT_FIELD_PREFIX)
      && savedValue !== safeRecord[field]
    ))
    .map(([field, savedValue]) => ({
      field,
      savedValue,
      currentValue: safeRecord[field] || "",
    }));
}
