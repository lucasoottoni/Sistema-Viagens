/** Date helpers for booking period display (date-only strings YYYY-MM-DD). */

const shortDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
});

const longDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function toDateOnly(value: string | null | undefined): string {
  if (!value) return "";
  return value.slice(0, 10);
}

export function formatShortDate(dateOnly: string): string {
  if (!dateOnly) return "";
  return shortDateFormatter.format(new Date(`${dateOnly}T12:00:00Z`)).replace(".", "");
}

export function formatLongDate(dateOnly: string): string {
  if (!dateOnly) return "";
  return longDateFormatter.format(new Date(`${dateOnly}T12:00:00Z`)).replace(".", "");
}

export function daysBetween(startDateOnly: string, endDateOnly: string): number {
  if (!startDateOnly || !endDateOnly) return 0;
  const start = Date.parse(`${startDateOnly}T12:00:00Z`);
  const end = Date.parse(`${endDateOnly}T12:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Inclusive list of YYYY-MM-DD dates between two date-only strings. */
export function eachDateOnly(startsOn: string, endsOn: string): string[] {
  if (!DATE_ONLY.test(startsOn)) return [];
  const end = DATE_ONLY.test(endsOn) ? endsOn : startsOn;
  if (end < startsOn) return [];
  const dates: string[] = [];
  let current = startsOn;
  while (current <= end) {
    dates.push(current);
    const next = new Date(`${current}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    current = next.toISOString().slice(0, 10);
    if (dates.length > 366) break;
  }
  return dates;
}

export type BookingPeriodDisplay = {
  summary: string;
  durationLabel: string | null;
  checkInLabel: string | null;
  checkOutLabel: string | null;
  detailLine: string;
};

/**
 * Builds period copy for reservation cards.
 * - lodging: nights between check-in and check-out
 * - car_rental / transport: days (same delta; same-day = 1 day)
 * - others: range when both dates exist
 */
export function formatBookingPeriod(
  category: string,
  startsOn: string,
  endsOn: string,
  tripTitle: string,
): BookingPeriodDisplay {
  const start = toDateOnly(startsOn);
  const end = toDateOnly(endsOn);
  const startLabel = start ? formatShortDate(start) : "";
  const endLabel = end ? formatShortDate(end) : "";

  if (!start) {
    return {
      summary: "Sem data",
      durationLabel: null,
      checkInLabel: null,
      checkOutLabel: null,
      detailLine: tripTitle,
    };
  }

  const delta = end ? daysBetween(start, end) : 0;
  let summary = startLabel;
  let durationLabel: string | null = null;
  let checkInLabel: string | null = null;
  let checkOutLabel: string | null = null;

  if (category === "lodging") {
    checkInLabel = `Entrada ${startLabel}`;
    if (end) {
      checkOutLabel = `Saída ${endLabel}`;
      summary = `${startLabel} – ${endLabel}`;
      if (delta > 0) {
        durationLabel = delta === 1 ? "1 noite" : `${delta} noites`;
      }
    }
  } else if (category === "car_rental" || category === "transport") {
    if (end) {
      summary = `${startLabel} – ${endLabel}`;
      const days = Math.max(delta, 1);
      durationLabel = days === 1 ? "1 dia" : `${days} dias`;
    } else {
      durationLabel = "1 dia";
    }
  } else if (end && end !== start) {
    summary = `${startLabel} – ${endLabel}`;
    if (delta > 0) {
      durationLabel = delta === 1 ? "1 dia" : `${delta} dias`;
    }
  }

  const parts = [summary, durationLabel, tripTitle].filter(Boolean);
  return {
    summary,
    durationLabel,
    checkInLabel,
    checkOutLabel,
    detailLine: parts.join(" · "),
  };
}

export function formatDisplayDate(dateOnly: string): string {
  if (!dateOnly) return "Escolher data";
  return formatLongDate(dateOnly);
}

export function monthMatrix(year: number, monthIndex: number): (string | null)[] {
  // monthIndex 0-11; returns 6 weeks of date-only strings or null padding
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = first.getUTCDay(); // 0 Sun
  // Week starts Monday for BR-friendly grid
  const offset = (startWeekday + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < offset; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const mm = String(monthIndex + 1).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    cells.push(`${year}-${mm}-${dd}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  while (cells.length < 42) cells.push(null);
  return cells;
}

export function shiftMonth(year: number, monthIndex: number, delta: number) {
  const date = new Date(Date.UTC(year, monthIndex + delta, 1));
  return { year: date.getUTCFullYear(), monthIndex: date.getUTCMonth() };
}

export function parseDateOnly(dateOnly: string): { year: number; monthIndex: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return null;
  const [y, m, d] = dateOnly.split("-").map(Number);
  return { year: y, monthIndex: m - 1, day: d };
}

export function todayDateOnly(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
