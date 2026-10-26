import type { ItineraryItemCategory } from "@/lib/itinerary";

export type NavigationView =
  | "dashboard"
  | "trips"
  | "bookings"
  | "itinerary"
  | "shopping"
  | "invites";

export type NavigationItineraryCategory = "all" | ItineraryItemCategory;

export type NavigationState = {
  view: NavigationView;
  tripId: string;
  itineraryMode: "cities" | "days";
  itineraryCategory: NavigationItineraryCategory;
  itineraryDate: string;
  itineraryOrder: "asc" | "desc";
};

export type NavigationLocationInput =
  | Pick<Location, "search">
  | { search?: string | null }
  | string
  | null
  | undefined;

export type SerializeLocationInput =
  | Partial<Pick<Location, "pathname" | "search" | "hash">>
  | string
  | null
  | undefined;

export const DEFAULT_NAVIGATION_STATE: NavigationState = Object.freeze({
  view: "dashboard",
  tripId: "",
  itineraryMode: "cities",
  itineraryCategory: "all",
  itineraryDate: "",
  itineraryOrder: "asc",
});

const navigationItineraryCategories = new Set<NavigationItineraryCategory>([
  "all",
  "lodging",
  "restaurant",
  "supermarket",
  "shop",
  "attraction",
  "activity",
  "nightlife",
  "transport",
  "other",
]);

const navigationViews = new Set<NavigationView>([
  "dashboard",
  "trips",
  "bookings",
  "itinerary",
  "shopping",
  "invites",
]);

export function isNavigationView(value: string | null | undefined): value is NavigationView {
  return typeof value === "string" && navigationViews.has(value as NavigationView);
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function isDateOnly(value: string | null | undefined): value is string {
  if (!value || typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parts = value.split("-");
  const year = Number.parseInt(parts[0], 10);
  const month = Number.parseInt(parts[1], 10);
  const day = Number.parseInt(parts[2], 10);

  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1000 || year > 9999) {
    return false;
  }

  const daysInMonth = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (day > daysInMonth[month - 1]) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function extractSearchString(input?: NavigationLocationInput): string {
  if (!input) return "";
  if (typeof input === "string") {
    const qIndex = input.indexOf("?");
    if (qIndex !== -1) {
      const hashIndex = input.indexOf("#", qIndex);
      return hashIndex !== -1 ? input.slice(qIndex, hashIndex) : input.slice(qIndex);
    }
    if (input.includes("=")) {
      const hashIndex = input.indexOf("#");
      const clean = hashIndex !== -1 ? input.slice(0, hashIndex) : input;
      return `?${clean}`;
    }
    return "";
  }
  return input.search ?? "";
}

function extractLocationComponents(location?: SerializeLocationInput): {
  pathname: string;
  search: string;
  hash: string;
} {
  if (!location) {
    return { pathname: "/", search: "", hash: "" };
  }
  if (typeof location === "string") {
    let raw = location.trim();
    if (!raw) return { pathname: "/", search: "", hash: "" };

    try {
      if (raw.startsWith("http://") || raw.startsWith("https://")) {
        const u = new URL(raw);
        return {
          pathname: u.pathname || "/",
          search: u.search || "",
          hash: u.hash || "",
        };
      }
    } catch {
      // ignore
    }

    let hash = "";
    const hashIndex = raw.indexOf("#");
    if (hashIndex !== -1) {
      hash = raw.slice(hashIndex);
      raw = raw.slice(0, hashIndex);
    }

    let search = "";
    const qIndex = raw.indexOf("?");
    if (qIndex !== -1) {
      search = raw.slice(qIndex);
      raw = raw.slice(0, qIndex);
    }

    const pathname = raw || "/";
    return { pathname, search, hash };
  }

  const pathname = location.pathname?.trim() || "/";
  const search = location.search?.trim() || "";
  let hash = location.hash?.trim() || "";
  if (hash && !hash.startsWith("#")) {
    hash = `#${hash}`;
  }

  return { pathname, search, hash };
}

export function parseNavigationLocation(location?: NavigationLocationInput): NavigationState {
  const searchStr = extractSearchString(location);
  if (!searchStr) {
    return { ...DEFAULT_NAVIGATION_STATE };
  }

  const params = new URLSearchParams(searchStr);

  const rawView = params.get("view");
  const view: NavigationView = isNavigationView(rawView) ? rawView : "dashboard";

  const rawTrip = params.get("trip");
  const tripId = rawTrip ? rawTrip.trim() : "";

  const itineraryMode = params.get("agenda") === "days" ? "days" : "cities";

  const rawCategory = (params.get("agenda-category")?.trim() || "") as NavigationItineraryCategory;
  const itineraryCategory: NavigationItineraryCategory = navigationItineraryCategories.has(rawCategory)
    ? rawCategory
    : "all";

  const rawDate = params.get("agenda-date");
  const itineraryDate = isDateOnly(rawDate) ? rawDate : "";

  const itineraryOrder = params.get("agenda-order") === "desc" ? "desc" : "asc";

  return {
    view,
    tripId,
    itineraryMode,
    itineraryCategory,
    itineraryDate,
    itineraryOrder,
  };
}

export function serializeNavigationLocation(
  location: SerializeLocationInput,
  state: NavigationState,
): string {
  const { pathname, search: initialSearch, hash } = extractLocationComponents(location);
  const params = new URLSearchParams(initialSearch);

  const cleanView: NavigationView = isNavigationView(state?.view) ? state.view : "dashboard";
  if (cleanView === "dashboard") {
    params.delete("view");
  } else {
    params.set("view", cleanView);
  }

  const cleanTripId = typeof state?.tripId === "string" ? state.tripId.trim() : "";
  if (cleanTripId) {
    params.set("trip", cleanTripId);
  } else {
    params.delete("trip");
  }

  if (cleanView === "itinerary") {
    if (state?.itineraryMode === "days") {
      params.set("agenda", "days");
    } else {
      params.delete("agenda");
    }

    if (
      state?.itineraryCategory &&
      state.itineraryCategory !== "all" &&
      navigationItineraryCategories.has(state.itineraryCategory)
    ) {
      params.set("agenda-category", state.itineraryCategory);
    } else {
      params.delete("agenda-category");
    }

    if (state?.itineraryDate && isDateOnly(state.itineraryDate)) {
      params.set("agenda-date", state.itineraryDate);
    } else {
      params.delete("agenda-date");
    }

    if (state?.itineraryOrder === "desc") {
      params.set("agenda-order", "desc");
    } else {
      params.delete("agenda-order");
    }
  } else {
    params.delete("agenda");
    params.delete("agenda-category");
    params.delete("agenda-date");
    params.delete("agenda-order");
  }

  const newSearch = params.toString();
  return `${pathname}${newSearch ? `?${newSearch}` : ""}${hash}`;
}
