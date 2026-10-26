import { useState } from "react";
import type { Trip, TripStatus } from "@/features/trips/model";

export function tripStatusTone(status: TripStatus) {
  if (status === "draft") return "draft";
  if (status === "planning") return "planning";
  if (status === "confirmed") return "confirmed";
  if (status === "completed") return "completed";
  return "cancelled";
}

export function AvatarStack({ count }: { count: number }) {
  const additionalTravelers = Math.max(0, count - 1);
  return (
    <div className="avatar-stack" aria-label={`${count} ${count === 1 ? "viajante" : "viajantes"}`}>
      <span className="avatar avatar-lucas">EU</span>
      {additionalTravelers > 0 && <span className="avatar avatar-more">+{additionalTravelers}</span>}
    </div>
  );
}

export function TripsView({
  trips,
  createTrip,
  editTrip,
  viewTrip,
  onRequestDeleteTrip,
  readOnly = false,
}: {
  trips: Trip[];
  createTrip: () => void;
  editTrip: (tripId: string) => void;
  viewTrip: (tripId: string) => void;
  onRequestDeleteTrip: (trip: Trip) => void;
  readOnly?: boolean;
}) {
  const [filter, setFilter] = useState<"upcoming" | "finished" | "shared">("upcoming");
  const upcoming = trips.filter((trip) => trip.statusKey !== "completed" && trip.statusKey !== "cancelled");
  const finished = trips.filter((trip) => trip.statusKey === "completed" || trip.statusKey === "cancelled");
  const shared = trips.filter((trip) => !trip.isOwner);
  const visibleTrips = filter === "finished" ? finished : filter === "shared" ? shared : upcoming;

  return (
    <section className="content-view">
      <div className="filter-row">
        <div className="segmented">
          <button type="button" className={filter === "upcoming" ? "selected" : ""} aria-pressed={filter === "upcoming"} onClick={() => setFilter("upcoming")}>Próximas <span>{upcoming.length}</span></button>
          <button type="button" className={filter === "finished" ? "selected" : ""} aria-pressed={filter === "finished"} onClick={() => setFilter("finished")}>Encerradas <span>{finished.length}</span></button>
          <button type="button" className={filter === "shared" ? "selected" : ""} aria-pressed={filter === "shared"} onClick={() => setFilter("shared")}>Compartilhadas <span>{shared.length}</span></button>
        </div>
        <span className="trip-filter-summary">{visibleTrips.length} {visibleTrips.length === 1 ? "viagem" : "viagens"}</span>
      </div>
      <div className="trip-list-grid">
        {visibleTrips.map((trip, index) => (
          <article
            className={`trip-list-card ${trip.accent}`}
            key={trip.id}
            onClick={() => viewTrip(trip.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                viewTrip(trip.id);
              }
            }}
          >
            <div className="trip-list-visual">
              <div className="abstract-sun" /><div className="abstract-land one" /><div className="abstract-land two" />
              <span className="trip-number">{String(index + 1).padStart(2, "0")}</span>
            </div>
            <div className="trip-list-content">
              <div className="trip-list-top">
                <span className={`status-pill trip-status-${tripStatusTone(trip.statusKey)}`}>{trip.status}</span>
                <div className="trip-card-actions">
                  {trip.canEdit && (
                    <button
                      type="button"
                      className="trip-action-menu-btn edit"
                      aria-label={`Editar ${trip.title}`}
                      title="Editar viagem"
                      onClick={(event) => {
                        event.stopPropagation();
                        editTrip(trip.id);
                      }}
                    >
                      ✎
                    </button>
                  )}
                  {trip.isOwner && !readOnly && (
                    <button
                      type="button"
                      className="trip-action-menu-btn danger"
                      aria-label={`Excluir ${trip.title}`}
                      title="Excluir viagem"
                      onClick={(event) => {
                        event.stopPropagation();
                        onRequestDeleteTrip(trip);
                      }}
                    >
                      🗑️
                    </button>
                  )}
                </div>
              </div>
              <p>{trip.destination}</p>
              <h2><span className="trip-title-text">{trip.title}</span></h2>
              <div className="trip-list-details"><span>◇ {trip.dates}</span><span>R$ {trip.total.toLocaleString("pt-BR")}</span></div>
              <div className="trip-list-footer">
                {trip.travelerCount > 1 ? <AvatarStack count={trip.travelerCount} /> : <span className="solo-label">Somente você</span>}
                <span className="trip-view-cta">Ver reservas <span>→</span></span>
              </div>
            </div>
          </article>
        ))}
        {!visibleTrips.length && (
          <div className="trip-filter-empty">
            <strong>Nenhuma viagem nesta visão</strong>
            <p>{filter === "shared" ? "Viagens aceitas por convite aparecerão aqui." : filter === "finished" ? "Viagens concluídas ou canceladas aparecerão aqui." : "Crie uma viagem ou altere seu status para começar."}</p>
          </div>
        )}
        <button className="new-trip-card" onClick={createTrip} disabled={readOnly}>
          <span>＋</span><strong>{readOnly ? "Modo de visualização" : "Planejar nova viagem"}</strong>
          <small>{readOnly ? "Gravações desativadas nesta sessão local" : "O próximo destino começa aqui"}</small>
        </button>
      </div>
    </section>
  );
}
