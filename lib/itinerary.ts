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
  externalUrl: string;
  details: string;
  status: ItineraryItemStatus;
  position: number;
  updatedAt: string;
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
  externalUrl: string;
  details: string;
  status: ItineraryItemStatus;
  position?: number;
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
  if (draft.locationName.trim().length > 160) return "O nome do local deve ter no máximo 160 caracteres.";
  if (draft.address.trim().length > 500) return "O endereço deve ter no máximo 500 caracteres.";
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
    Partial<Pick<ItineraryItem, "endsOn" | "endsTime" | "category">>,
>(stop: Pick<ItineraryStop, "startsOn" | "endsOn"> & { items: T[] }) {
  const itemsByDay = new Map<string, T[]>();
  const undated: T[] = [];
  for (const item of [...stop.items].sort(compareItineraryItems)) {
    if (!item.plannedOn) {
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

export function stopItemCounts(items: Pick<ItineraryItem, "plannedOn">[]) {
  const scheduled = items.filter((item) => Boolean(item.plannedOn)).length;
  const ideas = items.length - scheduled;
  return { scheduled, ideas };
}
