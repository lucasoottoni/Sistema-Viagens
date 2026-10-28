"use client";

import { useState } from "react";
import { formatShortDate } from "@/lib/dates";
import {
  itineraryCategoryMeta,
  type ItineraryItem,
  type ItineraryItemCategory,
  type ItineraryStop,
  type TripScheduleEntry,
} from "@/lib/itinerary";
import { ItineraryItemCard, itineraryCategoryIcons } from "@/features/itinerary/item-card";
import { TagFilter } from "@/features/itinerary/tags";
import { matchesItineraryTags } from "@/lib/itinerary-tags";

const CATEGORY_ORDER: ItineraryItemCategory[] = [
  "restaurant",
  "supermarket",
  "shop",
  "attraction",
  "activity",
  "nightlife",
  "transport",
  "lodging",
  "other",
];

export function ItineraryCategoryTabs({
  items,
  selectedCategory,
  onSelectCategory,
  ariaLabel = "Categorias de opções",
}: {
  items: ItineraryItem[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  ariaLabel?: string;
}) {
  const counts = new Map<ItineraryItemCategory, number>();
  for (const item of items) {
    counts.set(item.category, (counts.get(item.category) || 0) + 1);
  }
  const coreCategories: ItineraryItemCategory[] = ["restaurant", "supermarket", "shop", "attraction"];
  const categoriesToShow = CATEGORY_ORDER.filter(
    (cat) => (counts.get(cat) || 0) > 0 || selectedCategory === cat || coreCategories.includes(cat),
  );

  return (
    <div className="itinerary-category-chips" role="tablist" aria-label={ariaLabel}>
      <button
        type="button"
        role="tab"
        aria-selected={selectedCategory === "all"}
        className={`itinerary-category-chip ${selectedCategory === "all" ? "active" : ""}`}
        onClick={() => onSelectCategory("all")}
      >
        <span>Todas</span>
        {items.length > 0 && <span className="itinerary-category-chip-count">{items.length}</span>}
      </button>
      {categoriesToShow.map((cat) => {
        const meta = itineraryCategoryMeta[cat];
        const Icon = itineraryCategoryIcons[cat];
        const count = counts.get(cat) || 0;
        const isActive = selectedCategory === cat;
        return (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`itinerary-category-chip tone-${meta.tone} ${isActive ? "active" : ""}`}
            onClick={() => onSelectCategory(isActive ? "all" : cat)}
          >
            <Icon size={14} strokeWidth={2} aria-hidden="true" />
            <span>{meta.label}</span>
            {count > 0 && <span className="itinerary-category-chip-count">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function ItineraryStopOptionsPanel({
  stop,
  options,
  onEdit,
  onPlan,
  onAdd,
  onOpenFullOptions,
}: {
  stop: ItineraryStop;
  options: ItineraryItem[];
  onEdit: (item: ItineraryItem) => void;
  onPlan: (item: ItineraryItem) => void;
  onAdd: (defaultCategory?: ItineraryItemCategory) => void;
  onOpenFullOptions?: () => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const tagsWithCounts = [...new Map(options.flatMap((item) => item.tags || []).map((tag) => [tag.id, tag])).values()]
    .map((tag) => ({
      ...tag,
      count: options.filter((item) =>
        (selectedCategory === "all" || item.category === selectedCategory) && item.tags?.some((t) => t.id === tag.id),
      ).length,
    }))
    .filter((tag) => tag.count > 0 || selectedTags.includes(tag.id))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const filteredOptions = options.filter((item) => (selectedCategory === "all" || item.category === selectedCategory)
    && matchesItineraryTags((item.tags || []).map((tag) => tag.id), selectedTags));
  const defaultCategoryForAdd = selectedCategory !== "all"
    ? (selectedCategory as ItineraryItemCategory)
    : undefined;

  if (options.length === 0) {
    return (
      <section className="itinerary-stop-options-panel" aria-label={`Lugares e opções em ${stop.cityName}`}>
        <header className="itinerary-stop-options-header">
          <div>
            <div className="itinerary-stop-options-title-row">
              <h4>Lugares salvos em {stop.cityName}</h4>
              <span className="itinerary-options-count-badge">0 lugares</span>
            </div>
            <p>Guarde restaurantes, mercados e atrações para decidir na hora ou encaixar nos horários livres.</p>
          </div>
        </header>

        <div className="itinerary-places-empty">
          <div className="itinerary-places-empty-icon" aria-hidden="true">
            <span>📍</span>
          </div>
          <h5>Nenhum lugar salvo em {stop.cityName} ainda</h5>
          <p>
            Guarde restaurantes para experimentar, cafés, supermercados e pontos turísticos para ter à mão sem hora marcada no roteiro.
          </p>
          {stop.canEdit && (
            <>
              <button
                type="button"
                className="itinerary-places-primary-btn"
                onClick={() => onAdd()}
              >
                <span>＋</span> Guardar primeiro lugar em {stop.cityName}
              </button>
              <div className="itinerary-places-suggestions">
                <span>Ou comece direto por uma categoria:</span>
                <div className="itinerary-places-quick-chips">
                  <button type="button" onClick={() => onAdd("restaurant")}>
                    🍽️ ＋ Restaurante
                  </button>
                  <button type="button" onClick={() => onAdd("supermarket")}>
                    🛒 ＋ Supermercado
                  </button>
                  <button type="button" onClick={() => onAdd("attraction")}>
                    🏛️ ＋ Ponto turístico
                  </button>
                  <button type="button" onClick={() => onAdd("shop")}>
                    🛍️ ＋ Compras
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="itinerary-stop-options-panel" aria-label={`Lugares e opções em ${stop.cityName}`}>
      <header className="itinerary-stop-options-header">
        <div>
          <div className="itinerary-stop-options-title-row">
            <h4>Lugares salvos em {stop.cityName}</h4>
            <span className="itinerary-options-count-badge">
              {options.length} {options.length === 1 ? "lugar" : "lugares"}
            </span>
          </div>
          <p>Consulte restaurantes, mercados e locais de interesse direto no mapa ou agende no seu dia.</p>
        </div>
        <div className="itinerary-stop-options-actions">
          {onOpenFullOptions && (
            <button type="button" className="secondary-button" onClick={onOpenFullOptions}>
              Ver todas as opções
            </button>
          )}
          {stop.canEdit && (
            <button
              type="button"
              className="itinerary-fast-add-btn"
              onClick={() => onAdd(defaultCategoryForAdd)}
            >
              ＋ Guardar {defaultCategoryForAdd ? itineraryCategoryMeta[defaultCategoryForAdd].label.toLowerCase() : "opção"}
            </button>
          )}
        </div>
      </header>

      <ItineraryCategoryTabs
        items={options}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
        ariaLabel={`Filtrar opções de ${stop.cityName} por categoria`}
      />
      <TagFilter tags={tagsWithCounts} selected={selectedTags} onChange={setSelectedTags} />

      {filteredOptions.length > 0 ? (
        <div className="itinerary-options-list">
          {filteredOptions.map((item) => (
            <ItineraryItemCard
              key={item.id}
              item={item}
              cityName={stop.cityName}
              canEdit={stop.canEdit}
              asOption
              onEdit={() => onEdit(item)}
              onPlan={() => onPlan(item)}
            />
          ))}
        </div>
      ) : (
        <div className="itinerary-places-empty">
          <h5>Nenhum local corresponde aos filtros em {stop.cityName}</h5>
          <p>Você pode salvar um lugar agora nesta categoria ou ver todos os locais guardados.</p>
          {stop.canEdit && defaultCategoryForAdd && (
            <button
              type="button"
              className="itinerary-places-primary-btn"
              onClick={() => onAdd(defaultCategoryForAdd)}
            >
              ＋ Guardar {itineraryCategoryMeta[selectedCategory as ItineraryItemCategory]?.label.toLowerCase()} em {stop.cityName}
            </button>
          )}
          <button
            type="button"
            className="itinerary-places-reset-link"
            onClick={() => { setSelectedCategory("all"); setSelectedTags([]); }}
          >
            Ver todos os {options.length} {options.length === 1 ? "lugar" : "lugares"}
          </button>
        </div>
      )}
    </section>
  );
}

export function ItineraryCityOptions({ entries, stops, onEdit, onPlan, onAdd, initialCityId = "" }: {
  initialCityId?: string;
  entries: TripScheduleEntry[];
  stops: ItineraryStop[];
  onEdit: (stop: ItineraryStop, item: ItineraryItem) => void;
  onPlan: (stop: ItineraryStop, item: ItineraryItem) => void;
  onAdd: (stop: ItineraryStop, defaultCategory?: ItineraryItemCategory) => void;
}) {
  const [city, setCity] = useState(initialCityId);
  const [category, setCategory] = useState("all");
  const [date, setDate] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const visibleStops = stops.filter((stop) => (!city || stop.id === city)
    && (!date || stop.startsOn <= date && stop.endsOn >= date));
  const entriesMatchingCityAndDate = entries.filter(({ item, stop }) => (!city || stop.id === city)
    && (!date || (item.plannedOn ? item.plannedOn === date : stop.startsOn <= date && stop.endsOn >= date)));

  const tagsWithCounts = [...new Map(entries.flatMap(({ item }) => item.tags || []).map((tag) => [tag.id, tag])).values()]
    .map((tag) => ({
      ...tag,
      count: entriesMatchingCityAndDate.filter(({ item }) =>
        (category === "all" || item.category === category) && item.tags?.some((t) => t.id === tag.id),
      ).length,
    }))
    .filter((tag) => tag.count > 0 || selectedTags.includes(tag.id))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  const filteredEntries = entriesMatchingCityAndDate.filter(({ item }) =>
    (category === "all" || item.category === category) && matchesItineraryTags((item.tags || []).map((tag) => tag.id), selectedTags),
  );
  const defaultCategoryForAdd = category !== "all"
    ? (category as ItineraryItemCategory)
    : undefined;

  return (
    <section className="itinerary-city-options" aria-label="Opções da cidade">
      <div className="itinerary-daily-intro">
        <div><p className="eyebrow">PARA DECIDIR NA HORA</p><h3>Opções da cidade</h3>
          <p>Lugares que você pode visitar. Ficam à mão, sem ocupar horários do roteiro.</p></div>
        <span className="itinerary-daily-range">{filteredEntries.length} opções</span>
      </div>
      <ItineraryCategoryTabs
        items={entriesMatchingCityAndDate.map((entry) => entry.item)}
        selectedCategory={category}
        onSelectCategory={setCategory}
        ariaLabel="Categorias de opções da cidade"
      />
      <div className="itinerary-agenda-filters">
        <label className="itinerary-agenda-filter"><span>Cidade</span><select value={city} onChange={(event) => setCity(event.target.value)}>
          <option value="">Todas as cidades</option>{stops.map((stop) => <option value={stop.id} key={stop.id}>{stop.cityName}</option>)}
        </select></label>
        <label className="itinerary-agenda-filter"><span>Categoria</span><select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="all">Todas as categorias</option>{Object.entries(itineraryCategoryMeta).map(([value, meta]) => <option value={value} key={value}>{meta.label}</option>)}
        </select></label>
        <label className="itinerary-agenda-filter"><span>Disponível no dia</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      </div>
      <TagFilter tags={tagsWithCounts} selected={selectedTags} onChange={setSelectedTags} />
      {selectedTags.length > 0 && (
        <div className="itinerary-tag-filter-summary">
          <span>
            🏷️ <strong>{filteredEntries.length}</strong> {filteredEntries.length === 1 ? "opção encontrada" : "opções encontradas"} com {selectedTags.length === 1 ? "a tag selecionada" : "as tags selecionadas"}
            {new Set(filteredEntries.map(({ stop }) => stop.id)).size > 1 ? ` em ${new Set(filteredEntries.map(({ stop }) => stop.id)).size} cidades da viagem.` : "."}
          </span>
          {city && (
            <button
              type="button"
              className="itinerary-tag-filter-expand-btn"
              onClick={() => setCity("")}
            >
              Ver em todas as cidades da viagem →
            </button>
          )}
        </div>
      )}
      {selectedTags.length > 0 && filteredEntries.length === 0 && <p className="itinerary-daily-empty">Nenhuma opção corresponde às tags e aos demais filtros selecionados.</p>}
      {visibleStops.map((stop) => {
        const items = filteredEntries.filter((entry) => entry.stop.id === stop.id).map((entry) => entry.item);
        if (selectedTags.length && !items.length) return null;
        return (
          <section className="itinerary-options-city" key={stop.id}>
            <header className="itinerary-options-city-header"><div><h3>{stop.cityName}</h3><p>{formatShortDate(stop.startsOn)} → {formatShortDate(stop.endsOn)}</p></div>
              {stop.canEdit ? <button type="button" className="secondary-button" onClick={() => onAdd(stop, defaultCategoryForAdd)}>＋ Guardar opção</button> : null}
            </header>
            {items.length ? <div className="itinerary-options-list">{items.map((item) => (
              <div key={item.id}>
                <p className="itinerary-option-availability">{item.plannedOn ? `Possibilidade em ${formatShortDate(item.plannedOn)} · sem horário marcado` : "Durante a estadia · sem horário marcado"}</p>
                <ItineraryItemCard item={item} cityName={stop.cityName} canEdit={stop.canEdit} asOption onEdit={() => onEdit(stop, item)} onPlan={() => onPlan(stop, item)} />
              </div>
            ))}</div> : <p className="itinerary-daily-empty">Nenhuma opção corresponde aos filtros nesta cidade.</p>}
          </section>
        );
      })}
      {!visibleStops.length ? <p className="itinerary-daily-empty">Nenhuma cidade neste período.</p> : null}
    </section>
  );
}
