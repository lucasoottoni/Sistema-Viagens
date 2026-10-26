/**
 * Cancellation Deadline & Policy Resolver (A11 — Datas, horas e períodos).
 * Handles formatting and operational status evaluation for free-cancellation deadlines.
 */

export type CancellationDeadlineOptions = {
  /** Reference instant for evaluating active / expired / remaining status (defaults to new Date()). */
  now?: Date | string;
  /** Presentation IANA time zone (e.g. "UTC", "America/Sao_Paulo", defaults to "UTC"). */
  timeZone?: string;
};

export type CancellationStatus = {
  isPolicyKnown: boolean;
  isFreeCancellationActive: boolean;
  isExpired: boolean;
  daysRemaining: number | null;
  isUrgent: boolean;
  label: string;
};

export type ParsedCancellationDeadline = {
  hasTime: boolean;
  effectiveDeadline: Date;
  year: number;
  month: number;
  day: number;
  targetDate: Date;
};

/**
 * Parses an ISO date or datetime string into a structured deadline descriptor.
 * Validates calendar dates (rejecting impossible dates like 2026-02-30).
 */
export function parseCancellationDeadline(
  value: string | null | undefined,
): ParsedCancellationDeadline | null {
  if (!value || typeof value !== "string") {
    return null;
  }
  const raw = value.trim();
  if (!raw) {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i.exec(raw);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const hasTime = match[4] !== undefined;

  if (!hasTime) {
    return {
      hasTime: false,
      effectiveDeadline: new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999)),
      year,
      month,
      day,
      targetDate: calendarCheck,
    };
  }

  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const timezonePart = match[7];
  const isoString = timezonePart
    ? raw
    : `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}Z`;

  const dateObj = new Date(isoString);
  if (Number.isNaN(dateObj.getTime())) {
    return null;
  }

  return {
    hasTime: true,
    effectiveDeadline: dateObj,
    year,
    month,
    day,
    targetDate: dateObj,
  };
}

function resolveSafeTimeZone(timeZone?: string): string {
  const candidate = timeZone || "UTC";
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}

/**
 * Formats a cancellation deadline according to A11 requirements:
 * - If null, empty, or invalid: returns "Política não informada".
 * - If contains date with time: formats date and time (e.g. "Grátis até 01 nov às 18:00").
 * - If date only without time: formats explicitly indicating time was not informed (e.g. "Grátis até 01 nov (horário não informado)").
 */
export function formatCancellationDeadline(
  freeCancellationUntil: string | null | undefined,
  options?: CancellationDeadlineOptions,
): string {
  const parsed = parseCancellationDeadline(freeCancellationUntil);
  if (!parsed) {
    return "Política não informada";
  }

  if (!parsed.hasTime) {
    const fDate = new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "short",
      timeZone: "UTC",
    });
    const parts = fDate.formatToParts(parsed.targetDate);
    const dayStr = parts.find((p) => p.type === "day")?.value.padStart(2, "0") || String(parsed.day).padStart(2, "0");
    const monthStr = parts.find((p) => p.type === "month")?.value.replace(".", "").trim() || "";
    return `Grátis até ${dayStr} ${monthStr} (horário não informado)`;
  }

  const timeZone = resolveSafeTimeZone(options?.timeZone);
  const fDate = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    timeZone,
  });
  const dateParts = fDate.formatToParts(parsed.targetDate);
  const dayStr = dateParts.find((p) => p.type === "day")?.value.padStart(2, "0") || "";
  const monthStr = dateParts.find((p) => p.type === "month")?.value.replace(".", "").trim() || "";

  const fTime = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  });
  const timeParts = fTime.formatToParts(parsed.targetDate);
  const hourStr = timeParts.find((p) => p.type === "hour")?.value.padStart(2, "0") || "";
  const minStr = timeParts.find((p) => p.type === "minute")?.value.padStart(2, "0") || "";

  return `Grátis até ${dayStr} ${monthStr} às ${hourStr}:${minStr}`;
}

function parseReferenceNow(now?: Date | string): Date {
  if (now instanceof Date) {
    return Number.isNaN(now.getTime()) ? new Date() : now;
  }
  if (typeof now === "string") {
    const raw = now.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const [y, m, d] = raw.split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  return new Date();
}

/**
 * Evaluates the status of a free-cancellation policy:
 * - isPolicyKnown: whether the deadline is recognized as a valid date / datetime
 * - isFreeCancellationActive: whether the deadline has not yet passed
 * - isExpired: whether the deadline has passed
 * - daysRemaining: whole days remaining until expiration (0 when expired or due today, null when unknown)
 * - isUrgent: true when deadline is active and within 48 hours
 * - label: formatted deadline copy
 */
export function evaluateCancellationStatus(
  freeCancellationUntil: string | null | undefined,
  options?: CancellationDeadlineOptions,
): CancellationStatus {
  const parsed = parseCancellationDeadline(freeCancellationUntil);
  if (!parsed) {
    return {
      isPolicyKnown: false,
      isFreeCancellationActive: false,
      isExpired: false,
      daysRemaining: null,
      isUrgent: false,
      label: "Política não informada",
    };
  }

  const label = formatCancellationDeadline(freeCancellationUntil, options);
  const now = parseReferenceNow(options?.now);
  const diffMs = parsed.effectiveDeadline.getTime() - now.getTime();
  const isFreeCancellationActive = diffMs >= 0;
  const isExpired = !isFreeCancellationActive;
  const daysRemaining = isFreeCancellationActive
    ? Math.max(0, Math.floor(diffMs / (24 * 60 * 60 * 1000)))
    : 0;
  const isUrgent = isFreeCancellationActive && diffMs <= 48 * 60 * 60 * 1000;

  return {
    isPolicyKnown: true,
    isFreeCancellationActive,
    isExpired,
    daysRemaining,
    isUrgent,
    label,
  };
}
