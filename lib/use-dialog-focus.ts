"use client";

import { type RefObject, useEffect } from "react";

const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function visibleFocusableElements(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector))
    .filter((element) => element.getClientRects().length > 0 && element.getAttribute("aria-hidden") !== "true");
}

/** Keep keyboard focus inside a modal and restore it to the control that opened it. */
export function useDialogFocus(
  dialogRef: RefObject<HTMLElement | null>,
  activeKey: string | boolean,
) {
  useEffect(() => {
    if (!activeKey) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const focusFrame = window.requestAnimationFrame(() => {
      const preferred = dialog.querySelector<HTMLElement>("[data-dialog-initial-focus]");
      const first = preferred || visibleFocusableElements(dialog)[0] || dialog;
      first.focus({ preventScroll: true });
    });

    function trapTab(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const focusable = visibleFocusableElements(dialog!);
      if (!focusable.length) {
        event.preventDefault();
        dialog!.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    dialog.addEventListener("keydown", trapTab);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      dialog.removeEventListener("keydown", trapTab);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [activeKey, dialogRef]);
}
