export type Coordinates = {
  latitude: number;
  longitude: number;
};

export type GoogleMapsUrlOptions = {
  query?: string | null;
  placeId?: string | null;
  coordinates?: Coordinates | null;
};

const GOOGLE_TLD_PATTERN = /^(com|[a-z]{2})(?:\.(com|[a-z]{2}))?$/i;

/**
 * Strictly validates latitude [-90, 90] and longitude [-180, 180],
 * rejecting NaN, Infinity, strings, and out-of-range values.
 */
export function validateCoordinates(
  coordinates: unknown,
): coordinates is Coordinates {
  if (
    !coordinates ||
    typeof coordinates !== "object" ||
    Array.isArray(coordinates)
  ) {
    return false;
  }

  const { latitude, longitude } = coordinates as Record<string, unknown>;

  if (typeof latitude !== "number" || typeof longitude !== "number") {
    return false;
  }

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return false;
  }

  if (latitude < -90 || latitude > 90) {
    return false;
  }

  if (longitude < -180 || longitude > 180) {
    return false;
  }

  return true;
}

/**
 * Builds canonical https://www.google.com/maps/search/?api=1... links
 * with query or query_place_id without fixing traveler/lodging origin.
 */
export function buildGoogleMapsUrl(
  options?: GoogleMapsUrlOptions | null,
): string | null {
  if (!options || typeof options !== "object") {
    return null;
  }

  const rawPlaceId =
    typeof options.placeId === "string" ? options.placeId.trim() : "";
  let finalQuery =
    typeof options.query === "string" ? options.query.trim() : "";

  if (options.coordinates !== undefined && options.coordinates !== null) {
    if (!validateCoordinates(options.coordinates)) {
      return null;
    }
    if (!finalQuery) {
      finalQuery = `${options.coordinates.latitude},${options.coordinates.longitude}`;
    }
  }

  if (!finalQuery && !rawPlaceId) {
    return null;
  }

  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");

  if (finalQuery) {
    url.searchParams.set("query", finalQuery);
  }

  if (rawPlaceId) {
    url.searchParams.set("query_place_id", rawPlaceId);
  }

  return url.toString();
}

/**
 * Validates and sanitizes Google Maps URLs, rejecting unsafe schemes
 * (javascript:, file: etc.) and ensuring only trusted Google Maps domains
 * (maps.google.com, google.com/maps, maps.app.goo.gl, goo.gl/maps) with https are accepted.
 */
export function sanitizeMapUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  // Strictly enforce https
  if (parsed.protocol !== "https:") {
    return null;
  }

  // Reject embedded credentials
  if (parsed.username || parsed.password) {
    return null;
  }

  // Reject non-standard ports
  if (parsed.port && parsed.port !== "443") {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // 1. maps.app.goo.gl (mobile short links)
  if (hostname === "maps.app.goo.gl") {
    return parsed.toString();
  }

  // 2. goo.gl/maps (legacy short links)
  if (hostname === "goo.gl") {
    if (pathname === "/maps" || pathname.startsWith("/maps/")) {
      return parsed.toString();
    }
    return null;
  }

  // 3. maps.google.<tld>
  const mapsSubdomainMatch = hostname.match(/^maps\.google\.(.+)$/);
  if (mapsSubdomainMatch && GOOGLE_TLD_PATTERN.test(mapsSubdomainMatch[1])) {
    return parsed.toString();
  }

  // 4. (www.)google.<tld>/maps
  const googleDomainMatch = hostname.match(/^(?:www\.)?google\.(.+)$/);
  if (googleDomainMatch && GOOGLE_TLD_PATTERN.test(googleDomainMatch[1])) {
    if (pathname === "/maps" || pathname.startsWith("/maps/")) {
      return parsed.toString();
    }
    return null;
  }

  return null;
}

/**
 * Keeps itinerary links focused on a place rather than a route from a fixed
 * origin. Safe place links stay unchanged; legacy direction links are
 * converted to canonical Google Maps searches for their destination.
 */
export function buildGoogleMapsPlaceUrl(
  rawUrl: unknown,
  fallbackQuery?: string | null,
): string | null {
  const safeUrl = sanitizeMapUrl(rawUrl);
  if (!safeUrl) return null;

  const parsed = new URL(safeUrl);
  const hasFixedOrigin = parsed.searchParams.has("origin")
    || parsed.searchParams.has("origin_place_id");
  const pathSegments = parsed.pathname.split("/").filter(Boolean);
  const directionIndex = pathSegments.findIndex(
    (segment) => segment.toLocaleLowerCase("en-US") === "dir",
  );
  const isDirectionsPath = directionIndex >= 0;

  if (!hasFixedOrigin && !isDirectionsPath) return safeUrl;

  let query = parsed.searchParams.get("destination")
    || parsed.searchParams.get("query")
    || parsed.searchParams.get("q")
    || parsed.searchParams.get("ll")
    || "";
  const placeId = parsed.searchParams.get("destination_place_id")
    || parsed.searchParams.get("query_place_id")
    || "";

  if (!query && isDirectionsPath) {
    const routeSegments = pathSegments.slice(directionIndex + 1);
    const lastSegment = routeSegments.at(-1) || "";
    if (lastSegment && !lastSegment.startsWith("@")) {
      try {
        query = decodeURIComponent(lastSegment.replace(/\+/g, " "));
      } catch {
        query = lastSegment.replace(/\+/g, " ");
      }
    }
  }

  query = query.trim() || (fallbackQuery || "").trim();
  return buildGoogleMapsUrl({ query, placeId });
}

/**
 * Extracts latitude and longitude from Google Maps URLs containing '@lat,lng' or 'query=lat,lng'.
 */
export function parseGoogleMapsCoordinates(
  url: unknown,
): Coordinates | null {
  if (typeof url !== "string") {
    return null;
  }

  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }

  // 1. Try extracting from query parameters (query, q, ll)
  try {
    const parsed = new URL(trimmed);
    for (const key of ["query", "q", "ll"]) {
      const val = parsed.searchParams.get(key);
      if (val) {
        const parts = val.split(",");
        if (parts.length === 2) {
          const lat = Number(parts[0].trim());
          const lng = Number(parts[1].trim());
          if (validateCoordinates({ latitude: lat, longitude: lng })) {
            return { latitude: lat, longitude: lng };
          }
        }
      }
    }
  } catch {
    // If not a full URL with scheme, fallback to regex parsing
  }

  // 2. Regex for query parameter in query string
  const queryMatch = trimmed.match(
    /[?&](?:query|q)=([+-]?\d+(?:\.\d+)?)(?:%2C|,)\s*([+-]?\d+(?:\.\d+)?)(?:&|$)/i,
  );
  if (queryMatch) {
    const lat = Number(queryMatch[1]);
    const lng = Number(queryMatch[2]);
    if (validateCoordinates({ latitude: lat, longitude: lng })) {
      return { latitude: lat, longitude: lng };
    }
  }

  // 3. Regex for @lat,lng in URL path
  const atMatch = trimmed.match(
    /@([+-]?\d+(?:\.\d+)?),\s*([+-]?\d+(?:\.\d+)?)/,
  );
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (validateCoordinates({ latitude: lat, longitude: lng })) {
      return { latitude: lat, longitude: lng };
    }
  }

  // 4. Regex for data parameter !3dlat!4dlng
  const dataMatch = trimmed.match(
    /!3d([+-]?\d+(?:\.\d+)?)(?:.*?)!4d([+-]?\d+(?:\.\d+)?)/,
  );
  if (dataMatch) {
    const lat = Number(dataMatch[1]);
    const lng = Number(dataMatch[2]);
    if (validateCoordinates({ latitude: lat, longitude: lng })) {
      return { latitude: lat, longitude: lng };
    }
  }

  return null;
}
