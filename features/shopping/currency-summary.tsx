"use client";

import { formatMoneyCents, type ShoppingCurrency } from "@/lib/money";
import type { ShoppingCurrencyTotals } from "@/lib/shopping";

export function ShoppingCurrencySummaryCard({
  currency,
  totals,
  estimatedPurchasedCount,
}: {
  currency: ShoppingCurrency;
  totals: ShoppingCurrencyTotals;
  estimatedPurchasedCount: number;
}) {
  const label = currency === "BRL" ? "Reais brasileiros" : "Dólares americanos";
  const value = (cents: number | null, knownCount: number) =>
    cents === null || knownCount === 0 ? "—" : formatMoneyCents(cents, currency);

  const notes = [
    estimatedPurchasedCount > 0
      ? `${estimatedPurchasedCount} compra(s) usam o preço-alvo como estimativa.`
      : "",
    totals.missingPlannedCount > 0
      ? `${totals.missingPlannedCount} item(ns) sem preço-alvo; não entram no planejado.`
      : "",
    totals.missingPurchasedCount > 0
      ? `${totals.missingPurchasedCount} compra(s) sem preço conhecido; não entram no total comprado.`
      : "",
    totals.hasOverflow ? "Total indisponível: há valores inválidos ou fora do limite seguro." : "",
  ].filter(Boolean);

  return (
    <article className="shopping-currency-card" aria-label={`Resumo em ${label}`}>
      <header className="shopping-currency-card-heading">
        <div>
          <p className="eyebrow">MOEDA</p>
          <h4>{label}</h4>
        </div>
        <span className="shopping-currency-code">{currency}</span>
      </header>
      {totals.itemCount === 0 ? (
        <p className="shopping-currency-empty">Nenhum item ativo nesta moeda.</p>
      ) : (
        <dl className="shopping-currency-values">
          <div>
            <dt>Planejado</dt>
            <dd>{value(totals.plannedCents, totals.plannedCount)}</dd>
          </div>
          <div>
            <dt>Comprado <span>(real ou estimado)</span></dt>
            <dd>{value(totals.purchasedCents, totals.purchasedCount)}</dd>
          </div>
          <div>
            <dt>A comprar</dt>
            <dd>{value(totals.pendingCents, totals.pendingCount)}</dd>
          </div>
        </dl>
      )}
      {notes.length > 0 && <p className="shopping-currency-note">{notes.join(" ")}</p>}
      {notes.length === 0 && totals.itemCount > 0 && (
        <p className="shopping-currency-note">Moeda mantida separada; nenhuma conversão é aplicada.</p>
      )}
    </article>
  );
}
