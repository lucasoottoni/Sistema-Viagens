export interface VersionedDraftChange {
  field: string;
  savedValue: string;
  currentValue: string;
}

export interface VersionedDraftNoticeProps {
  changes: VersionedDraftChange[];
  onAcknowledge: () => void;
  disabled?: boolean;
}

export function VersionedDraftNotice({
  changes,
  onAcknowledge,
  disabled = false,
}: VersionedDraftNoticeProps) {
  const changeCount = changes.length;

  return (
    <section
      className="versioned-draft-notice"
      role="status"
      aria-live="polite"
      aria-label="Aviso de rascunho de versão anterior"
    >
      <div className="versioned-draft-header">
        <h3 className="versioned-draft-title">
          Rascunho de versão anterior preservado
        </h3>
        <p className="versioned-draft-description">
          Um rascunho de uma versão anterior deste formulário foi preservado. O formulário atual está usando os dados mais recentes salvos.
        </p>
      </div>

      <details className="versioned-draft-details">
        <summary className="versioned-draft-summary">
          {changeCount === 1
            ? "Ver 1 diferença campo a campo"
            : `Ver ${changeCount} diferenças campo a campo`}
        </summary>
        {changeCount === 0 ? (
          <p className="versioned-draft-empty">Nenhuma diferença encontrada.</p>
        ) : (
          <ul className="versioned-draft-diff-list">
            {changes.map((change, index) => (
              <li
                key={`${change.field}-${index}`}
                className="versioned-draft-diff-item"
              >
                <span className="versioned-draft-field">
                  <strong>Campo:</strong> {change.field}
                </span>
                <div className="versioned-draft-values">
                  <span className="versioned-draft-saved">
                    <strong>Valor preservado:</strong> {change.savedValue}
                  </span>
                  <span className="versioned-draft-current">
                    <strong>Valor atual:</strong> {change.currentValue}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </details>

      <div className="versioned-draft-actions">
        <button
          type="button"
          className="secondary-button versioned-draft-discard-button"
          onClick={onAcknowledge}
          disabled={disabled}
        >
          Descartar rascunho anterior e continuar
        </button>
      </div>
    </section>
  );
}
