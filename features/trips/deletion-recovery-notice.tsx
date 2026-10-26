"use client";

export function TripDeletionRecoveryNotice({
  message,
  busy,
  disabled,
  onRetry,
  onDismiss,
}: {
  message: string;
  busy: boolean;
  disabled?: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="notice-toast notice-toast-recovery" role="status" aria-live="polite">
      <span className="notice-toast-recovery-message">{message}</span>
      <div className="notice-toast-recovery-actions">
        <button
          type="button"
          className="secondary-button notice-toast-retry"
          onClick={onRetry}
          disabled={busy || disabled}
        >
          {busy ? "Tentando novamente…" : "Tentar limpeza novamente"}
        </button>
        <button
          type="button"
          className="notice-toast-dismiss"
          onClick={onDismiss}
          disabled={busy}
          aria-label="Fechar aviso de limpeza pendente"
        >
          ×
        </button>
      </div>
    </div>
  );
}
