"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formatShortDate, todayDateOnly } from "@/lib/dates";
import { formatMoneyCents } from "@/lib/money";
import {
  coerceShoppingCurrency,
  shoppingCategories,
  shoppingPriorityMeta,
  shoppingStatusMeta,
  type ShoppingImage,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingSource,
} from "@/lib/shopping";
import { useDialogFocus } from "@/lib/use-dialog-focus";

function categoryLabel(value: string) {
  return shoppingCategories.find(([key]) => key === value)?.[1] || "Outros";
}

export function shoppingSourceSummary(source: ShoppingSource) {
  if (source.sourceType === "online") {
    return [source.storeName, source.deliveryDestination].filter(Boolean).join(" · ") || "Compra online";
  }
  return [source.storeName, source.cityName].filter(Boolean).join(" · ") || "Loja física";
}

export function shoppingSourceLabel(source: ShoppingSource) {
  if (source.sourceType === "online") {
    return source.storeName.trim() || "Compra online";
  }
  return [source.storeName, source.cityName].filter(Boolean).join(" · ") || "Loja física";
}

export function orderedShoppingSources(sources: ShoppingSource[]) {
  return [...sources].sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred));
}

function sourcePrimaryUrl(source: ShoppingSource) {
  if (source.sourceType === "online" && source.productUrl) return source.productUrl;
  if (source.sourceType === "physical" && source.mapUrl) return source.mapUrl;
  return "";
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
  const label = shoppingSourceLabel(source);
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
  useDialogFocus(dialogRef, true);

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

export function ShoppingItemCard({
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
  const deliverBy = preferredSource?.deliverBy;
  const purchaseDeadlinePassed = purchaseBy && purchaseBy < todayDateOnly();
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
          <span><small>Onde comprar</small><strong>{preferredSource ? shoppingSourceSummary(preferredSource) : "A definir"}</strong></span>
        </div>
        {purchaseBy && item.status !== "purchased" && (
          <div className={`shopping-deadline ${purchaseDeadlinePassed ? "late" : ""}`}>
            <span aria-hidden="true">⏱</span>
            <div>
              <strong>{purchaseDeadlinePassed ? "Prazo de compra passou" : `Comprar até ${formatShortDate(purchaseBy)}`}</strong>
              <small>
                {deliverBy
                  ? `para entregar até ${formatShortDate(deliverBy)}`
                  : "prazo calculado com frete e margem de segurança"}
              </small>
            </div>
          </div>
        )}
        {item.sources.length > 0 && (
          <div className="shopping-sources" role="list" aria-label="Opções de compra">
            {orderedShoppingSources(item.sources).map((source) => (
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
                    aria-label={`Rastrear pedido em ${shoppingSourceLabel(source)}`}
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
