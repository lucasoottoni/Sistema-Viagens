"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";

const DRAFT_PREFIX = "partiu:session-draft:v1";
const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function storageKey(ownerId: string, draftId: string, field: string) {
  return `${DRAFT_PREFIX}:${encodeURIComponent(ownerId)}:${encodeURIComponent(draftId)}:${encodeURIComponent(field)}`;
}

function isSensitiveDraftField(name: string) {
  return /password|passwd|token|secret|authorization|one[-_]?time[-_]?code|otp/i.test(name);
}

function readValue<T>(key: string): T | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const serialized = window.sessionStorage.getItem(key);
    if (!serialized) return undefined;
    const saved = JSON.parse(serialized) as { savedAt?: unknown; value?: T } | null;
    if (
      !saved
      || typeof saved !== "object"
      || Array.isArray(saved)
      || typeof saved.savedAt !== "number"
      || !Number.isFinite(saved.savedAt)
      || Date.now() - saved.savedAt > DRAFT_TTL_MS
      || !("value" in saved)
    ) {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        // Best effort cleanup
      }
      return undefined;
    }
    return saved.value;
  } catch {
    return undefined;
  }
}

function writeValue<T>(key: string, value: T) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value }));
  } catch {
    // A browser storage quota/private-mode error must not block the form itself.
  }
}

export function readSessionDraftValue<T>(ownerId: string, draftId: string, field: string) {
  if (isSensitiveDraftField(field)) return undefined;
  return readValue<T>(storageKey(ownerId, draftId, field));
}

export function writeSessionDraftValue<T>(ownerId: string, draftId: string, field: string, value: T) {
  if (isSensitiveDraftField(field)) return;
  writeValue(storageKey(ownerId, draftId, field), value);
}

export function clearSessionFormDraft(ownerId: string, draftId: string) {
  if (typeof window === "undefined") return;
  const prefix = `${DRAFT_PREFIX}:${encodeURIComponent(ownerId)}:${encodeURIComponent(draftId)}:`;
  removeSessionDraftsWithPrefix(prefix);
}

export function clearSessionFormDraftsForOwner(ownerId: string) {
  if (typeof window === "undefined") return;
  removeSessionDraftsWithPrefix(`${DRAFT_PREFIX}:${encodeURIComponent(ownerId)}:`);
}

function removeSessionDraftsWithPrefix(prefix: string) {
  try {
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(prefix)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Clearing a draft is best effort when browser storage is unavailable.
  }
}

/** A small owner-scoped field draft; data stays in this tab and expires after 14 days. */
export function useSessionDraftValue<T>(
  ownerId: string,
  draftId: string,
  field: string,
  initialValue: T,
): [T, Dispatch<SetStateAction<T>>] {
  const key = storageKey(ownerId, draftId, field);
  const initialValueRef = useRef(initialValue);
  const [draft, setDraft] = useState(() => ({
    key,
    value: readSessionDraftValue<T>(ownerId, draftId, field) ?? initialValue,
  }));

  useEffect(() => {
    initialValueRef.current = initialValue;
  }, [initialValue]);

  useEffect(() => {
    setDraft((current) => current.key === key
      ? current
      : { key, value: readSessionDraftValue<T>(ownerId, draftId, field) ?? initialValueRef.current });
  }, [draftId, field, key, ownerId]);

  useEffect(() => {
    if (draft.key === key) writeSessionDraftValue(ownerId, draftId, field, draft.value);
  }, [draft, draftId, field, key, ownerId]);

  const setScopedValue = useCallback<Dispatch<SetStateAction<T>>>((update) => {
    setDraft((current) => {
      const currentValue = current.key === key
        ? current.value
        : readSessionDraftValue<T>(ownerId, draftId, field) ?? initialValueRef.current;
      const value = typeof update === "function"
        ? (update as (previous: T) => T)(currentValue)
        : update;
      return { key, value };
    });
  }, [draftId, field, key, ownerId]);

  return [draft.key === key ? draft.value : initialValue, setScopedValue];
}

export function serializeSessionFormDraft(form: HTMLFormElement | null | undefined) {
  if (!form || !form.elements) return {};
  const values: Record<string, string> = {};
  for (const element of Array.from(form.elements)) {
    if (!element) continue;
    if (element.tagName === "INPUT") {
      const input = element as HTMLInputElement;
      if (!input.name || input.type === "file" || input.type === "password" || isSensitiveDraftField(input.name)) continue;
      if (input.type === "radio") {
        if (input.checked) values[input.name] = input.value;
      } else if (input.type === "checkbox") {
        values[input.name] = input.checked ? "1" : "0";
      } else {
        values[input.name] = input.value;
      }
    } else if (element.tagName === "SELECT") {
      const select = element as Element & { name: string; value: string };
      if (select.name && !isSensitiveDraftField(select.name)) values[select.name] = select.value;
    } else if (element.tagName === "TEXTAREA") {
      const textarea = element as HTMLTextAreaElement;
      if (textarea.name && !isSensitiveDraftField(textarea.name)) values[textarea.name] = textarea.value;
    }
  }
  return values;
}

/** Restore only safe, string-valued native controls from any stored draft shape. */
export function restoreSessionFormDraft(form: HTMLFormElement | null | undefined, savedValue: unknown) {
  if (!form || !form.elements || !savedValue || typeof savedValue !== "object" || Array.isArray(savedValue)) return;
  const saved = savedValue as Record<string, unknown>;

  for (const element of Array.from(form.elements)) {
    if (!element) continue;
    if (element.tagName === "INPUT") {
      const input = element as HTMLInputElement;
      if (!input.name || input.type === "file" || input.type === "password" || isSensitiveDraftField(input.name)) continue;
      const value = saved[input.name];
      if (typeof value !== "string") continue;
      if (input.type === "radio") input.checked = input.value === value;
      else if (input.type === "checkbox") input.checked = value === "1";
      else input.value = value;
    } else if (element.tagName === "SELECT") {
      const select = element as Element & { name: string; value: string };
      if (!select.name || isSensitiveDraftField(select.name)) continue;
      const value = saved[select.name];
      if (typeof value === "string") select.value = value;
    } else if (element.tagName === "TEXTAREA") {
      const textarea = element as HTMLTextAreaElement;
      if (!textarea.name || isSensitiveDraftField(textarea.name)) continue;
      const value = saved[textarea.name];
      if (typeof value === "string") textarea.value = value;
    }
  }
}

/** Restore native form controls and persist their edits, excluding file inputs. */
export function useSessionFormDraft(
  ownerId: string,
  draftId: string,
  formRef: RefObject<HTMLFormElement | null>,
  controlRevision = "",
) {
  const key = storageKey(ownerId, draftId, "controls");
  const clear = useCallback(() => clearSessionFormDraft(ownerId, draftId), [draftId, ownerId]);
  const lastAppliedScope = useRef<{ key: string; form: HTMLFormElement } | null>(null);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    // Reset native fields first so a changed owner/entity can never see values
    // left in the mounted form from the previous draft scope.
    if (lastAppliedScope.current?.key !== key || lastAppliedScope.current.form !== form) {
      form.reset();
      lastAppliedScope.current = { key, form };
    }
    restoreSessionFormDraft(form, readValue<Record<string, string>>(key) || {});

    const persist = () => writeValue(key, serializeSessionFormDraft(form));
    form.addEventListener("input", persist);
    form.addEventListener("change", persist);
    return () => {
      form.removeEventListener("input", persist);
      form.removeEventListener("change", persist);
    };
  }, [controlRevision, formRef, key]);

  return clear;
}
