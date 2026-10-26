import { formatLongDate, formatShortDate } from "@/lib/dates";
import {
  analyzeItineraryDay,
  groupTripSchedule,
  itineraryCategoryMeta,
  type ItineraryAgendaCategory,
  type ItineraryAgendaOrder,
  type ItineraryItem,
  type ItineraryItemCategory,
  type ItineraryStop,
  type ItineraryTrip,
} from "@/lib/itinerary";
import { ItineraryItemCard } from "@/features/itinerary/item-card";

export function formatItineraryDayLabel(dateOnly: string) {
  if (!dateOnly) return "Ideias sem data";
  const weekday = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${dateOnly}T12:00:00Z`));
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${formatLongDate(dateOnly)}`;
}

export function ItineraryDailyAgenda({
  days,
  undated,
  trip,
  allDays,
  categoryFilter,
  setCategoryFilter,
  dateFilter,
  setDateFilter,
  order,
  setOrder,
  onEdit,
  onMakeOption,
}: {
  days: ReturnType<typeof groupTripSchedule>["days"];
  undated: ReturnType<typeof groupTripSchedule>["undated"];
  trip: ItineraryTrip;
  allDays: ReturnType<typeof groupTripSchedule>["days"];
  categoryFilter: ItineraryAgendaCategory;
  setCategoryFilter: (value: ItineraryAgendaCategory) => void;
  dateFilter: string;
  setDateFilter: (value: string) => void;
  order: ItineraryAgendaOrder;
  setOrder: (value: ItineraryAgendaOrder) => void;
  onEdit: (stop: ItineraryStop, item?: ItineraryItem, plannedOn?: string) => void;
  onMakeOption?: (stop: ItineraryStop, item: ItineraryItem) => void;
}) {
  return (
    <div className="itinerary-daily-agenda">
      <div className="itinerary-daily-intro">
        <div>
          <p className="eyebrow">AGENDA DA VIAGEM</p>
          <h3>Todos os dias, em ordem</h3>
          <p>As atividades de cidades diferentes aparecem juntas para facilitar deslocamentos e trocas de hospedagem.</p>
        </div>
        <span className="itinerary-daily-range">{formatShortDate(trip.startsOn)} → {formatShortDate(trip.endsOn)}</span>
      </div>
      <div className="itinerary-agenda-filters" aria-label="Filtros da agenda">
        <label className="itinerary-agenda-filter">
          <span>Categoria</span>
          <select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value as ItineraryAgendaCategory)}
          >
            <option value="all">Todas as categorias</option>
            {(Object.entries(itineraryCategoryMeta) as [ItineraryItemCategory, (typeof itineraryCategoryMeta)[ItineraryItemCategory]][]).map(([value, meta]) => (
              <option key={value} value={value}>{meta.label}</option>
            ))}
          </select>
        </label>
        <label className="itinerary-agenda-filter">
          <span>Data</span>
          <select value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}>
            <option value="">Todos os dias</option>
            {allDays.map((day) => (
              <option key={day.dateOnly} value={day.dateOnly}>{formatItineraryDayLabel(day.dateOnly)}</option>
            ))}
          </select>
        </label>
        <div className="itinerary-agenda-order" role="group" aria-label="Ordenação da agenda">
          <button
            type="button"
            className={order === "asc" ? "active" : ""}
            aria-pressed={order === "asc"}
            onClick={() => setOrder("asc")}
          >
            Mais cedo
          </button>
          <button
            type="button"
            className={order === "desc" ? "active" : ""}
            aria-pressed={order === "desc"}
            onClick={() => setOrder("desc")}
          >
            Mais tarde
          </button>
        </div>
      </div>
      <div className="itinerary-daily-days">
        {days.map((day) => (
          <section className="itinerary-daily-day" key={day.dateOnly}>
            {(() => {
              const warnings = analyzeItineraryDay(day.entries, day.dateOnly);
              return warnings.length ? (
                <div className="itinerary-schedule-warnings" role="status">
                  {warnings.map((warning) => (
                    <p className={`itinerary-schedule-warning ${warning.kind}`} key={`${warning.kind}:${warning.itemIds.join("-")}`}>
                      <span aria-hidden="true">!</span>{warning.message}
                    </p>
                  ))}
                </div>
              ) : null;
            })()}
            <header className="itinerary-daily-day-header">
              <span className="itinerary-day-dot" aria-hidden="true" />
              <h4>{formatItineraryDayLabel(day.dateOnly)}</h4>
              <span className="itinerary-day-count">
                {day.entries.length === 0
                  ? "Livre"
                  : `${day.entries.length} ${day.entries.length === 1 ? "atividade" : "atividades"}`}
              </span>
            </header>
            {day.entries.length ? (
              <div className="itinerary-daily-items">
                {day.entries.map(({ item, stop }) => (
                  <div className="itinerary-daily-entry" key={`${day.dateOnly}:${stop.id}:${item.id}`}>
                    <div className="itinerary-daily-city">
                      <span>{stop.cityName}</span>
                      <small>{stop.region || stop.country || "Etapa da viagem"}</small>
                    </div>
                    <ItineraryItemCard
                      item={item}
                      cityName={stop.cityName}
                      dateOnly={day.dateOnly}
                      canEdit={stop.canEdit}
                      onEdit={() => onEdit(stop, item)}
                      onMakeOption={onMakeOption ? () => onMakeOption(stop, item) : undefined}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="itinerary-daily-empty">Nenhuma atividade agendada.</p>
            )}
          </section>
        ))}
      </div>
      {undated.length > 0 && (
        <section className="itinerary-daily-day itinerary-daily-ideas">
          <header className="itinerary-daily-day-header">
            <span className="itinerary-day-dot idea" aria-hidden="true" />
            <h4>Ideias sem data</h4>
            <span className="itinerary-day-count">{undated.length}</span>
          </header>
          <div className="itinerary-daily-items">
            {undated.map(({ item, stop }) => (
              <div className="itinerary-daily-entry" key={`undated:${stop.id}:${item.id}`}>
                <div className="itinerary-daily-city">
                  <span>{stop.cityName}</span>
                  <small>Sem data definida</small>
                </div>
                <ItineraryItemCard
                  item={item}
                  cityName={stop.cityName}
                  canEdit={stop.canEdit}
                  onEdit={() => onEdit(stop, item)}
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
