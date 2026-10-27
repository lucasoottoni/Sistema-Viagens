import {
  BedDouble,
  AlertTriangle,
  BusFront,
  Car,
  CircleEllipsis,
  Fuel,
  Landmark,
  Music2,
  Plane,
  ShoppingBag,
  ShoppingCart,
  Ticket,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import {
  formatMinutes,
  formatItineraryLocation,
  itineraryCategoryMeta,
  itineraryPriorityMeta,
  itineraryLocationPrecisionMeta,
  itineraryStatusMeta,
  itemTimeOnDate,
  lodgingDayRole,
  isItineraryOption,
  splitItineraryDetails,
  type ItineraryItem,
  type ItineraryItemCategory,
} from "@/lib/itinerary";
import { buildGoogleMapsPlaceUrl, buildGoogleMapsUrl } from "@/lib/maps";

export const itineraryCategoryIcons: Record<ItineraryItemCategory, LucideIcon> = {
  lodging: BedDouble,
  restaurant: UtensilsCrossed,
  supermarket: ShoppingCart,
  shop: ShoppingBag,
  attraction: Landmark,
  activity: Ticket,
  nightlife: Music2,
  transport: BusFront,
  other: CircleEllipsis,
};

function isGeneratedLodgingDetails(details: string) {
  const text = details.trim().toLocaleLowerCase("pt-BR");
  return /check-in às/.test(text) && /check-out às/.test(text);
}

export function resolveItemSubtype(item: {
  category: ItineraryItemCategory;
  title: string;
  locationName?: string | null;
  address?: string | null;
  details?: string | null;
}): { icon: LucideIcon; label: string; tone: string } | null {
  const text = `${item.title || ""} ${item.locationName || ""} ${item.address || ""} ${item.details || ""}`.toLowerCase();

  // Combustível / Abastecimento / Postos / Travel Stop / Travel Center
  if (
    item.category === "transport" ||
    item.category === "other" ||
    item.category === "supermarket"
  ) {
    if (
      text.includes("fuel") ||
      text.includes("abastec") ||
      text.includes("posto") ||
      text.includes("gas station") ||
      text.includes("travel stop") ||
      text.includes("travel center") ||
      text.includes("buc-ee") ||
      text.includes("pilot travel") ||
      text.includes("love's") ||
      text.includes("loves travel") ||
      text.includes("maverik") ||
      text.includes("tanque")
    ) {
      return {
        icon: Fuel,
        label: "Abastecimento",
        tone: "fuel",
      };
    }
  }

  // Deslocamento de voo / avião / aeroporto
  if (item.category === "transport") {
    if (
      text.includes("voo") ||
      text.includes("pouso") ||
      text.includes("aeroporto") ||
      text.includes("decolagem") ||
      text.includes("united") ||
      text.includes("flight") ||
      text.includes("embarque")
    ) {
      return {
        icon: Plane,
        label: "Voo",
        tone: "flight",
      };
    }

    // Carro / Locadora / Rodovia / Estrada
    if (
      text.includes("carro") ||
      text.includes("avis") ||
      text.includes("hertz") ||
      text.includes("locadora") ||
      text.includes("estrada") ||
      text.includes("rodovia") ||
      text.includes("saída de") ||
      text.includes("retorno") ||
      text.includes("dirigir") ||
      text.includes("km") ||
      text.includes("us-") ||
      text.includes("i-10") ||
      text.includes("i-25") ||
      text.includes("i-35") ||
      text.includes("i-40")
    ) {
      return {
        icon: Car,
        label: "Carro / Estrada",
        tone: "car",
      };
    }
  }

  return null;
}

export function ItineraryItemCard({
  item,
  cityName,
  dateOnly,
  canEdit,
  onEdit,
  onPlan,
  onMakeOption,
  asOption = false,
}: {
  item: ItineraryItem;
  cityName: string;
  dateOnly?: string;
  canEdit: boolean;
  onEdit: () => void;
  onPlan?: () => void;
  onMakeOption?: () => void;
  asOption?: boolean;
}) {
  const category = itineraryCategoryMeta[item.category];
  const subtype = resolveItemSubtype(item);
  const displayLabel = subtype?.label || category.label;
  const displayTone = subtype?.tone || category.tone;
  const CategoryIcon = subtype?.icon || itineraryCategoryIcons[item.category] || CircleEllipsis;
  const status = itineraryStatusMeta[item.status];
  const location = formatItineraryLocation(item, cityName);
  const lodgingRole = dateOnly ? lodgingDayRole(item, dateOnly) : null;
  const option = asOption || isItineraryOption(item);
  const timeLabel = option ? "" : dateOnly ? itemTimeOnDate(item, dateOnly) : (item.plannedTime ? item.plannedTime.slice(0, 5) : "");
  const lodgingRoleLabel = lodgingRole === "check-in"
    ? "Check-in"
    : lodgingRole === "check-out"
      ? "Check-out"
      : lodgingRole === "both"
        ? "Check-in e out"
        : "";
  const notes = splitItineraryDetails(item.details);
  const details = notes.details && !isGeneratedLodgingDetails(notes.details) ? notes.details : "";
  const durationLabel = formatMinutes(item.durationMinutes);
  const travelLabel = formatMinutes(item.travelMinutes);
  const priority = item.priority || "normal";
  const priorityLabel = priority !== "normal" ? `Prioridade ${itineraryPriorityMeta[priority].label.toLocaleLowerCase("pt-BR")}` : "";
  const locationPrecision = item.locationPrecision || "unverified";
  const locationPrecisionLabel = location
    ? itineraryLocationPrecisionMeta[locationPrecision]?.label || itineraryLocationPrecisionMeta.unverified.label
    : "";
  const searchQuery = [item.locationName, item.address].filter(Boolean).join(", ")
    || [item.title, cityName].filter(Boolean).join(", ");
  const mapUrl = item.mapUrl
    ? buildGoogleMapsPlaceUrl(
        item.mapUrl,
        searchQuery,
      )
    : (searchQuery ? buildGoogleMapsUrl({ query: searchQuery }) : null);
  const body = (
    <>
      <div className="itinerary-item-primary">
        <h4 className="itinerary-item-title">{item.title}</h4>
        <span className="itinerary-cat-chip">{displayLabel}</span>
        {lodgingRoleLabel ? <span className={`itinerary-lodging-role ${lodgingRole}`}>{lodgingRoleLabel}</span> : null}
        <span className={`itinerary-status ${option ? "idea" : status.tone}`}>{option ? "Opção" : status.label}</span>
      </div>
      {location ? <p className="itinerary-location">{location}</p> : null}
      {(durationLabel || travelLabel || priorityLabel) ? (
        <div className="itinerary-item-planning-meta">
          {durationLabel ? <span>Duração {durationLabel}</span> : null}
          {travelLabel ? <span>Deslocamento {travelLabel}</span> : null}
          {priorityLabel ? <span className={`priority-${priority}`}>{priorityLabel}</span> : null}
        </div>
      ) : null}
      {locationPrecisionLabel ? (
        <div className={`itinerary-location-confidence ${itineraryLocationPrecisionMeta[locationPrecision]?.tone || "unverified"}`}>
          <span aria-hidden="true">{locationPrecision === "exact" ? "✓" : locationPrecision === "approximate" ? "≈" : "?"}</span>
          {locationPrecisionLabel}
          {item.locationSource ? <small>· {item.locationSource}</small> : null}
        </div>
      ) : null}
      {notes.alert ? (
        <div className="itinerary-important-note">
          <AlertTriangle size={17} aria-hidden="true" />
          <div><strong>Importante</strong><p>{notes.alert}</p></div>
        </div>
      ) : null}
      {details ? <p className="itinerary-item-details">{details}</p> : null}
    </>
  );

  return (
    <article className={`itinerary-item-card tone-${displayTone}${option ? " is-option" : ""}${lodgingRole ? ` lodging-${lodgingRole}` : ""}${canEdit ? " is-interactive" : ""}`} data-category={item.category}>
      <div className="itinerary-item-time" title={timeLabel ? (lodgingRole === "check-out" ? "Horário de check-out" : lodgingRole ? "Horário de check-in" : "Horário planejado") : "Sem horário"}>
        {timeLabel ? <><time dateTime={timeLabel}>{timeLabel}</time>{!lodgingRole ? <small>aprox.</small> : null}</> : <span className="itinerary-item-time-empty">{option ? "Livre" : "—"}</span>}
      </div>
      <span className="itinerary-item-rail" aria-hidden="true" />
      <span className={`itinerary-item-icon tone-${displayTone}`} title={displayLabel} aria-hidden="true">
        <CategoryIcon size={16} strokeWidth={1.9} />
      </span>
      {canEdit ? (
        <button type="button" className="itinerary-item-hit" onClick={onEdit} aria-label={`Editar ${item.title}`}>
          {body}
        </button>
      ) : (
        <div className="itinerary-item-hit">{body}</div>
      )}
      <div className="itinerary-item-links">
        {canEdit && option && onPlan ? <button type="button" className="itinerary-action-chip" onClick={onPlan}>Incluir no roteiro</button> : null}
        {canEdit && !option && item.category !== "lodging" && onMakeOption ? <button type="button" className="itinerary-action-chip" onClick={onMakeOption}>Voltar para opções</button> : null}
        {mapUrl ? (
          <a className="itinerary-action-chip" href={mapUrl} target="_blank" rel="noopener noreferrer">
            {item.category === "lodging" ? "Traçar rota ↗" : "Ver no mapa ↗"}
          </a>
        ) : null}
        {item.externalUrl ? (
          <a className="itinerary-action-chip" href={item.externalUrl} target="_blank" rel="noopener noreferrer">
            Abrir link ↗
          </a>
        ) : null}
      </div>
    </article>
  );
}
