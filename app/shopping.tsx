"use client";

import { useEffect, useMemo, useState } from "react";
import {
  normalizeShoppingCurrency,
  type ShoppingCurrency,
} from "@/lib/money";
import {
  calculateShoppingTotals,
  shoppingStatusMeta,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingStatus,
} from "@/lib/shopping";
import { ShoppingCurrencySummaryCard } from "@/features/shopping/currency-summary";
import {
  ShoppingItemCard,
  shoppingSourceSummary as sourceSummary,
} from "@/features/shopping/item-card";
import {
  ShoppingDialog,
  type ShoppingDialogProps,
  type ShoppingDialogState,
  type ShoppingTrip,
} from "@/features/shopping/dialog";

export {
  ShoppingDialog,
  type ShoppingDialogProps,
  type ShoppingDialogState,
  type ShoppingTrip,
};

// Modularização: ShoppingDialog foi extraído para @/features/shopping/dialog.
// Fotos escolhidas não ficam no rascunho. Se fechar este formulário ou recarregar antes de salvar, selecione-as novamente.
// Diálogo de compras utiliza useSessionFormDraft e useSessionDraftValue<ShoppingCurrency> gerenciados pelo ShoppingDialog.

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
  const shoppingTotals = useMemo(() => calculateShoppingTotals(tripLists), [tripLists]);
  const estimatedPurchasedByCurrency = useMemo(() => {
    const counts: Record<ShoppingCurrency, number> = { BRL: 0, USD: 0 };
    for (const list of tripLists) {
      for (const item of list.items) {
        if (item.status === "purchased" && item.actualPriceCents == null && item.targetPriceCents != null) {
          counts[normalizeShoppingCurrency(item.currency)] += 1;
        }
      }
    }
    return counts;
  }, [tripLists]);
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

      {total > 0 && (
        <section className="shopping-currency-summary" aria-labelledby="shopping-currency-summary-title">
          <div className="shopping-currency-summary-intro">
            <div>
              <p className="eyebrow">VISÃO FINANCEIRA</p>
              <h3 id="shopping-currency-summary-title">Totais por moeda</h3>
            </div>
            <p>Reais e dólares ficam separados, sem conversão. Itens sem preço informado não são somados.</p>
          </div>
          <div className="shopping-currency-grid">
            <ShoppingCurrencySummaryCard
              currency="BRL"
              totals={shoppingTotals.BRL}
              estimatedPurchasedCount={estimatedPurchasedByCurrency.BRL}
            />
            <ShoppingCurrencySummaryCard
              currency="USD"
              totals={shoppingTotals.USD}
              estimatedPurchasedCount={estimatedPurchasedByCurrency.USD}
            />
          </div>
        </section>
      )}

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
