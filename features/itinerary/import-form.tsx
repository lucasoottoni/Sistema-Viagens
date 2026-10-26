"use client";

import type { Dispatch, FormEventHandler, SetStateAction } from "react";
import { formatShortDate } from "@/lib/dates";

export type LodgingImportRow = {
  sourceBookingId: string;
  cityName: string;
  startsOn: string;
  endsOn: string;
  provider: string;
  lodgingName: string;
  lodgingType: string;
  lodgingAddress: string;
  lodgingMapUrl: string;
  checkInTime: string;
  checkOutTime: string;
  attachmentName: string;
  selected: boolean;
};

export function LodgingImportForm({
  rows,
  setRows,
  busy,
  error,
  close,
  onSubmit,
}: {
  rows: LodgingImportRow[];
  setRows: Dispatch<SetStateAction<LodgingImportRow[]>>;
  busy: boolean;
  error: string;
  close: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
}) {
  const selectedCount = rows.filter((row) => row.selected).length;

  return (
    <form className="app-form itinerary-import-form" onSubmit={onSubmit}>
      <div className="itinerary-import-intro">
        <span aria-hidden="true">⌂</span>
        <div>
          <strong>Cada hospedagem entra no roteiro.</strong>
          <p>Hospedagens da mesma cidade ficam na mesma etapa, cada uma com check-in, check-out e rota próprios.</p>
        </div>
      </div>
      <div className="itinerary-import-list">
        {rows.map((row, index) => (
          <article className={`itinerary-import-row ${row.selected ? "selected" : ""}`} key={row.sourceBookingId}>
            <label className="itinerary-import-check">
              <input
                type="checkbox"
                checked={row.selected}
                disabled={!row.startsOn || !row.endsOn}
                onChange={(event) => setRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))}
              />
              <span aria-hidden="true">✓</span>
            </label>
            <label className="field">
              <span className="field-label">Cidade</span>
              <input
                className="field-control"
                value={row.cityName}
                disabled={!row.selected}
                onChange={(event) => setRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, cityName: event.target.value } : item))}
              />
            </label>
            <div className="itinerary-import-lodging-details">
              <strong>{row.lodgingName || row.cityName}</strong>
              <span>{row.lodgingType || row.provider || "Hospedagem"}</span>
              {row.lodgingAddress && <small>{row.lodgingAddress}</small>}
              {row.attachmentName && <small>Comprovante: {row.attachmentName}</small>}
              {row.lodgingMapUrl && (
                <a href={row.lodgingMapUrl} target="_blank" rel="noopener noreferrer">Abrir localização ↗</a>
              )}
            </div>
            <div className={`itinerary-import-dates${row.startsOn && row.endsOn ? "" : " has-no-dates"}`}>
              {row.startsOn && row.endsOn ? (
                <>
                  <span>{formatShortDate(row.startsOn)}</span>
                  <b>→</b>
                  <span>{formatShortDate(row.endsOn)}</span>
                  <small>in {row.checkInTime} · out {row.checkOutTime}</small>
                </>
              ) : (
                <small>Sem data na reserva — complete o período em Custos antes de importar.</small>
              )}
            </div>
          </article>
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={close} disabled={busy}>Cancelar</button>
        <button className="primary-button" disabled={busy}>
          {busy ? "Importando…" : `Importar ${selectedCount} ${selectedCount === 1 ? "hospedagem" : "hospedagens"}`}
        </button>
      </div>
    </form>
  );
}
