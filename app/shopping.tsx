"use client";

import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  centsToInputValue,
  formatMoneyCents,
  normalizeShoppingCurrency,
  parseMoneyToCents,
  shoppingCurrencyMeta,
  type ShoppingCurrency,
} from "@/lib/money";
import {
  calculatePurchaseBy,
  coerceShoppingCurrency,
  shoppingCategories,
  shoppingPriorityMeta,
  shoppingStatusMeta,
  validateShoppingDraft,
  validateShoppingSourceCurrency,
  type ShoppingImage,
  type ShoppingItem,
  type ShoppingItemDraft,
  type ShoppingList,
  type ShoppingSource,
  type ShoppingSourceType,
  type ShoppingStatus,
} from "@/lib/shopping";
import { explainAppError } from "@/lib/validation";
import { useDialogFocus } from "@/lib/use-dialog-focus";

type ShoppingTrip = {
  id: string;
  title: string;
  destination: string;
  dates: string;
  startsOn: string;
  endsOn: string;
  canEdit: boolean;
};

export type ShoppingDialogState =
  | { kind: "list"; trip: ShoppingTrip }
  | { kind: "item"; trip: ShoppingTrip; list: ShoppingList; item?: ShoppingItem }
  | { kind: "source"; trip: ShoppingTrip; list: ShoppingList; item: ShoppingItem; source?: ShoppingSource };

function CurrencyToggle({
  name,
  value,
  onChange,
  ariaLabel,
}: {
  name: string;
  value: ShoppingCurrency;
  onChange: (currency: ShoppingCurrency) => void;
  ariaLabel: string;
}) {
  return (
    <div className="shopping-currency-toggle" role="group" aria-label={ariaLabel}>
      <input type="hidden" name={name} value={value} />
      {(Object.keys(shoppingCurrencyMeta) as ShoppingCurrency[]).map((code) => {
        const meta = shoppingCurrencyMeta[code];
        return (
          <button
            key={code}
            type="button"
            className={value === code ? "active" : ""}
            aria-pressed={value === code}
            onClick={() => onChange(code)}
          >
            {meta.shortLabel}
          </button>
        );
      })}
    </div>
  );
}

/** Single price input with currency affix (currency chosen once at form level). */
function PriceInput({
  label,
  name,
  defaultCents,
  currency,
}: {
  label: string;
  name: string;
  defaultCents?: number | null;
  currency: ShoppingCurrency;
}) {
  const meta = shoppingCurrencyMeta[currency];
  return (
    <label className="shopping-price-field">
      <span>{label}</span>
      <span className="shopping-price-control">
        <span className="shopping-price-affix" aria-hidden="true">{meta.shortLabel}</span>
        <input
          name={name}
          inputMode="decimal"
          defaultValue={centsToInputValue(defaultCents)}
          placeholder="0,00"
          aria-label={`${label} em ${meta.label}`}
        />
      </span>
    </label>
  );
}

function shortDate(value: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`)).replace(".", "");
}

function categoryLabel(value: string) {
  return shoppingCategories.find(([key]) => key === value)?.[1] || "Outros";
}

function sourceSummary(source: ShoppingSource) {
  if (source.sourceType === "online") {
    return [source.storeName, source.deliveryDestination].filter(Boolean).join(" · ") || "Compra online";
  }
  return [source.storeName, source.cityName].filter(Boolean).join(" · ") || "Loja física";
}

function sourceLabel(source: ShoppingSource) {
  if (source.sourceType === "online") {
    return source.storeName.trim() || "Compra online";
  }
  return [source.storeName, source.cityName].filter(Boolean).join(" · ") || "Loja física";
}

/** Primary outbound link for a purchase option: product page (online) or map (physical). */
function sourcePrimaryUrl(source: ShoppingSource) {
  if (source.sourceType === "online" && source.productUrl) return source.productUrl;
  if (source.sourceType === "physical" && source.mapUrl) return source.mapUrl;
  return "";
}

function orderedSources(sources: ShoppingSource[]) {
  return [...sources].sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred));
}

function ShoppingSourceChip({
  source,
  canEdit,
  onEdit,
}: {
  source: ShoppingSource;
  canEdit?: boolean;
  onEdit?: () => void;
}) {
  const href = sourcePrimaryUrl(source);
  const isOnline = source.sourceType === "online";
  const label = sourceLabel(source);
  const price = source.observedPriceCents !== null
    ? formatMoneyCents(source.observedPriceCents, source.currency)
    : "";
  const className = [
    "shopping-source-chip",
    source.isPreferred ? "preferred" : "",
    href ? "is-link" : "",
  ].filter(Boolean).join(" ");

  const body = (
    <>
      <span className="shopping-source-chip-icon" aria-hidden="true">
        {isOnline ? "↗" : "⌖"}
      </span>
      <span className="shopping-source-chip-text">
        <span className="shopping-source-chip-name">{label}</span>
        {price && <span className="shopping-source-chip-price">{price}</span>}
      </span>
      {source.isPreferred && (
        <span className="shopping-source-chip-preferred" title="Opção preferida">
          Preferida
        </span>
      )}
    </>
  );

  return (
    <div className="shopping-source-chip-wrap">
      {href ? (
        <a
          className={className}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={`${isOnline ? "Abrir produto em" : "Ver mapa de"} ${label}${price ? ` · ${price}` : ""}`}
          aria-label={`${isOnline ? "Abrir produto em" : "Ver mapa de"} ${label}${price ? `, ${price}` : ""}${source.isPreferred ? " (preferida)" : ""}`}
        >
          {body}
        </a>
      ) : (
        <span
          className={className}
          title={source.isPreferred ? "Opção preferida · sem link cadastrado" : "Sem link cadastrado"}
        >
          {body}
        </span>
      )}
      {canEdit && onEdit && (
        <button
          type="button"
          className="shopping-source-edit"
          onClick={onEdit}
          aria-label={`Editar opção ${label}`}
        >
          Editar
        </button>
      )}
    </div>
  );
}

function orderedImages(images: ShoppingImage[]) {
  return [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.position - b.position);
}

function ShoppingImageLightbox({
  images,
  itemTitle,
  initialIndex,
  onClose,
}: {
  images: ShoppingImage[];
  itemTitle: string;
  initialIndex: number;
  onClose: () => void;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const viewable = useMemo(
    () => images.filter((image) => Boolean(image.signedUrl)),
    [images],
  );
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(viewable.length - 1, 0)),
  );
  const current = viewable[index] || viewable[0];
  const hasMultiple = viewable.length > 1;
  useDialogFocus(dialogRef, current?.id || false);

  useEffect(() => {
    const previousBody = document.body.style.overflow;
    const previousHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBody;
      document.documentElement.style.overflow = previousHtml;
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (!hasMultiple) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setIndex((value) => (value + 1) % viewable.length);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setIndex((value) => (value - 1 + viewable.length) % viewable.length);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasMultiple, onClose, viewable.length]);

  if (!current?.signedUrl) return null;

  return (
    <div
      className="shopping-lightbox-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="shopping-lightbox"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="shopping-lightbox-header">
          <div>
            <p className="eyebrow">REFERÊNCIA VISUAL</p>
            <h2 id={titleId}>{itemTitle}</h2>
            {hasMultiple && (
              <p className="shopping-lightbox-count" aria-live="polite">
                {index + 1} de {viewable.length}
              </p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            className="shopping-lightbox-close"
            onClick={onClose}
            aria-label="Fechar imagem"
          >
            ×
          </button>
        </header>

        <div className="shopping-lightbox-stage">
          {hasMultiple && (
            <button
              type="button"
              className="shopping-lightbox-nav prev"
              onClick={() => setIndex((value) => (value - 1 + viewable.length) % viewable.length)}
              aria-label="Imagem anterior"
            >
              ‹
            </button>
          )}
          {/* Signed private URLs are short-lived and do not benefit from Next's public image cache. */}
          <img // eslint-disable-line @next/next/no-img-element
            src={current.signedUrl}
            alt={`Foto de referência de ${itemTitle}`}
            className="shopping-lightbox-image"
          />
          {hasMultiple && (
            <button
              type="button"
              className="shopping-lightbox-nav next"
              onClick={() => setIndex((value) => (value + 1) % viewable.length)}
              aria-label="Próxima imagem"
            >
              ›
            </button>
          )}
        </div>

        {hasMultiple && (
          <div className="shopping-lightbox-thumbs" role="group" aria-label="Miniaturas">
            {viewable.map((image, thumbIndex) => (
              <button
                key={image.id}
                type="button"
                aria-current={thumbIndex === index ? "true" : undefined}
                className={`shopping-lightbox-thumb ${thumbIndex === index ? "active" : ""}`}
                onClick={() => setIndex(thumbIndex)}
                aria-label={`Ver imagem ${thumbIndex + 1}`}
              >
                <img src={image.signedUrl} alt="" /> {/* eslint-disable-line @next/next/no-img-element */}
              </button>
            ))}
          </div>
        )}

        <p className="shopping-lightbox-hint">
          {hasMultiple
            ? "Use as setas ← → · clique fora ou pressione Esc para fechar"
            : "Clique fora ou pressione Esc para fechar"}
        </p>
      </div>
    </div>
  );
}

function ShoppingItemCard({
  item,
  list,
  canEdit,
  edit,
  addSource,
  editSource,
  markPurchased,
  registerCost,
}: {
  item: ShoppingItem;
  list: ShoppingList;
  canEdit: boolean;
  edit: () => void;
  addSource: () => void;
  editSource: (source: ShoppingSource) => void;
  markPurchased: () => void;
  registerCost: () => void;
}) {
  const status = shoppingStatusMeta[item.status];
  const priority = shoppingPriorityMeta[item.priority];
  const images = useMemo(() => orderedImages(item.images), [item.images]);
  const viewableImages = useMemo(
    () => images.filter((image) => Boolean(image.signedUrl)),
    [images],
  );
  const mainImage = viewableImages.find((image) => image.isPrimary) || viewableImages[0];
  const preferredSource = item.sources.find((source) => source.isPreferred) || item.sources[0];
  const purchaseBy = preferredSource?.purchaseBy;
  const purchaseDeadlinePassed = purchaseBy && purchaseBy < new Date().toISOString().slice(0, 10);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const mediaTriggerRef = useRef<HTMLButtonElement>(null);

  function closeLightbox() {
    setLightboxOpen(false);
    requestAnimationFrame(() => mediaTriggerRef.current?.focus());
  }

  return (
    <article className={`shopping-item-card ${item.status === "purchased" ? "purchased" : ""}`}>
      <div className="shopping-item-media">
        {mainImage?.signedUrl ? (
          <button
            ref={mediaTriggerRef}
            type="button"
            className="shopping-item-media-trigger"
            onClick={() => setLightboxOpen(true)}
            aria-label={`Ampliar foto de ${item.title}`}
            aria-haspopup="dialog"
          >
            {/* Signed private URLs are short-lived and do not benefit from Next's public image cache. */}
            <img src={mainImage.signedUrl} alt="" /> {/* eslint-disable-line @next/next/no-img-element */}
            <span className="shopping-item-media-zoom" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.3-4.3" />
                <path d="M11 8v6M8 11h6" />
              </svg>
            </span>
            {viewableImages.length > 1 && (
              <span className="shopping-item-media-count">{viewableImages.length}</span>
            )}
          </button>
        ) : (
          <span aria-hidden="true">◇</span>
        )}
      </div>
      {lightboxOpen && mainImage?.signedUrl && (
        <ShoppingImageLightbox
          images={viewableImages}
          itemTitle={item.title}
          initialIndex={Math.max(0, viewableImages.findIndex((image) => image.id === mainImage.id))}
          onClose={closeLightbox}
        />
      )}
      <div className="shopping-item-content">
        <div className="shopping-item-topline">
          <span className="shopping-list-badge">{list.title}</span>
          <span className={`shopping-status ${status.tone}`}>{status.label}</span>
          <span className={`shopping-priority ${item.priority}`}>{priority.icon} {priority.label}</span>
        </div>
        <h3>{item.title}</h3>
        <p className="shopping-item-specs">
          {[item.brand, item.model, item.size && `Tam. ${item.size}`, item.color, item.recipient && `Para ${item.recipient}`]
            .filter(Boolean).join(" · ") || categoryLabel(item.category)}
        </p>
        {item.description && <p className="shopping-item-description">{item.description}</p>}
        <div className="shopping-item-meta">
          <span><small>Quantidade</small><strong>{item.quantity.toLocaleString("pt-BR")}</strong></span>
          <span>
            <small>Preço-alvo</small>
            <strong>{formatMoneyCents(item.targetPriceCents, item.currency)}</strong>
          </span>
          <span><small>Onde comprar</small><strong>{preferredSource ? sourceSummary(preferredSource) : "A definir"}</strong></span>
        </div>
        {purchaseBy && item.status !== "purchased" && (
          <div className={`shopping-deadline ${purchaseDeadlinePassed ? "late" : ""}`}>
            <span aria-hidden="true">⏱</span>
            <div>
              <strong>{purchaseDeadlinePassed ? "Prazo de compra passou" : `Comprar até ${shortDate(purchaseBy)}`}</strong>
              <small>
                {preferredSource.deliverBy
                  ? `para entregar até ${shortDate(preferredSource.deliverBy)}`
                  : "prazo calculado com frete e margem de segurança"}
              </small>
            </div>
          </div>
        )}
        {item.sources.length > 0 && (
          <div className="shopping-sources" role="list" aria-label="Opções de compra">
            {orderedSources(item.sources).map((source) => (
              <div key={source.id} className="shopping-source-row" role="listitem">
                <ShoppingSourceChip
                  source={source}
                  canEdit={canEdit}
                  onEdit={() => editSource(source)}
                />
                {source.trackingUrl && (
                  <a
                    className="shopping-source-tracking"
                    href={source.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Rastrear pedido em ${sourceLabel(source)}`}
                  >
                    Rastrear ↗
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="shopping-item-actions">
          {canEdit && <button type="button" onClick={addSource}>+ Opção</button>}
          {canEdit && <button type="button" onClick={edit}>Editar item</button>}
          {canEdit && item.status !== "purchased" && <button type="button" className="shopping-buy-button" onClick={markPurchased}>✓ Comprei</button>}
          {item.status === "purchased" && (
            <button
              type="button"
              className="shopping-cost-button"
              onClick={() => {
                const itemCurrency = coerceShoppingCurrency(item.currency);
                const sourceCurrency = preferredSource
                  ? coerceShoppingCurrency(preferredSource.currency)
                  : itemCurrency;
                const hasUsd = itemCurrency === "USD" || sourceCurrency === "USD";
                if (hasUsd) {
                  const confirmed = window.confirm(
                    "Este item tem valores em dólar (US$). O cadastro de custos da viagem é em reais (R$).\n\nInforme o valor em BRL no formulário de custos — não copie o número em dólar como se fosse real.\n\nContinuar?",
                  );
                  if (!confirmed) return;
                }
                registerCost();
              }}
            >
              Registrar em custos
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function ShoppingView({
  trips,
  lists,
  selectedTripId,
  setSelectedTripId,
  openDialog,
  markPurchased,
  registerCost,
}: {
  trips: ShoppingTrip[];
  lists: ShoppingList[];
  selectedTripId: string;
  setSelectedTripId: (tripId: string) => void;
  openDialog: (dialog: ShoppingDialogState) => void;
  markPurchased: (item: ShoppingItem) => void;
  registerCost: (tripId: string) => void;
}) {
  const [selectedListId, setSelectedListId] = useState("all");
  const [statusFilter, setStatusFilter] = useState<ShoppingStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [renderedAt] = useState(() => Date.now());

  useEffect(() => {
    if (trips.length && (!selectedTripId || !trips.some((trip) => trip.id === selectedTripId))) {
      setSelectedTripId(trips[0].id);
    }
  }, [selectedTripId, setSelectedTripId, trips]);

  const activeTrip = trips.find((trip) => trip.id === selectedTripId) || trips[0] || null;
  const tripLists = useMemo(
    () => activeTrip ? lists.filter((list) => list.tripId === activeTrip.id) : [],
    [activeTrip, lists],
  );
  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("pt-BR");
    return tripLists.flatMap((list) => list.items.map((item) => ({ item, list })))
      .filter(({ list }) => selectedListId === "all" || list.id === selectedListId)
      .filter(({ item }) => statusFilter === "all" || item.status === statusFilter)
      .filter(({ item }) => !normalizedQuery || [
        item.title,
        item.brand,
        item.model,
        item.recipient,
        item.sources.map(sourceSummary).join(" "),
      ].join(" ").toLocaleLowerCase("pt-BR").includes(normalizedQuery))
      .sort((a, b) => {
        const priorityOrder = { essential: 0, high: 1, medium: 2, low: 3 };
        return priorityOrder[a.item.priority] - priorityOrder[b.item.priority]
          || a.item.position - b.item.position
          || a.item.title.localeCompare(b.item.title, "pt-BR");
      });
  }, [query, selectedListId, statusFilter, tripLists]);

  if (!activeTrip) {
    return (
      <section className="empty-dashboard">
        <div className="empty-route" aria-hidden="true"><span /><i /><b /></div>
        <p className="eyebrow">PRIMEIRO O DESTINO</p>
        <h2>Crie uma viagem<br />para começar sua lista.</h2>
        <p>Cada lista de compras fica vinculada às datas e aos lugares da viagem.</p>
      </section>
    );
  }

  const total = tripLists.reduce((sum, list) => sum + list.items.length, 0);
  const purchased = tripLists.reduce((sum, list) => sum + list.items.filter((item) => item.status === "purchased").length, 0);
  const urgent = tripLists.flatMap((list) => list.items).filter((item) => {
    const deadline = item.sources.find((source) => source.isPreferred)?.purchaseBy || item.sources[0]?.purchaseBy;
    if (!deadline || item.status === "purchased" || item.status === "skipped") return false;
    const days = Math.ceil((new Date(`${deadline}T12:00:00Z`).getTime() - renderedAt) / 86400000);
    return days <= 7;
  });

  return (
    <section className="content-view shopping-view">
      <div className="trip-selector-pills-bar" role="tablist" aria-label="Viagem da lista de compras">
        {trips.map((trip) => {
          const isSelected = activeTrip.id === trip.id;
          const itemCount = lists
            .filter((list) => list.tripId === trip.id)
            .reduce((sum, list) => sum + list.items.length, 0);
          return (
            <button
              key={trip.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`trip-chip ${isSelected ? "active" : ""}`}
              onClick={() => {
                setSelectedTripId(trip.id);
                setSelectedListId("all");
              }}
            >
              <div className="trip-chip-content">
                <span className="trip-chip-title">{trip.title}</span>
                <small className="trip-chip-meta">
                  {trip.destination} · {trip.dates}
                </small>
              </div>
              <span className="trip-chip-badge">{itemCount}</span>
            </button>
          );
        })}
      </div>

      <div className="shopping-summary">
        <div>
          <p className="eyebrow">CHECKLIST DA VIAGEM</p>
          <h2>Compras planejadas, sem correria.</h2>
          <p>Compare lojas online e físicas, acompanhe prazos de entrega e leve as referências no celular.</p>
        </div>
        <div className="shopping-summary-metrics">
          <span><strong>{total}</strong><small>itens</small></span>
          <span><strong>{purchased}</strong><small>comprados</small></span>
          <span><strong>{urgent.length}</strong><small>pedem atenção</small></span>
        </div>
        {activeTrip.canEdit && (
          <div className="shopping-summary-actions">
            <button className="secondary-button" onClick={() => openDialog({ kind: "list", trip: activeTrip })}>+ Nova lista</button>
            <button
              className="primary-button"
              disabled={!tripLists.length}
              onClick={() => openDialog({ kind: "item", trip: activeTrip, list: tripLists.find((list) => list.id === selectedListId) || tripLists[0] })}
            >
              ＋ Novo item
            </button>
          </div>
        )}
      </div>

      {urgent.length > 0 && (
        <div className="shopping-alert">
          <span aria-hidden="true">⏱</span>
          <div><strong>{urgent.length === 1 ? "1 compra com prazo próximo" : `${urgent.length} compras com prazo próximo`}</strong><p>Confira o frete e compre a tempo de receber durante a viagem.</p></div>
        </div>
      )}

      <div className="shopping-toolbar">
        <div className="shopping-list-tabs">
          <button className={selectedListId === "all" ? "active" : ""} onClick={() => setSelectedListId("all")}>Todas <span>{total}</span></button>
          {tripLists.map((list) => (
            <button key={list.id} className={selectedListId === list.id ? "active" : ""} onClick={() => setSelectedListId(list.id)}>
              {list.title} <span>{list.items.length}</span>
            </button>
          ))}
        </div>
        <div className="shopping-filters">
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as ShoppingStatus | "all")} aria-label="Filtrar por status">
            <option value="all">Todos os status</option>
            {Object.entries(shoppingStatusMeta).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
          </select>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar item, loja ou pessoa" aria-label="Buscar compras" />
        </div>
      </div>

      {!tripLists.length ? (
        <div className="shopping-empty">
          <span aria-hidden="true">◇</span>
          <h3>Crie sua primeira lista</h3>
          <p>Separe eletrônicos, presentes, roupas ou qualquer outro grupo que faça sentido para a viagem.</p>
          {activeTrip.canEdit && <button className="primary-button" onClick={() => openDialog({ kind: "list", trip: activeTrip })}>＋ Criar lista</button>}
        </div>
      ) : visibleItems.length ? (
        <div className="shopping-items">
          {visibleItems.map(({ item, list }) => (
            <ShoppingItemCard
              key={item.id}
              item={item}
              list={list}
              canEdit={list.canEdit}
              edit={() => openDialog({ kind: "item", trip: activeTrip, list, item })}
              addSource={() => openDialog({ kind: "source", trip: activeTrip, list, item })}
              editSource={(source) => openDialog({ kind: "source", trip: activeTrip, list, item, source })}
              markPurchased={() => markPurchased(item)}
              registerCost={() => registerCost(activeTrip.id)}
            />
          ))}
        </div>
      ) : (
        <div className="shopping-empty compact"><h3>Nenhum item encontrado</h3><p>Ajuste os filtros ou cadastre uma nova compra.</p></div>
      )}
    </section>
  );
}

function SourceFields({
  sourceType,
  initial,
  currency,
}: {
  sourceType: ShoppingSourceType;
  initial?: ShoppingSource;
  currency: ShoppingCurrency;
}) {
  const purchaseBy = calculatePurchaseBy(
    initial?.deliverBy || "",
    initial?.estimatedDeliveryDays ?? null,
    initial?.bufferDays ?? 2,
  );

  return (
    <fieldset className="shopping-source-fields">
      <legend>{sourceType === "online" ? "Compra e entrega online" : "Loja física"}</legend>
      <div className="form-grid">
        <label>Loja<input name="storeName" defaultValue={initial?.storeName} placeholder="Amazon, Best Buy, outlet…" /></label>
        <PriceInput
          label="Preço observado"
          name="observedPrice"
          defaultCents={initial?.observedPriceCents}
          currency={currency}
        />
      </div>
      {sourceType === "online" ? (
        <>
          <label>Link do produto<input name="productUrl" type="url" defaultValue={initial?.productUrl} placeholder="https://…" /></label>
          <div className="form-grid">
            <label>Entregar em<input name="deliveryDestination" defaultValue={initial?.deliveryDestination} placeholder="Hotel, locker, endereço…" /></label>
            <label>Hotel/local confirma recebimento?
              <select name="acceptsPackagesConfirmed" defaultValue={initial?.acceptsPackagesConfirmed === true ? "yes" : initial?.acceptsPackagesConfirmed === false ? "no" : ""}>
                <option value="">Ainda não confirmei</option><option value="yes">Sim</option><option value="no">Não</option>
              </select>
            </label>
          </div>
          <div className="form-grid three">
            <label>Recebe a partir de<input name="acceptanceFrom" type="date" defaultValue={initial?.acceptanceFrom} /></label>
            <label>Entregar até<input name="deliverBy" type="date" defaultValue={initial?.deliverBy} /></label>
            <label>Frete estimado (dias)<input name="estimatedDeliveryDays" type="number" min="0" max="365" defaultValue={initial?.estimatedDeliveryDays ?? ""} /></label>
          </div>
          <div className="form-grid three">
            <label>Margem de segurança<input name="bufferDays" type="number" min="0" max="60" defaultValue={initial?.bufferDays ?? 2} /></label>
            <label>Lembrar em<input name="reminderOn" type="date" defaultValue={initial?.reminderOn || purchaseBy} /></label>
            <label>Código de rastreio<input name="trackingCode" defaultValue={initial?.trackingCode} /></label>
          </div>
          <label>Link de rastreio<input name="trackingUrl" type="url" defaultValue={initial?.trackingUrl} placeholder="https://…" /></label>
        </>
      ) : (
        <>
          <div className="form-grid">
            <label>Cidade<input name="cityName" defaultValue={initial?.cityName} /></label>
            <label>Data para visitar<input name="visitOn" type="date" defaultValue={initial?.visitOn} /></label>
          </div>
          <label>Endereço<input name="address" defaultValue={initial?.address} /></label>
          <label>Link do Google Maps<input name="mapUrl" type="url" defaultValue={initial?.mapUrl} placeholder="https://maps.google.com/…" /></label>
          <div className="form-grid">
            <label>Horários<textarea name="openingHours" defaultValue={initial?.openingHours} rows={2} /></label>
            <label>Disponibilidade<textarea name="availability" defaultValue={initial?.availability} rows={2} placeholder="Em estoque, confirmar antes…" /></label>
          </div>
        </>
      )}
      <label>Observações desta opção<textarea name="sourceNotes" defaultValue={initial?.notes} rows={2} /></label>
      <label className="shopping-switch">
        <input name="isPreferred" type="checkbox" role="switch" defaultChecked={initial?.isPreferred ?? true} />
        <span className="shopping-switch-track" aria-hidden="true"><span /></span>
        <span className="shopping-switch-copy">
          <strong>Opção preferida</strong>
          <small>Usar esta loja como principal nos cards e nos alertas de prazo.</small>
        </span>
      </label>
    </fieldset>
  );
}

function formSource(
  form: FormData,
  sourceType: ShoppingSourceType,
  currency: ShoppingCurrency,
): Omit<ShoppingSource, "id" | "itemId" | "purchaseBy"> {
  const nullableNumber = (name: string) => {
    const value = String(form.get(name) || "");
    return value === "" ? null : Number(value);
  };
  const optionalMoney = (name: string, label: string) => {
    const raw = String(form.get(name) || "").trim();
    if (!raw) return null;
    const cents = parseMoneyToCents(raw);
    if (cents === null || cents < 0) throw new Error(`${label}: informe um valor válido e não negativo.`);
    return cents;
  };
  const accepts = String(form.get("acceptsPackagesConfirmed") || "");
  return {
    sourceType,
    isPreferred: form.get("isPreferred") === "on",
    storeName: String(form.get("storeName") || "").trim(),
    productUrl: sourceType === "online" ? String(form.get("productUrl") || "").trim() : "",
    cityName: sourceType === "physical" ? String(form.get("cityName") || "").trim() : "",
    address: sourceType === "physical" ? String(form.get("address") || "").trim() : "",
    mapUrl: sourceType === "physical" ? String(form.get("mapUrl") || "").trim() : "",
    openingHours: sourceType === "physical" ? String(form.get("openingHours") || "").trim() : "",
    observedPriceCents: optionalMoney("observedPrice", "Preço observado"),
    currency: normalizeShoppingCurrency(currency),
    availability: sourceType === "physical" ? String(form.get("availability") || "").trim() : "",
    visitOn: sourceType === "physical" ? String(form.get("visitOn") || "") : "",
    deliveryDestination: sourceType === "online" ? String(form.get("deliveryDestination") || "").trim() : "",
    acceptsPackagesConfirmed: sourceType === "online" ? (accepts === "yes" ? true : accepts === "no" ? false : null) : null,
    acceptanceFrom: sourceType === "online" ? String(form.get("acceptanceFrom") || "") : "",
    deliverBy: sourceType === "online" ? String(form.get("deliverBy") || "") : "",
    estimatedDeliveryDays: sourceType === "online" ? nullableNumber("estimatedDeliveryDays") : null,
    bufferDays: sourceType === "online" ? Number(form.get("bufferDays") || 2) : 2,
    reminderOn: sourceType === "online" ? String(form.get("reminderOn") || "") : "",
    trackingCode: sourceType === "online" ? String(form.get("trackingCode") || "").trim() : "",
    trackingUrl: sourceType === "online" ? String(form.get("trackingUrl") || "").trim() : "",
    notes: String(form.get("sourceNotes") || "").trim(),
  };
}

export function ShoppingDialog({
  dialog,
  trips,
  lists,
  close,
  openDialog,
  saveList,
  saveItem,
  saveSource,
  deleteItem,
  deleteSource,
}: {
  dialog: ShoppingDialogState;
  trips: ShoppingTrip[];
  lists: ShoppingList[];
  close: () => void;
  openDialog: (next: ShoppingDialogState) => void;
  saveList: (tripId: string, title: string, notes: string) => Promise<void>;
  saveItem: (draft: ShoppingItemDraft, item?: ShoppingItem) => Promise<void>;
  saveSource: (
    item: ShoppingItem,
    source: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">,
    editingSource?: ShoppingSource,
  ) => Promise<void>;
  deleteItem?: (item: ShoppingItem) => Promise<void>;
  deleteSource?: (source: ShoppingSource) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const editingSource = dialog.kind === "source" ? dialog.source : undefined;
  const item = dialog.kind === "item" ? dialog.item : undefined;
  const isEditingItem = dialog.kind === "item" && Boolean(item);
  const isCreatingItem = dialog.kind === "item" && !item;
  const dialogFocusKey = dialog.kind === "list"
    ? `list:${dialog.trip.id}`
    : dialog.kind === "item"
      ? `item:${dialog.item?.id || "new"}`
      : `source:${dialog.source?.id || "new"}`;
  useDialogFocus(dialogRef, dialogFocusKey);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, close]);

  async function performDelete() {
    setBusy(true);
    setError("");
    try {
      if (dialog.kind === "item" && item && deleteItem) {
        await deleteItem(item);
      } else if (dialog.kind === "source" && editingSource && deleteSource) {
        await deleteSource(editingSource);
      }
      close();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível excluir."));
    } finally {
      setBusy(false);
    }
  }

  const [sourceType, setSourceType] = useState<ShoppingSourceType>(() => {
    if (dialog.kind === "source") return dialog.source?.sourceType || "online";
    if (dialog.kind === "item" && !dialog.item) return "online";
    return "online";
  });

  const [formCurrency, setFormCurrency] = useState<ShoppingCurrency>(() => {
    if (dialog.kind === "source") {
      return normalizeShoppingCurrency(dialog.source?.currency || dialog.item.currency);
    }
    if (dialog.kind === "item") {
      return normalizeShoppingCurrency(dialog.item?.currency || "BRL");
    }
    return "BRL";
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const currency = normalizeShoppingCurrency(String(form.get("formCurrency") || formCurrency));
    try {
      if (dialog.kind === "list") {
        await saveList(
          String(form.get("tripId") || dialog.trip.id),
          String(form.get("title") || "").trim(),
          String(form.get("notes") || "").trim(),
        );
      } else if (dialog.kind === "source") {
        const source = formSource(form, sourceType, currency);
        const currencyError = validateShoppingSourceCurrency(source.currency);
        if (currencyError) throw new Error(currencyError);
        await saveSource(dialog.item, source, editingSource);
      } else {
        const status = String(form.get("status") || "idea") as ShoppingStatus;
        const targetPriceRaw = String(form.get("targetPrice") || "").trim();
        const actualPriceRaw = String(form.get("actualPrice") || "").trim();
        const targetPriceCents = parseMoneyToCents(targetPriceRaw);
        const actualPriceCents = parseMoneyToCents(actualPriceRaw);
        if (targetPriceRaw && (targetPriceCents === null || targetPriceCents < 0)) {
          throw new Error("Preço-alvo: informe um valor válido e não negativo.");
        }
        if (actualPriceRaw && (actualPriceCents === null || actualPriceCents < 0)) {
          throw new Error("Preço pago: informe um valor válido e não negativo.");
        }
        const draft: ShoppingItemDraft = {
          listId: String(form.get("listId") || dialog.list.id),
          title: String(form.get("title") || "").trim(),
          description: String(form.get("description") || "").trim(),
          category: String(form.get("category") || "other"),
          status,
          priority: String(form.get("priority") || "medium") as ShoppingItemDraft["priority"],
          quantity: Number(form.get("quantity") || 1),
          brand: String(form.get("brand") || "").trim(),
          model: String(form.get("model") || "").trim(),
          size: String(form.get("size") || "").trim(),
          color: String(form.get("color") || "").trim(),
          sku: String(form.get("sku") || "").trim(),
          recipient: String(form.get("recipient") || "").trim(),
          targetPriceCents,
          actualPriceCents,
          currency,
          practicalNotes: String(form.get("practicalNotes") || "").trim(),
          source: isCreatingItem ? formSource(form, sourceType, currency) : undefined,
          imageFiles: Array.from(form.getAll("images")).filter((value): value is File => value instanceof File && value.size > 0),
          legibilityMode: form.get("legibilityMode") === "on",
        };
        const validationError = validateShoppingDraft(draft, { requireSource: isCreatingItem });
        if (validationError) throw new Error(validationError);
        await saveItem(draft, item);
      }
      close();
    } catch (caught) {
      setError(explainAppError(caught));
    } finally {
      setBusy(false);
    }
  }

  const title = dialog.kind === "list"
    ? "Nova lista de compras"
    : dialog.kind === "source"
      ? editingSource
        ? `Editar opção · ${dialog.item.title}`
        : `Nova opção · ${dialog.item.title}`
      : item ? "Editar item" : "Novo item";

  const currencyHelp = dialog.kind === "source"
    ? "A moeda vale para o preço observado desta opção de compra."
    : isEditingItem
      ? "A moeda vale para preço-alvo e preço pago deste item. Opções de loja se editam separadamente."
      : "A moeda vale para todos os preços deste cadastro (item e primeira opção de loja).";

  return (
    <div className="modal-backdrop" role="presentation">
      <section ref={dialogRef} tabIndex={-1} className="modal-card shopping-modal" role="dialog" aria-modal="true" aria-labelledby="shopping-dialog-title">
        <div className="modal-header">
          <div><p className="eyebrow">COMPRAS DA VIAGEM</p><h2 id="shopping-dialog-title">{title}</h2></div>
          <button className="modal-close" type="button" onClick={close} aria-label="Fechar">×</button>
        </div>
        <form onSubmit={submit} className="app-form shopping-form modal-form-shell">
          <div className="modal-body">
            {dialog.kind === "list" ? (
              <>
                <label>Viagem
                  <select name="tripId" defaultValue={dialog.trip.id} required>
                    {trips.map((trip) => (
                      <option key={trip.id} value={trip.id}>
                        {trip.title} — {trip.destination} · {trip.dates}
                      </option>
                    ))}
                  </select>
                </label>
                <label>Nome da lista<input data-dialog-initial-focus name="title" required minLength={2} maxLength={120} placeholder="Eletrônicos, presentes, enxoval…" /></label>
                <label>Observações<textarea name="notes" rows={4} maxLength={2000} /></label>
              </>
            ) : (
              <>
                <div className="shopping-form-currency-bar">
                  <div>
                    <strong>Moeda deste cadastro</strong>
                    <p>{currencyHelp}</p>
                  </div>
                  <CurrencyToggle
                    name="formCurrency"
                    value={formCurrency}
                    onChange={setFormCurrency}
                    ariaLabel="Moeda deste cadastro"
                  />
                </div>

                {dialog.kind === "item" && (
                  <>
                    <label>Lista
                      <select name="listId" defaultValue={dialog.list.id} disabled={Boolean(item)} required>
                        {lists
                          .filter((list) => list.tripId === dialog.trip.id)
                          .map((list) => <option key={list.id} value={list.id}>{list.title}</option>)}
                      </select>
                    </label>
                    <div className="form-grid">
                      <label>Item<input data-dialog-initial-focus name="title" required defaultValue={item?.title} placeholder="Nome do produto" /></label>
                      <label>Categoria<select name="category" defaultValue={item?.category || "other"}>{shoppingCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                    </div>
                    <label>Descrição<textarea name="description" defaultValue={item?.description} rows={3} /></label>
                    <div className="form-grid three">
                      <label>Status<select name="status" defaultValue={item?.status || "idea"}>{Object.entries(shoppingStatusMeta).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}</select></label>
                      <label>Prioridade<select name="priority" defaultValue={item?.priority || "medium"}>{Object.entries(shoppingPriorityMeta).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}</select></label>
                      <label>Quantidade<input name="quantity" type="number" min="0.01" step="0.01" defaultValue={item?.quantity || 1} /></label>
                    </div>
                    <div className="form-grid three">
                      <label>Marca<input name="brand" defaultValue={item?.brand} /></label>
                      <label>Modelo<input name="model" defaultValue={item?.model} /></label>
                      <label>SKU/código<input name="sku" defaultValue={item?.sku} /></label>
                    </div>
                    <div className="form-grid three">
                      <label>Tamanho<input name="size" defaultValue={item?.size} /></label>
                      <label>Cor<input name="color" defaultValue={item?.color} /></label>
                      <label>Para quem<input name="recipient" defaultValue={item?.recipient} /></label>
                    </div>
                    <div className="form-grid">
                      <PriceInput label="Preço-alvo" name="targetPrice" defaultCents={item?.targetPriceCents} currency={formCurrency} />
                      <PriceInput label="Preço pago" name="actualPrice" defaultCents={item?.actualPriceCents} currency={formCurrency} />
                    </div>
                    <label>Notas práticas<textarea name="practicalNotes" defaultValue={item?.practicalNotes} rows={3} placeholder="Voltagem, garantia, peso na mala, alfândega…" /></label>

                    {isEditingItem && item && (
                      <div className="shopping-edit-sources-panel">
                        <div className="shopping-edit-sources-header">
                          <strong>Opções de compra</strong>
                          <span>
                            {item.sources.length === 0
                              ? "Nenhuma ainda"
                              : `${item.sources.length} cadastrada${item.sources.length === 1 ? "" : "s"}`}
                          </span>
                        </div>
                        {item.sources.length === 0 ? (
                          <p className="field-help">
                            Salve o item e use <strong>+ Opção</strong> no card para cadastrar a primeira loja.
                          </p>
                        ) : (
                          <ul className="shopping-edit-sources-list">
                            {orderedSources(item.sources).map((source) => (
                              <li key={source.id}>
                                <span>
                                  {source.sourceType === "online" ? "↗" : "⌖"}{" "}
                                  {sourceLabel(source)}
                                  {source.observedPriceCents !== null && (
                                    <> · {formatMoneyCents(source.observedPriceCents, source.currency)}</>
                                  )}
                                  {source.isPreferred && <em>Preferida</em>}
                                </span>
                                <button
                                  type="button"
                                  className="shopping-source-edit"
                                  onClick={() => openDialog({
                                    kind: "source",
                                    trip: dialog.trip,
                                    list: dialog.list,
                                    item,
                                    source,
                                  })}
                                >
                                  Editar
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        <button
                          type="button"
                          className="secondary-button shopping-add-source-inline"
                          onClick={() => openDialog({
                            kind: "source",
                            trip: dialog.trip,
                            list: dialog.list,
                            item,
                          })}
                        >
                          + Nova opção de compra
                        </button>
                      </div>
                    )}
                  </>
                )}

                {(isCreatingItem || dialog.kind === "source") && (
                  <>
                    <div className="shopping-source-toggle">
                      <button type="button" className={sourceType === "online" ? "active" : ""} onClick={() => setSourceType("online")}>↗ Online</button>
                      <button type="button" className={sourceType === "physical" ? "active" : ""} onClick={() => setSourceType("physical")}>⌖ Loja física</button>
                    </div>
                    <SourceFields
                      sourceType={sourceType}
                      initial={dialog.kind === "source" ? editingSource : undefined}
                      currency={formCurrency}
                    />
                  </>
                )}

                {dialog.kind === "item" && (
                  <fieldset>
                    <legend>Fotos de referência</legend>
                    <label>Anexar até 5 imagens<input name="images" type="file" accept="image/*" multiple /></label>
                    <p className="field-help">As imagens são giradas corretamente, têm metadados e localização removidos e são convertidas para WebP antes do envio.</p>
                    <label className="shopping-switch">
                      <input name="legibilityMode" type="checkbox" role="switch" />
                      <span className="shopping-switch-track" aria-hidden="true"><span /></span>
                      <span className="shopping-switch-copy">
                        <strong>Modo legibilidade</strong>
                        <small>Preserva mais resolução quando a foto contém etiquetas ou textos pequenos.</small>
                      </span>
                    </label>
                  </fieldset>
                )}
              </>
            )}
          </div>
          <div className="shopping-modal-footer">
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions shopping-modal-actions">
              {((isEditingItem && item && deleteItem) || (dialog.kind === "source" && editingSource && deleteSource)) && (
                <button
                  type="button"
                  className={confirmDelete ? "danger-button" : "danger-link-button"}
                  disabled={busy}
                  onClick={() => {
                    if (confirmDelete) void performDelete();
                    else setConfirmDelete(true);
                  }}
                >
                  {confirmDelete
                    ? "Confirmar exclusão"
                    : dialog.kind === "source"
                      ? "Excluir opção"
                      : "Excluir item"}
                </button>
              )}
              <span className="modal-actions-spacer" />
              <button className="secondary-button" type="button" onClick={close} disabled={busy}>Cancelar</button>
              <button className="primary-button" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
