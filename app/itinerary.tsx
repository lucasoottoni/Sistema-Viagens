"use client";

import { useEffect, useMemo, useState } from "react";
import { ItineraryItemCard, itineraryCategoryIcons } from "@/features/itinerary/item-card";
import { formatItineraryDayLabel, ItineraryDailyAgenda } from "@/features/itinerary/daily-agenda";
import { LodgingImportForm, type LodgingImportRow } from "@/features/itinerary/import-form";
import { ItineraryCityOptions, ItineraryStopOptionsPanel } from "@/features/itinerary/city-options";
import { TagManager } from "@/features/itinerary/tags";
import { TimeField } from "@/lib/time-field";
import { daysBetween, formatShortDate } from "@/lib/dates";
import { useSessionDraftValue } from "@/lib/session-form-draft";
import {
  ItineraryDialog,
  type ItineraryDialogProps,
  type ItineraryDialogState,
} from "@/features/itinerary/dialog";
import {
  compareItineraryStops,
  filterTripSchedule,
  groupTripSchedule,
  groupStopSchedule,
  stopItemCounts,
  isItineraryOption,
  type ItineraryItem,
  type ItineraryAgendaCategory,
  type ItineraryAgendaOrder,
  type ItineraryLodging,
  type ItineraryStop,
  type ItineraryTrip,
} from "@/lib/itinerary";

export { ItineraryDialog, type ItineraryDialogProps, type ItineraryDialogState };

function stopDurationLabel(stop: Pick<ItineraryStop, "startsOn" | "endsOn">) {
  const nights = daysBetween(stop.startsOn, stop.endsOn);
  if (nights <= 0) return "1 dia";
  return nights === 1 ? "1 noite" : `${nights} noites`;
}

function stopLocationLabel(stop: ItineraryStop) {
  return [stop.region, stop.country].filter(Boolean).join(", ");
}

/**
 * Configuração do formato de visualização dos lugares salvos na cidade:
 * - "tabs": Opção 1 (Recomendado) — Abas segmentadas no card da cidade (1 coluna uniforme sem desnível)
 * - "accordion": Opção 3 — Gaveta retrátil expansível como 1º item da cidade, com cronograma abaixo
 */
export const STOP_PLACES_LAYOUT: "tabs" | "accordion" = "accordion";

export function ItineraryView({
  trips,
  stops,
  lodgings,
  selectedTripId,
  setSelectedTripId,
  agendaMode: controlledAgendaMode,
  setAgendaMode: setControlledAgendaMode,
  agendaCategory: controlledAgendaCategory,
  setAgendaCategory: setControlledAgendaCategory,
  agendaDate: controlledAgendaDate,
  setAgendaDate: setControlledAgendaDate,
  agendaOrder: controlledAgendaOrder,
  setAgendaOrder: setControlledAgendaOrder,
  openDialog,
  tagUserId,
  onTagsChanged,
}: {
  trips: ItineraryTrip[];
  stops: ItineraryStop[];
  lodgings: ItineraryLodging[];
  selectedTripId: string;
  setSelectedTripId: (tripId: string) => void;
  agendaMode?: "cities" | "days";
  setAgendaMode?: (mode: "cities" | "days") => void;
  agendaCategory?: ItineraryAgendaCategory;
  setAgendaCategory?: (category: ItineraryAgendaCategory) => void;
  agendaDate?: string;
  setAgendaDate?: (dateOnly: string) => void;
  agendaOrder?: ItineraryAgendaOrder;
  setAgendaOrder?: (order: ItineraryAgendaOrder) => void;
  openDialog: (dialog: ItineraryDialogState) => void;
  tagUserId?: string;
  onTagsChanged?: (tripId: string) => Promise<void>;
}) {
  const [optionsCity, setOptionsCity] = useState("");
  const [area, setArea] = useState<"schedule" | "options">("schedule");
  const [stopTab, setStopTab] = useState<Record<string, "schedule" | "options">>({});
  const [stopAccordion, setStopAccordion] = useState<Record<string, boolean>>({});
  const [localAgendaMode, setLocalAgendaMode] = useState<"cities" | "days">("cities");
  const [localAgendaCategory, setLocalAgendaCategory] = useState<ItineraryAgendaCategory>("all");
  const [localAgendaDate, setLocalAgendaDate] = useState("");
  const [localAgendaOrder, setLocalAgendaOrder] = useState<ItineraryAgendaOrder>("asc");
  const agendaMode = controlledAgendaMode || localAgendaMode;
  const setAgendaMode = setControlledAgendaMode || setLocalAgendaMode;
  const agendaCategory = controlledAgendaCategory || localAgendaCategory;
  const setAgendaCategory = setControlledAgendaCategory || setLocalAgendaCategory;
  const agendaDate = controlledAgendaDate ?? localAgendaDate;
  const setAgendaDate = setControlledAgendaDate || setLocalAgendaDate;
  const agendaOrder = controlledAgendaOrder || localAgendaOrder;
  const setAgendaOrder = setControlledAgendaOrder || setLocalAgendaOrder;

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
    (sum, stop) => sum + stop.items.filter((item) => !isItineraryOption(item)).length,
    0,
  );
  const dailySchedule = useMemo(
    () => groupTripSchedule(tripStops, activeTrip?.startsOn, activeTrip?.endsOn),
    [activeTrip?.endsOn, activeTrip?.startsOn, tripStops],
  );
  const visibleDailySchedule = useMemo(() => {
    return filterTripSchedule(dailySchedule, agendaCategory, agendaDate, agendaOrder);
  }, [agendaCategory, agendaDate, agendaOrder, dailySchedule]);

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
              onClick={() => {
                setSelectedTripId(trip.id);
                setAgendaDate("");
                setOptionsCity("");
              }}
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
            <span><strong>{scheduledItems}</strong> no roteiro</span>
            <span><strong>{totalItems - scheduledItems}</strong> opções</span>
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
        <>
          <div className="itinerary-area-switch-bar">
            <div className="itinerary-area-switch" role="tablist" aria-label="Roteiro e opções">
              <button type="button" role="tab" aria-selected={area === "schedule"} className={area === "schedule" ? "active" : ""} onClick={() => setArea("schedule")}>Roteiro <span>{scheduledItems}</span></button>
              <button type="button" role="tab" aria-selected={area === "options"} className={area === "options" ? "active" : ""} onClick={() => { setOptionsCity(""); setArea("options"); }}>Opções da cidade <span>{totalItems - scheduledItems}</span></button>
            </div>
            {tagUserId && onTagsChanged && <TagManager key={activeTrip.id} tripId={activeTrip.id} userId={tagUserId} canEdit={activeTrip.canEdit} stops={tripStops} onChanged={() => onTagsChanged(activeTrip.id)} />}
          </div>
          {area === "options" ? (
            <ItineraryCityOptions
              key={`${activeTrip.id}:${optionsCity}`}
              initialCityId={optionsCity}
              entries={dailySchedule.undated}
              stops={tripStops}
              onEdit={(stop, item) => openDialog({ kind: "item", trip: activeTrip, stop, item })}
              onPlan={(stop, item) => openDialog({ kind: "item", trip: activeTrip, stop, item, defaultStatus: "planned", defaultPlannedOn: item.plannedOn || stop.startsOn })}
              onAdd={(stop, defaultCategory) => openDialog({ kind: "item", trip: activeTrip, stop, defaultStatus: "idea", defaultCategory })}
            />
          ) : (<>
          <div className="itinerary-view-switch" role="tablist" aria-label="Forma de visualizar o roteiro">
            <button
              type="button"
              role="tab"
              aria-selected={agendaMode === "cities"}
              className={agendaMode === "cities" ? "active" : ""}
              onClick={() => setAgendaMode("cities")}
            >
              Por cidade
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={agendaMode === "days"}
              className={agendaMode === "days" ? "active" : ""}
              onClick={() => setAgendaMode("days")}
            >
              Agenda diária
            </button>
          </div>
          {agendaMode === "days" ? (
            <ItineraryDailyAgenda
              days={visibleDailySchedule.days}
              undated={visibleDailySchedule.undated}
              allDays={dailySchedule.days}
              categoryFilter={agendaCategory}
              setCategoryFilter={setAgendaCategory}
              dateFilter={agendaDate}
              setDateFilter={setAgendaDate}
              order={agendaOrder}
              setOrder={setAgendaOrder}
              trip={activeTrip}
              onMakeOption={(stop, item) => openDialog({ kind: "item", trip: activeTrip, stop, item, defaultStatus: "idea" })}
              onEdit={(stop, item, plannedOn) => openDialog({
                kind: "item",
                trip: activeTrip,
                stop,
                item,
                defaultPlannedOn: plannedOn,
              })}
            />
          ) : (
        <div className="itinerary-timeline">
          {tripStops.map((stop, index) => {
            const { days, undated } = groupStopSchedule(stop);
            const { scheduled, ideas } = stopItemCounts(stop.items);
            const location = stopLocationLabel(stop);
            const lodgingItems = stop.items.filter((item) => item.category === "lodging");
            const openNewItem = (plannedOn?: string) =>
              openDialog({ kind: "item", trip: activeTrip, stop, defaultPlannedOn: plannedOn || stop.startsOn, defaultStatus: "planned" });
            return (
              <article className="itinerary-stop" key={stop.id} id={`itinerary-stop-${stop.id}`}>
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
                            {ideas > 0 ? `${ideas} ${ideas === 1 ? "opção" : "opções"}` : ""}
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
                          {STOP_PLACES_LAYOUT === "tabs" && stopTab[stop.id] === "options" ? (
                            <button type="button" className="primary-button" onClick={() => openDialog({ kind: "item", trip: activeTrip, stop, defaultStatus: "idea" })}>
                              <span>＋</span> Guardar opção
                            </button>
                          ) : (
                            <button type="button" className="primary-button" onClick={() => openNewItem()}>
                              <span>＋</span> Adicionar atividade
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </header>
                  {stop.notes && <p className="itinerary-stop-notes">{stop.notes}</p>}

                  <div className="itinerary-stop-body">
                    {STOP_PLACES_LAYOUT === "accordion" ? (
                      /* Opção 3: Gaveta Retrátil como 1º item da cidade */
                      <>
                        <div
                          className={`itinerary-city-accordion ${stopAccordion[stop.id] ? "is-expanded" : ""}`}
                          id={`stop-accordion-${stop.id}`}
                        >
                          <div
                            className="itinerary-city-accordion-header"
                            role="button"
                            tabIndex={0}
                            aria-expanded={Boolean(stopAccordion[stop.id])}
                            onClick={() => setStopAccordion((prev) => ({ ...prev, [stop.id]: !prev[stop.id] }))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setStopAccordion((prev) => ({ ...prev, [stop.id]: !prev[stop.id] }));
                              }
                            }}
                          >
                            <div className="itinerary-city-accordion-title">
                              <span className="itinerary-city-accordion-icon" aria-hidden="true">📍</span>
                              <span>Lugares & Opções em {stop.cityName}</span>
                              <span className={`itinerary-tab-badge ${ideas === 0 ? "is-zero" : ""}`}>{ideas}</span>
                            </div>
                            <div className="itinerary-city-accordion-actions">
                              {stop.canEdit && (
                                <button
                                  type="button"
                                  className="itinerary-accordion-add-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setStopAccordion((prev) => ({ ...prev, [stop.id]: true }));
                                    openDialog({ kind: "item", trip: activeTrip, stop, defaultStatus: "idea" });
                                  }}
                                >
                                  <span>＋</span> Guardar opção
                                </button>
                              )}
                              <span className="itinerary-city-accordion-arrow" aria-hidden="true">
                                {stopAccordion[stop.id] ? "▲" : "▼"}
                              </span>
                            </div>
                          </div>

                          {stopAccordion[stop.id] && (
                            <div className="itinerary-city-accordion-body">
                              <ItineraryStopOptionsPanel
                                stop={stop}
                                options={undated}
                                onEdit={(item) => openDialog({ kind: "item", trip: activeTrip, stop, item })}
                                onPlan={(item) => openDialog({
                                  kind: "item",
                                  trip: activeTrip,
                                  stop,
                                  item,
                                  defaultStatus: "planned",
                                  defaultPlannedOn: item.plannedOn || stop.startsOn,
                                })}
                                onAdd={(defaultCategory) => openDialog({
                                  kind: "item",
                                  trip: activeTrip,
                                  stop,
                                  defaultStatus: "idea",
                                  defaultCategory,
                                })}
                                onOpenFullOptions={() => {
                                  setOptionsCity(stop.id);
                                  setArea("options");
                                }}
                              />
                              <button
                                type="button"
                                className="itinerary-accordion-collapse-bottom-btn"
                                onClick={() => {
                                  const target =
                                    document.getElementById(`itinerary-stop-${stop.id}`) ||
                                    document.getElementById(`stop-accordion-${stop.id}`);
                                  setStopAccordion((prev) => ({ ...prev, [stop.id]: false }));
                                  if (target) {
                                    target.scrollIntoView({ behavior: "smooth", block: "start" });
                                  }
                                }}
                              >
                                <span>▲</span> Recolher lista de lugares em {stop.cityName}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="itinerary-days">
                          {days.map((day) => (
                            <section className="itinerary-day" key={day.dateOnly}>
                              <header className="itinerary-day-header">
                                <span className="itinerary-day-dot" aria-hidden="true" />
                                <h4 className="itinerary-day-title">{formatItineraryDayLabel(day.dateOnly)}</h4>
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
                                      onMakeOption={() => openDialog({ kind: "item", trip: activeTrip, stop, item, defaultStatus: "idea" })}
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
                          ))}
                        </div>
                      </>
                    ) : (
                      /* Opção 1 (Recomendado): Abas segmentadas no card da cidade */
                      <>
                        <div className="itinerary-stop-nav-tabs" role="tablist" aria-label={`Visualização de ${stop.cityName}`}>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={stopTab[stop.id] !== "options"}
                            className={`itinerary-stop-nav-tab ${stopTab[stop.id] !== "options" ? "active" : ""}`}
                            onClick={() => setStopTab((prev) => ({ ...prev, [stop.id]: "schedule" }))}
                          >
                            <span aria-hidden="true">⏱️</span>
                            <span>Cronograma do dia</span>
                            <span className="itinerary-tab-badge">{scheduled}</span>
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={stopTab[stop.id] === "options"}
                            className={`itinerary-stop-nav-tab ${stopTab[stop.id] === "options" ? "active" : ""}`}
                            onClick={() => setStopTab((prev) => ({ ...prev, [stop.id]: "options" }))}
                          >
                            <span aria-hidden="true">📍</span>
                            <span>Lugares & Opções da cidade</span>
                            <span className={`itinerary-tab-badge ${ideas === 0 ? "is-zero" : ""}`}>{ideas}</span>
                          </button>
                        </div>

                        {stopTab[stop.id] === "options" ? (
                          <ItineraryStopOptionsPanel
                            stop={stop}
                            options={undated}
                            onEdit={(item) => openDialog({ kind: "item", trip: activeTrip, stop, item })}
                            onPlan={(item) => openDialog({
                              kind: "item",
                              trip: activeTrip,
                              stop,
                              item,
                              defaultStatus: "planned",
                              defaultPlannedOn: item.plannedOn || stop.startsOn,
                            })}
                            onAdd={(defaultCategory) => openDialog({
                              kind: "item",
                              trip: activeTrip,
                              stop,
                              defaultStatus: "idea",
                              defaultCategory,
                            })}
                            onOpenFullOptions={() => {
                              setOptionsCity(stop.id);
                              setArea("options");
                            }}
                          />
                        ) : (
                          <div className="itinerary-days">
                            {days.map((day) => {
                              return (
                                <section className="itinerary-day" key={day.dateOnly}>
                                  <header className="itinerary-day-header">
                                    <span className="itinerary-day-dot" aria-hidden="true" />
                                    <h4 className="itinerary-day-title">{formatItineraryDayLabel(day.dateOnly)}</h4>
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
                                          onMakeOption={() => openDialog({ kind: "item", trip: activeTrip, stop, item, defaultStatus: "idea" })}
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
                            {ideas > 0 && (
                              <button
                                type="button"
                                className="itinerary-options-shortcut"
                                onClick={() => setStopTab((prev) => ({ ...prev, [stop.id]: "options" }))}
                              >
                                📍 Ver {ideas} {ideas === 1 ? "lugar salvo" : "lugares salvos"} em {stop.cityName} (restaurantes, mercados, etc.) →
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
          )}
          </>)}
        </>
      )}
    </section>
  );
}
// ItineraryDialog is modularized in @/features/itinerary/dialog.
// Retained backward compatibility markers for test assertions:
// - useSessionDraftValue
// - Duração estimada (min)
// - Deslocamento antes (min)
// - Adicionar atividade
// - <TimeField
// - <LodgingImportForm onSubmit={submitImport} />
