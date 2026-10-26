import { useEffect, useState, type ReactNode } from "react";
import type { Trip } from "@/features/trips/model";
import { AvatarStack, tripStatusTone } from "@/features/trips/view";
import {
  bookingCategoryMeta as categoryMeta,
  filterAndSortReservations,
  findNextCancellationDeadline,
  summarizeReservations,
  type BookingAttachment,
  type ReservationItem,
} from "@/features/bookings/model";
import { ReservationRow } from "@/features/bookings/row";
import { compareBookingCostToBudget } from "@/lib/booking-finance";

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

const moneyWithCents = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function buildCategoryConicGradient(segments: { color: string; valueCents: number }[], totalCents: number) {
  if (!totalCents || !segments.length) return "#e8e2d8 0 100%";
  let cursor = 0;
  const stops: string[] = [];
  for (const segment of segments) {
    const start = (cursor / totalCents) * 100;
    cursor += segment.valueCents;
    const end = (cursor / totalCents) * 100;
    stops.push(`${segment.color} ${start}% ${end}%`);
  }
  if (cursor < totalCents) stops.push(`#e8e2d8 ${(cursor / totalCents) * 100}% 100%`);
  return stops.join(", ");
}

export function Dashboard({
  trips,
  reservations,
  selectedTripId,
  setSelectedTripId,
  viewTrip,
  openModal,
  renderAttachmentCard,
  onEditTrip,
  onRequestDeleteTrip,
}: {
  trips: Trip[];
  reservations: ReservationItem[];
  selectedTripId: string;
  setSelectedTripId: (tripId: string) => void;
  viewTrip: (tripId: string) => void;
  openModal: (modal: "trip" | "booking" | "invite", tripId?: string, bookingId?: string) => void;
  renderAttachmentCard?: (attachment: BookingAttachment) => ReactNode;
  onEditTrip: (trip: Trip) => void;
  onRequestDeleteTrip?: (trip: Trip) => void;
}) {
  const [renderedAt] = useState(() => Date.now());

  useEffect(() => {
    if (!trips.length) return;
    const stillExists = trips.some((trip) => trip.id === selectedTripId);
    if (!selectedTripId || !stillExists) {
      setSelectedTripId(trips[0].id);
    }
  }, [trips, selectedTripId, setSelectedTripId]);

  if (!trips.length) {
    return (
      <section className="empty-dashboard">
        <div className="empty-route" aria-hidden="true"><span /><i /><b /></div>
        <p className="eyebrow">A PRIMEIRA PARADA</p>
        <h2>Sua próxima história<br />começa por aqui.</h2>
        <p>Crie uma viagem para acompanhar datas, reservas, custos, milhas e comprovantes.</p>
        <button type="button" className="primary-button" onClick={() => openModal("trip")}><span>＋</span> Criar primeira viagem</button>
      </section>
    );
  }

  const activeTrip = trips.find((trip) => trip.id === selectedTripId) || trips[0];
  const tripReservations = reservations.filter((reservation) => reservation.tripId === activeTrip.id);
  const financialSummary = summarizeReservations(tripReservations);
  const unknownCostCount = financialSummary.unknownCostCount;
  const totalCents = financialSummary.totalMappedCostCents;
  const paidCents = financialSummary.paidValueCents;
  const pendingCents = financialSummary.pendingValueCents;
  const milesUsed = financialSummary.totalMiles;
  const paidPercent = financialSummary.paidPercentage;
  const budgetComparison = compareBookingCostToBudget(totalCents, activeTrip.budgetCents);
  const duration = Math.max(
    1,
    Math.round((new Date(`${activeTrip.endsOn}T12:00:00`).getTime() - new Date(`${activeTrip.startsOn}T12:00:00`).getTime()) / 86400000) + 1,
  );
  const daysToGo = Math.ceil((new Date(`${activeTrip.startsOn}T12:00:00`).getTime() - renderedAt) / 86400000);
  const categories = financialSummary.categoryBreakdown.map(({ key, valueCents }) => ({
    key,
    label: categoryMeta[key]?.label || "Outros",
    color: categoryMeta[key]?.color || "#94a3b8",
    valueCents,
    value: valueCents / 100,
    percent: totalCents ? Math.round((valueCents / totalCents) * 100) : 0,
  }));
  const donutGradient = buildCategoryConicGradient(categories, totalCents);
  const nextDeadline = findNextCancellationDeadline(tripReservations, new Date());
  const upcomingReservations = filterAndSortReservations(
    tripReservations.filter((reservation) => reservation.statusKey !== "cancelled"),
    { category: "Todas", payment: "all", sort: "date_asc" },
  ).slice(0, 4);
  const countdownLabel = daysToGo > 0
    ? `${daysToGo} dias para embarcar`
    : daysToGo === 0
      ? "Embarque é hoje"
      : `Viagem em andamento ou concluída`;

  const paidCount = tripReservations.filter((item) => item.paymentStatus === "paid" && item.statusKey !== "cancelled").length;
  const pendingCount = tripReservations.filter((item) => item.paymentStatus === "pending" && item.statusKey !== "cancelled").length;
  const paidLabel = paidCount === 1 ? "1 item ativo quitado" : `${paidCount} itens ativos quitados`;
  const pendingLabel = pendingCount === 1 ? "1 item ativo pendente" : `${pendingCount} itens ativos pendentes`;

  return (
    <div className="dashboard-grid">
      <section className="main-column">
        <div className="dashboard-trip-switcher">
          <div className="switcher-header">
            <div className="switcher-title-group">
              <span className="switcher-label">VIAGEM EM FOCO</span>
              <h3 className="switcher-title">Qual viagem deseja visualizar?</h3>
            </div>
            <div className="switcher-header-actions">
              {trips.length > 3 && (
                <div className="switcher-scroll-btns" aria-label="Navegar entre viagens">
                  <button
                    type="button"
                    aria-label="Viagens anteriores"
                    onClick={() => {
                      const container = document.getElementById("switcher-cards-container");
                      if (container) container.scrollBy({ left: -260, behavior: "smooth" });
                    }}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Próximas viagens"
                    onClick={() => {
                      const container = document.getElementById("switcher-cards-container");
                      if (container) container.scrollBy({ left: 260, behavior: "smooth" });
                    }}
                  >
                    ›
                  </button>
                </div>
              )}
              <span className="switcher-count-badge">{trips.length} {trips.length === 1 ? "viagem" : "viagens"}</span>
            </div>
          </div>

          <div className="switcher-cards-row" id="switcher-cards-container">
            {trips.map((trip) => {
              const isSelected = activeTrip.id === trip.id;
              return (
                <button
                  key={trip.id}
                  type="button"
                  className={`switcher-trip-card ${isSelected ? "active" : ""}`}
                  onClick={() => setSelectedTripId(trip.id)}
                >
                  <div className="switcher-card-top">
                    <span className="switcher-dest-tag">{trip.destination}</span>
                    <span className={`switcher-status-pill ${tripStatusTone(trip.statusKey)}`}>
                      {trip.status === "Planejando" ? "Planejamento" : trip.status}
                    </span>
                  </div>
                  <strong className="switcher-card-name">{trip.title}</strong>
                  <div className="switcher-card-bottom">
                    <span className="switcher-card-dates">◷ {trip.dates}</span>
                    {isSelected ? <span className="switcher-active-check">✓ Em foco</span> : <span className="switcher-select-cta">Selecionar →</span>}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="overview-trip-note">Todos os indicadores e métricas abaixo referem-se a <strong>{activeTrip.title}</strong>.</p>
        </div>

        <article className="next-trip-card">
          <div className="trip-art" aria-hidden="true">
            <div className="sun" /><div className="hill hill-back" /><div className="hill hill-front" />
            <div className="route-line" /><div className="route-dot dot-one" /><div className="route-dot dot-two" />
          </div>
          <div className="trip-content">
            <div className="trip-topline">
              <span className="soft-pill">{activeTrip.status === "Planejando" ? "EM PLANEJAMENTO" : activeTrip.status.toUpperCase()}</span>
              <div className="trip-card-actions">
                {activeTrip.canEdit && (
                  <button
                    type="button"
                    className="trip-action-menu-btn edit"
                    aria-label={`Editar ${activeTrip.title}`}
                    title="Editar viagem"
                    onClick={() => onEditTrip(activeTrip)}
                  >
                    ✎
                  </button>
                )}
                {onRequestDeleteTrip && activeTrip.isOwner && (
                  <button
                    type="button"
                    className="trip-action-menu-btn danger"
                    aria-label={`Excluir ${activeTrip.title}`}
                    title="Excluir viagem"
                    onClick={() => onRequestDeleteTrip(activeTrip)}
                  >
                    🗑️
                  </button>
                )}
              </div>
            </div>
            <p className="trip-location">{activeTrip.destination.toUpperCase()}</p>
            <h2>{activeTrip.title}</h2>
            <div className="trip-meta-row">
              <div><span className="meta-icon">◇</span><span><small>Quando</small><strong>{activeTrip.dates}</strong></span></div>
              <div><span className="meta-icon">◷</span><span><small>Duração</small><strong>{duration} dias</strong></span></div>
              <div><span className="avatar avatar-lucas">EU</span><span><small>Viajantes</small><strong>{activeTrip.travelerCount === 1 ? "Somente você" : `${activeTrip.travelerCount} viajantes`}</strong></span></div>
            </div>
            <div className="trip-card-footer">
              <span><strong>{tripReservations.length}</strong> reservas · {countdownLabel}</span>
              <button type="button" onClick={() => viewTrip(activeTrip.id)}>Ver reservas <span>→</span></button>
            </div>
          </div>
        </article>

        <section className="section-block">
          <div className="section-title-row">
            <div><p className="eyebrow">ORÇAMENTO DESTA VIAGEM</p><h2>Custos sob controle</h2></div>
            <button type="button" className="text-button" onClick={() => viewTrip(activeTrip.id)}>Ver todos <span>→</span></button>
          </div>
          <div className="metric-grid">
            <article className="metric-card featured">
              <div className="metric-card-header">
                <div className="metric-icon">R$</div>
                <p>Custo líquido conhecido</p>
              </div>
              <strong>{moneyWithCents.format(totalCents / 100)}</strong>
              <div className={`metric-progress${budgetComparison?.isOverBudget ? " over-budget" : ""}`}>
                <span style={{ width: `${budgetComparison?.progressPercentage ?? paidPercent}%` }} />
              </div>
              <small className={budgetComparison?.isOverBudget ? "warning" : ""}>
                {budgetComparison ? (
                  <>
                    <b>{budgetComparison.percentage === null ? "Orçamento zerado" : `${budgetComparison.percentage}% do orçamento`}</b>
                    {budgetComparison.isOverBudget
                      ? ` · ${moneyWithCents.format(budgetComparison.overBudgetCents / 100)} acima`
                      : ` · ${moneyWithCents.format(budgetComparison.remainingCents / 100)} disponíveis`}
                  </>
                ) : (
                  <><b>{paidPercent}%</b> do custo líquido já pago</>
                )}
                {unknownCostCount > 0 ? ` · ${unknownCostCount} sem valor` : ""}
                {financialSummary.unknownCancelledCostCount > 0 ? ` · ${financialSummary.unknownCancelledCostCount} cancelada(s) sem valor` : ""}
              </small>
            </article>
            <article className="metric-card">
              <div className="metric-card-header">
                <div className="metric-icon paid">✓</div>
                <p>Pago em reservas ativas</p>
              </div>
              <strong>{moneyWithCents.format(paidCents / 100)}</strong>
              <small className="positive">{paidLabel}</small>
            </article>
            <article className="metric-card">
              <div className="metric-card-header">
                <div className="metric-icon pending">◷</div>
                <p>A pagar nas ativas</p>
              </div>
              <strong>{moneyWithCents.format(pendingCents / 100)}</strong>
              <small className={pendingCount > 0 ? "warning" : ""}>{pendingLabel}</small>
            </article>
            <article className="metric-card miles">
              <div className="metric-card-header">
                <div className="metric-icon">✦</div>
                <p>Milhas utilizadas</p>
              </div>
              <strong>{milesUsed.toLocaleString("pt-BR")}</strong>
              <small>Valor equivalente incluído no total</small>
            </article>
          </div>
          {financialSummary.cancelledAwaitingRefundCount > 0 && (
            <div className="financial-disbursement-note warning" role="status">
              <span aria-hidden="true">!</span>
              <span><strong>Reembolso a confirmar:</strong> {financialSummary.cancelledAwaitingRefundCount} reserva(s) cancelada(s), até {moneyWithCents.format(financialSummary.cancelledAwaitingRefundCents / 100)} em custo original, ainda sem valor de reembolso informado. Esse montante não foi somado ao custo líquido.</span>
            </div>
          )}
        </section>

        <section className="section-block">
          <div className="section-title-row compact">
            <div><p className="eyebrow">DESTA VIAGEM</p><h2>Próximas reservas</h2></div>
            <button type="button" className="text-button" onClick={() => viewTrip(activeTrip.id)}>Todas as reservas <span>→</span></button>
          </div>
          <div className="reservation-list">
            {upcomingReservations.map((reservation) => (
              <ReservationRow
                key={reservation.id}
                reservation={reservation}
                onEdit={() => openModal("booking", reservation.tripId, reservation.id)}
                renderAttachmentCard={renderAttachmentCard}
              />
            ))}
            {!upcomingReservations.length && <p className="empty-inline">Nenhuma reserva cadastrada nesta viagem.</p>}
          </div>
          <button type="button" className="add-inline-button" onClick={() => openModal("booking", activeTrip.id)}><span>＋</span> Adicionar reserva ou despesa</button>
        </section>
      </section>

      <aside className="right-column">
        <article className="cost-card">
          <div className="section-title-row compact">
            <div><p className="eyebrow">POR CATEGORIA</p><h3>Onde vamos gastar</h3></div>
          </div>
          <div className="donut-wrap">
            <div
              className={`donut-chart ${categories.length ? "" : "is-empty"}`}
              style={categories.length ? { background: `conic-gradient(${donutGradient})` } : undefined}
            >
              <div>
                <small>TOTAL</small>
                <strong>{money.format(totalCents / 100)}</strong>
              </div>
            </div>
          </div>
          <div className="category-list">
            {categories.map((category) => (
              <div className="category-row" key={category.key}>
                <div className="category-heading">
                  <span><i style={{ background: category.color }} />{category.label}</span>
                  <strong>{money.format(category.value)} <em>{category.percent}%</em></strong>
                </div>
                <div className="bar-track"><span style={{ width: `${category.percent}%`, background: category.color }} /></div>
              </div>
            ))}
            {!categories.length && (
              <p className="empty-inline category-empty">Cadastre reservas nesta viagem para ver a divisão por categoria.</p>
            )}
          </div>
        </article>
        <article className="collab-card">
          <div className="collab-decoration">✦</div><span className="mini-tag">PLANEJAMENTO COMPARTILHADO</span>
          <h3>Todo mundo<br />na mesma rota.</h3>
          <p>Convide quem viaja com você nesta viagem e escolha quem pode editar o planejamento.</p>
          <div className="collab-footer"><AvatarStack count={activeTrip.travelerCount} /><button type="button" onClick={() => openModal("invite", activeTrip.id)}>Convidar <span>＋</span></button></div>
        </article>
        {nextDeadline && (
          <article className="deadline-card">
            <span className="deadline-icon">!</span>
            <div><strong>Prazo de cancelamento</strong><p>{nextDeadline.title}: <b>{nextDeadline.cancel}</b>.</p></div>
            <button
              type="button"
              aria-label={`Ver reservas e prazo de cancelamento de ${nextDeadline.title}`}
              onClick={() => viewTrip(activeTrip.id)}
            >→</button>
          </article>
        )}
      </aside>
    </div>
  );
}
