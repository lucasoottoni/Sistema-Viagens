"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { centsToInputValue, parseMoneyToCents } from "@/lib/money";
import {
  calculatePurchaseBy,
  shoppingCategories,
  shoppingPriorityMeta,
  shoppingStatusMeta,
  validateShoppingDraft,
  type ShoppingItem,
  type ShoppingItemDraft,
  type ShoppingList,
  type ShoppingSource,
  type ShoppingSourceType,
  type ShoppingStatus,
} from "@/lib/shopping";
import { explainAppError } from "@/lib/validation";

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
  | { kind: "source"; trip: ShoppingTrip; list: ShoppingList; item: ShoppingItem };

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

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

function ShoppingItemCard({
  item,
  list,
  canEdit,
  edit,
  addSource,
  markPurchased,
  registerCost,
}: {
  item: ShoppingItem;
  list: ShoppingList;
  canEdit: boolean;
  edit: () => void;
  addSource: () => void;
  markPurchased: () => void;
  registerCost: () => void;
}) {
  const status = shoppingStatusMeta[item.status];
  const priority = shoppingPriorityMeta[item.priority];
  const mainImage = item.images.find((image) => image.isPrimary) || item.images[0];
  const preferredSource = item.sources.find((source) => source.isPreferred) || item.sources[0];
  const purchaseBy = preferredSource?.purchaseBy;
  const purchaseDeadlinePassed = purchaseBy && purchaseBy < new Date().toISOString().slice(0, 10);

  return (
    <article className={`shopping-item-card ${item.status === "purchased" ? "purchased" : ""}`}>
      <div className="shopping-item-media">
        {mainImage?.signedUrl
          // Signed private URLs are short-lived and do not benefit from Next's public image cache.
          ? <img src={mainImage.signedUrl} alt="" /> // eslint-disable-line @next/next/no-img-element
          : <span aria-hidden="true">◇</span>}
      </div>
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
          <span><small>Preço-alvo</small><strong>{item.targetPriceCents === null ? "—" : money.format(item.targetPriceCents / 100)}</strong></span>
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
          <div className="shopping-sources">
            {item.sources.map((source) => (
              <span key={source.id}>
                {source.sourceType === "online" ? "↗" : "⌖"} {sourceSummary(source)}
                {source.observedPriceCents !== null && ` · ${money.format(source.observedPriceCents / 100)}`}
              </span>
            ))}
          </div>
        )}
        <div className="shopping-item-actions">
          {preferredSource?.productUrl && <a href={preferredSource.productUrl} target="_blank" rel="noopener noreferrer">Abrir loja ↗</a>}
          {preferredSource?.mapUrl && <a href={preferredSource.mapUrl} target="_blank" rel="noopener noreferrer">Ver mapa ↗</a>}
          {preferredSource?.trackingUrl && <a href={preferredSource.trackingUrl} target="_blank" rel="noopener noreferrer">Rastrear ↗</a>}
          {canEdit && <button type="button" onClick={addSource}>+ Opção</button>}
          {canEdit && <button type="button" onClick={edit}>Editar</button>}
          {canEdit && item.status !== "purchased" && <button type="button" className="shopping-buy-button" onClick={markPurchased}>✓ Comprei</button>}
          {item.status === "purchased" && <button type="button" className="shopping-cost-button" onClick={registerCost}>Registrar em custos</button>}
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
      <div className="shopping-trip-control">
        <label>
          <span>VIAGEM DA LISTA</span>
          <select
            value={activeTrip.id}
            onChange={(event) => {
              setSelectedTripId(event.target.value);
              setSelectedListId("all");
            }}
          >
            {trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.title}</option>)}
          </select>
        </label>
        <p>{activeTrip.destination} · {activeTrip.dates}</p>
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
}: {
  sourceType: ShoppingSourceType;
  initial?: ShoppingSource;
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
        <label>Preço observado<input name="observedPrice" defaultValue={centsToInputValue(initial?.observedPriceCents)} inputMode="decimal" placeholder="0,00" /></label>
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

function formSource(form: FormData, sourceType: ShoppingSourceType): Omit<ShoppingSource, "id" | "itemId" | "purchaseBy"> {
  const nullableNumber = (name: string) => {
    const value = String(form.get(name) || "");
    return value === "" ? null : Number(value);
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
    observedPriceCents: parseMoneyToCents(String(form.get("observedPrice") || "")),
    currency: "BRL",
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
  saveList,
  saveItem,
  saveSource,
}: {
  dialog: ShoppingDialogState;
  trips: ShoppingTrip[];
  lists: ShoppingList[];
  close: () => void;
  saveList: (tripId: string, title: string, notes: string) => Promise<void>;
  saveItem: (draft: ShoppingItemDraft, item?: ShoppingItem) => Promise<void>;
  saveSource: (item: ShoppingItem, source: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sourceType, setSourceType] = useState<ShoppingSourceType>(
    dialog.kind === "item" ? dialog.item?.sources[0]?.sourceType || "online" : "online",
  );
  const item = dialog.kind === "item" ? dialog.item : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      if (dialog.kind === "list") {
        await saveList(
          String(form.get("tripId") || dialog.trip.id),
          String(form.get("title") || "").trim(),
          String(form.get("notes") || "").trim(),
        );
      } else if (dialog.kind === "source") {
        await saveSource(dialog.item, formSource(form, sourceType));
      } else {
        const status = String(form.get("status") || "idea") as ShoppingStatus;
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
          targetPriceCents: parseMoneyToCents(String(form.get("targetPrice") || "")),
          actualPriceCents: parseMoneyToCents(String(form.get("actualPrice") || "")),
          currency: "BRL",
          practicalNotes: String(form.get("practicalNotes") || "").trim(),
          source: formSource(form, sourceType),
          imageFiles: Array.from(form.getAll("images")).filter((value): value is File => value instanceof File && value.size > 0),
          legibilityMode: form.get("legibilityMode") === "on",
        };
        const validationError = validateShoppingDraft(draft);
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
      ? `Nova opção para ${dialog.item.title}`
      : item ? "Editar item" : "Novo item";

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card shopping-modal" role="dialog" aria-modal="true" aria-labelledby="shopping-dialog-title">
        <div className="modal-header">
          <div><p className="eyebrow">COMPRAS DA VIAGEM</p><h2 id="shopping-dialog-title">{title}</h2></div>
          <button className="modal-close" type="button" onClick={close} aria-label="Fechar">×</button>
        </div>
        <div className="modal-body">
          <form onSubmit={submit}>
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
                <label>Nome da lista<input name="title" required minLength={2} maxLength={120} placeholder="Eletrônicos, presentes, enxoval…" /></label>
                <label>Observações<textarea name="notes" rows={4} maxLength={2000} /></label>
              </>
            ) : (
              <>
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
                      <label>Item<input name="title" required defaultValue={item?.title} placeholder="Nome do produto" /></label>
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
                      <label>Preço-alvo<input name="targetPrice" inputMode="decimal" defaultValue={centsToInputValue(item?.targetPriceCents)} placeholder="0,00" /></label>
                      <label>Preço pago<input name="actualPrice" inputMode="decimal" defaultValue={centsToInputValue(item?.actualPriceCents)} placeholder="0,00" /></label>
                    </div>
                    <label>Notas práticas<textarea name="practicalNotes" defaultValue={item?.practicalNotes} rows={3} placeholder="Voltagem, garantia, peso na mala, alfândega…" /></label>
                  </>
                )}
                <div className="shopping-source-toggle">
                  <button type="button" className={sourceType === "online" ? "active" : ""} onClick={() => setSourceType("online")}>↗ Online</button>
                  <button type="button" className={sourceType === "physical" ? "active" : ""} onClick={() => setSourceType("physical")}>⌖ Loja física</button>
                </div>
                <SourceFields sourceType={sourceType} initial={dialog.kind === "item" ? item?.sources[0] : undefined} />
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
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions">
              <button className="secondary-button" type="button" onClick={close} disabled={busy}>Cancelar</button>
              <button className="primary-button" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
