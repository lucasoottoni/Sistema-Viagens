"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  BedDouble,
  BusFront,
  CircleEllipsis,
  Landmark,
  Music2,
  ShoppingBag,
  ShoppingCart,
  Ticket,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { DateField } from "@/lib/date-field";
import { SelectField } from "@/lib/select-field";
import { TimeField } from "@/lib/time-field";
import { daysBetween, formatLongDate, formatShortDate } from "@/lib/dates";
import { explainAppError } from "@/lib/validation";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import {
  compareItineraryStops,
  formatItineraryLocation,
  groupStopSchedule,
  inferItineraryCityName,
  itineraryCategoryMeta,
  itineraryStatusMeta,
  itemTimeOnDate,
  lodgingDayRole,
  stopItemCounts,
  type ItineraryItem,
  type ItineraryItemCategory,
  type ItineraryItemDraft,
  type ItineraryItemStatus,
  type ItineraryLodging,
  type ItineraryStop,
  type ItineraryStopDraft,
  type ItineraryTrip,
  validateItineraryItem,
  validateItineraryStop,
} from "@/lib/itinerary";

export type ItineraryDialogState =
  | { kind: "stop"; trip: ItineraryTrip; stop?: ItineraryStop }
  | {
    kind: "item";
    trip: ItineraryTrip;
    stop: ItineraryStop;
    item?: ItineraryItem;
    defaultPlannedOn?: string;
  }
  | { kind: "import"; trip: ItineraryTrip; lodgings: ItineraryLodging[] };

type ImportRow = {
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

const itineraryCategoryIcons: Record<ItineraryItemCategory, LucideIcon> = {
  lodging: BedDouble,
  restaurant: UtensilsCrossed,
  supermarket: ShoppingCart,
  shop: ShoppingBag,
  attraction: Landmark,
  activity: Ticket,
  nightlife: Music2,
  transport: BusFront,
  other: CircleEllipsis,
};

const categoryOptions = (Object.entries(itineraryCategoryMeta) as [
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

const statusOptions = Object.entries(itineraryStatusMeta).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

function stopDurationLabel(stop: Pick<ItineraryStop, "startsOn" | "endsOn">) {
  const nights = daysBetween(stop.startsOn, stop.endsOn);
  if (nights <= 0) return "1 dia";
  return nights === 1 ? "1 noite" : `${nights} noites`;
}

function stopLocationLabel(stop: ItineraryStop) {
  return [stop.region, stop.country].filter(Boolean).join(", ");
}

function itemDayLabel(dateOnly: string) {
  if (!dateOnly) return "Ideias sem data";
  const weekday = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${dateOnly}T12:00:00Z`));
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${formatLongDate(dateOnly)}`;
}

function isGeneratedLodgingDetails(details: string) {
  const text = details.trim().toLocaleLowerCase("pt-BR");
  return /check-in às/.test(text) && /check-out às/.test(text);
}

function ItineraryItemCard({
  item,
  cityName,
  dateOnly,
  canEdit,
  onEdit,
}: {
  item: ItineraryItem;
  cityName: string;
  dateOnly?: string;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const category = itineraryCategoryMeta[item.category];
  const CategoryIcon = itineraryCategoryIcons[item.category];
  const status = itineraryStatusMeta[item.status];
  const location = formatItineraryLocation(item, cityName);
  const lodgingRole = dateOnly ? lodgingDayRole(item, dateOnly) : null;
  const timeLabel = dateOnly ? itemTimeOnDate(item, dateOnly) : (item.plannedTime ? item.plannedTime.slice(0, 5) : "");
  const lodgingRoleLabel = lodgingRole === "check-in"
    ? "Check-in"
    : lodgingRole === "check-out"
      ? "Check-out"
      : lodgingRole === "both"
        ? "Check-in e out"
        : "";
  const details = item.details && !isGeneratedLodgingDetails(item.details) ? item.details : "";
  const body = (
    <>
      <div className="itinerary-item-primary">
        <h4 className="itinerary-item-title">{item.title}</h4>
        <span className="itinerary-cat-chip">{category.label}</span>
        {lodgingRoleLabel ? <span className={`itinerary-lodging-role ${lodgingRole}`}>{lodgingRoleLabel}</span> : null}
        <span className={`itinerary-status ${status.tone}`}>{status.label}</span>
      </div>
      {location ? <p className="itinerary-location">{location}</p> : null}
      {details ? <p className="itinerary-item-details">{details}</p> : null}
    </>
  );

  return (
    <article className={`itinerary-item-card tone-${category.tone}${lodgingRole ? ` lodging-${lodgingRole}` : ""}${canEdit ? " is-interactive" : ""}`} data-category={item.category}>
      <div className="itinerary-item-time" title={timeLabel ? (lodgingRole === "check-out" ? "Horário de check-out" : lodgingRole ? "Horário de check-in" : "Horário planejado") : "Sem horário"}>
        {timeLabel ? <time dateTime={timeLabel}>{timeLabel}</time> : <span className="itinerary-item-time-empty">—</span>}
      </div>
      <span className="itinerary-item-rail" aria-hidden="true" />
      <span className={`itinerary-item-icon tone-${category.tone}`} title={category.label} aria-hidden="true">
        <CategoryIcon size={16} strokeWidth={1.9} />
      </span>
      {canEdit ? (
        <button type="button" className="itinerary-item-hit" onClick={onEdit} aria-label={`Editar ${item.title}`}>
          {body}
        </button>
      ) : (
        <div className="itinerary-item-hit">{body}</div>
      )}
      <div className="itinerary-item-links">
        {item.mapUrl ? (
          <a className="itinerary-action-chip" href={item.mapUrl} target="_blank" rel="noopener noreferrer">
            {item.category === "lodging" ? "Traçar rota ↗" : "Ver no mapa ↗"}
          </a>
        ) : null}
        {item.externalUrl ? (
          <a className="itinerary-action-chip" href={item.externalUrl} target="_blank" rel="noopener noreferrer">
            Abrir link ↗
          </a>
        ) : null}
      </div>
    </article>
  );
}

export function ItineraryView({
  trips,
  stops,
  lodgings,
  selectedTripId,
  setSelectedTripId,
  openDialog,
}: {
  trips: ItineraryTrip[];
  stops: ItineraryStop[];
  lodgings: ItineraryLodging[];
  selectedTripId: string;
  setSelectedTripId: (tripId: string) => void;
  openDialog: (dialog: ItineraryDialogState) => void;
}) {
  useEffect(() => {
    if (!trips.length) return;
    if (!selectedTripId || !trips.some((trip) => trip.id === selectedTripId)) {
      setSelectedTripId(trips[0].id);
    }
  }, [selectedTripId, setSelectedTripId, trips]);

  const activeTrip = trips.find((trip) => trip.id === selectedTripId) || trips[0] || null;
  const tripStops = useMemo(
    () => activeTrip
      ? stops.filter((stop) => stop.tripId === activeTrip.id).sort(compareItineraryStops)
      : [],
    [activeTrip, stops],
  );
  const importedBookingIds = useMemo(
    () => new Set(tripStops.flatMap((stop) => stop.items.map((item) => item.sourceBookingId).filter(Boolean))),
    [tripStops],
  );
  const lodgingSuggestions = useMemo(
    () => activeTrip
      ? lodgings
        .filter((lodging) => lodging.tripId === activeTrip.id && !importedBookingIds.has(lodging.id))
        .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.title.localeCompare(b.title, "pt-BR"))
      : [],
    [activeTrip, importedBookingIds, lodgings],
  );
  const totalItems = tripStops.reduce((sum, stop) => sum + stop.items.length, 0);
  const scheduledItems = tripStops.reduce(
    (sum, stop) => sum + stop.items.filter((item) => Boolean(item.plannedOn)).length,
    0,
  );

  if (!trips.length) {
    return (
      <section className="empty-dashboard itinerary-empty-trips">
        <div className="empty-route" aria-hidden="true"><span /><i /><b /></div>
        <p className="eyebrow">PRIMEIRO O DESTINO</p>
        <h2>Crie uma viagem<br />para montar seu roteiro.</h2>
        <p>As cidades, datas e atividades ficarão organizadas dentro de cada viagem.</p>
      </section>
    );
  }

  if (!activeTrip) return null;

  return (
    <section className="content-view itinerary-view">
      <div className="trip-selector-pills-bar" role="tablist" aria-label="Viagem do roteiro">
        {trips.map((trip) => {
          const isSelected = activeTrip.id === trip.id;
          const stopCount = stops.filter((stop) => stop.tripId === trip.id).length;
          return (
            <button
              key={trip.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`trip-chip ${isSelected ? "active" : ""}`}
              onClick={() => setSelectedTripId(trip.id)}
            >
              <div className="trip-chip-content">
                <span className="trip-chip-title">{trip.title}</span>
                <small className="trip-chip-meta">{trip.destination} · {trip.dates}</small>
              </div>
              <span className="trip-chip-badge">{stopCount}</span>
            </button>
          );
        })}
      </div>

      <article className="itinerary-hero">
        <div className="itinerary-hero-copy">
          <p className="eyebrow">ROTA EM CONSTRUÇÃO</p>
          <h2>{activeTrip.title}</h2>
          <p>{activeTrip.destination}</p>
          <div className="itinerary-hero-meta">
            <span><strong>{tripStops.length}</strong> {tripStops.length === 1 ? "cidade" : "cidades"}</span>
            <span><strong>{totalItems}</strong> {totalItems === 1 ? "atividade" : "atividades"}</span>
            <span><strong>{scheduledItems}</strong> com data definida</span>
          </div>
        </div>
        <div className="itinerary-hero-period">
          <span>PERÍODO DA VIAGEM</span>
          <strong>{formatShortDate(activeTrip.startsOn)} → {formatShortDate(activeTrip.endsOn)}</strong>
          <small>As etapas ficam sempre dentro destas datas.</small>
        </div>
        <div className="itinerary-hero-actions">
          {lodgingSuggestions.length > 0 && activeTrip.canEdit && (
            <button
              type="button"
              className="secondary-button itinerary-import-button"
              onClick={() => openDialog({ kind: "import", trip: activeTrip, lodgings: lodgingSuggestions })}
            >
              <span aria-hidden="true">⌂</span>
              Importar {lodgingSuggestions.length} {lodgingSuggestions.length === 1 ? "hospedagem" : "hospedagens"}
            </button>
          )}
          {activeTrip.canEdit && (
            <button
              type="button"
              className="primary-button"
              onClick={() => openDialog({ kind: "stop", trip: activeTrip })}
            >
              <span>＋</span> Adicionar cidade
            </button>
          )}
        </div>
      </article>

      {lodgingSuggestions.length > 0 && activeTrip.canEdit && (
        <div className="itinerary-smart-banner">
          <span className="itinerary-smart-icon" aria-hidden="true">✦</span>
          <div>
            <strong>Encontramos cidades nas suas hospedagens</strong>
            <p>Revise os nomes e aproveite automaticamente os períodos de check-in e check-out.</p>
          </div>
          <button
            type="button"
            onClick={() => openDialog({ kind: "import", trip: activeTrip, lodgings: lodgingSuggestions })}
          >
            Revisar sugestões →
          </button>
        </div>
      )}

      {!tripStops.length ? (
        <article className="itinerary-empty-state">
          <div className="itinerary-empty-art" aria-hidden="true"><span /><i /><b /></div>
          <p className="eyebrow">SUA PRIMEIRA PARADA</p>
          <h3>Transforme reservas em uma viagem que dá gosto de lembrar.</h3>
          <p>Adicione cidades manualmente ou comece pelas hospedagens já cadastradas.</p>
          {activeTrip.canEdit && (
            <div>
              {lodgingSuggestions.length > 0 && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => openDialog({ kind: "import", trip: activeTrip, lodgings: lodgingSuggestions })}
                >
                  Usar hospedagens
                </button>
              )}
              <button
                type="button"
                className="primary-button"
                onClick={() => openDialog({ kind: "stop", trip: activeTrip })}
              >
                <span>＋</span> Adicionar cidade
              </button>
            </div>
          )}
        </article>
      ) : (
        <div className="itinerary-timeline">
          {tripStops.map((stop, index) => {
            const { days, undated } = groupStopSchedule(stop);
            const { scheduled, ideas } = stopItemCounts(stop.items);
            const location = stopLocationLabel(stop);
            const lodgingItems = stop.items.filter((item) => item.category === "lodging");
            const openNewItem = (plannedOn?: string) =>
              openDialog({ kind: "item", trip: activeTrip, stop, defaultPlannedOn: plannedOn });
            return (
              <article className="itinerary-stop" key={stop.id}>
                <div className="itinerary-rail" aria-hidden="true">
                  <span>{String(index + 1).padStart(2, "0")}</span>
                </div>
                <div className="itinerary-stop-card">
                  <header className="itinerary-stop-header">
                    <div>
                      <div className="itinerary-stop-kicker">
                        <span>{formatShortDate(stop.startsOn)} → {formatShortDate(stop.endsOn)}</span>
                        <span>{stopDurationLabel(stop)}</span>
                        {(scheduled > 0 || ideas > 0) && (
                          <span>
                            {scheduled > 0 ? `${scheduled} ${scheduled === 1 ? "atividade" : "atividades"}` : ""}
                            {scheduled > 0 && ideas > 0 ? " · " : ""}
                            {ideas > 0 ? `${ideas} ${ideas === 1 ? "ideia" : "ideias"}` : ""}
                          </span>
                        )}
                        {lodgingItems.length > 0 && <span className="imported-stop-badge">⌂ {lodgingItems.length} {lodgingItems.length === 1 ? "hospedagem" : "hospedagens"}</span>}
                      </div>
                      <h3>{stop.cityName}</h3>
                      {location && <p>{location}</p>}
                    </div>
                    <div className="itinerary-stop-actions">
                      {stop.canEdit && (
                        <>
                          <button type="button" className="secondary-button" onClick={() => openDialog({ kind: "stop", trip: activeTrip, stop })}>
                            Editar cidade
                          </button>
                          <button type="button" className="primary-button" onClick={() => openNewItem()}>
                            <span>＋</span> Adicionar atividade
                          </button>
                        </>
                      )}
                    </div>
                  </header>
                  {stop.notes && <p className="itinerary-stop-notes">{stop.notes}</p>}

                  <div className="itinerary-days">
                    {days.map((day) => {
                      return (
                        <section className="itinerary-day" key={day.dateOnly}>
                          <header className="itinerary-day-header">
                            <span className="itinerary-day-dot" aria-hidden="true" />
                            <h4 className="itinerary-day-title">{itemDayLabel(day.dateOnly)}</h4>
                            <span className="itinerary-day-count">
                              {day.items.length === 0
                                ? "Livre"
                                : `${day.items.length} ${day.items.length === 1 ? "atividade" : "atividades"}`}
                            </span>
                            {stop.canEdit && (
                              <button
                                type="button"
                                className="itinerary-day-add"
                                onClick={() => openNewItem(day.dateOnly)}
                              >
                                + atividade
                              </button>
                            )}
                          </header>
                          {day.items.length ? (
                            <div className="itinerary-day-items">
                              {day.items.map((item) => (
                                <ItineraryItemCard
                                  key={`${item.id}:${day.dateOnly}`}
                                  item={item}
                                  cityName={stop.cityName}
                                  dateOnly={day.dateOnly}
                                  canEdit={stop.canEdit}
                                  onEdit={() => openDialog({ kind: "item", trip: activeTrip, stop, item })}
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="itinerary-day-empty">
                              <p>Nada planejado neste dia</p>
                              {stop.canEdit && (
                                <button type="button" onClick={() => openNewItem(day.dateOnly)}>
                                  Adicionar atividade
                                </button>
                              )}
                            </div>
                          )}
                        </section>
                      );
                    })}
                    {undated.length > 0 && (
                      <section className="itinerary-day itinerary-ideas">
                        <header className="itinerary-day-header">
                          <span className="itinerary-day-dot idea" aria-hidden="true" />
                          <h4 className="itinerary-day-title">Ideias para {stop.cityName}</h4>
                          <span className="itinerary-day-count">
                            {undated.length} {undated.length === 1 ? "ideia" : "ideias"}
                          </span>
                          {stop.canEdit && (
                            <button type="button" className="itinerary-day-add" onClick={() => openNewItem()}>
                              + ideia
                            </button>
                          )}
                        </header>
                        <div className="itinerary-day-items">
                          {undated.map((item) => (
                            <ItineraryItemCard
                              key={item.id}
                              item={item}
                              cityName={stop.cityName}
                              canEdit={stop.canEdit}
                              onEdit={() => openDialog({ kind: "item", trip: activeTrip, stop, item })}
                            />
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function ItineraryDialog({
  dialog,
  close,
  saveStop,
  saveItem,
  importStops,
  deleteStop,
  deleteItem,
}: {
  dialog: ItineraryDialogState;
  close: () => void;
  saveStop: (draft: ItineraryStopDraft, stopId?: string, updatedAt?: string) => Promise<void>;
  saveItem: (draft: ItineraryItemDraft, itemId?: string, updatedAt?: string) => Promise<void>;
  importStops: (drafts: ItineraryStopDraft[]) => Promise<void>;
  deleteStop: (stop: ItineraryStop) => Promise<void>;
  deleteItem: (item: ItineraryItem) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const dialogFocusKey = dialog.kind === "stop"
    ? `stop:${dialog.stop?.id || "new"}`
    : dialog.kind === "item"
      ? `item:${dialog.item?.id || "new"}`
      : "import";
  useDialogFocus(dialogRef, dialogFocusKey);
  const [cityName, setCityName] = useState(dialog.kind === "stop" ? dialog.stop?.cityName || "" : "");
  const [region, setRegion] = useState(dialog.kind === "stop" ? dialog.stop?.region || "" : "");
  const [country, setCountry] = useState(dialog.kind === "stop" ? dialog.stop?.country || "" : "");
  const [startsOn, setStartsOn] = useState(
    dialog.kind === "stop" ? dialog.stop?.startsOn || dialog.trip.startsOn : "",
  );
  const [endsOn, setEndsOn] = useState(
    dialog.kind === "stop" ? dialog.stop?.endsOn || dialog.trip.endsOn : "",
  );
  const [notes, setNotes] = useState(dialog.kind === "stop" ? dialog.stop?.notes || "" : "");

  const [category, setCategory] = useState<ItineraryItemCategory>(
    dialog.kind === "item" ? dialog.item?.category || "attraction" : "attraction",
  );
  const [title, setTitle] = useState(dialog.kind === "item" ? dialog.item?.title || "" : "");
  const [plannedOn, setPlannedOn] = useState(
    dialog.kind === "item"
      ? (dialog.item ? dialog.item.plannedOn : dialog.defaultPlannedOn || "")
      : "",
  );
  const [plannedTime, setPlannedTime] = useState(
    dialog.kind === "item" ? dialog.item?.plannedTime.slice(0, 5) || "" : "",
  );
  const [itemEndsOn, setItemEndsOn] = useState(
    dialog.kind === "item" ? dialog.item?.endsOn || "" : "",
  );
  const [itemEndsTime, setItemEndsTime] = useState(
    dialog.kind === "item" ? dialog.item?.endsTime.slice(0, 5) || "11:00" : "11:00",
  );
  const [locationName, setLocationName] = useState(
    dialog.kind === "item" ? dialog.item?.locationName || "" : "",
  );
  const [address, setAddress] = useState(dialog.kind === "item" ? dialog.item?.address || "" : "");
  const [mapUrl, setMapUrl] = useState(dialog.kind === "item" ? dialog.item?.mapUrl || "" : "");
  const [externalUrl, setExternalUrl] = useState(
    dialog.kind === "item" ? dialog.item?.externalUrl || "" : "",
  );
  const [details, setDetails] = useState(dialog.kind === "item" ? dialog.item?.details || "" : "");
  const [status, setStatus] = useState<ItineraryItemStatus>(
    dialog.kind === "item"
      ? dialog.item?.status || (dialog.defaultPlannedOn ? "planned" : "idea")
      : "idea",
  );

  const [importRows, setImportRows] = useState<ImportRow[]>(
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
    const draft: ItineraryItemDraft = {
      stopId: dialog.stop.id,
      category,
      title: title.trim(),
      plannedOn,
      plannedTime,
      endsOn: itemEndsOn,
      endsTime: itemEndsTime,
      sourceBookingId: dialog.item?.sourceBookingId || null,
      locationName: locationName.trim(),
      address: address.trim(),
      mapUrl: mapUrl.trim(),
      externalUrl: externalUrl.trim(),
      details: details.trim(),
      status,
      position: dialog.item?.position || 0,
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
    setBusy(true);
    setError("");
    try {
      await importStops(drafts);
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
                  <p>Organize a ideia agora e complete os detalhes quando quiser.</p>
                </header>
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
                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">{category === "lodging" ? "Check-in (data)" : "Data (opcional)"}</span>
                    <DateField value={plannedOn} onChange={(next) => {
                      setPlannedOn(next);
                      if (!next) setPlannedTime("");
                    }} min={dialog.stop.startsOn} max={dialog.stop.endsOn} allowClear aria-label="Data planejada" />
                  </div>
                  <div className="field">
                    <span className="field-label">{category === "lodging" ? "Horário de check-in" : "Horário (opcional)"}</span>
                    <TimeField
                      value={plannedTime}
                      onChange={setPlannedTime}
                      disabled={!plannedOn}
                      aria-label="Horário planejado"
                      placeholder={plannedOn ? "Escolher horário" : "Defina a data primeiro"}
                    />
                  </div>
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
                  <SelectField value={status} onChange={(next) => setStatus(next as ItineraryItemStatus)} options={statusOptions} aria-label="Status da atividade" />
                </div>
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
            <form className="app-form itinerary-import-form" onSubmit={submitImport}>
              <div className="itinerary-import-intro">
                <span aria-hidden="true">⌂</span>
                <div>
                  <strong>Cada hospedagem entra no roteiro.</strong>
                  <p>Hospedagens da mesma cidade ficam na mesma etapa, cada uma com check-in, check-out e rota próprios.</p>
                </div>
              </div>
              <div className="itinerary-import-list">
                {importRows.map((row, index) => (
                  <article className={`itinerary-import-row ${row.selected ? "selected" : ""}`} key={row.sourceBookingId}>
                    <label className="itinerary-import-check">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        disabled={!row.startsOn || !row.endsOn}
                        onChange={(event) => setImportRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))}
                      />
                      <span aria-hidden="true">✓</span>
                    </label>
                    <label className="field">
                      <span className="field-label">Cidade</span>
                      <input
                        className="field-control"
                        value={row.cityName}
                        disabled={!row.selected}
                        onChange={(event) => setImportRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, cityName: event.target.value } : item))}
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
                    <div className="itinerary-import-dates">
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
                  {busy ? "Importando…" : `Importar ${importRows.filter((row) => row.selected).length} ${importRows.filter((row) => row.selected).length === 1 ? "hospedagem" : "hospedagens"}`}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
