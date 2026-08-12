import { eachDateOnly } from "./dates.ts";
import { validateExternalUrl } from "./validation.ts";

export type ItineraryItemCategory =
  | "restaurant"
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
  position?: number;
};

export type ItineraryItemDraft = {
  stopId: string;
  category: ItineraryItemCategory;
  title: string;
  plannedOn: string;
  plannedTime: string;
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
  { label: string; icon: string; tone: string }
> = {
  restaurant: { label: "Restaurante", icon: "⌑", tone: "coral" },
  shop: { label: "Loja", icon: "◇", tone: "gold" },
  attraction: { label: "Lugar", icon: "◎", tone: "green" },
  activity: { label: "Experiência", icon: "↗", tone: "blue" },
  nightlife: { label: "Noite", icon: "✦", tone: "violet" },
  transport: { label: "Deslocamento", icon: "⇢", tone: "slate" },
  other: { label: "Outro", icon: "·", tone: "neutral" },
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

export function groupStopSchedule<
  T extends Pick<ItineraryItem, "id" | "title" | "plannedOn" | "plannedTime" | "position">,
>(stop: Pick<ItineraryStop, "startsOn" | "endsOn"> & { items: T[] }) {
  const itemsByDay = new Map<string, T[]>();
  const undated: T[] = [];
  for (const item of [...stop.items].sort(compareItineraryItems)) {
    if (!item.plannedOn) {
      undated.push(item);
      continue;
    }
    const bucket = itemsByDay.get(item.plannedOn) || [];
    bucket.push(item);
    itemsByDay.set(item.plannedOn, bucket);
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
