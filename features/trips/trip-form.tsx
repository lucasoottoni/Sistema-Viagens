"use client";

import type { FormEventHandler } from "react";
import { DateRangeField } from "@/lib/date-range-field";
import { SelectField } from "@/lib/select-field";
import {
  VersionedDraftNotice,
  type VersionedDraftChange,
} from "@/features/forms/versioned-draft-notice";
import type { Trip, TripStatus } from "@/features/trips/model";

export type TripFormDraft = Readonly<Record<string, string>>;

export const TRIP_STATUS_OPTIONS: { value: TripStatus; label: Trip["status"]; description: string }[] = [
  { value: "draft", label: "Rascunho", description: "Ainda definindo datas e detalhes" },
  { value: "planning", label: "Planejando", description: "Montando reservas e roteiro" },
  { value: "confirmed", label: "Confirmada", description: "Viagem pronta para acontecer" },
  { value: "completed", label: "Concluída", description: "Viagem já realizada" },
  { value: "cancelled", label: "Cancelada", description: "Viagem que não será realizada" },
];

export function tripStatusLabel(status: string): Trip["status"] {
  return TRIP_STATUS_OPTIONS.find((option) => option.value === status)?.label || "Planejando";
}

export interface TripFormProps {
  draft: TripFormDraft;
  onDraftChange: (field: string, value: string) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onCancel: () => void;
  busy: boolean;
  error?: string | null;
  isEditing?: boolean;
  editingTrip?: Trip | null;
  hasStaleDraft?: boolean;
  staleDraftChanges?: VersionedDraftChange[];
  onAcknowledgeStaleDraft?: () => void;
}

export function TripForm({
  draft,
  onDraftChange,
  onSubmit,
  onCancel,
  busy,
  error,
  isEditing,
  editingTrip,
  hasStaleDraft = false,
  staleDraftChanges = [],
  onAcknowledgeStaleDraft,
}: TripFormProps) {
  const isEditMode = Boolean(isEditing ?? editingTrip);

  return (
    <form className="app-form" onSubmit={onSubmit} noValidate>
      {hasStaleDraft && (
        <VersionedDraftNotice
          changes={staleDraftChanges}
          onAcknowledge={onAcknowledgeStaleDraft ?? (() => {})}
          disabled={busy}
        />
      )}
      <label className="field">
        <span className="field-label">Nome da viagem</span>
        <input
          data-dialog-initial-focus
          className="field-control"
          name="title"
          placeholder="Ex.: Verão em Floripa"
          minLength={2}
          maxLength={120}
          value={draft.title || ""}
          onChange={(event) => onDraftChange("title", event.target.value)}
          required
        />
      </label>
      <label className="field">
        <span className="field-label">Destino</span>
        <input
          className="field-control"
          name="destination"
          placeholder="Cidade ou região"
          minLength={2}
          maxLength={180}
          value={draft.destination || ""}
          onChange={(event) => onDraftChange("destination", event.target.value)}
          required
        />
      </label>
      <label className="field">
        <span className="field-label">Descrição (opcional)</span>
        <textarea
          className="field-control trip-description-field"
          name="description"
          placeholder="Objetivo da viagem, observações gerais ou contexto para os viajantes"
          maxLength={2000}
          value={draft.description || ""}
          onChange={(event) => onDraftChange("description", event.target.value)}
        />
      </label>
      <div className="field">
        <span className="field-label">Período da viagem</span>
        <DateRangeField
          startName="start"
          endName="end"
          startValue={draft.start || ""}
          endValue={draft.end || ""}
          onChange={({ start, end }) => {
            onDraftChange("start", start);
            onDraftChange("end", end);
          }}
          startRequired
          endRequired
          allowSameDay
          startLabel="Saída"
          endLabel="Chegada"
          aria-label="Período da viagem"
        />
      </div>
      <label className="field">
        <span className="field-label">Orçamento inicial (opcional)</span>
        <div className="input-prefix">
          <span>R$</span>
          <input
            name="budget"
            inputMode="decimal"
            placeholder="0,00"
            value={draft.budget || ""}
            onChange={(event) => onDraftChange("budget", event.target.value)}
          />
        </div>
      </label>
      <div className="field">
        <span className="field-label">Status da viagem</span>
        <SelectField
          name="status"
          required
          aria-label="Status da viagem"
          value={draft.status || "planning"}
          onChange={(next) => onDraftChange("status", next)}
          options={TRIP_STATUS_OPTIONS}
        />
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={onCancel}>
          Cancelar
        </button>
        <button className="primary-button" disabled={busy || hasStaleDraft}>
          {busy ? "Salvando…" : isEditMode ? "Salvar alterações" : "Criar viagem"}
        </button>
      </div>
    </form>
  );
}
