import type { ReactNode } from "react";
import type { BookingAttachment, ReservationItem } from "@/features/bookings/model";

const compactBrl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

const preciseBrl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatBookingMoney(cents: number | null | undefined): string | null {
  if (cents === null || cents === undefined || !Number.isSafeInteger(cents)) {
    return null;
  }
  const abs = Math.abs(cents);
  const frac = abs % 100;
  if (frac === 0) {
    return compactBrl.format(cents / 100);
  }
  const whole = Math.floor(abs / 100);
  const valueToFormat = cents < 0 ? -(whole || 0.01) : whole;
  return preciseBrl
    .formatToParts(valueToFormat)
    .map((part) => (part.type === "fraction" ? String(frac).padStart(2, "0") : part.value))
    .join("");
}

function linkHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").split("/")[0] || "link";
  }
}

const svgIconProps = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  "aria-hidden": true as const,
};

function LinkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.07 0l1.41-1.41a5 5 0 0 0-7.07-7.07L10 5.93" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M14 11a5 5 0 0 0-7.07 0L5.5 12.43a5 5 0 0 0 7.07 7.07L14 18.07" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function ReservationCategoryIcon({ category }: { category: string }) {
  const props = { ...svgIconProps, width: 20, height: 20 };
  switch (category) {
    case "flight":
      return (
        <svg {...props}>
          <path
            d="M21 15.5l-7.5-4.8V4a1.8 1.8 0 0 0-3.6 0v6.7L2.4 15.5v2l7.5-2.2V19.5l-2.2 1.5v1.5l4.3-1.2 4.3 1.2v-1.5l-2.2-1.5v-4.2l7.5 2.2v-2z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <circle cx="12" cy="4" r="1.2" fill="currentColor" />
        </svg>
      );
    case "lodging":
      return (
        <svg {...props}>
          <path
            d="M3.5 10.5L12 3.5l8.5 7v9a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-9z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M9.5 21v-5.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V21" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" />
          <rect x="10.5" y="7.5" width="3" height="3" rx="0.5" fill="currentColor" />
        </svg>
      );
    case "car_rental":
    case "transport":
      return (
        <svg {...props}>
          <path
            d="M4.5 15.5h15l-1.3-4.5a2 2 0 0 0-1.9-1.5H7.7a2 2 0 0 0-1.9 1.5L4.5 15.5z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M6.5 11l.9-2.7A1.5 1.5 0 0 1 8.8 7.2h6.4a1.5 1.5 0 0 1 1.4 1.1l.9 2.7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
          <circle cx="7.5" cy="16" r="1.6" fill="currentColor" />
          <circle cx="16.5" cy="16" r="1.6" fill="currentColor" />
          <path d="M3 15.5h18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "fuel":
      return (
        <svg {...props}>
          <rect x="5.5" y="4.5" width="8" height="15" rx="1.5" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <path d="M4 19.5h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M13.5 10h1.5a1.5 1.5 0 0 1 1.5 1.5v3.5a1.2 1.2 0 0 0 2.4 0v-4.5l-2.4-2.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <rect x="7.5" y="7" width="4" height="3" rx="0.5" fill="currentColor" />
        </svg>
      );
    case "insurance":
      return (
        <svg {...props}>
          <path
            d="M12 3.5L19.2 6.5v5.5c0 4.5-3 7.8-7.2 9.3-4.2-1.5-7.2-4.8-7.2-9.3V6.5L12 3.5z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M9.2 11.8l2 2 3.8-3.8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "activity":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <polygon points="12,7 13.5,10.5 17,12 13.5,13.5 12,17 10.5,13.5 7,12 10.5,10.5" fill="currentColor" />
        </svg>
      );
    case "toll":
      return (
        <svg {...props}>
          <rect x="3.5" y="5" width="17" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <path d="M3.5 10h17" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2 2" />
          <polygon points="12,11.5 12.8,13.2 14.7,13.5 13.3,14.8 13.6,16.7 12,15.8 10.4,16.7 10.7,14.8 9.3,13.5 11.2,13.2" fill="currentColor" />
        </svg>
      );
    case "food":
      return (
        <svg {...props}>
          <path d="M6 3v6a2 2 0 0 0 2 2v8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
          <path d="M9 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M16 3v14M16 3c2.5 0 3.5 2 3.5 5.5S17 11 16 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <path d="M9.5 16V8h3.8a2.4 2.4 0 0 1 0 4.8H9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <circle cx="12.5" cy="10.4" r="1.1" fill="currentColor" />
        </svg>
      );
  }
}

export function ReservationRow({
  reservation,
  onEdit,
  renderAttachmentCard,
}: {
  reservation: ReservationItem;
  onEdit: () => void;
  renderAttachmentCard?: (attachment: BookingAttachment) => ReactNode;
}) {
  const categoryClass = `cat-${reservation.category || "other"}`;
  const statusClass = `status-${reservation.statusKey || "planned"}`;
  const hasLinksOrFiles = Boolean(reservation.externalUrl) || (Boolean(renderAttachmentCard) && reservation.attachments.length > 0);
  return (
    <article className={`reservation-card ${categoryClass}`}>
      <div className="reservation-card-main">
        <div className="reservation-card-identity">
          <span className="reservation-icon-badge" aria-hidden="true">
            <ReservationCategoryIcon category={reservation.category} />
          </span>
          <div className="reservation-card-copy">
            <div className="reservation-card-tags">
              <span className="category-chip">{reservation.kind}</span>
              <span className={`status-pill ${statusClass}`}>{reservation.status}</span>
            </div>
            <h3>{reservation.title}</h3>
            <p className="reservation-card-detail">{reservation.tripTitle}</p>
            <div className="reservation-card-meta">
              {reservation.checkInLabel ? (
                <>
                  <span className="meta-pill period-pill">{reservation.checkInLabel}</span>
                  {reservation.checkOutLabel && <span className="meta-pill period-pill">{reservation.checkOutLabel}</span>}
                </>
              ) : (
                <span className="meta-pill period-pill">{reservation.periodSummary}</span>
              )}
              {reservation.durationLabel && <span className="meta-pill duration-pill">{reservation.durationLabel}</span>}
              <span className="meta-pill cancel-pill">{reservation.cancel}</span>
            </div>
            {(reservation.externalUrlLabel || reservation.confirmationCode || reservation.cancellationPolicy || reservation.notes) && (
              <div className="reservation-card-extra">
                {reservation.externalUrlLabel && !reservation.externalUrl && <span>Fornecedor: {reservation.externalUrlLabel}</span>}
                {reservation.confirmationCode && <span>Confirmação: <strong>{reservation.confirmationCode}</strong></span>}
                {reservation.cancellationPolicy && <span>Política: {reservation.cancellationPolicy}</span>}
                {reservation.notes && <span className="reservation-card-note">{reservation.notes}</span>}
              </div>
            )}
          </div>
        </div>
        <div className="reservation-card-value">
          <strong>{reservation.value}</strong>
          {reservation.paymentDetail && <small>{reservation.paymentDetail}</small>}
          {reservation.retainedCostCents !== null && (reservation.refundedAmountCents || 0) > 0 && (
            <small>Custo líquido {formatBookingMoney(reservation.retainedCostCents)}</small>
          )}
          {reservation.canEdit
            ? <button type="button" className="row-menu" aria-label={`Editar ${reservation.title}`} onClick={onEdit}>Editar</button>
            : null}
        </div>
      </div>
      {hasLinksOrFiles && (
        <div className="reservation-attachments" aria-label={`Links e comprovantes de ${reservation.title}`}>
          {reservation.externalUrl && (
            <a
              className="file-chip link-chip"
              href={reservation.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={reservation.externalUrl}
            >
              <span className="file-chip-icon link" aria-hidden="true"><LinkIcon /></span>
              <div className="file-chip-body">
                <strong>{reservation.externalUrlLabel || "Anúncio / fornecedor"}</strong>
                <span className="link-chip-url">{linkHostname(reservation.externalUrl)}</span>
              </div>
              <div className="file-chip-actions">
                <span className="link-chip-cta">Abrir ↗</span>
              </div>
            </a>
          )}
          {renderAttachmentCard ? reservation.attachments.map((attachment) => renderAttachmentCard(attachment)) : null}
        </div>
      )}
    </article>
  );
}
