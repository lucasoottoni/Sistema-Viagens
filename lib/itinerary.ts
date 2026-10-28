import { eachDateOnly } from "./dates.ts";
import { parseTimeValue } from "./time.ts";
import { validateExternalUrl } from "./validation.ts";

export type ItineraryItemCategory =
  | "lodging"
  | "restaurant"
  | "supermarket"
  | "shop"
  | "attraction"
  | "activity"
  | "nightlife"
  | "transport"
  | "other";

export type ItineraryItemStatus = "idea" | "planned" | "booked" | "done";

/** A day on an idea describes availability, never a scheduled commitment. */
export function isItineraryOption(item: { plannedOn: string; status?: ItineraryItemStatus }) {
  return item.status === "idea" || !item.plannedOn;
}

/** Store a visible Markdown callout in the existing notes field, without a schema migration. */
export function splitItineraryDetails(value: string) {
  const match = /^> \[!IMPORTANT\]\r?\n((?:>[^\r\n]*(?:\r?\n|$))+)(?:\r?\n)?/.exec(value || "");
  if (!match) return { alert: "", details: value || "" };
  return {
    alert: match[1].split(/\r?\n/).filter((line) => line.startsWith(">")).map((line) => line.replace(/^> ?/, "")).join("\n").trim(),
    details: value.slice(match[0].length),
  };
}

export function joinItineraryDetails(alert: string, details: string) {
  const message = alert.trim();
  return message ? `> [!IMPORTANT]\n${message.split(/\r?\n/).map((line) => `> ${line}`).join("\n")}\n\n${details.trim()}`.trimEnd() : details.trim();
}
export type ItineraryItemPriority = "low" | "normal" | "high";
export type ItineraryLocationPrecision = "exact" | "approximate" | "unverified";

export type ItineraryItem = {
  id: string;
  stopId: string;
  category: ItineraryItemCategory;
  title: string;
  plannedOn: string;
  plannedTime: string;
  endsOn: string;
  endsTime: string;
  sourceBookingId: string | null;
  locationName: string;
  address: string;
  mapUrl: string;
  locationPrecision: ItineraryLocationPrecision;
  locationSource: string;
  externalUrl: string;
  details: string;
  status: ItineraryItemStatus;
  durationMinutes: number | null;
  travelMinutes: number | null;
  priority: ItineraryItemPriority;
  position: number;
  updatedAt: string;
  tags?: { id: string; name: string }[];
};

export type ItineraryStop = {
  id: string;
  tripId: string;
  cityName: string;
  region: string;
  country: string;
  startsOn: string;
  endsOn: string;
  notes: string;
  sourceBookingId: string | null;
  position: number;
  updatedAt: string;
  canEdit: boolean;
  items: ItineraryItem[];
};

export type ItineraryTrip = {
  id: string;
  title: string;
  destination: string;
  dates: string;
  startsOn: string;
  endsOn: string;
  canEdit: boolean;
};

export type ItineraryLodging = {
  id: string;
  tripId: string;
  title: string;
  startsOn: string;
  endsOn: string;
  provider: string;
  lodgingName: string;
  lodgingType: string;
  lodgingAddress: string;
  lodgingMapUrl: string;
  checkInTime: string;
  checkOutTime: string;
  attachmentName: string;
};

export type ItineraryStopDraft = {
  tripId: string;
  cityName: string;
  region: string;
  country: string;
  startsOn: string;
  endsOn: string;
  notes: string;
  sourceBookingId?: string | null;
  lodgingName?: string;
  lodgingType?: string;
  lodgingAddress?: string;
  lodgingMapUrl?: string;
  checkInTime?: string;
  checkOutTime?: string;
  position?: number;
};

export type ItineraryItemDraft = {
  stopId: string;
  category: ItineraryItemCategory;
  title: string;
  plannedOn: string;
  plannedTime: string;
  endsOn: string;
  endsTime: string;
  sourceBookingId?: string | null;
  locationName: string;
  address: string;
  mapUrl: string;
  locationPrecision: ItineraryLocationPrecision;
  locationSource: string;
  externalUrl: string;
  details: string;
  status: ItineraryItemStatus;
  durationMinutes: number | null;
  travelMinutes: number | null;
  priority: ItineraryItemPriority;
  position?: number;
  tagIds?: string[];
  tagTripId?: string;
};

export const itineraryCategoryMeta: Record<
  ItineraryItemCategory,
  { label: string; description: string; placeholder: string; tone: string }
> = {
  lodging: {
    label: "Hospedagem",
    description: "Hotel, Airbnb, pousada ou hostel",
    placeholder: "Ex.: Hotel ou apartamento reservado",
    tone: "lodging",
  },
  restaurant: {
    label: "Restaurante",
    description: "Restaurante, café, bar ou lanchonete",
    placeholder: "Ex.: Franklin Barbecue",
    tone: "restaurant",
  },
  supermarket: {
    label: "Supermercado",
    description: "Mercado, mercearia ou conveniência",
    placeholder: "Ex.: Whole Foods Market",
    tone: "supermarket",
  },
  shop: {
    label: "Loja e compras",
    description: "Loja, shopping, outlet ou feira",
    placeholder: "Ex.: The Domain",
    tone: "shop",
  },
  attraction: {
    label: "Ponto turístico",
    description: "Museu, monumento, parque ou mirante",
    placeholder: "Ex.: Museu de Arte",
    tone: "attraction",
  },
  activity: {
    label: "Experiência",
    description: "Passeio, ingresso, tour ou evento",
    placeholder: "Ex.: Passeio de barco",
    tone: "activity",
  },
  nightlife: {
    label: "Vida noturna",
    description: "Show, clube, bar ou casa noturna",
    placeholder: "Ex.: Show no Continental Club",
    tone: "nightlife",
  },
  transport: {
    label: "Deslocamento",
    description: "Trajeto, transfer, trem, ônibus ou carro",
    placeholder: "Ex.: Trem para o centro",
    tone: "transport",
  },
  other: {
    label: "Outro",
    description: "Qualquer outra atividade do roteiro",
    placeholder: "Ex.: Retirar encomenda",
    tone: "other",
  },
};

export const itineraryStatusMeta: Record<
  ItineraryItemStatus,
  { label: string; tone: string }
> = {
  idea: { label: "Ideia", tone: "idea" },
  planned: { label: "Planejado", tone: "planned" },
  booked: { label: "Reservado", tone: "booked" },
  done: { label: "Feito", tone: "done" },
};

export const itineraryPriorityMeta: Record<
  ItineraryItemPriority,
  { label: string; tone: string }
> = {
  low: { label: "Baixa", tone: "low" },
  normal: { label: "Normal", tone: "normal" },
  high: { label: "Alta", tone: "high" },
};

export const itineraryLocationPrecisionMeta: Record<
  ItineraryLocationPrecision,
  { label: string; description: string; tone: string }
> = {
  exact: {
    label: "Local verificado",
    description: "Endereço ou ponto conferido no mapa",
    tone: "exact",
  },
  approximate: {
    label: "Local aproximado",
    description: "Referência útil, mas pode não ser a entrada exata",
    tone: "approximate",
  },
  unverified: {
    label: "Link não verificado",
    description: "Ainda não conferi se o link aponta para o ponto correto",
    tone: "unverified",
  },
};

export function formatMinutes(minutes: number | null | undefined) {
  if (!Number.isFinite(minutes) || !minutes || minutes < 0) return "";
  const wholeMinutes = Math.round(minutes);
  if (wholeMinutes < 60) return `${wholeMinutes} min`;
  const hours = Math.floor(wholeMinutes / 60);
  const remainder = wholeMinutes % 60;
  return remainder ? `${hours}h${String(remainder).padStart(2, "0")}` : `${hours}h`;
}

export function inferItineraryCityName(lodgingTitle: string) {
  const inferred = lodgingTitle
    .trim()
    .replace(/^(hotel|pousada|hostel|airbnb|hospedagem)\s*[-–—:|]?\s+/i, "")
    .trim();
  return inferred || lodgingTitle.trim();
}

export function validateItineraryStop(
  draft: ItineraryStopDraft,
  trip: Pick<ItineraryTrip, "startsOn" | "endsOn">,
  items: Pick<ItineraryItem, "title" | "plannedOn" | "endsOn">[] = [],
) {
  if (draft.cityName.trim().length < 2) return "Informe uma cidade com pelo menos 2 caracteres.";
  if (draft.cityName.trim().length > 120) return "O nome da cidade deve ter no máximo 120 caracteres.";
  if (!draft.startsOn || !draft.endsOn) return "Informe a chegada e a saída desta cidade.";
  if (draft.endsOn < draft.startsOn) return "A saída da cidade não pode ser anterior à chegada.";
  if (draft.startsOn < trip.startsOn || draft.endsOn > trip.endsOn) {
    return "O período da cidade deve estar dentro das datas da viagem.";
  }
  if (draft.region.trim().length > 120) return "O estado ou região deve ter no máximo 120 caracteres.";
  if (draft.country.trim().length > 120) return "O país deve ter no máximo 120 caracteres.";
  if (draft.notes.trim().length > 2000) return "As observações devem ter no máximo 2.000 caracteres.";
  if ((draft.lodgingName || "").trim().length > 200) return "O nome da acomodação deve ter no máximo 200 caracteres.";
  if ((draft.lodgingType || "").trim().length > 80) return "O tipo da acomodação deve ter no máximo 80 caracteres.";
  if ((draft.lodgingAddress || "").trim().length > 500) return "O endereço da acomodação deve ter no máximo 500 caracteres.";
  const lodgingMapError = validateExternalUrl(draft.lodgingMapUrl || "");
  if (lodgingMapError) return `Mapa da acomodação: ${lodgingMapError}`;
  if (draft.checkInTime && !parseTimeValue(draft.checkInTime)) return "O horário de check-in é inválido.";
  if (draft.checkOutTime && !parseTimeValue(draft.checkOutTime)) return "O horário de check-out é inválido.";
  const outOfRange = items.find((item) => {
    if (item.plannedOn && (item.plannedOn < draft.startsOn || item.plannedOn > draft.endsOn)) return true;
    if (item.endsOn && (item.endsOn < draft.startsOn || item.endsOn > draft.endsOn)) return true;
    return false;
  });
  if (outOfRange) {
    return `Ajuste primeiro “${outOfRange.title}”, pois ficaria fora do novo período desta cidade.`;
  }
  return null;
}

export function validateItineraryItem(
  draft: ItineraryItemDraft,
  stop: Pick<ItineraryStop, "startsOn" | "endsOn">,
) {
  if (draft.title.trim().length < 2) return "Informe um nome com pelo menos 2 caracteres.";
  if (draft.title.trim().length > 160) return "O nome deve ter no máximo 160 caracteres.";
  if (draft.plannedOn && (draft.plannedOn < stop.startsOn || draft.plannedOn > stop.endsOn)) {
    return "A data deve estar dentro do período desta cidade.";
  }
  if (draft.endsOn && (draft.endsOn < stop.startsOn || draft.endsOn > stop.endsOn)) {
    return "A data final deve estar dentro do período desta cidade.";
  }
  if (draft.endsOn && draft.plannedOn && draft.endsOn < draft.plannedOn) {
    return "A data final não pode ser anterior à data inicial.";
  }
  if (draft.category === "lodging" && (!draft.plannedOn || !draft.endsOn)) {
    return "Informe as datas de check-in e check-out da hospedagem.";
  }
  if (draft.plannedTime && !parseTimeValue(draft.plannedTime)) return "O horário inicial é inválido.";
  if (draft.endsTime && !parseTimeValue(draft.endsTime)) return "O horário final é inválido.";
  for (const [label, value] of [["A duração", draft.durationMinutes], ["O deslocamento", draft.travelMinutes]] as const) {
    if (value != null && (!Number.isInteger(value) || value < 0)) return `${label} estimado é inválido.`;
  }
  if (draft.durationMinutes != null && (draft.durationMinutes < 5 || draft.durationMinutes > 1440)) {
    return "A duração deve ficar entre 5 minutos e 24 horas.";
  }
  if (draft.travelMinutes != null && draft.travelMinutes > 720) {
    return "O deslocamento deve ficar entre 0 e 12 horas.";
  }
  if (!(Object.keys(itineraryPriorityMeta) as ItineraryItemPriority[]).includes(draft.priority || "normal")) {
    return "A prioridade da atividade é inválida.";
  }
  if (draft.locationName.trim().length > 160) return "O nome do local deve ter no máximo 160 caracteres.";
  if (draft.address.trim().length > 500) return "O endereço deve ter no máximo 500 caracteres.";
  const locationPrecision = draft.locationPrecision || "unverified";
  if ((draft.locationSource || "").trim().length > 200) return "A fonte da localização deve ter no máximo 200 caracteres.";
  if (!(Object.keys(itineraryLocationPrecisionMeta) as ItineraryLocationPrecision[]).includes(locationPrecision)) {
    return "A precisão da localização é inválida.";
  }
  if (locationPrecision === "exact" && !draft.mapUrl.trim()) {
    return "Informe o link do mapa para marcar a localização como verificada.";
  }
  if (draft.details.trim().length > 4000) return "Os detalhes devem ter no máximo 4.000 caracteres.";
  const mapError = validateExternalUrl(draft.mapUrl);
  if (mapError) return `Localização: ${mapError}`;
  const linkError = validateExternalUrl(draft.externalUrl);
  if (linkError) return `Link: ${linkError}`;
  return null;
}

export function compareItineraryStops(a: ItineraryStop, b: ItineraryStop) {
  return (
    a.startsOn.localeCompare(b.startsOn)
    || a.position - b.position
    || a.cityName.localeCompare(b.cityName, "pt-BR")
    || a.id.localeCompare(b.id)
  );
}

export function compareItineraryItems(
  a: Pick<ItineraryItem, "id" | "title" | "plannedOn" | "plannedTime" | "position">,
  b: Pick<ItineraryItem, "id" | "title" | "plannedOn" | "plannedTime" | "position">,
) {
  const aDate = a.plannedOn || "9999-12-31";
  const bDate = b.plannedOn || "9999-12-31";
  return (
    aDate.localeCompare(bDate)
    || (a.plannedTime || "99:99").localeCompare(b.plannedTime || "99:99")
    || a.position - b.position
    || a.title.localeCompare(b.title, "pt-BR")
    || a.id.localeCompare(b.id)
  );
}

const COUNTRY_SUFFIX =
  /,\s*(Estados Unidos|United States|USA|U\.S\.A\.|Brasil|Brazil|Portugal|México|Mexico|Canadá|Canada|Argentina|Chile|Espanha|Spain|França|France|Itália|Italy|Reino Unido|United Kingdom|UK)\s*$/i;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Compact location line: drop repeated title, country and trailing city. */
export function formatItineraryLocation(
  item: Pick<ItineraryItem, "title" | "locationName" | "address">,
  cityName = "",
) {
  const title = item.title.trim();
  const locationName = item.locationName.trim();
  const nameIsRedundant = Boolean(
    locationName
    && title
    && locationName.localeCompare(title, "pt-BR", { sensitivity: "accent" }) === 0,
  );

  let address = item.address.trim().replace(COUNTRY_SUFFIX, "").trim();
  if (cityName) {
    address = address.replace(new RegExp(`,\\s*${escapeRegExp(cityName)}\\b.*$`, "i"), "").trim();
  }
  if (title) {
    address = address.replace(new RegExp(`^${escapeRegExp(title)}\\s*[-–—:]\\s*`, "i"), "").trim();
  }

  return [nameIsRedundant ? "" : locationName, address].filter(Boolean).join(" · ");
}

export type StopScheduleDay<T extends Pick<ItineraryItem, "plannedOn">> = {
  dateOnly: string;
  items: T[];
};

export type TripScheduleEntry = {
  item: ItineraryItem;
  stop: ItineraryStop;
};

export type TripScheduleDay = {
  dateOnly: string;
  entries: TripScheduleEntry[];
};

export type ItineraryAgendaCategory = "all" | ItineraryItemCategory;
export type ItineraryAgendaOrder = "asc" | "desc";

export type LodgingDayRole = "check-in" | "check-out" | "both";

export function lodgingDayRole(
  item: Pick<ItineraryItem, "category" | "plannedOn" | "endsOn">,
  dateOnly: string,
): LodgingDayRole | null {
  if (item.category !== "lodging" || !dateOnly) return null;
  const isCheckIn = Boolean(item.plannedOn && item.plannedOn === dateOnly);
  const isCheckOut = Boolean(item.endsOn && item.endsOn === dateOnly);
  if (isCheckIn && isCheckOut) return "both";
  if (isCheckIn) return "check-in";
  if (isCheckOut) return "check-out";
  return null;
}

/** Clock time that belongs on this day: check-out uses endsTime. */
export function itemTimeOnDate(
  item: Pick<ItineraryItem, "category" | "plannedOn" | "plannedTime" | "endsOn" | "endsTime">,
  dateOnly: string,
) {
  const role = lodgingDayRole(item, dateOnly);
  if (role === "check-out") return (item.endsTime || "").slice(0, 5);
  return (item.plannedTime || "").slice(0, 5);
}

function itemScheduleDates(
  item: Pick<ItineraryItem, "plannedOn" | "endsOn" | "category">,
) {
  if (!item.plannedOn) return [];
  if (item.category === "lodging" && item.endsOn && item.endsOn !== item.plannedOn) {
    return [item.plannedOn, item.endsOn];
  }
  return [item.plannedOn];
}

export function groupStopSchedule<
  T extends Pick<ItineraryItem, "id" | "title" | "plannedOn" | "plannedTime" | "position"> &
    Partial<Pick<ItineraryItem, "endsOn" | "endsTime" | "category" | "status">>,
>(stop: Pick<ItineraryStop, "startsOn" | "endsOn"> & { items: T[] }) {
  const itemsByDay = new Map<string, T[]>();
  const undated: T[] = [];
  for (const item of [...stop.items].sort(compareItineraryItems)) {
    if (isItineraryOption(item)) {
      undated.push(item);
      continue;
    }
    for (const dateOnly of itemScheduleDates({
      plannedOn: item.plannedOn,
      endsOn: item.endsOn || "",
      category: item.category || "other",
    })) {
      const bucket = itemsByDay.get(dateOnly) || [];
      if (!bucket.some((candidate) => candidate.id === item.id)) bucket.push(item);
      itemsByDay.set(dateOnly, bucket);
    }
  }
  for (const [dateOnly, items] of itemsByDay) {
    items.sort((left, right) => {
      const leftTime = itemTimeOnDate({
        category: left.category || "other",
        plannedOn: left.plannedOn,
        plannedTime: left.plannedTime,
        endsOn: left.endsOn || "",
        endsTime: left.endsTime || "",
      }, dateOnly) || "99:99";
      const rightTime = itemTimeOnDate({
        category: right.category || "other",
        plannedOn: right.plannedOn,
        plannedTime: right.plannedTime,
        endsOn: right.endsOn || "",
        endsTime: right.endsTime || "",
      }, dateOnly) || "99:99";
      return leftTime.localeCompare(rightTime) || compareItineraryItems(left, right);
    });
  }

  const days: StopScheduleDay<T>[] = eachDateOnly(stop.startsOn, stop.endsOn).map((dateOnly) => ({
    dateOnly,
    items: itemsByDay.get(dateOnly) || [],
  }));
  for (const [dateOnly, items] of itemsByDay) {
    if (!days.some((day) => day.dateOnly === dateOnly)) {
      days.push({ dateOnly, items });
    }
  }
  days.sort((left, right) => left.dateOnly.localeCompare(right.dateOnly));
  return { days, undated };
}

/**
 * Flatten all city schedules into one chronological agenda for a trip.
 * Lodging still appears on its check-in and check-out dates, while undated
 * ideas remain separate so they cannot be mistaken for confirmed plans.
 */
export function groupTripSchedule(
  stops: readonly ItineraryStop[],
  tripStartsOn?: string,
  tripEndsOn?: string,
) {
  const entriesByDate = new Map<string, TripScheduleEntry[]>();
  const undated: TripScheduleEntry[] = [];

  for (const stop of [...stops].sort(compareItineraryStops)) {
    const schedule = groupStopSchedule(stop);
    for (const day of schedule.days) {
      const bucket = entriesByDate.get(day.dateOnly) || [];
      bucket.push(...day.items.map((item) => ({ item, stop })));
      entriesByDate.set(day.dateOnly, bucket);
    }
    undated.push(...schedule.undated.map((item) => ({ item, stop })));
  }

  const compareEntries = (left: TripScheduleEntry, right: TripScheduleEntry, dateOnly: string) => {
    const leftTime = itemTimeOnDate(left.item, dateOnly) || "99:99";
    const rightTime = itemTimeOnDate(right.item, dateOnly) || "99:99";
    return leftTime.localeCompare(rightTime)
      || compareItineraryStops(left.stop, right.stop)
      || compareItineraryItems(left.item, right.item);
  };

  const dates = tripStartsOn && tripEndsOn
    ? eachDateOnly(tripStartsOn, tripEndsOn)
    : [...entriesByDate.keys()];
  const days = dates.map((dateOnly) => ({
    dateOnly,
    entries: (entriesByDate.get(dateOnly) || []).sort((left, right) => compareEntries(left, right, dateOnly)),
  }));

  for (const [dateOnly, entries] of entriesByDate) {
    if (!days.some((day) => day.dateOnly === dateOnly)) {
      days.push({
        dateOnly,
        entries: entries.sort((left, right) => compareEntries(left, right, dateOnly)),
      });
    }
  }
  days.sort((left, right) => left.dateOnly.localeCompare(right.dateOnly));
  undated.sort((left, right) => compareItineraryStops(left.stop, right.stop) || compareItineraryItems(left.item, right.item));
  return { days, undated };
}

/** Apply the agenda's presentation filters without mutating the loaded schedule. */
export function filterTripSchedule(
  schedule: { days: TripScheduleDay[]; undated: TripScheduleEntry[] },
  category: ItineraryAgendaCategory = "all",
  dateOnly = "",
  order: ItineraryAgendaOrder = "asc",
) {
  const direction = order === "desc" ? -1 : 1;
  const compareEntryTieBreakers = (left: TripScheduleEntry, right: TripScheduleEntry) =>
    left.stop.position - right.stop.position
    || left.stop.cityName.localeCompare(right.stop.cityName, "pt-BR")
    || left.item.position - right.item.position
    || left.item.title.localeCompare(right.item.title, "pt-BR")
    || left.stop.id.localeCompare(right.stop.id)
    || left.item.id.localeCompare(right.item.id);
  const days = schedule.days
    .filter((day) => !dateOnly || day.dateOnly === dateOnly)
    .map((day) => ({
      ...day,
      entries: day.entries
        .filter(({ item }) => category === "all" || item.category === category)
        .slice()
        .sort((left, right) => {
          const leftTime = timeToMinutes(itemTimeOnDate(left.item, day.dateOnly));
          const rightTime = timeToMinutes(itemTimeOnDate(right.item, day.dateOnly));

          // Reverse the clock order, but keep activities without a usable time
          // at the end in either direction. Tie-breakers stay ascending so the
          // result does not jitter when the user switches between directions.
          if (leftTime === null || rightTime === null) {
            if (leftTime !== rightTime) return leftTime === null ? 1 : -1;
            return compareEntryTieBreakers(left, right);
          }
          return direction * (leftTime - rightTime) || compareEntryTieBreakers(left, right);
        }),
    }));
  const filteredUndated = schedule.undated.filter(({ item, stop }) =>
    (category === "all" || item.category === category)
    && (!dateOnly || (item.plannedOn
      ? item.plannedOn === dateOnly
      : stop.startsOn <= dateOnly && stop.endsOn >= dateOnly)),
  );
  return {
    days: order === "desc" ? days.reverse() : days,
    undated: filteredUndated,
  };
}

export type ItineraryScheduleWarning = {
  kind: "overlap" | "travel";
  itemIds: string[];
  message: string;
};

function timeToMinutes(value: string) {
  const parsed = parseTimeValue(value);
  return parsed ? Number(parsed.hour) * 60 + Number(parsed.minute) : null;
}

/** Detect simple conflicts using only times and the optional estimates saved on each activity. */
export function analyzeItineraryDay(
  entries: readonly TripScheduleEntry[],
  dateOnly: string,
): ItineraryScheduleWarning[] {
  const timed = entries
    .map((entry) => ({
      entry,
      start: timeToMinutes(itemTimeOnDate(entry.item, dateOnly)),
      duration: Number.isFinite(entry.item.durationMinutes) ? Math.max(0, entry.item.durationMinutes || 0) : 0,
    }))
    .filter((value): value is { entry: TripScheduleEntry; start: number; duration: number } => value.start !== null)
    .sort((left, right) => left.start - right.start
      || left.entry.item.position - right.entry.item.position
      || left.entry.item.title.localeCompare(right.entry.item.title, "pt-BR")
      || left.entry.stop.id.localeCompare(right.entry.stop.id)
      || left.entry.item.id.localeCompare(right.entry.item.id));
  const warnings: ItineraryScheduleWarning[] = [];
  const overlappingIndexes = new Set<number>();

  // Compare all pairs rather than only adjacent starts. A long activity can
  // contain several shorter ones, and each real pairwise conflict matters.
  for (let leftIndex = 0; leftIndex < timed.length; leftIndex += 1) {
    const left = timed[leftIndex];
    if (!left.duration) continue;
    const leftEnd = left.start + left.duration;
    for (let rightIndex = leftIndex + 1; rightIndex < timed.length; rightIndex += 1) {
      const right = timed[rightIndex];
      if (right.start >= leftEnd) break;
      if (!right.duration) continue;
      const rightEnd = right.start + right.duration;
      if (left.start >= rightEnd) continue;

      overlappingIndexes.add(leftIndex);
      overlappingIndexes.add(rightIndex);
      warnings.push({
        kind: "overlap",
        itemIds: [left.entry.item.id, right.entry.item.id],
        message: `Sobreposição entre “${left.entry.item.title}” e “${right.entry.item.title}”.`,
      });
    }
  }

  // For each unconflicted activity, use the completed activity with the latest
  // end time as its travel origin. The immediately preceding start may be a
  // short nested activity, while a longer activity finished much more recently.
  // A conflicted current activity is already explained by overlap warnings, so
  // do not add a speculative travel warning to it.
  for (let currentIndex = 0; currentIndex < timed.length; currentIndex += 1) {
    if (overlappingIndexes.has(currentIndex)) continue;
    const current = timed[currentIndex];
    const travel = current.entry.item.travelMinutes || 0;
    if (travel <= 0) continue;

    let previous: (typeof timed)[number] | null = null;
    let previousEnd = Number.NEGATIVE_INFINITY;
    for (let previousIndex = 0; previousIndex < currentIndex; previousIndex += 1) {
      const candidate = timed[previousIndex];
      if (!candidate.duration) continue;
      const candidateEnd = candidate.start + candidate.duration;
      if (candidateEnd <= current.start && candidateEnd >= previousEnd) {
        // On equal end times, later stable chronological/tie-break order wins.
        previous = candidate;
        previousEnd = candidateEnd;
      }
    }

    if (previous && previousEnd + travel > current.start) {
      warnings.push({
        kind: "travel",
        itemIds: [previous.entry.item.id, current.entry.item.id],
        message: `Pouco tempo para o deslocamento até “${current.entry.item.title}”.`,
      });
    }
  }

  return warnings;
}

export function stopItemCounts(items: (Pick<ItineraryItem, "plannedOn"> & Partial<Pick<ItineraryItem, "status">>)[]) {
  const scheduled = items.filter((item) => !isItineraryOption(item)).length;
  const ideas = items.length - scheduled;
  return { scheduled, ideas };
}
