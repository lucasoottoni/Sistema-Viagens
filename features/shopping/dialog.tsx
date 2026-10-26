"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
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
  shoppingCategories,
  shoppingPriorityMeta,
  shoppingStatusMeta,
  validateShoppingDraft,
  validateShoppingSourceCurrency,
  type ShoppingItem,
  type ShoppingItemDraft,
  type ShoppingList,
  type ShoppingSource,
  type ShoppingSourceType,
  type ShoppingStatus,
} from "@/lib/shopping";
import { explainAppError } from "@/lib/validation";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { useSessionDraftValue, useSessionFormDraft } from "@/lib/session-form-draft";
import {
  orderedShoppingSources as orderedSources,
  shoppingSourceLabel as sourceLabel,
} from "@/features/shopping/item-card";

export type ShoppingTrip = {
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

export type ShoppingDialogProps = {
  dialog: ShoppingDialogState;
  draftOwnerId: string;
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
  busy?: boolean;
  error?: string;
  confirmDelete?: boolean;
};

export function CurrencyToggle({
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
export function PriceInput({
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

export function SourceFields({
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

export function formSource(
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
  draftOwnerId,
  trips,
  lists,
  close,
  openDialog,
  saveList,
  saveItem,
  saveSource,
  deleteItem,
  deleteSource,
  busy: controlledBusy,
  error: controlledError,
  confirmDelete: controlledConfirmDelete,
}: ShoppingDialogProps) {
  const [internalBusy, setInternalBusy] = useState(false);
  const [internalError, setInternalError] = useState("");
  const [internalConfirmDelete, setInternalConfirmDelete] = useState(false);

  const busy = controlledBusy ?? internalBusy;
  const error = controlledError ?? internalError;
  const confirmDelete = controlledConfirmDelete ?? internalConfirmDelete;

  const setBusy = setInternalBusy;
  const setError = setInternalError;
  const setConfirmDelete = setInternalConfirmDelete;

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
  const draftId = `shopping:${dialog.trip.id}:${dialogFocusKey}`;
  const formRef = useRef<HTMLFormElement>(null);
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
      clearFormDraft();
      close();
    } catch (cause) {
      setError(explainAppError(cause, "Não foi possível excluir."));
    } finally {
      setBusy(false);
    }
  }

  const initialSourceType: ShoppingSourceType = (() => {
    if (dialog.kind === "source") return dialog.source?.sourceType || "online";
    if (dialog.kind === "item" && !dialog.item) return "online";
    return "online";
  })();
  const [sourceType, setSourceType] = useSessionDraftValue<ShoppingSourceType>(draftOwnerId, draftId, "sourceType", initialSourceType);

  const initialCurrency: ShoppingCurrency = (() => {
    if (dialog.kind === "source") {
      return normalizeShoppingCurrency(dialog.source?.currency || dialog.item.currency);
    }
    if (dialog.kind === "item") {
      return normalizeShoppingCurrency(dialog.item?.currency || "BRL");
    }
    return "BRL";
  })();
  const [formCurrency, setFormCurrency] = useSessionDraftValue<ShoppingCurrency>(draftOwnerId, draftId, "formCurrency", initialCurrency);
  const clearFormDraft = useSessionFormDraft(draftOwnerId, draftId, formRef, sourceType);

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
      clearFormDraft();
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
        <form ref={formRef} onSubmit={submit} className="app-form shopping-form modal-form-shell">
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
                    <p className="field-help">Fotos escolhidas não ficam no rascunho. Se fechar este formulário ou recarregar antes de salvar, selecione-as novamente.</p>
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
