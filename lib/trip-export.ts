import {
  bookingPaymentStatusLabel,
  calculateBookingEquivalentCents,
  calculateRetainedCostCents,
  compareBookingCostToBudget,
  normalizeBookingCostStatus,
  normalizeBookingPaymentStatus,
  normalizeOptionalCents,
  summarizeBookingFinancials,
  type BookingCostStatus,
  type BookingFinancialSnapshot,
  type BookingFinancialSummary,
  type BookingPaymentStatus,
} from "./booking-finance.ts";
import {
  formatLongDate,
  formatShortDate,
  toDateOnly,
} from "./dates.ts";
import {
  formatMoneyCents,
  normalizeShoppingCurrency,
  type ShoppingCurrency,
} from "./money.ts";
import {
  calculateShoppingTotals,
  type ShoppingCurrencyTotals,
  type ShoppingTotalsSummary,
} from "./shopping.ts";

/**
 * Category metadata for human-readable labels in exports.
 */
export const BOOKING_CATEGORY_LABELS: Record<string, string> = {
  flight: "Voo",
  lodging: "Hospedagem",
  car_rental: "Aluguel de carro",
  transport: "Transporte",
  fuel: "Combustível",
  toll: "Pedágio",
  parking: "Estacionamento",
  food: "Alimentação",
  activity: "Passeio / Atividade",
  insurance: "Seguro viagem",
  connectivity: "Conectividade / Chip",
  baggage: "Bagagem",
  visa: "Visto / Taxa de entrada",
  other: "Outros",
};

export const ITINERARY_CATEGORY_LABELS: Record<string, string> = {
  lodging: "Hospedagem",
  restaurant: "Restaurante",
  supermarket: "Supermercado",
  shop: "Compras",
  attraction: "Atração turística",
  activity: "Atividade",
  nightlife: "Vida noturna",
  transport: "Transporte",
  other: "Outro",
};

export const ITINERARY_STATUS_LABELS: Record<string, string> = {
  idea: "Ideia",
  planned: "Planejado",
  booked: "Reservado",
  done: "Concluído",
};

export const ITINERARY_PRIORITY_LABELS: Record<string, string> = {
  low: "Baixa",
  normal: "Normal",
  high: "Alta",
};

export const SHOPPING_STATUS_LABELS: Record<string, string> = {
  idea: "Ideia",
  researching: "Pesquisando",
  ready: "Pronto para comprar",
  purchased: "Comprado",
  skipped: "Ignorado",
};

export const SHOPPING_PRIORITY_LABELS: Record<string, string> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
  essential: "Essencial",
};

/**
 * Sanitizes a text string against CSV formula injection (CSV Injection / CWE-1236).
 * Escapes spreadsheet formulas even when prefixed by whitespace or control/format
 * characters that spreadsheet importers may ignore. The original text is retained
 * after the quote so the export remains reversible for consumers other than spreadsheets.
 */
export function sanitizeCsvFormula(value: string): string {
  if (typeof value !== "string" || value.length === 0) {
    return value;
  }
  if (value.startsWith("'")) {
    return value;
  }
  // Spreadsheet importers can discard more leading characters than JavaScript's `\s`
  // recognizes (for example NUL, C1 controls, Unicode NEL, or zero-width format chars).
  // Treat all Unicode whitespace, control, and format characters as ignorable prefixes.
  if (/^[\p{White_Space}\p{Cc}\p{Cf}\uFEFF]*[=+\-@]/u.test(value)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Formats and escapes a single value as an RFC 4180 CSV cell.
 * Sanitizes text against formula injection and escapes quotes, commas, and newlines.
 */
export function formatCsvCell(raw: unknown, delimiter = ","): string {
  if (raw === null || raw === undefined) {
    return "";
  }
  let str: string;
  if (typeof raw === "number") {
    str = String(raw);
  } else if (typeof raw === "boolean") {
    str = raw ? "true" : "false";
  } else {
    str = sanitizeCsvFormula(String(raw));
  }
  if (
    str.includes('"') ||
    str.includes(delimiter) ||
    str.includes("\n") ||
    str.includes("\r") ||
    str.startsWith("'")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Formats an array of cell values as a single CSV row.
 */
export function formatCsvRow(cells: unknown[], delimiter = ","): string {
  return cells.map((cell) => formatCsvCell(cell, delimiter)).join(delimiter);
}

// ---------------------------------------------------------------------------
// Input Types (Performs permissive normalization from any data structure)
// ---------------------------------------------------------------------------

export type TripExportMetadataInput = {
  id?: string | null;
  title?: string | null;
  destination?: string | null;
  description?: string | null;
  startsOn?: string | null;
  starts_on?: string | null;
  endsOn?: string | null;
  ends_on?: string | null;
  status?: string | null;
  budgetCents?: number | null;
  budget_cents?: number | null;
  ownerId?: string | null;
  owner_id?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  [key: string]: unknown;
};

export type BookingExportInput = {
  id?: string | null;
  tripId?: string | null;
  trip_id?: string | null;
  category?: string | null;
  title?: string | null;
  provider?: string | null;
  startsAt?: string | null;
  starts_at?: string | null;
  startsOn?: string | null;
  endsAt?: string | null;
  ends_at?: string | null;
  endsOn?: string | null;
  status?: string | null;
  paymentKind?: "cash" | "miles" | string | null;
  payment_kind?: "cash" | "miles" | string | null;
  costStatus?: "known" | "unknown" | string | null;
  cost_status?: "known" | "unknown" | string | null;
  cashAmountCents?: number | null;
  cash_amount_cents?: number | null;
  milesAmount?: number | null;
  miles_amount?: number | null;
  mileThousandCostCents?: number | null;
  mile_thousand_cost_cents?: number | null;
  feesCents?: number | null;
  fees_cents?: number | null;
  paymentStatus?: "paid" | "pending" | "unknown" | string | null;
  payment_status?: "paid" | "pending" | "unknown" | string | null;
  refundedAmountCents?: number | null;
  refunded_amount_cents?: number | null;
  disbursedAmountCents?: number | null;
  disbursed_amount_cents?: number | null;
  valueCents?: number | null;
  value_cents?: number | null;
  freeCancellationUntil?: string | null;
  free_cancellation_until?: string | null;
  cancelAt?: string | null;
  cancellationPolicy?: string | null;
  cancellation_policy?: string | null;
  confirmationCode?: string | null;
  confirmation_code?: string | null;
  externalUrl?: string | null;
  external_url?: string | null;
  notes?: string | null;
  bookingAttachments?: Array<{ fileName?: string; sizeBytes?: number }> | null;
  booking_attachments?: Array<{ file_name?: string; size_bytes?: number }> | null;
  attachments?: Array<{ fileName?: string; sizeBytes?: number }> | null;
  [key: string]: unknown;
};

export type ItineraryItemExportInput = {
  id?: string | null;
  stopId?: string | null;
  stop_id?: string | null;
  category?: string | null;
  title?: string | null;
  plannedOn?: string | null;
  planned_on?: string | null;
  plannedTime?: string | null;
  planned_time?: string | null;
  endsOn?: string | null;
  ends_on?: string | null;
  endsTime?: string | null;
  ends_time?: string | null;
  locationName?: string | null;
  location_name?: string | null;
  address?: string | null;
  mapUrl?: string | null;
  map_url?: string | null;
  locationPrecision?: string | null;
  location_precision?: string | null;
  locationSource?: string | null;
  location_source?: string | null;
  externalUrl?: string | null;
  external_url?: string | null;
  details?: string | null;
  status?: string | null;
  priority?: string | null;
  durationMinutes?: number | null;
  duration_minutes?: number | null;
  travelMinutes?: number | null;
  travel_minutes?: number | null;
  position?: number | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  [key: string]: unknown;
};

export type ItineraryStopExportInput = {
  id?: string | null;
  tripId?: string | null;
  trip_id?: string | null;
  cityName?: string | null;
  city_name?: string | null;
  region?: string | null;
  country?: string | null;
  startsOn?: string | null;
  starts_on?: string | null;
  endsOn?: string | null;
  ends_on?: string | null;
  notes?: string | null;
  position?: number | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  items?: ItineraryItemExportInput[] | null;
  [key: string]: unknown;
};

export type ShoppingSourceExportInput = {
  id?: string | null;
  itemId?: string | null;
  storeName?: string | null;
  productUrl?: string | null;
  cityName?: string | null;
  address?: string | null;
  observedPriceCents?: number | null;
  currency?: string | null;
  [key: string]: unknown;
};

export type ShoppingItemExportInput = {
  id?: string | null;
  listId?: string | null;
  list_id?: string | null;
  listTitle?: string | null;
  title?: string | null;
  description?: string | null;
  category?: string | null;
  status?: string | null;
  priority?: string | null;
  quantity?: number | null;
  brand?: string | null;
  model?: string | null;
  size?: string | null;
  color?: string | null;
  sku?: string | null;
  recipient?: string | null;
  currency?: string | null;
  targetPriceCents?: number | null;
  target_price_cents?: number | null;
  actualPriceCents?: number | null;
  actual_price_cents?: number | null;
  practicalNotes?: string | null;
  practical_notes?: string | null;
  purchasedAt?: string | null;
  purchased_at?: string | null;
  position?: number | null;
  sources?: ShoppingSourceExportInput[] | null;
  [key: string]: unknown;
};

export type ShoppingListExportInput = {
  id?: string | null;
  tripId?: string | null;
  trip_id?: string | null;
  title?: string | null;
  notes?: string | null;
  position?: number | null;
  items?: ShoppingItemExportInput[] | null;
  [key: string]: unknown;
};

export type TripExportInput = {
  trip?: TripExportMetadataInput | null;
  id?: string | null;
  title?: string | null;
  destination?: string | null;
  description?: string | null;
  startsOn?: string | null;
  starts_on?: string | null;
  endsOn?: string | null;
  ends_on?: string | null;
  status?: string | null;
  budgetCents?: number | null;
  budget_cents?: number | null;

  bookings?: BookingExportInput[] | null;
  reservations?: BookingExportInput[] | null;

  itinerary?: ItineraryStopExportInput[] | null;
  itineraryStops?: ItineraryStopExportInput[] | null;
  stops?: ItineraryStopExportInput[] | null;
  itineraryItems?: ItineraryItemExportInput[] | null;

  shopping?: ShoppingListExportInput[] | null;
  shoppingLists?: ShoppingListExportInput[] | null;
  lists?: ShoppingListExportInput[] | null;
  shoppingItems?: ShoppingItemExportInput[] | null;

  exportedAt?: string | null;
  [key: string]: unknown;
};

// ---------------------------------------------------------------------------
// Normalized Model Output Types
// ---------------------------------------------------------------------------

export type NormalizedTripMetadata = {
  id: string;
  title: string;
  destination: string;
  description: string;
  startsOn: string;
  endsOn: string;
  formattedStartsOn: string;
  formattedEndsOn: string;
  status: string;
  budgetCents: number | null;
  formattedBudget: string;
};

export type NormalizedBookingExport = {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  provider: string;
  startsOn: string;
  endsOn: string;
  formattedStartsOn: string;
  formattedEndsOn: string;
  status: string;
  paymentKind: "cash" | "miles";
  costStatus: BookingCostStatus;
  paymentStatus: BookingPaymentStatus;
  paymentStatusLabel: string;
  cashAmountCents: number | null;
  formattedCashAmount: string;
  milesAmount: number;
  formattedMiles: string;
  mileThousandCostCents: number | null;
  formattedMileThousandCost: string;
  feesCents: number;
  formattedFees: string;
  calculatedEquivalentCents: number | null;
  formattedEquivalent: string;
  refundedAmountCents: number | null;
  formattedRefundedAmount: string;
  disbursedAmountCents: number | null;
  formattedDisbursedAmount: string;
  retainedCostCents: number | null;
  formattedRetainedCost: string;
  freeCancellationUntil: string;
  formattedCancellationUntil: string;
  confirmationCode: string;
  cancellationPolicy: string;
  externalUrl: string;
  notes: string;
  attachmentsCount: number;
};

export type NormalizedItineraryItemExport = {
  id: string;
  stopId: string;
  cityName: string;
  category: string;
  categoryLabel: string;
  title: string;
  plannedOn: string;
  formattedPlannedOn: string;
  plannedTime: string;
  endsOn: string;
  endsTime: string;
  locationName: string;
  address: string;
  mapUrl: string;
  locationPrecision: string;
  externalUrl: string;
  details: string;
  status: string;
  statusLabel: string;
  priority: string;
  priorityLabel: string;
  durationMinutes: number | null;
  travelMinutes: number | null;
  position: number;
};

export type NormalizedItineraryStopExport = {
  id: string;
  cityName: string;
  region: string;
  country: string;
  startsOn: string;
  endsOn: string;
  formattedStartsOn: string;
  formattedEndsOn: string;
  notes: string;
  position: number;
  items: NormalizedItineraryItemExport[];
};

export type NormalizedShoppingItemExport = {
  id: string;
  listId: string;
  listTitle: string;
  title: string;
  description: string;
  category: string;
  status: string;
  statusLabel: string;
  priority: string;
  priorityLabel: string;
  quantity: number;
  currency: ShoppingCurrency;
  targetPriceCents: number | null;
  formattedTargetPrice: string;
  actualPriceCents: number | null;
  formattedActualPrice: string;
  brand: string;
  model: string;
  size: string;
  color: string;
  sku: string;
  recipient: string;
  practicalNotes: string;
  purchasedAt: string;
  sourcesCount: number;
  position: number;
};

export type NormalizedShoppingListExport = {
  id: string;
  title: string;
  notes: string;
  position: number;
  items: NormalizedShoppingItemExport[];
};

export type NormalizedShoppingCurrencySummary = ShoppingCurrencyTotals & {
  formattedPlanned: string;
  formattedPurchased: string;
  formattedActualPurchased: string;
  formattedPending: string;
};

export type NormalizedFinancialSummary = {
  budget: {
    budgetCents: number | null;
    formattedBudget: string;
    mappedCostCents: number;
    formattedMappedCost: string;
    remainingCents: number | null;
    formattedRemaining: string;
    isOverBudget: boolean;
    percentage: number | null;
    progressPercentage: number;
  };
  bookings: BookingFinancialSummary & {
    formattedActiveKnownCost: string;
    formattedTotalMappedCost: string;
    formattedPaidValue: string;
    formattedPendingValue: string;
    formattedDisbursedValue: string;
    formattedRefundedValue: string;
    formattedMilesFees: string;
    formattedTotalMiles: string;
  };
  shopping: {
    BRL: NormalizedShoppingCurrencySummary;
    USD: NormalizedShoppingCurrencySummary;
    hasOverflow: boolean;
  };
};

export type TripExportModel = {
  exportVersion: string;
  exportedAt: string;
  trip: NormalizedTripMetadata;
  financialSummary: NormalizedFinancialSummary;
  bookings: NormalizedBookingExport[];
  itinerary: NormalizedItineraryStopExport[];
  itineraryItems: NormalizedItineraryItemExport[];
  shoppingLists: NormalizedShoppingListExport[];
  shoppingItems: NormalizedShoppingItemExport[];
};

// ---------------------------------------------------------------------------
// Model Builder
// ---------------------------------------------------------------------------

export function buildTripExportModel(data: TripExportInput): TripExportModel {
  const tripMeta = (data.trip ||
    (data.title || data.id ? (data as TripExportMetadataInput) : {})) as TripExportMetadataInput;

  const id = String(tripMeta.id || "").trim();
  const title = String(tripMeta.title || "Viagem sem título").trim();
  const destination = String(tripMeta.destination || "").trim();
  const description = String(tripMeta.description || "").trim();
  const startsOn = toDateOnly(tripMeta.startsOn || tripMeta.starts_on);
  const endsOn = toDateOnly(tripMeta.endsOn || tripMeta.ends_on);
  const status = String(tripMeta.status || "planejada").trim();
  const budgetCents = normalizeOptionalCents(tripMeta.budgetCents ?? tripMeta.budget_cents);

  const trip: NormalizedTripMetadata = {
    id,
    title,
    destination,
    description,
    startsOn,
    endsOn,
    formattedStartsOn: startsOn ? formatLongDate(startsOn) : "",
    formattedEndsOn: endsOn ? formatLongDate(endsOn) : "",
    status,
    budgetCents,
    formattedBudget: budgetCents !== null ? formatMoneyCents(budgetCents, "BRL") : "—",
  };

  // 1. Process Bookings
  const tripRecord = (data.trip && typeof data.trip === "object") ? (data.trip as Record<string, unknown>) : null;
  const tripBookings = tripRecord && Array.isArray(tripRecord.bookings) ? (tripRecord.bookings as BookingExportInput[]) : null;
  const tripReservations = tripRecord && Array.isArray(tripRecord.reservations) ? (tripRecord.reservations as BookingExportInput[]) : null;

  const rawBookings: BookingExportInput[] =
    (Array.isArray(data.bookings) ? data.bookings : null) ||
    (Array.isArray(data.reservations) ? data.reservations : null) ||
    tripBookings ||
    tripReservations ||
    [];

  const bookings: NormalizedBookingExport[] = [];
  const financialSnapshots: BookingFinancialSnapshot[] = [];

  for (const b of rawBookings) {
    if (!b) continue;
    const bookingId = String(b.id || "").trim();
    const category = String(b.category || "other").trim().toLowerCase();
    const categoryLabel = BOOKING_CATEGORY_LABELS[category] || "Outros";
    const bTitle = String(b.title || "").trim();
    const provider = String(b.provider || "").trim();
    const bStartsOn = toDateOnly(b.startsAt || b.starts_at || b.startsOn);
    const bEndsOn = toDateOnly(b.endsAt || b.ends_at || b.endsOn);
    const opStatus = String(b.status || "planned").trim().toLowerCase();
    const paymentKind = (b.paymentKind || b.payment_kind) === "miles" ? "miles" : "cash";

    const cashAmountCents = normalizeOptionalCents(b.cashAmountCents ?? b.cash_amount_cents);
    const rawMiles = b.milesAmount ?? b.miles_amount;
    const milesAmount =
      typeof rawMiles === "number" && Number.isSafeInteger(rawMiles) ? Math.max(0, rawMiles) : 0;
    const mileThousandCostCents = normalizeOptionalCents(
      b.mileThousandCostCents ?? b.mile_thousand_cost_cents,
    );
    const feesCents = normalizeOptionalCents(b.feesCents ?? b.fees_cents) ?? 0;

    const costStatus = normalizeBookingCostStatus(
      b.costStatus ?? b.cost_status,
      paymentKind,
      cashAmountCents,
      milesAmount,
      mileThousandCostCents,
    );

    const paymentStatus = normalizeBookingPaymentStatus(
      b.paymentStatus ?? b.payment_status,
      opStatus,
    );
    const paymentStatusLabel = bookingPaymentStatusLabel(paymentStatus);

    let calculatedEquivalentCents = calculateBookingEquivalentCents(
      costStatus,
      paymentKind,
      cashAmountCents,
      milesAmount,
      mileThousandCostCents,
      feesCents,
    );

    // If equivalent calculation was unknown, but explicit valueCents was already present
    if (calculatedEquivalentCents === null) {
      const explicitValue = normalizeOptionalCents(b.valueCents ?? b.value_cents);
      if (explicitValue !== null && costStatus === "known") {
        calculatedEquivalentCents = explicitValue;
      }
    }

    const refundedAmountCents = normalizeOptionalCents(
      b.refundedAmountCents ?? b.refunded_amount_cents,
    );
    const disbursedAmountCents = normalizeOptionalCents(
      b.disbursedAmountCents ?? b.disbursed_amount_cents,
    );
    const retainedCostCents = calculateRetainedCostCents(
      calculatedEquivalentCents,
      refundedAmountCents,
    );

    const freeCancellationUntil = toDateOnly(
      b.freeCancellationUntil || b.free_cancellation_until || b.cancelAt,
    );
    const confirmationCode = String(b.confirmationCode || b.confirmation_code || "").trim();
    const cancellationPolicy = String(b.cancellationPolicy || b.cancellation_policy || "").trim();
    const externalUrl = String(b.externalUrl || b.external_url || "").trim();
    const notes = String(b.notes || "").trim();

    const rawAttachments = b.bookingAttachments || b.booking_attachments || b.attachments || [];
    const attachmentsCount = Array.isArray(rawAttachments) ? rawAttachments.length : 0;

    bookings.push({
      id: bookingId,
      category,
      categoryLabel,
      title: bTitle,
      provider,
      startsOn: bStartsOn,
      endsOn: bEndsOn,
      formattedStartsOn: bStartsOn ? formatLongDate(bStartsOn) : "",
      formattedEndsOn: bEndsOn ? formatLongDate(bEndsOn) : "",
      status: opStatus,
      paymentKind,
      costStatus,
      paymentStatus,
      paymentStatusLabel,
      cashAmountCents,
      formattedCashAmount: cashAmountCents !== null ? formatMoneyCents(cashAmountCents, "BRL") : "—",
      milesAmount,
      formattedMiles: milesAmount > 0 ? milesAmount.toLocaleString("pt-BR") : "—",
      mileThousandCostCents,
      formattedMileThousandCost:
        mileThousandCostCents !== null ? formatMoneyCents(mileThousandCostCents, "BRL") : "—",
      feesCents,
      formattedFees: feesCents > 0 ? formatMoneyCents(feesCents, "BRL") : "—",
      calculatedEquivalentCents,
      formattedEquivalent:
        calculatedEquivalentCents !== null ? formatMoneyCents(calculatedEquivalentCents, "BRL") : "—",
      refundedAmountCents,
      formattedRefundedAmount:
        refundedAmountCents !== null ? formatMoneyCents(refundedAmountCents, "BRL") : "—",
      disbursedAmountCents,
      formattedDisbursedAmount:
        disbursedAmountCents !== null ? formatMoneyCents(disbursedAmountCents, "BRL") : "—",
      retainedCostCents,
      formattedRetainedCost:
        retainedCostCents !== null ? formatMoneyCents(retainedCostCents, "BRL") : "—",
      freeCancellationUntil,
      formattedCancellationUntil: freeCancellationUntil ? formatShortDate(freeCancellationUntil) : "",
      confirmationCode,
      cancellationPolicy,
      externalUrl,
      notes,
      attachmentsCount,
    });

    financialSnapshots.push({
      category,
      status: opStatus,
      valueCents: calculatedEquivalentCents,
      paymentStatus,
      paymentKind,
      refundedAmountCents,
      disbursedAmountCents,
      milesAmount,
      feesCents,
    });
  }

  const rawFinancialSummary = summarizeBookingFinancials(financialSnapshots);
  const budgetComparison = compareBookingCostToBudget(
    rawFinancialSummary.totalMappedCostCents,
    budgetCents,
  );

  // 2. Process Itinerary Stops and Items
  const rawStops: ItineraryStopExportInput[] =
    data.itinerary || data.itineraryStops || data.stops || [];
  const rawDirectItems: ItineraryItemExportInput[] = data.itineraryItems || [];

  const itinerary: NormalizedItineraryStopExport[] = [];
  const itineraryItems: NormalizedItineraryItemExport[] = [];

  for (const s of rawStops) {
    if (!s) continue;
    const stopId = String(s.id || "").trim();
    const cityName = String(s.cityName || s.city_name || "").trim();
    const region = String(s.region || "").trim();
    const country = String(s.country || "").trim();
    const sStartsOn = toDateOnly(s.startsOn || s.starts_on);
    const sEndsOn = toDateOnly(s.endsOn || s.ends_on);
    const sNotes = String(s.notes || "").trim();
    const position = typeof s.position === "number" ? s.position : 0;

    const stopItems: NormalizedItineraryItemExport[] = [];
    const rawItems: ItineraryItemExportInput[] = s.items || [];

    for (const item of rawItems) {
      if (!item) continue;
      const itemId = String(item.id || "").trim();
      const itemStopId = String(item.stopId || item.stop_id || stopId).trim();
      const itemCategory = String(item.category || "other").trim().toLowerCase();
      const itemCategoryLabel = ITINERARY_CATEGORY_LABELS[itemCategory] || "Outro";
      const itemTitle = String(item.title || "").trim();
      const plannedOn = toDateOnly(item.plannedOn || item.planned_on);
      const plannedTime = String(item.plannedTime || item.planned_time || "").trim();
      const itemEndsOn = toDateOnly(item.endsOn || item.ends_on);
      const endsTime = String(item.endsTime || item.ends_time || "").trim();
      const locationName = String(item.locationName || item.location_name || "").trim();
      const address = String(item.address || "").trim();
      const mapUrl = String(item.mapUrl || item.map_url || "").trim();
      const locationPrecision = String(
        item.locationPrecision || item.location_precision || "unverified",
      ).trim();
      const itemExternalUrl = String(item.externalUrl || item.external_url || "").trim();
      const details = String(item.details || "").trim();
      const itemStatus = String(item.status || "planned").trim().toLowerCase();
      const itemStatusLabel = ITINERARY_STATUS_LABELS[itemStatus] || itemStatus;
      const priority = String(item.priority || "normal").trim().toLowerCase();
      const priorityLabel = ITINERARY_PRIORITY_LABELS[priority] || priority;
      const rawDuration = item.durationMinutes ?? item.duration_minutes;
      const durationMinutes =
        typeof rawDuration === "number" && Number.isFinite(rawDuration) ? rawDuration : null;
      const rawTravel = item.travelMinutes ?? item.travel_minutes;
      const travelMinutes =
        typeof rawTravel === "number" && Number.isFinite(rawTravel) ? rawTravel : null;
      const itemPosition = typeof item.position === "number" ? item.position : 0;

      const normalizedItem: NormalizedItineraryItemExport = {
        id: itemId,
        stopId: itemStopId,
        cityName,
        category: itemCategory,
        categoryLabel: itemCategoryLabel,
        title: itemTitle,
        plannedOn,
        formattedPlannedOn: plannedOn ? formatShortDate(plannedOn) : "",
        plannedTime,
        endsOn: itemEndsOn,
        endsTime,
        locationName,
        address,
        mapUrl,
        locationPrecision,
        externalUrl: itemExternalUrl,
        details,
        status: itemStatus,
        statusLabel: itemStatusLabel,
        priority,
        priorityLabel,
        durationMinutes,
        travelMinutes,
        position: itemPosition,
      };

      stopItems.push(normalizedItem);
      itineraryItems.push(normalizedItem);
    }

    itinerary.push({
      id: stopId,
      cityName,
      region,
      country,
      startsOn: sStartsOn,
      endsOn: sEndsOn,
      formattedStartsOn: sStartsOn ? formatLongDate(sStartsOn) : "",
      formattedEndsOn: sEndsOn ? formatLongDate(sEndsOn) : "",
      notes: sNotes,
      position,
      items: stopItems,
    });
  }

  // Handle direct standalone itinerary items if any
  for (const item of rawDirectItems) {
    if (!item) continue;
    const itemId = String(item.id || "").trim();
    const itemStopId = String(item.stopId || item.stop_id || "").trim();
    const matchingStop = itinerary.find((s) => s.id === itemStopId);
    const cityName = matchingStop?.cityName || String(item.locationName || "").trim();
    const itemCategory = String(item.category || "other").trim().toLowerCase();
    const plannedOn = toDateOnly(item.plannedOn || item.planned_on);
    const itemStatus = String(item.status || "planned").trim().toLowerCase();
    const priority = String(item.priority || "normal").trim().toLowerCase();

    const normalizedItem: NormalizedItineraryItemExport = {
      id: itemId,
      stopId: itemStopId,
      cityName,
      category: itemCategory,
      categoryLabel: ITINERARY_CATEGORY_LABELS[itemCategory] || "Outro",
      title: String(item.title || "").trim(),
      plannedOn,
      formattedPlannedOn: plannedOn ? formatShortDate(plannedOn) : "",
      plannedTime: String(item.plannedTime || item.planned_time || "").trim(),
      endsOn: toDateOnly(item.endsOn || item.ends_on),
      endsTime: String(item.endsTime || item.ends_time || "").trim(),
      locationName: String(item.locationName || item.location_name || "").trim(),
      address: String(item.address || "").trim(),
      mapUrl: String(item.mapUrl || item.map_url || "").trim(),
      locationPrecision: String(item.locationPrecision || item.location_precision || "unverified").trim(),
      externalUrl: String(item.externalUrl || item.external_url || "").trim(),
      details: String(item.details || "").trim(),
      status: itemStatus,
      statusLabel: ITINERARY_STATUS_LABELS[itemStatus] || itemStatus,
      priority,
      priorityLabel: ITINERARY_PRIORITY_LABELS[priority] || priority,
      durationMinutes:
        typeof item.durationMinutes === "number" && Number.isFinite(item.durationMinutes)
          ? item.durationMinutes
          : typeof item.duration_minutes === "number" && Number.isFinite(item.duration_minutes)
            ? item.duration_minutes
            : null,
      travelMinutes:
        typeof item.travelMinutes === "number" && Number.isFinite(item.travelMinutes)
          ? item.travelMinutes
          : typeof item.travel_minutes === "number" && Number.isFinite(item.travel_minutes)
            ? item.travel_minutes
            : null,
      position: typeof item.position === "number" ? item.position : 0,
    };
    itineraryItems.push(normalizedItem);
  }

  // 3. Process Shopping Lists and Items (Strict BRL / USD segregation)
  const rawLists: ShoppingListExportInput[] =
    data.shopping || data.shoppingLists || data.lists || [];
  const rawDirectShoppingItems: ShoppingItemExportInput[] = data.shoppingItems || [];

  const shoppingLists: NormalizedShoppingListExport[] = [];
  const shoppingItems: NormalizedShoppingItemExport[] = [];

  for (const list of rawLists) {
    if (!list) continue;
    const listId = String(list.id || "").trim();
    const listTitle = String(list.title || "Lista de compras").trim();
    const listNotes = String(list.notes || "").trim();
    const position = typeof list.position === "number" ? list.position : 0;

    const listItems: NormalizedShoppingItemExport[] = [];
    const rawItems = list.items || [];

    for (const item of rawItems) {
      if (!item) continue;
      const itemId = String(item.id || "").trim();
      const currency = normalizeShoppingCurrency(item.currency);
      const targetPriceCents = normalizeOptionalCents(item.targetPriceCents ?? item.target_price_cents);
      const actualPriceCents = normalizeOptionalCents(item.actualPriceCents ?? item.actual_price_cents);
      const itemStatus = String(item.status || "idea").trim().toLowerCase();
      const priority = String(item.priority || "medium").trim().toLowerCase();

      const sourcesCount = Array.isArray(item.sources) ? item.sources.length : 0;
      const quantity = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1;

      const normalizedItem: NormalizedShoppingItemExport = {
        id: itemId,
        listId,
        listTitle,
        title: String(item.title || "").trim(),
        description: String(item.description || "").trim(),
        category: String(item.category || "").trim(),
        status: itemStatus,
        statusLabel: SHOPPING_STATUS_LABELS[itemStatus] || itemStatus,
        priority,
        priorityLabel: SHOPPING_PRIORITY_LABELS[priority] || priority,
        quantity,
        currency,
        targetPriceCents,
        formattedTargetPrice:
          targetPriceCents !== null ? formatMoneyCents(targetPriceCents, currency) : "—",
        actualPriceCents,
        formattedActualPrice:
          actualPriceCents !== null ? formatMoneyCents(actualPriceCents, currency) : "—",
        brand: String(item.brand || "").trim(),
        model: String(item.model || "").trim(),
        size: String(item.size || "").trim(),
        color: String(item.color || "").trim(),
        sku: String(item.sku || "").trim(),
        recipient: String(item.recipient || "").trim(),
        practicalNotes: String(item.practicalNotes || item.practical_notes || "").trim(),
        purchasedAt: String(item.purchasedAt || item.purchased_at || "").trim(),
        sourcesCount,
        position: typeof item.position === "number" ? item.position : 0,
      };

      listItems.push(normalizedItem);
      shoppingItems.push(normalizedItem);
    }

    shoppingLists.push({
      id: listId,
      title: listTitle,
      notes: listNotes,
      position,
      items: listItems,
    });
  }

  // Handle direct standalone shopping items if any
  for (const item of rawDirectShoppingItems) {
    if (!item) continue;
    const itemId = String(item.id || "").trim();
    const listId = String(item.listId || item.list_id || "").trim();
    const listTitle = String(item.listTitle || "").trim();
    const currency = normalizeShoppingCurrency(item.currency);
    const targetPriceCents = normalizeOptionalCents(item.targetPriceCents ?? item.target_price_cents);
    const actualPriceCents = normalizeOptionalCents(item.actualPriceCents ?? item.actual_price_cents);
    const itemStatus = String(item.status || "idea").trim().toLowerCase();
    const priority = String(item.priority || "medium").trim().toLowerCase();

    shoppingItems.push({
      id: itemId,
      listId,
      listTitle,
      title: String(item.title || "").trim(),
      description: String(item.description || "").trim(),
      category: String(item.category || "").trim(),
      status: itemStatus,
      statusLabel: SHOPPING_STATUS_LABELS[itemStatus] || itemStatus,
      priority,
      priorityLabel: SHOPPING_PRIORITY_LABELS[priority] || priority,
      quantity: typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1,
      currency,
      targetPriceCents,
      formattedTargetPrice:
        targetPriceCents !== null ? formatMoneyCents(targetPriceCents, currency) : "—",
      actualPriceCents,
      formattedActualPrice:
        actualPriceCents !== null ? formatMoneyCents(actualPriceCents, currency) : "—",
      brand: String(item.brand || "").trim(),
      model: String(item.model || "").trim(),
      size: String(item.size || "").trim(),
      color: String(item.color || "").trim(),
      sku: String(item.sku || "").trim(),
      recipient: String(item.recipient || "").trim(),
      practicalNotes: String(item.practicalNotes || item.practical_notes || "").trim(),
      purchasedAt: String(item.purchasedAt || item.purchased_at || "").trim(),
      sourcesCount: Array.isArray(item.sources) ? item.sources.length : 0,
      position: typeof item.position === "number" ? item.position : 0,
    });
  }

  // Calculate shopping totals segregated by BRL and USD
  const shoppingTotalsSummary: ShoppingTotalsSummary = calculateShoppingTotals(shoppingItems);

  const normalizeCurrencyTotals = (
    totals: ShoppingCurrencyTotals,
  ): NormalizedShoppingCurrencySummary => ({
    ...totals,
    formattedPlanned: totals.plannedCents !== null ? formatMoneyCents(totals.plannedCents, totals.currency) : "—",
    formattedPurchased:
      totals.purchasedCents !== null ? formatMoneyCents(totals.purchasedCents, totals.currency) : "—",
    formattedActualPurchased:
      totals.actualPurchasedCents !== null
        ? formatMoneyCents(totals.actualPurchasedCents, totals.currency)
        : "—",
    formattedPending:
      totals.pendingCents !== null ? formatMoneyCents(totals.pendingCents, totals.currency) : "—",
  });

  const financialSummary: NormalizedFinancialSummary = {
    budget: {
      budgetCents,
      formattedBudget: trip.formattedBudget,
      mappedCostCents: rawFinancialSummary.totalMappedCostCents,
      formattedMappedCost: formatMoneyCents(rawFinancialSummary.totalMappedCostCents, "BRL"),
      remainingCents: budgetComparison ? budgetComparison.remainingCents : null,
      formattedRemaining:
        budgetComparison ? formatMoneyCents(budgetComparison.remainingCents, "BRL") : "—",
      isOverBudget: budgetComparison ? budgetComparison.isOverBudget : false,
      percentage: budgetComparison ? budgetComparison.percentage : null,
      progressPercentage: budgetComparison ? budgetComparison.progressPercentage : 0,
    },
    bookings: {
      ...rawFinancialSummary,
      formattedActiveKnownCost: formatMoneyCents(rawFinancialSummary.activeKnownCostCents, "BRL"),
      formattedTotalMappedCost: formatMoneyCents(rawFinancialSummary.totalMappedCostCents, "BRL"),
      formattedPaidValue: formatMoneyCents(rawFinancialSummary.paidValueCents, "BRL"),
      formattedPendingValue: formatMoneyCents(rawFinancialSummary.pendingValueCents, "BRL"),
      formattedDisbursedValue: formatMoneyCents(rawFinancialSummary.disbursedValueCents, "BRL"),
      formattedRefundedValue: formatMoneyCents(rawFinancialSummary.refundedValueCents, "BRL"),
      formattedMilesFees: formatMoneyCents(rawFinancialSummary.milesFeesCents, "BRL"),
      formattedTotalMiles:
        rawFinancialSummary.totalMiles > 0
          ? rawFinancialSummary.totalMiles.toLocaleString("pt-BR")
          : "0",
    },
    shopping: {
      BRL: normalizeCurrencyTotals(shoppingTotalsSummary.BRL),
      USD: normalizeCurrencyTotals(shoppingTotalsSummary.USD),
      hasOverflow: shoppingTotalsSummary.hasOverflow,
    },
  };

  const exportedAt = data.exportedAt || new Date().toISOString();

  return {
    exportVersion: "1.0",
    exportedAt,
    trip,
    financialSummary,
    bookings,
    itinerary,
    itineraryItems,
    shoppingLists,
    shoppingItems,
  };
}

// ---------------------------------------------------------------------------
// JSON Export
// ---------------------------------------------------------------------------

export type TripExportJsonOptions = {
  pretty?: boolean;
};

/**
 * Exports complete trip data to a structured JSON string.
 */
export function exportTripToJSON(
  data: TripExportInput,
  options?: TripExportJsonOptions,
): string {
  const model = buildTripExportModel(data);
  const pretty = options?.pretty !== false;
  return JSON.stringify(model, null, pretty ? 2 : undefined);
}

// ---------------------------------------------------------------------------
// CSV Export
// ---------------------------------------------------------------------------

export type TripExportCsvSection =
  | "all"
  | "summary"
  | "bookings"
  | "itinerary"
  | "shopping";

export type TripExportCsvOptions = {
  section?: TripExportCsvSection;
  delimiter?: string;
  bom?: boolean;
};

export type TripExportCsvSections = {
  summary: string;
  bookings: string;
  itinerary: string;
  shopping: string;
  all: string;
};

/**
 * Builds individual CSV sections for the trip.
 */
export function exportTripToCSVSections(
  data: TripExportInput,
  options?: TripExportCsvOptions,
): TripExportCsvSections {
  const model = buildTripExportModel(data);
  const delim = options?.delimiter || ",";

  // Section 1: Summary Table (Key-Value)
  const summaryRows: string[] = [
    formatCsvRow(["Campo", "Valor"], delim),
    formatCsvRow(["ID da Viagem", model.trip.id], delim),
    formatCsvRow(["Título", model.trip.title], delim),
    formatCsvRow(["Destino", model.trip.destination], delim),
    formatCsvRow(["Descrição", model.trip.description], delim),
    formatCsvRow(["Status", model.trip.status], delim),
    formatCsvRow(["Data de Início", model.trip.startsOn], delim),
    formatCsvRow(["Data de Término", model.trip.endsOn], delim),
    formatCsvRow(["Início Formatado", model.trip.formattedStartsOn], delim),
    formatCsvRow(["Término Formatado", model.trip.formattedEndsOn], delim),
    formatCsvRow(["Orçamento (Centavos)", model.trip.budgetCents ?? ""], delim),
    formatCsvRow(["Orçamento Formatado", model.trip.formattedBudget], delim),
    formatCsvRow(["Custo Mapeado Reservas (Centavos)", model.financialSummary.budget.mappedCostCents], delim),
    formatCsvRow(["Custo Mapeado Reservas Formatado", model.financialSummary.budget.formattedMappedCost], delim),
    formatCsvRow(["Saldo Restante Orçamento (Centavos)", model.financialSummary.budget.remainingCents ?? ""], delim),
    formatCsvRow(["Saldo Restante Orçamento Formatado", model.financialSummary.budget.formattedRemaining], delim),
    formatCsvRow(["Estourou Orçamento", model.financialSummary.budget.isOverBudget ? "Sim" : "Não"], delim),
    formatCsvRow(["Progresso Orçamento (%)", model.financialSummary.budget.progressPercentage], delim),
    formatCsvRow(["Total Reservas Pagas (Centavos)", model.financialSummary.bookings.paidValueCents], delim),
    formatCsvRow(["Total Reservas Pagas Formatado", model.financialSummary.bookings.formattedPaidValue], delim),
    formatCsvRow(["Total Reservas Pendentes (Centavos)", model.financialSummary.bookings.pendingValueCents], delim),
    formatCsvRow(["Total Reservas Pendentes Formatado", model.financialSummary.bookings.formattedPendingValue], delim),
    formatCsvRow(["Total Desembolsado (Centavos)", model.financialSummary.bookings.disbursedValueCents], delim),
    formatCsvRow(["Total Desembolsado Formatado", model.financialSummary.bookings.formattedDisbursedValue], delim),
    formatCsvRow(["Total Reembolsado (Centavos)", model.financialSummary.bookings.refundedValueCents], delim),
    formatCsvRow(["Total Reembolsado Formatado", model.financialSummary.bookings.formattedRefundedValue], delim),
    formatCsvRow(["Total de Milhas Utilizadas", model.financialSummary.bookings.totalMiles], delim),
    formatCsvRow(["Total de Milhas Formatado", model.financialSummary.bookings.formattedTotalMiles], delim),
    formatCsvRow(["Taxas de Milhas (Centavos)", model.financialSummary.bookings.milesFeesCents], delim),
    formatCsvRow(["Taxas de Milhas Formatado", model.financialSummary.bookings.formattedMilesFees], delim),
    formatCsvRow(["Compras BRL Planejado (Centavos)", model.financialSummary.shopping.BRL.plannedCents ?? ""], delim),
    formatCsvRow(["Compras BRL Planejado Formatado", model.financialSummary.shopping.BRL.formattedPlanned], delim),
    formatCsvRow(["Compras BRL Comprado Efetivo (Centavos)", model.financialSummary.shopping.BRL.purchasedCents ?? ""], delim),
    formatCsvRow(["Compras BRL Comprado Efetivo Formatado", model.financialSummary.shopping.BRL.formattedPurchased], delim),
    formatCsvRow(["Compras BRL Comprado Real (Centavos)", model.financialSummary.shopping.BRL.actualPurchasedCents ?? ""], delim),
    formatCsvRow(["Compras BRL Comprado Real Formatado", model.financialSummary.shopping.BRL.formattedActualPurchased], delim),
    formatCsvRow(["Compras BRL Pendente (Centavos)", model.financialSummary.shopping.BRL.pendingCents ?? ""], delim),
    formatCsvRow(["Compras BRL Pendente Formatado", model.financialSummary.shopping.BRL.formattedPending], delim),
    formatCsvRow(["Compras USD Planejado (Centavos)", model.financialSummary.shopping.USD.plannedCents ?? ""], delim),
    formatCsvRow(["Compras USD Planejado Formatado", model.financialSummary.shopping.USD.formattedPlanned], delim),
    formatCsvRow(["Compras USD Comprado Efetivo (Centavos)", model.financialSummary.shopping.USD.purchasedCents ?? ""], delim),
    formatCsvRow(["Compras USD Comprado Efetivo Formatado", model.financialSummary.shopping.USD.formattedPurchased], delim),
    formatCsvRow(["Compras USD Comprado Real (Centavos)", model.financialSummary.shopping.USD.actualPurchasedCents ?? ""], delim),
    formatCsvRow(["Compras USD Comprado Real Formatado", model.financialSummary.shopping.USD.formattedActualPurchased], delim),
    formatCsvRow(["Compras USD Pendente (Centavos)", model.financialSummary.shopping.USD.pendingCents ?? ""], delim),
    formatCsvRow(["Compras USD Pendente Formatado", model.financialSummary.shopping.USD.formattedPending], delim),
    formatCsvRow(["Data de Exportação", model.exportedAt], delim),
  ];
  const summaryCsv = summaryRows.join("\n");

  // Section 2: Bookings Table
  const bookingHeaders = [
    "ID",
    "Categoria",
    "Nome Categoria",
    "Título",
    "Fornecedor",
    "Data Início",
    "Data Fim",
    "Data Início Formatada",
    "Data Fim Formatada",
    "Status Operacional",
    "Status Pagamento",
    "Rótulo Status Pagamento",
    "Forma de Pagamento",
    "Status de Custo",
    "Valor Equivalente (Centavos)",
    "Valor Equivalente Formatado",
    "Valor Dinheiro (Centavos)",
    "Valor Dinheiro Formatado",
    "Milhas",
    "Milhas Formatado",
    "Custo Milheiro (Centavos)",
    "Custo Milheiro Formatado",
    "Taxas (Centavos)",
    "Taxas Formatadas",
    "Desembolsado (Centavos)",
    "Desembolsado Formatado",
    "Reembolsado (Centavos)",
    "Reembolsado Formatado",
    "Custo Retido (Centavos)",
    "Custo Retido Formatado",
    "Cancelamento Grátis Até",
    "Cancelamento Grátis Formatado",
    "Código de Confirmação",
    "Política de Cancelamento",
    "Notas",
    "Link",
    "Qtd Anexos",
  ];
  const bookingRows: string[] = [formatCsvRow(bookingHeaders, delim)];
  for (const b of model.bookings) {
    bookingRows.push(
      formatCsvRow(
        [
          b.id,
          b.category,
          b.categoryLabel,
          b.title,
          b.provider,
          b.startsOn,
          b.endsOn,
          b.formattedStartsOn,
          b.formattedEndsOn,
          b.status,
          b.paymentStatus,
          b.paymentStatusLabel,
          b.paymentKind,
          b.costStatus,
          b.calculatedEquivalentCents ?? "",
          b.formattedEquivalent,
          b.cashAmountCents ?? "",
          b.formattedCashAmount,
          b.milesAmount,
          b.formattedMiles,
          b.mileThousandCostCents ?? "",
          b.formattedMileThousandCost,
          b.feesCents,
          b.formattedFees,
          b.disbursedAmountCents ?? "",
          b.formattedDisbursedAmount,
          b.refundedAmountCents ?? "",
          b.formattedRefundedAmount,
          b.retainedCostCents ?? "",
          b.formattedRetainedCost,
          b.freeCancellationUntil,
          b.formattedCancellationUntil,
          b.confirmationCode,
          b.cancellationPolicy,
          b.notes,
          b.externalUrl,
          b.attachmentsCount,
        ],
        delim,
      ),
    );
  }
  const bookingsCsv = bookingRows.join("\n");

  // Section 3: Itinerary Table
  const itineraryHeaders = [
    "ID Parada",
    "Cidade",
    "Região",
    "País",
    "Início Parada",
    "Término Parada",
    "Notas Parada",
    "ID Atividade",
    "Categoria",
    "Categoria Nome",
    "Título Atividade",
    "Data Prevista",
    "Data Prevista Formatada",
    "Hora Prevista",
    "Data Fim",
    "Hora Fim",
    "Local",
    "Endereço",
    "Link Mapa",
    "Precisão Local",
    "Status",
    "Rótulo Status",
    "Prioridade",
    "Rótulo Prioridade",
    "Duração (min)",
    "Deslocamento (min)",
    "Detalhes",
    "Link Externo",
  ];
  const itineraryRows: string[] = [formatCsvRow(itineraryHeaders, delim)];

  if (model.itinerary.length > 0) {
    for (const stop of model.itinerary) {
      if (stop.items.length === 0) {
        itineraryRows.push(
          formatCsvRow(
            [
              stop.id,
              stop.cityName,
              stop.region,
              stop.country,
              stop.startsOn,
              stop.endsOn,
              stop.notes,
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              "",
            ],
            delim,
          ),
        );
      } else {
        for (const item of stop.items) {
          itineraryRows.push(
            formatCsvRow(
              [
                stop.id,
                stop.cityName,
                stop.region,
                stop.country,
                stop.startsOn,
                stop.endsOn,
                stop.notes,
                item.id,
                item.category,
                item.categoryLabel,
                item.title,
                item.plannedOn,
                item.formattedPlannedOn,
                item.plannedTime,
                item.endsOn,
                item.endsTime,
                item.locationName,
                item.address,
                item.mapUrl,
                item.locationPrecision,
                item.status,
                item.statusLabel,
                item.priority,
                item.priorityLabel,
                item.durationMinutes ?? "",
                item.travelMinutes ?? "",
                item.details,
                item.externalUrl,
              ],
              delim,
            ),
          );
        }
      }
    }
  } else {
    for (const item of model.itineraryItems) {
      itineraryRows.push(
        formatCsvRow(
          [
            item.stopId,
            item.cityName,
            "",
            "",
            "",
            "",
            "",
            item.id,
            item.category,
            item.categoryLabel,
            item.title,
            item.plannedOn,
            item.formattedPlannedOn,
            item.plannedTime,
            item.endsOn,
            item.endsTime,
            item.locationName,
            item.address,
            item.mapUrl,
            item.locationPrecision,
            item.status,
            item.statusLabel,
            item.priority,
            item.priorityLabel,
            item.durationMinutes ?? "",
            item.travelMinutes ?? "",
            item.details,
            item.externalUrl,
          ],
          delim,
        ),
      );
    }
  }
  const itineraryCsv = itineraryRows.join("\n");

  // Section 4: Shopping Summary & Items (BRL and USD Segregated)
  const shoppingTotalsHeaders = [
    "Moeda",
    "Total Itens",
    "Itens Planejados",
    "Planejado (Centavos)",
    "Planejado Formatado",
    "Itens Comprados",
    "Comprado Efetivo (Centavos)",
    "Comprado Efetivo Formatado",
    "Comprado Real (Centavos)",
    "Comprado Real Formatado",
    "Itens Pendentes",
    "Pendente (Centavos)",
    "Pendente Formatado",
    "Itens Sem Custo Planejado",
    "Itens Sem Custo Comprado",
  ];
  const shoppingTotalsRows: string[] = [formatCsvRow(shoppingTotalsHeaders, delim)];
  for (const curr of ["BRL", "USD"] as const) {
    const s = model.financialSummary.shopping[curr];
    shoppingTotalsRows.push(
      formatCsvRow(
        [
          s.currency,
          s.itemCount,
          s.plannedCount,
          s.plannedCents ?? "",
          s.formattedPlanned,
          s.purchasedCount,
          s.purchasedCents ?? "",
          s.formattedPurchased,
          s.actualPurchasedCents ?? "",
          s.formattedActualPurchased,
          s.pendingCount,
          s.pendingCents ?? "",
          s.formattedPending,
          s.missingPlannedCount,
          s.missingPurchasedCount,
        ],
        delim,
      ),
    );
  }

  const shoppingItemHeaders = [
    "ID Lista",
    "Nome Lista",
    "ID Item",
    "Título",
    "Descrição",
    "Categoria",
    "Status",
    "Rótulo Status",
    "Prioridade",
    "Rótulo Prioridade",
    "Quantidade",
    "Moeda",
    "Preço Alvo (Centavos)",
    "Preço Alvo Formatado",
    "Preço Pago (Centavos)",
    "Preço Pago Formatado",
    "Marca",
    "Modelo",
    "Tamanho",
    "Cor",
    "Destinatário",
    "SKU",
    "Notas Práticas",
    "Comprado Em",
    "Qtd Fontes",
  ];
  const shoppingItemRows: string[] = [formatCsvRow(shoppingItemHeaders, delim)];
  for (const item of model.shoppingItems) {
    shoppingItemRows.push(
      formatCsvRow(
        [
          item.listId,
          item.listTitle,
          item.id,
          item.title,
          item.description,
          item.category,
          item.status,
          item.statusLabel,
          item.priority,
          item.priorityLabel,
          item.quantity,
          item.currency,
          item.targetPriceCents ?? "",
          item.formattedTargetPrice,
          item.actualPriceCents ?? "",
          item.formattedActualPrice,
          item.brand,
          item.model,
          item.size,
          item.color,
          item.recipient,
          item.sku,
          item.practicalNotes,
          item.purchasedAt,
          item.sourcesCount,
        ],
        delim,
      ),
    );
  }

  const shoppingCsv = [
    "# COMPRAS - TOTAIS POR MOEDA",
    shoppingTotalsRows.join("\n"),
    "",
    "# COMPRAS - ITENS",
    shoppingItemRows.join("\n"),
  ].join("\n");

  // Combined full CSV
  const allCsv = [
    "# RESUMO DA VIAGEM",
    summaryCsv,
    "",
    "# RESERVAS",
    bookingsCsv,
    "",
    "# ROTEIRO",
    itineraryCsv,
    "",
    shoppingCsv,
  ].join("\n");

  return {
    summary: summaryCsv,
    bookings: bookingsCsv,
    itinerary: itineraryCsv,
    shopping: shoppingCsv,
    all: allCsv,
  };
}

/**
 * Exports trip data to CSV format.
 * Options allow selecting a specific section ("all" | "summary" | "bookings" | "itinerary" | "shopping"),
 * custom delimiter, and optional Byte Order Mark (BOM).
 */
export function exportTripToCSV(
  data: TripExportInput,
  options?: TripExportCsvOptions,
): string {
  const sections = exportTripToCSVSections(data, options);
  const sectionChoice = options?.section || "all";
  let content: string;

  switch (sectionChoice) {
    case "summary":
      content = sections.summary;
      break;
    case "bookings":
      content = sections.bookings;
      break;
    case "itinerary":
      content = sections.itinerary;
      break;
    case "shopping":
      content = sections.shopping;
      break;
    case "all":
    default:
      content = sections.all;
      break;
  }

  if (options?.bom) {
    return `\uFEFF${content}`;
  }
  return content;
}
