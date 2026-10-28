"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { LodgingImportForm, type LodgingImportRow } from "@/features/itinerary/import-form";
import { itineraryCategoryIcons } from "@/features/itinerary/item-card";
import { TagPicker } from "@/features/itinerary/tags";
import { DateField } from "@/lib/date-field";
import { SelectField } from "@/lib/select-field";
import { TimeField } from "@/lib/time-field";
import { formatShortDate } from "@/lib/dates";
import { explainAppError } from "@/lib/validation";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { clearSessionFormDraft, useSessionDraftValue } from "@/lib/session-form-draft";
import {
  inferItineraryCityName,
  itineraryCategoryMeta,
  itineraryPriorityMeta,
  itineraryLocationPrecisionMeta,
  itineraryStatusMeta,
  type ItineraryItem,
  type ItineraryItemCategory,
  type ItineraryItemPriority,
  type ItineraryLocationPrecision,
  type ItineraryItemDraft,
  type ItineraryItemStatus,
  type ItineraryLodging,
  type ItineraryStop,
  type ItineraryStopDraft,
  type ItineraryTrip,
  validateItineraryItem,
  validateItineraryStop,
  joinItineraryDetails,
  splitItineraryDetails,
} from "@/lib/itinerary";

export type ItineraryDialogState =
  | { kind: "stop"; trip: ItineraryTrip; stop?: ItineraryStop }
  | {
    kind: "item";
    trip: ItineraryTrip;
    stop: ItineraryStop;
    item?: ItineraryItem;
    defaultPlannedOn?: string;
    defaultStatus?: ItineraryItemStatus;
    defaultCategory?: ItineraryItemCategory;
  }
  | { kind: "import"; trip: ItineraryTrip; lodgings: ItineraryLodging[] };

export const categoryOptions = (Object.entries(itineraryCategoryMeta) as [
  ItineraryItemCategory,
  (typeof itineraryCategoryMeta)[ItineraryItemCategory],
][]).map(([value, meta]) => {
  const Icon = itineraryCategoryIcons[value];
  return {
    value,
    label: meta.label,
    description: meta.description,
    icon: (
      <span className={`itinerary-category-option-icon tone-${meta.tone}`}>
        <Icon size={17} strokeWidth={1.9} />
      </span>
    ),
  };
});

export const statusOptions = Object.entries(itineraryStatusMeta).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

export const priorityOptions = Object.entries(itineraryPriorityMeta).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

export const locationPrecisionOptions = Object.entries(itineraryLocationPrecisionMeta).map(
  ([value, meta]) => ({
    value,
    label: meta.label,
  }),
);

function parseOptionalMinutesInput(value: string) {
  const normalized = value.trim();
  if (!normalized) return null;
  if (!/^\d+$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export interface ItineraryDialogProps {
  dialog: ItineraryDialogState;
  draftOwnerId: string;
  close: () => void;
  saveStop: (draft: ItineraryStopDraft, stopId?: string, updatedAt?: string) => Promise<void>;
  saveItem: (draft: ItineraryItemDraft, itemId?: string, updatedAt?: string) => Promise<void>;
  importStops?: (drafts: ItineraryStopDraft[]) => Promise<void>;
  importLodgings?: (drafts: ItineraryStopDraft[]) => Promise<void>;
  deleteStop: (stop: ItineraryStop) => Promise<void>;
  deleteItem: (item: ItineraryItem) => Promise<void>;
}

export function ItineraryDialog({
  dialog,
  draftOwnerId,
  close,
  saveStop,
  saveItem,
  importStops,
  importLodgings,
  deleteStop,
  deleteItem,
}: ItineraryDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tagIds, setTagIds] = useState<string[]>(dialog.kind === "item" ? (dialog.item?.tags || []).map((tag) => tag.id) : []);
  const [tagStatus, setTagStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const dialogRef = useRef<HTMLElement>(null);
  const dialogFocusKey = dialog.kind === "stop"
    ? `stop:${dialog.stop?.id || "new"}`
    : dialog.kind === "item"
      ? `item:${dialog.item?.id || "new"}:${dialog.defaultStatus || "edit"}:${dialog.defaultPlannedOn || ""}${dialog.defaultCategory ? `:${dialog.defaultCategory}` : ""}`
      : "import";
  const draftId = `itinerary:${dialog.trip.id}:${dialogFocusKey}`;
  useDialogFocus(dialogRef, dialogFocusKey);
  const [cityName, setCityName] = useSessionDraftValue(draftOwnerId, draftId, "cityName", dialog.kind === "stop" ? dialog.stop?.cityName || "" : "");
  const [region, setRegion] = useSessionDraftValue(draftOwnerId, draftId, "region", dialog.kind === "stop" ? dialog.stop?.region || "" : "");
  const [country, setCountry] = useSessionDraftValue(draftOwnerId, draftId, "country", dialog.kind === "stop" ? dialog.stop?.country || "" : "");
  const [startsOn, setStartsOn] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "startsOn",
    dialog.kind === "stop" ? dialog.stop?.startsOn || dialog.trip.startsOn : "",
  );
  const [endsOn, setEndsOn] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "endsOn",
    dialog.kind === "stop" ? dialog.stop?.endsOn || dialog.trip.endsOn : "",
  );
  const [notes, setNotes] = useSessionDraftValue(draftOwnerId, draftId, "notes", dialog.kind === "stop" ? dialog.stop?.notes || "" : "");

  const [category, setCategory] = useSessionDraftValue<ItineraryItemCategory>(draftOwnerId, draftId, "category",
    dialog.kind === "item" ? dialog.item?.category || dialog.defaultCategory || "attraction" : "attraction",
  );
  const [title, setTitle] = useSessionDraftValue(draftOwnerId, draftId, "title", dialog.kind === "item" ? dialog.item?.title || "" : "");
  const [plannedOn, setPlannedOn] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "plannedOn",
    dialog.kind === "item"
      ? (dialog.defaultPlannedOn ?? dialog.item?.plannedOn ?? "")
      : "",
  );
  const [plannedTime, setPlannedTime] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "plannedTime",
    dialog.kind === "item" && !(dialog.defaultStatus === "planned" && dialog.item?.status === "idea") ? dialog.item?.plannedTime.slice(0, 5) || "" : "",
  );
  const [itemEndsOn, setItemEndsOn] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "itemEndsOn",
    dialog.kind === "item" ? dialog.item?.endsOn || "" : "",
  );
  const [itemEndsTime, setItemEndsTime] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "itemEndsTime",
    dialog.kind === "item" ? dialog.item?.endsTime.slice(0, 5) || "11:00" : "11:00",
  );
  const [locationName, setLocationName] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "locationName",
    dialog.kind === "item" ? dialog.item?.locationName || "" : "",
  );
  const [address, setAddress] = useSessionDraftValue(draftOwnerId, draftId, "address", dialog.kind === "item" ? dialog.item?.address || "" : "");
  const [mapUrl, setMapUrl] = useSessionDraftValue(draftOwnerId, draftId, "mapUrl", dialog.kind === "item" ? dialog.item?.mapUrl || "" : "");
  const [locationPrecision, setLocationPrecision] = useSessionDraftValue<ItineraryLocationPrecision>(
    draftOwnerId,
    draftId,
    "locationPrecision",
    dialog.kind === "item" ? dialog.item?.locationPrecision || "unverified" : "unverified",
  );
  const [locationSource, setLocationSource] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "locationSource",
    dialog.kind === "item" ? dialog.item?.locationSource || "" : "",
  );
  const [externalUrl, setExternalUrl] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "externalUrl",
    dialog.kind === "item" ? dialog.item?.externalUrl || "" : "",
  );
  const initialNotes = splitItineraryDetails(dialog.kind === "item" ? dialog.item?.details || "" : "");
  const [details, setDetails] = useSessionDraftValue(draftOwnerId, draftId, "details", initialNotes.details);
  const [importantNote, setImportantNote] = useSessionDraftValue(draftOwnerId, draftId, "importantNote", initialNotes.alert);
  const [status, setStatus] = useSessionDraftValue<ItineraryItemStatus>(draftOwnerId, draftId, "status",
    dialog.kind === "item"
      ? dialog.defaultStatus || dialog.item?.status || (dialog.defaultPlannedOn ? "planned" : "idea")
      : "idea",
  );
  const [priority, setPriority] = useSessionDraftValue<ItineraryItemPriority>(draftOwnerId, draftId, "priority",
    dialog.kind === "item" ? dialog.item?.priority || "normal" : "normal",
  );
  const [durationMinutes, setDurationMinutes] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "durationMinutes",
    dialog.kind === "item" && dialog.item?.durationMinutes != null ? String(dialog.item.durationMinutes) : "",
  );
  const [travelMinutes, setTravelMinutes] = useSessionDraftValue(
    draftOwnerId,
    draftId,
    "travelMinutes",
    dialog.kind === "item" && dialog.item?.travelMinutes != null ? String(dialog.item.travelMinutes) : "",
  );

  const [importRows, setImportRows] = useSessionDraftValue<LodgingImportRow[]>(
    draftOwnerId,
    draftId,
    "importRows",
    dialog.kind === "import"
      ? dialog.lodgings.map((lodging) => ({
        sourceBookingId: lodging.id,
        cityName: inferItineraryCityName(lodging.title),
        startsOn: lodging.startsOn || "",
        endsOn: lodging.endsOn || lodging.startsOn || "",
        provider: lodging.provider,
        lodgingName: lodging.lodgingName || lodging.title,
        lodgingType: lodging.lodgingType || lodging.provider || "Hospedagem",
        lodgingAddress: lodging.lodgingAddress,
        lodgingMapUrl: lodging.lodgingMapUrl,
        checkInTime: lodging.checkInTime || "15:00",
        checkOutTime: lodging.checkOutTime || "11:00",
        attachmentName: lodging.attachmentName,
        selected: Boolean(lodging.startsOn && (lodging.endsOn || lodging.startsOn)),
      }))
      : [],
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, close]);

  async function submitStop(event: FormEvent) {
    event.preventDefault();
    if (dialog.kind !== "stop") return;
    const draft: ItineraryStopDraft = {
      tripId: dialog.trip.id,
      cityName: cityName.trim(),
      region: region.trim(),
      country: country.trim(),
      startsOn,
      endsOn,
      notes: notes.trim(),
      sourceBookingId: dialog.stop?.sourceBookingId || null,
      position: dialog.stop?.position || 0,
    };
    const validationError = validateItineraryStop(draft, dialog.trip, dialog.stop?.items);
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveStop(draft, dialog.stop?.id, dialog.stop?.updatedAt);
      clearSessionFormDraft(draftOwnerId, draftId);
      close();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível salvar a cidade."));
    } finally {
      setBusy(false);
    }
  }

  async function submitItem(event: FormEvent) {
    event.preventDefault();
    if (dialog.kind !== "item") return;
    if (tagStatus === "loading") { setError("Aguarde o carregamento das tags antes de salvar."); return; }
    if (status !== "idea" && !plannedOn) {
      setError("Escolha o dia para incluir esta atividade no roteiro ou guarde como opção.");
      return;
    }
    const durationValue = parseOptionalMinutesInput(durationMinutes);
    const travelValue = parseOptionalMinutesInput(travelMinutes);
    if (durationMinutes.trim() && durationValue === null) {
      setError("Informe a duração em minutos, usando apenas números.");
      return;
    }
    if (travelMinutes.trim() && travelValue === null) {
      setError("Informe o deslocamento em minutos, usando apenas números.");
      return;
    }
    const draft: ItineraryItemDraft = {
      stopId: dialog.stop.id,
      category,
      title: title.trim(),
      plannedOn,
      plannedTime: status === "idea" ? "" : plannedTime,
      endsOn: itemEndsOn,
      endsTime: itemEndsTime,
      sourceBookingId: dialog.item?.sourceBookingId || null,
      locationName: locationName.trim(),
      address: address.trim(),
      mapUrl: mapUrl.trim(),
      locationPrecision,
      locationSource: locationSource.trim(),
      externalUrl: externalUrl.trim(),
      details: joinItineraryDetails(importantNote, details),
      status,
      durationMinutes: durationValue,
      travelMinutes: travelValue,
      priority,
      position: dialog.item?.position || 0,
      tagIds: tagStatus === "ready" ? tagIds : undefined,
      tagTripId: tagStatus === "ready" ? dialog.trip.id : undefined,
    };
    const validationError = validateItineraryItem(draft, dialog.stop);
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveItem(draft, dialog.item?.id, dialog.item?.updatedAt);
      clearSessionFormDraft(draftOwnerId, draftId);
      close();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível salvar a atividade."));
    } finally {
      setBusy(false);
    }
  }

  async function submitImport(event: FormEvent) {
    event.preventDefault();
    if (dialog.kind !== "import") return;
    const selected = importRows.filter((row) => row.selected);
    if (!selected.length) {
      setError("Selecione ao menos uma hospedagem.");
      return;
    }
    const drafts = selected.map<ItineraryStopDraft>((row, index) => ({
      tripId: dialog.trip.id,
      cityName: row.cityName.trim(),
      region: "",
      country: "",
      startsOn: row.startsOn,
      endsOn: row.endsOn,
      notes: row.attachmentName ? `Comprovante: ${row.attachmentName}` : "",
      sourceBookingId: row.sourceBookingId,
      lodgingName: row.lodgingName.trim(),
      lodgingType: row.lodgingType.trim(),
      lodgingAddress: row.lodgingAddress.trim(),
      lodgingMapUrl: row.lodgingMapUrl.trim(),
      checkInTime: row.checkInTime || "15:00",
      checkOutTime: row.checkOutTime || "11:00",
      position: index,
    }));
    for (const draft of drafts) {
      const validationError = validateItineraryStop(draft, dialog.trip);
      if (validationError) {
        setError(`${draft.cityName || "Hospedagem"}: ${validationError}`);
        return;
      }
    }
    const importFn = importLodgings || importStops;
    if (!importFn) {
      setError("Callback de importação não configurado.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await importFn(drafts);
      clearSessionFormDraft(draftOwnerId, draftId);
      close();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível importar as hospedagens."));
    } finally {
      setBusy(false);
    }
  }

  async function performDelete() {
    setBusy(true);
    setError("");
    try {
      if (dialog.kind === "stop" && dialog.stop) await deleteStop(dialog.stop);
      if (dialog.kind === "item" && dialog.item) await deleteItem(dialog.item);
      clearSessionFormDraft(draftOwnerId, draftId);
      close();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível excluir."));
    } finally {
      setBusy(false);
    }
  }

  const isEditing = (dialog.kind === "stop" && Boolean(dialog.stop))
    || (dialog.kind === "item" && Boolean(dialog.item));
  const modalTitle = dialog.kind === "stop"
    ? dialog.stop ? "Editar cidade" : "Adicionar cidade"
    : dialog.kind === "item"
      ? dialog.item ? "Editar atividade" : "Adicionar atividade"
      : "Importar hospedagens";

  return (
    <div className="modal-backdrop" role="presentation">
      <section ref={dialogRef} tabIndex={-1} className="modal-card itinerary-modal" role="dialog" aria-modal="true" aria-labelledby="itinerary-modal-title">
        <div className="modal-header">
          <div>
            <p className="eyebrow">{dialog.kind === "import" ? "ROTA INTELIGENTE" : "PLANEJE SEM PRESSA"}</p>
            <h2 id="itinerary-modal-title">{modalTitle}</h2>
          </div>
          <button type="button" className="modal-close" onClick={close} aria-label="Fechar">×</button>
        </div>
        <div className="modal-body">
          {dialog.kind === "stop" && (
            <form className="app-form itinerary-form" onSubmit={submitStop} noValidate>
              <section className="form-section">
                <header className="form-section-header">
                  <h3>Cidade ou etapa</h3>
                  <p>O período precisa estar dentro de {formatShortDate(dialog.trip.startsOn)} e {formatShortDate(dialog.trip.endsOn)}</p>
                </header>
                <label className="field">
                  <span className="field-label">Cidade</span>
                  <input className="field-control" value={cityName} onChange={(event) => setCityName(event.target.value)} placeholder="Ex.: Austin" maxLength={120} data-dialog-initial-focus required />
                </label>
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Estado ou região (opcional)</span>
                    <input className="field-control" value={region} onChange={(event) => setRegion(event.target.value)} placeholder="Ex.: Texas" maxLength={120} />
                  </label>
                  <label className="field">
                    <span className="field-label">País (opcional)</span>
                    <input className="field-control" value={country} onChange={(event) => setCountry(event.target.value)} placeholder="Ex.: Estados Unidos" maxLength={120} />
                  </label>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">Chegada</span>
                    <DateField value={startsOn} onChange={(next) => {
                      setStartsOn(next);
                      if (endsOn && endsOn < next) setEndsOn(next);
                    }} min={dialog.trip.startsOn} max={dialog.trip.endsOn} required aria-label="Chegada à cidade" />
                  </div>
                  <div className="field">
                    <span className="field-label">Saída</span>
                    <DateField value={endsOn} onChange={setEndsOn} min={startsOn || dialog.trip.startsOn} max={dialog.trip.endsOn} required aria-label="Saída da cidade" />
                  </div>
                </div>
                <label className="field">
                  <span className="field-label">Observações (opcional)</span>
                  <textarea className="field-control" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Bairro-base, deslocamento, contexto da etapa…" maxLength={2000} />
                </label>
              </section>
              {error && <p className="form-error">{error}</p>}
              <div className="modal-actions itinerary-modal-actions">
                {dialog.stop && (
                  <button type="button" className={confirmDelete ? "danger-button" : "danger-link-button"} disabled={busy} onClick={() => {
                    if (confirmDelete) void performDelete();
                    else setConfirmDelete(true);
                  }}>
                    {confirmDelete ? `Confirmar exclusão (${dialog.stop.items.length} atividades)` : "Excluir cidade"}
                  </button>
                )}
                <span className="modal-actions-spacer" />
                <button type="button" className="secondary-button" onClick={close} disabled={busy}>Cancelar</button>
                <button className="primary-button" disabled={busy}>{busy ? "Salvando…" : "Salvar cidade"}</button>
              </div>
            </form>
          )}

          {dialog.kind === "item" && (
            <form className="app-form itinerary-form" onSubmit={submitItem} noValidate>
              <section className="form-section">
                <header className="form-section-header">
                  <h3>O que fazer em {dialog.stop.cityName}</h3>
                  <p>Inclua um compromisso no roteiro ou guarde um lugar para decidir durante a viagem.</p>
                </header>
                <div className="itinerary-placement-control" role="group" aria-label="Onde guardar esta atividade">
                  <button type="button" aria-pressed={status !== "idea"} className={status !== "idea" ? "active" : ""} onClick={() => setStatus(status === "idea" ? "planned" : status)}>Incluir no roteiro</button>
                  <button type="button" aria-pressed={status === "idea"} className={status === "idea" ? "active" : ""} onClick={() => setStatus("idea")}>Guardar como opção</button>
                </div>
                <p className="itinerary-placement-help">{status === "idea" ? "Aparece em Opções da cidade, sem ocupar um horário. Sem dia específico, fica disponível durante toda a estadia." : "Aparece no roteiro do dia. Os horários de visita são aproximados; uma reserva só existe quando indicada no status."}</p>
                <div className="field">
                  <span className="field-label" id="itinerary-item-category-label">Categoria</span>
                  <SelectField value={category} onChange={(next) => {
                    const nextCategory = next as ItineraryItemCategory;
                    setCategory(nextCategory);
                    if (nextCategory === "lodging") {
                      if (!plannedTime) setPlannedTime("15:00");
                      if (!itemEndsTime) setItemEndsTime("11:00");
                    }
                  }} options={categoryOptions} aria-label="Categoria da atividade" />
                </div>
                <label className="field">
                  <span className="field-label">Nome</span>
                  <input className="field-control" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={itineraryCategoryMeta[category].placeholder} maxLength={160} data-dialog-initial-focus required />
                </label>
                <TagPicker tripId={dialog.trip.id} userId={draftOwnerId} selected={tagIds} onChange={setTagIds} onReady={setTagStatus} />
                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">{category === "lodging" ? "Check-in (data)" : status === "idea" ? "Dia em que pode ir (opcional)" : "Data do roteiro"}</span>
                    <DateField value={plannedOn} onChange={(next) => {
                      setPlannedOn(next);
                      if (!next) setPlannedTime("");
                    }} min={dialog.stop.startsOn} max={dialog.stop.endsOn} allowClear aria-label="Data planejada" />
                  </div>
                  {status !== "idea" && <div className="field">
                    <span className="field-label">{category === "lodging" ? "Horário de check-in" : "Horário aproximado (opcional)"}</span>
                    <TimeField
                      value={plannedTime}
                      onChange={setPlannedTime}
                      disabled={!plannedOn}
                      aria-label="Horário planejado"
                      placeholder={plannedOn ? "Escolher horário" : "Defina a data primeiro"}
                    />
                  </div>}
                </div>
                {category === "lodging" && (
                  <div className="form-grid">
                    <div className="field">
                      <span className="field-label">Check-out (data)</span>
                      <DateField
                        value={itemEndsOn}
                        onChange={setItemEndsOn}
                        min={plannedOn || dialog.stop.startsOn}
                        max={dialog.stop.endsOn}
                        aria-label="Data de check-out"
                        required
                      />
                    </div>
                    <div className="field">
                      <span className="field-label">Horário de check-out</span>
                      <TimeField value={itemEndsTime} onChange={setItemEndsTime} aria-label="Horário de check-out" />
                    </div>
                  </div>
                )}
                <div className="field">
                  <span className="field-label" id="itinerary-item-status-label">Status</span>
                  <SelectField value={status} onChange={(next) => setStatus(next as ItineraryItemStatus)} options={statusOptions.map((option) => option.value === "idea" ? { ...option, label: "Opção da cidade" } : option)} aria-label="Status da atividade" />
                </div>
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Duração estimada (min)</span>
                    <input
                      className="field-control"
                      type="number"
                      inputMode="numeric"
                      min={5}
                      max={1440}
                      step={5}
                      value={durationMinutes}
                      onChange={(event) => setDurationMinutes(event.target.value)}
                      placeholder="Ex.: 90"
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Deslocamento antes (min)</span>
                    <input
                      className="field-control"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={720}
                      step={5}
                      value={travelMinutes}
                      onChange={(event) => setTravelMinutes(event.target.value)}
                      placeholder="Ex.: 30"
                    />
                  </label>
                </div>
                <div className="field">
                  <span className="field-label">Prioridade</span>
                  <SelectField value={priority} onChange={(next) => setPriority(next as ItineraryItemPriority)} options={priorityOptions} aria-label="Prioridade da atividade" />
                </div>
                <label className="field itinerary-important-field">
                  <span className="field-label">Aviso importante (opcional)</span>
                  <textarea className="field-control" rows={2} value={importantNote} onChange={(event) => setImportantNote(event.target.value)} placeholder="Ex.: Abastecimento obrigatório antes de entrar no parque." maxLength={600} />
                  <small>Este aviso fica destacado no cartão. Use para combustível obrigatório, reservas, acessos ou condições do passeio.</small>
                </label>
              </section>

              <section className="form-section">
                <header className="form-section-header">
                  <h3>Localização e links</h3>
                  <p>Facilite o caminho quando estiver viajando.</p>
                </header>
                <label className="field">
                  <span className="field-label">Nome do local (opcional)</span>
                  <input className="field-control" value={locationName} onChange={(event) => setLocationName(event.target.value)} placeholder="Ex.: South Congress" maxLength={160} />
                </label>
                <label className="field">
                  <span className="field-label">Endereço (opcional)</span>
                  <input className="field-control" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Rua, número, bairro…" maxLength={500} />
                </label>
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Link do mapa (opcional)</span>
                    <input className="field-control" type="url" value={mapUrl} onChange={(event) => setMapUrl(event.target.value)} placeholder="https://maps.google.com/…" inputMode="url" />
                  </label>
                  <label className="field">
                    <span className="field-label">Site, cardápio ou referência (opcional)</span>
                    <input className="field-control" type="url" value={externalUrl} onChange={(event) => setExternalUrl(event.target.value)} placeholder="https://…" inputMode="url" />
                  </label>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">Precisão da localização</span>
                    <SelectField
                      value={locationPrecision}
                      onChange={(next) => setLocationPrecision(next as ItineraryLocationPrecision)}
                      options={locationPrecisionOptions}
                      aria-label="Precisão da localização"
                    />
                  </div>
                  <label className="field">
                    <span className="field-label">Fonte da localização (opcional)</span>
                    <input
                      className="field-control"
                      value={locationSource}
                      onChange={(event) => setLocationSource(event.target.value)}
                      placeholder="Ex.: Google Maps, comprovante, site oficial"
                      maxLength={200}
                    />
                  </label>
                </div>
                <label className="field">
                  <span className="field-label">Detalhes (opcional)</span>
                  <textarea className="field-control" rows={4} value={details} onChange={(event) => setDetails(event.target.value)} placeholder="O que pedir, horário de funcionamento, ingresso, lembretes…" maxLength={4000} />
                </label>
              </section>
              {error && <p className="form-error">{error}</p>}
              <div className="modal-actions itinerary-modal-actions">
                {dialog.item && (
                  <button type="button" className={confirmDelete ? "danger-button" : "danger-link-button"} disabled={busy} onClick={() => {
                    if (confirmDelete) void performDelete();
                    else setConfirmDelete(true);
                  }}>
                    {confirmDelete ? "Confirmar exclusão" : "Excluir atividade"}
                  </button>
                )}
                <span className="modal-actions-spacer" />
                <button type="button" className="secondary-button" onClick={close} disabled={busy}>Cancelar</button>
                <button className="primary-button" disabled={busy}>{busy ? "Salvando…" : isEditing ? "Salvar alterações" : "Adicionar atividade"}</button>
              </div>
            </form>
          )}

          {dialog.kind === "import" && (
            <LodgingImportForm
              rows={importRows}
              setRows={setImportRows}
              busy={busy}
              error={error}
              close={close}
              onSubmit={submitImport}
            />
          )}
        </div>
      </section>
    </div>
  );
}
