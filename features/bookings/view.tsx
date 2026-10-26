import { useMemo, useState, type ReactNode } from "react";
import {
  BOOKING_CATEGORY_FILTERS,
  bookingFilterForCategory,
  buildBookingDashboardSummary,
  countReservationsByTrip,
  filterAndSortReservations,
  findNextCancellationDeadline,
  selectReservationsForTrip,
  type BookingAttachment,
  type BookingCategoryFilter,
  type BookingPaymentFilter,
  type BookingStatusFilter,
  type ReservationItem,
} from "@/features/bookings/model";
import { ReservationRow } from "@/features/bookings/row";
import type { Trip } from "@/features/trips/model";
import type { ReservationSort } from "@/lib/reservation-sort";

const moneyWithCents = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function BookingsView({
  openModal,
  reservations,
  trips,
  selectedTripId,
  setSelectedTripId,
  renderAttachmentCard,
}: {
  openModal: (modal: "booking", tripId?: string, bookingId?: string) => void;
  reservations: ReservationItem[];
  trips: Trip[];
  selectedTripId: string;
  setSelectedTripId: (tripId: string) => void;
  renderAttachmentCard?: (attachment: BookingAttachment) => ReactNode;
}) {
  const [filter, setFilter] = useState<BookingCategoryFilter>("Todas");
  const [paymentFilter, setPaymentFilter] = useState<BookingPaymentFilter>("all");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<BookingStatusFilter>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState<ReservationSort>("date_asc");
  const filters = BOOKING_CATEGORY_FILTERS;
  const tripReservationCounts = useMemo(() => countReservationsByTrip(reservations), [reservations]);
  const tripReservations = useMemo(
    () => selectReservationsForTrip(reservations, selectedTripId),
    [reservations, selectedTripId],
  );
  const shown = useMemo(() => {
    return filterAndSortReservations(tripReservations, {
      category: filter,
      payment: paymentFilter,
      sort,
      search,
      status: statusFilter,
      dateFrom,
      dateTo,
    });
  }, [dateFrom, dateTo, filter, paymentFilter, search, sort, statusFilter, tripReservations]);
  const financialStats = useMemo(
    () => buildBookingDashboardSummary(tripReservations),
    [tripReservations],
  );
  const filteredFinancialStats = useMemo(() => buildBookingDashboardSummary(shown), [shown]);
  const nextDeadline = findNextCancellationDeadline(tripReservations, new Date());
  const hasListFilters = Boolean(
    search.trim() || statusFilter !== "all" || dateFrom || dateTo || filter !== "Todas" || paymentFilter !== "all",
  );
  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setDateFrom("");
    setDateTo("");
    setFilter("Todas");
    setPaymentFilter("all");
  };

  return (
    <section className="content-view">
      <div className="trip-selector-pills-bar" role="tablist" aria-label="Seletor de viagem">
        <button
          type="button"
          role="tab"
          aria-selected={selectedTripId === ""}
          className={`trip-chip ${selectedTripId === "" ? "active" : ""}`}
          onClick={() => setSelectedTripId("")}
        >
          <span className="trip-chip-icon" aria-hidden="true">✦</span>
          <div className="trip-chip-content">
            <span className="trip-chip-title">Todas as viagens</span>
            <small className="trip-chip-meta">{trips.length} {trips.length === 1 ? "viagem" : "viagens"}</small>
          </div>
          <span className="trip-chip-badge">{reservations.length}</span>
        </button>
        {trips.map((trip) => {
          const isSelected = selectedTripId === trip.id;
          const count = tripReservationCounts[trip.id] || 0;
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
                <small className="trip-chip-meta truncate">
                  {trip.destination} · {trip.dates}
                </small>
              </div>
              <span className="trip-chip-badge">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="financial-dashboard-panel">
        <div className="financial-kpi-grid">
          {/* 1. Custo líquido conhecido */}
          <button
            type="button"
            className={`financial-kpi-card interactive ${paymentFilter === "all" ? "" : "is-inactive-dim"}`}
            onClick={() => setPaymentFilter("all")}
            title="Exibir todas as reservas"
            aria-pressed={paymentFilter === "all"}
          >
            <div className="kpi-header">
              <span className="kpi-label">Custo líquido conhecido</span>
              <span className="kpi-badge neutral">
                {financialStats.unknownCostCount + financialStats.unknownCancelledCostCount > 0
                  ? `${financialStats.unknownCostCount + financialStats.unknownCancelledCostCount} sem valor`
                  : `${tripReservations.length} ${tripReservations.length === 1 ? "reserva" : "reservas"}`}
              </span>
            </div>
            <div className="kpi-value">{moneyWithCents.format(financialStats.totalValueCents / 100)}</div>
            <div className="kpi-footer">
              <span className="kpi-subtext">
                {paymentFilter !== "all"
                  ? "Clique para ver todas"
                  : [
                    financialStats.unknownCostCount + financialStats.unknownCancelledCostCount > 0 ? "Valores desconhecidos ficam fora do total" : "",
                    financialStats.cancelledAwaitingRefundCount > 0 ? "Cancelamentos sem reembolso informado ficam fora" : "",
                  ].filter(Boolean).join(" · ") || "Após reembolsos informados"}
              </span>
            </div>
          </button>

          {/* 2. Total Já Pago */}
          <button
            type="button"
            className={`financial-kpi-card paid-card interactive ${paymentFilter === "paid" ? "is-active" : ""}`}
            onClick={() => setPaymentFilter((prev) => (prev === "paid" ? "all" : "paid"))}
            title={paymentFilter === "paid" ? "Remover filtro de quitadas" : "Filtrar reservas quitadas"}
            aria-pressed={paymentFilter === "paid"}
          >
            <div className="kpi-header">
              <span className="kpi-label">Pago (ativas)</span>
              <span className={`kpi-badge ${financialStats.paidPercentage === 100 && financialStats.activeCount > 0 ? "success" : "neutral"} ${paymentFilter === "paid" ? "active-badge" : ""}`}>
                {paymentFilter === "paid" ? "● Filtro Ativo" : `${financialStats.paidPercentage}% do custo líquido`}
              </span>
            </div>
            <div className="kpi-value">{moneyWithCents.format(financialStats.paidValueCents / 100)}</div>
            <div className="kpi-progress-bar">
              <div className="kpi-progress-fill" style={{ width: `${financialStats.paidPercentage}%` }} />
            </div>
            <div className="kpi-footer">
              <span className="kpi-subtext">
                {paymentFilter === "paid"
                  ? "Clique para remover filtro"
                  : `${financialStats.paidCount} de ${financialStats.activeCount} reservas ativas quitadas`}
              </span>
            </div>
          </button>

          {/* 3. Total Ainda a Pagar */}
          <button
            type="button"
            className={`financial-kpi-card pending-card interactive ${paymentFilter === "pending" ? "is-active" : ""}`}
            onClick={() => {
              if (financialStats.pendingCount > 0) {
                setPaymentFilter((prev) => (prev === "pending" ? "all" : "pending"));
              }
            }}
            disabled={financialStats.pendingCount === 0}
            title={
              financialStats.pendingCount === 0
                ? "Nenhuma despesa pendente"
                : paymentFilter === "pending"
                  ? "Remover filtro de pendentes"
                  : "Filtrar reservas pendentes a liquidar"
            }
            aria-pressed={paymentFilter === "pending"}
          >
            <div className="kpi-header">
              <span className="kpi-label">A pagar (ativas)</span>
              {financialStats.pendingCount > 0 ? (
                <span className={`kpi-badge warning ${paymentFilter === "pending" ? "active-badge" : ""}`}>
                  {paymentFilter === "pending" ? "● Filtro Ativo" : `${financialStats.pendingCount} ${financialStats.pendingCount === 1 ? "pendente" : "pendentes"}`}
                </span>
              ) : financialStats.unknownCount > 0 ? (
                <span className="kpi-badge neutral">{financialStats.unknownCount} sem status</span>
              ) : financialStats.cancelledRetainedCostCents > 0 ? (
                <span className="kpi-badge neutral">Pagamento de canceladas não informado</span>
              ) : financialStats.activeCount === 0 ? (
                <span className="kpi-badge neutral">Sem reservas ativas</span>
              ) : (
                <span className="kpi-badge success">100% pago</span>
              )}
            </div>
            <div className="kpi-value">{moneyWithCents.format(financialStats.pendingValueCents / 100)}</div>
            <div className="kpi-footer">
              <span className="kpi-subtext">
                {financialStats.pendingCount === 0 && financialStats.unknownCount > 0
                  ? `Pagamento não informado em ${financialStats.unknownCount} ${financialStats.unknownCount === 1 ? "item" : "itens"}${financialStats.unknownValueCents > 0 ? ` · valor conhecido ${moneyWithCents.format(financialStats.unknownValueCents / 100)}` : ""}`
                  : financialStats.pendingCount === 0 && financialStats.cancelledRetainedCostCents > 0
                    ? "Pagamento das reservas canceladas não informado"
                    : financialStats.pendingCount === 0 && financialStats.activeCount === 0
                      ? "Sem reservas ativas nesta viagem"
                      : financialStats.pendingCount === 0
                        ? "Tudo quitado nesta viagem"
                        : paymentFilter === "pending"
                          ? "Clique para remover filtro"
                          : "Clique para ver pendências ↓"}
              </span>
            </div>
          </button>

          {/* 4. Milhas Utilizadas ou Próximo Prazo */}
          {financialStats.totalMiles > 0 ? (
            <div className="financial-kpi-card miles-card">
              <div className="kpi-header">
                <span className="kpi-label">Milhas Utilizadas</span>
                <span className="kpi-badge miles">✦ Pontos</span>
              </div>
              <div className="kpi-value">{financialStats.totalMiles.toLocaleString("pt-BR")} <small className="kpi-unit">pts</small></div>
              <div className="kpi-footer">
                <span className="kpi-subtext">Taxas: {moneyWithCents.format(financialStats.milesFeesCents / 100)}</span>
              </div>
            </div>
          ) : (
            <div className={`financial-kpi-card ${nextDeadline ? "alert-card" : "neutral-card"}`}>
              <div className="kpi-header">
                <span className="kpi-label">Próximo Prazo</span>
                <span className={`kpi-badge ${nextDeadline ? "alert" : "neutral"}`}>
                  {nextDeadline ? "Atenção" : "Em dia"}
                </span>
              </div>
              <div className="kpi-value-small">{nextDeadline?.cancel || "Sem prazos"}</div>
              <div className="kpi-footer">
                <span className="kpi-subtext truncate">
                  {nextDeadline ? `${nextDeadline.title}` : "Nenhum cancelamento próximo"}
                </span>
              </div>
            </div>
          )}
        </div>

        {financialStats.disbursedCount > 0 && (
          <div className="financial-disbursement-note" role="status">
            <span aria-hidden="true">◌</span>
            <span><strong>Desembolso registrado:</strong> {moneyWithCents.format(financialStats.disbursedValueCents / 100)} em {financialStats.disbursedCount} {financialStats.disbursedCount === 1 ? "reserva" : "reservas"}. Esse valor é separado do custo equivalente.</span>
          </div>
        )}

        {financialStats.refundedCount > 0 && (
          <div className="financial-disbursement-note" role="status">
            <span aria-hidden="true">↩</span>
            <span><strong>Reembolsos informados:</strong> {moneyWithCents.format(financialStats.refundedValueCents / 100)} em {financialStats.refundedCount} {financialStats.refundedCount === 1 ? "reserva" : "reservas"}. Só valores explicitamente registrados entram nesta soma.</span>
          </div>
        )}

        {financialStats.cancelledAwaitingRefundCount > 0 && (
          <div className="financial-disbursement-note warning" role="status">
            <span aria-hidden="true">!</span>
            <span><strong>Reembolso a confirmar:</strong> {financialStats.cancelledAwaitingRefundCount} cancelada(s), até {moneyWithCents.format(financialStats.cancelledAwaitingRefundCents / 100)} em custo original conhecido. O custo retido ainda não entra no total.{financialStats.unknownCancelledCostCount > 0 ? ` ${financialStats.unknownCancelledCostCount} cancelada(s) também estão sem custo informado.` : ""}</span>
          </div>
        )}

        {/* CAMADA 2: BREAKDOWN POR CATEGORIA */}
        {financialStats.categoryBreakdown.length > 0 && (
          <div className="category-breakdown-panel">
            <div className="breakdown-header">
              <span className="breakdown-title">Distribuição do Custo Líquido por Categoria</span>
              <span className="breakdown-subtitle">{financialStats.categoryBreakdown.length} {financialStats.categoryBreakdown.length === 1 ? "categoria ativa" : "categorias ativas"}</span>
            </div>

            {/* Barra segmentada contínua */}
            <div className="stacked-category-bar">
              {financialStats.categoryBreakdown.map((cat) => (
                <div
                  key={cat.key}
                  className="stacked-bar-segment"
                  style={{ width: `${cat.percentage}%`, backgroundColor: cat.color }}
                  title={`${cat.label}: ${moneyWithCents.format(cat.valueCents / 100)} (${cat.percentage.toFixed(1)}%)`}
                />
              ))}
            </div>

            {/* Grid de Pills com cores e valores */}
            <div className="category-pills-list">
              {financialStats.categoryBreakdown.map((cat) => {
                const filterGroup = bookingFilterForCategory(cat.key);
                const isFiltered = filter === filterGroup;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    className={`category-pill-item ${isFiltered ? "active" : ""}`}
                    onClick={() => setFilter(filter === filterGroup ? "Todas" : filterGroup)}
                    title={`Filtrar por ${cat.label}`}
                  >
                    <span className="pill-dot" style={{ backgroundColor: cat.color }} />
                    <span className="pill-name">{cat.label}</span>
                    <span className="pill-amount">{moneyWithCents.format(cat.valueCents / 100)}</span>
                    <span className="pill-percentage">{cat.percentage.toFixed(0)}%</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* CAMADA 3: SMART ALERT (quando houver milhas E próximo prazo) */}
        {financialStats.totalMiles > 0 && nextDeadline && (
          <div className="financial-alert-banner">
            <div className="alert-icon">⚡</div>
            <div className="alert-body">
              <strong>Próximo Prazo de Cancelamento Gratuito: {nextDeadline.cancel}</strong>
              <p>{nextDeadline.title} — Atenção para prazos de alteração sem custo.</p>
            </div>
          </div>
        )}
      </div>
      <div className="filter-row">
        <div className="segmented booking-filters">
          {filters.map((item) => <button key={item} type="button" className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item}</button>)}
        </div>
        <div className="booking-view-options">
          <label className="booking-sort-control">
            <span>Ordenar por</span>
            <select
              aria-label="Ordenar reservas"
              value={sort}
              onChange={(event) => setSort(event.target.value as ReservationSort)}
            >
              <option value="date_asc">Data — cronológica</option>
              <option value="date_desc">Data — inversa</option>
              <option value="type">Tipo</option>
              <option value="value_desc">Maior valor</option>
              <option value="value_asc">Menor valor</option>
            </select>
          </label>
        </div>
      </div>

      <div className="booking-query-controls" role="group" aria-label="Busca e filtros de reservas">
        <label className="booking-field-control booking-search-control">
          <span>Buscar reserva</span>
          <input
            type="search"
            aria-label="Buscar reserva"
            placeholder="Nome, trecho, viagem ou confirmação"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="booking-field-control">
          <span>Status</span>
          <select
            aria-label="Filtrar reservas por status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as BookingStatusFilter)}
          >
            <option value="all">Todos os status</option>
            <option value="planned">Previsto</option>
            <option value="reserved">Reservado</option>
            <option value="paid">Pago</option>
            <option value="cancelled">Cancelado</option>
          </select>
        </label>
        <label className="booking-field-control">
          <span>Data inicial</span>
          <input
            type="date"
            aria-label="Data inicial"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </label>
        <label className="booking-field-control">
          <span>Data final</span>
          <input
            type="date"
            aria-label="Data final"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
          />
        </label>
        {hasListFilters && (
          <button type="button" className="secondary-button booking-clear-filters" onClick={clearFilters}>
            Limpar filtros da lista
          </button>
        )}
      </div>
      {invalidDateRange ? (
        <p className="booking-filter-feedback" role="alert">A data inicial deve ser anterior ou igual à data final.</p>
      ) : hasListFilters ? (
        <p className="booking-filter-feedback" role="status" aria-live="polite">
          Exibindo {shown.length} de {tripReservations.length} {tripReservations.length === 1 ? "reserva" : "reservas"}.
        </p>
      ) : null}

      {paymentFilter !== "all" && (
        <div className={`active-payment-filter-banner ${paymentFilter}`}>
          <div className="active-filter-copy">
            <span className="active-filter-icon">{paymentFilter === "pending" ? "⚡" : "✓"}</span>
            <span>
              <strong>
                {paymentFilter === "pending" ? "Exibindo itens ainda a pagar" : "Exibindo itens quitados"}
              </strong>
              {" — "}
              {shown.length} {shown.length === 1 ? "reserva encontrada" : "reservas encontradas"} ({moneyWithCents.format((paymentFilter === "pending" ? filteredFinancialStats.pendingValueCents : filteredFinancialStats.paidValueCents) / 100)})
            </span>
          </div>
          <button
            type="button"
            className="active-filter-clear-btn"
            onClick={clearFilters}
            title="Limpar todos os filtros"
          >
            Limpar filtros da lista ✕
          </button>
        </div>
      )}

      <div className="booking-list">
        {shown.map((reservation) => (
          <ReservationRow
            key={reservation.id}
            reservation={reservation}
            onEdit={() => openModal("booking", reservation.tripId, reservation.id)}
            renderAttachmentCard={renderAttachmentCard}
          />
        ))}
        {!shown.length && (
          <div className="booking-empty-filtered">
            <p>
              {hasListFilters
                ? "Nenhuma reserva corresponde aos filtros selecionados."
                : paymentFilter === "pending"
                ? "Nenhuma reserva pendente nesta categoria."
                : paymentFilter === "paid"
                  ? "Nenhuma reserva paga nesta categoria."
                  : "Nenhuma reserva cadastrada nesta viagem."}
            </p>
            {hasListFilters && (
              <button
                type="button"
                className="secondary-button"
                onClick={clearFilters}
              >
                Limpar todos os filtros
              </button>
            )}
          </div>
        )}
        <button type="button" className="add-booking-cta" onClick={() => openModal("booking", selectedTripId || undefined)}>
          <span>＋</span>
          <div>
            <strong>Nova reserva ou despesa</strong>
            <small>Voo, hospedagem, carro, seguro e mais</small>
          </div>
        </button>
      </div>
    </section>
  );
}
