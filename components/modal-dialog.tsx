"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useDialogFocus } from "@/lib/use-dialog-focus";

export interface ModalDialogProps {
  onClose: () => void;
  title: ReactNode;
  eyebrow?: ReactNode;
  children: ReactNode;
  cardClassName?: string;
  titleId?: string;
  closeAriaLabel?: string;
  busy?: boolean;
  dialogRef?: RefObject<HTMLElement | null>;
}

export function ModalDialog({
  onClose,
  title,
  eyebrow,
  children,
  cardClassName,
  titleId = "modal-title",
  closeAriaLabel = "Fechar",
  busy = false,
  dialogRef,
}: ModalDialogProps) {
  const internalRef = useRef<HTMLElement>(null);
  const targetRef = dialogRef || internalRef;
  useDialogFocus(targetRef, true);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const previousBody = document.body.style.overflow;
    const previousHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousBody || "";
      document.documentElement.style.overflow = previousHtml || "";
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        ref={targetRef as RefObject<HTMLElement>}
        tabIndex={-1}
        className={`modal-card ${cardClassName || ""}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="modal-header">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2 id={titleId}>{title}</h2>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={busy}
            aria-label={closeAriaLabel}
          >
            ×
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
