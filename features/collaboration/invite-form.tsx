"use client";

import type { FormEventHandler } from "react";
import { SelectField } from "@/lib/select-field";
import type { Trip } from "@/features/trips/model";

type InviteFormDraft = Readonly<Record<string, string>>;
type InviteFormTrip = Pick<Trip, "id" | "title" | "destination">;

export function InviteForm({
  trips,
  draft,
  onDraftChange,
  onSubmit,
  onCancel,
  busy,
  error,
}: {
  trips: InviteFormTrip[];
  draft: InviteFormDraft;
  onDraftChange: (field: string, value: string) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onCancel: () => void;
  busy: boolean;
  error: string;
}) {
  const tripOptions = [
    { value: "", label: "Selecione a viagem" },
    ...trips.map((trip) => ({
      value: trip.id,
      label: trip.title,
      description: trip.destination,
    })),
  ];

  return (
    <form className="app-form" onSubmit={onSubmit}>
      <div className="field">
        <span className="field-label">Viagem</span>
        <SelectField
          name="tripId"
          required
          aria-label="Viagem"
          value={draft.tripId || ""}
          onChange={(next) => onDraftChange("tripId", next)}
          options={tripOptions}
          placeholder="Selecione a viagem"
        />
      </div>
      <label className="field">
        <span className="field-label">E-mail do usuário</span>
        <input data-dialog-initial-focus className="field-control" name="email" type="email" placeholder="viajante@email.com" value={draft.email || ""} onChange={(event) => onDraftChange("email", event.target.value)} required />
      </label>
      <fieldset className="permission-fieldset">
        <legend className="field-label">Permissão na viagem</legend>
        <div className="permission-tile-grid">
          <label className={`permission-tile ${(draft.permission || "viewer") === "viewer" ? "selected" : ""}`}>
            <input
              type="radio"
              name="permission"
              value="viewer"
              checked={(draft.permission || "viewer") === "viewer"}
              onChange={(event) => onDraftChange("permission", event.target.value)}
              className="sr-only"
            />
            <div className="permission-tile-header">
              <div className="permission-tile-icon viewer" aria-hidden="true">👁</div>
              <div className="permission-tile-badge">{(draft.permission || "viewer") === "viewer" ? "✓" : ""}</div>
            </div>
            <div className="permission-tile-body">
              <strong>Pode visualizar</strong>
              <small>Acompanha o roteiro, reservas e custos da viagem.</small>
            </div>
          </label>
          <label className={`permission-tile ${draft.permission === "editor" ? "selected" : ""}`}>
            <input
              type="radio"
              name="permission"
              value="editor"
              checked={draft.permission === "editor"}
              onChange={(event) => onDraftChange("permission", event.target.value)}
              className="sr-only"
            />
            <div className="permission-tile-header">
              <div className="permission-tile-icon editor" aria-hidden="true">✏</div>
              <div className="permission-tile-badge">{draft.permission === "editor" ? "✓" : ""}</div>
            </div>
            <div className="permission-tile-body">
              <strong>Pode editar</strong>
              <small>Cadastra e altera roteiros, reservas e viajantes.</small>
            </div>
          </label>
        </div>
      </fieldset>
      <p className="form-note">O acesso só será liberado depois que o usuário aceitar o convite.</p>
      {error && <p className="form-error">{error}</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onCancel}>Cancelar</button><button className="primary-button" disabled={busy || !trips.length}>{busy ? "Enviando…" : "Enviar convite"}</button></div>
    </form>
  );
}
