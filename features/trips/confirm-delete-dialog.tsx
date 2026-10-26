"use client";

import { useEffect, useRef } from "react";
import type { Trip } from "@/features/trips/model";
import { useDialogFocus } from "@/lib/use-dialog-focus";

export function ConfirmDeleteTripDialog({
  trip,
  reservationCount,
  onClose,
  onConfirm,
  busy,
  error,
}: {
  trip: Trip;
  reservationCount: number;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  error?: string;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, trip.id);

  useEffect(() => {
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
        ref={dialogRef}
        tabIndex={-1}
        className="modal-card modal-card-danger"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-trip-title"
      >
        <div className="modal-header">
          <div>
            <p className="eyebrow danger-eyebrow">AÇÃO DESTRUTIVA</p>
            <h2 id="delete-trip-title">Excluir viagem?</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose} disabled={busy} aria-label="Fechar">×</button>
        </div>
        <div className="modal-body">
          <p className="delete-warning-text">
            Tem certeza que deseja excluir permanentemente a viagem <strong>{trip.title}</strong> ({trip.destination})?
          </p>
          <div className="delete-impact-box">
            <span className="impact-icon" aria-hidden="true">⚠️</span>
            <div>
              <strong>Esta ação é irreversível.</strong>
              <p>
                {reservationCount > 0
                  ? `Todas as ${reservationCount} ${reservationCount === 1 ? "reserva" : "reservas"}, comprovantes e convites desta viagem serão removidos.`
                  : "Todos os dados e convites desta viagem serão permanentemente removidos."}
              </p>
            </div>
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="modal-actions">
            <button type="button" data-dialog-initial-focus className="secondary-button" onClick={onClose} disabled={busy}>
              Cancelar
            </button>
            <button type="button" className="danger-button" onClick={onConfirm} disabled={busy}>
              {busy ? "Excluindo…" : "Sim, excluir viagem"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
