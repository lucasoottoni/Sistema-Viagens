import type { supabase } from "@/lib/supabase";
import type { SupabaseReadResult } from "@/lib/supabase-read-result";
import { normalizeTripIds } from "../../lib/trip-data-scope.ts";

type SupabaseClient = typeof supabase;

export type ItineraryItemRow = {
  id: string;
  stop_id: string;
  source_booking_id?: string | null;
  category: string;
  title: string;
  planned_on?: string | null;
  planned_time?: string | null;
  ends_on?: string | null;
  ends_time?: string | null;
  location_name?: string | null;
  address?: string | null;
  map_url?: string | null;
  location_precision?: string | null;
  location_source?: string | null;
  external_url?: string | null;
  details?: string | null;
  status: string;
  duration_minutes?: number | null;
  travel_minutes?: number | null;
  priority?: string | null;
  position: number;
  updated_at: string;
  itinerary_item_tags?: { tag_id: string; itinerary_tags: { id: string; name: string } | null }[] | null;
};

export type ItineraryStopRow = {
  id: string;
  trip_id: string;
  city_name: string;
  region?: string | null;
  country?: string | null;
  starts_on: string;
  ends_on: string;
  notes?: string | null;
  source_booking_id?: string | null;
  position: number;
  updated_at: string;
  itinerary_items?: ItineraryItemRow[] | null;
};

const legacyItemFields = "id,stop_id,source_booking_id,category,title,planned_on,planned_time,ends_on,ends_time,location_name,address,map_url,external_url,details,status,position,updated_at";
const planningItemFields = `${legacyItemFields},duration_minutes,travel_minutes,priority`;
const locationItemFields = `${legacyItemFields},location_precision,location_source`;
const fullItemFields = `${legacyItemFields},duration_minutes,travel_minutes,priority,location_precision,location_source`;

type ItinerarySchemaCompatibility = {
  planning: boolean;
  location: boolean;
  tags: boolean;
};

function getItemFields(compatibility: ItinerarySchemaCompatibility): string {
  const fields = compatibility.planning && compatibility.location ? fullItemFields
    : compatibility.planning ? planningItemFields : compatibility.location ? locationItemFields : legacyItemFields;
  return compatibility.tags ? `${fields},itinerary_item_tags(tag_id,itinerary_tags(id,name))` : fields;
}

function isMissingPlanningColumn(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const message = error.message || "";
  if (/duration_minutes|travel_minutes|priority|planning_notes|transit_mode/i.test(message)) return true;
  return (error.code === "42703" || error.code === "PGRST204") && !/location_precision|location_source/i.test(message);
}

function isMissingLocationColumn(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const message = error.message || "";
  if (/location_precision|location_source/i.test(message)) return true;
  return (error.code === "42703" || error.code === "PGRST204") && !/duration_minutes|travel_minutes|priority|planning_notes|transit_mode/i.test(message);
}

export async function fetchItineraryStops(
  client: SupabaseClient,
  tripIds?: (string | null | undefined)[] | null,
  signal?: AbortSignal,
): Promise<SupabaseReadResult<ItineraryStopRow>> {
  const normalizedTripIds = normalizeTripIds(tripIds);
  const compatibility: ItinerarySchemaCompatibility = {
    planning: true,
    location: true,
    tags: true,
  };

  const runQuery = () => {
    const itemFields = getItemFields(compatibility);
    let query = client
      .from("itinerary_stops")
      .select(`id,trip_id,city_name,region,country,starts_on,ends_on,notes,source_booking_id,position,updated_at,itinerary_items(${itemFields})`);
    if (normalizedTripIds?.length) query = query.in("trip_id", normalizedTripIds);
    const abortableQuery = signal ? query.abortSignal(signal) : query;
    return abortableQuery
      .order("starts_on", { ascending: true })
      .order("position", { ascending: true });
  };

  let result = (await runQuery()) as unknown as SupabaseReadResult<ItineraryStopRow>;
  while (result.error) {
    if (signal?.aborted) break;

    if (compatibility.tags && /itinerary_item_tags|itinerary_tags/i.test(result.error.message || "")) {
      compatibility.tags = false;
    } else if (compatibility.location && isMissingLocationColumn(result.error)) {
      compatibility.location = false;
    } else if (compatibility.planning && isMissingPlanningColumn(result.error)) {
      compatibility.planning = false;
    } else {
      break;
    }

    result = (await runQuery()) as unknown as SupabaseReadResult<ItineraryStopRow>;
  }

  // Ensure trip scope isolation: if scoped to specific trips, filter out any rogue stops.
  const rows = result.data as unknown as ItineraryStopRow[] | null;
  if (rows && normalizedTripIds?.length) {
    const allowedTripIds = new Set(normalizedTripIds);
    const filteredRows = rows.filter((stop) => allowedTripIds.has(stop.trip_id));
    if (filteredRows.length !== rows.length) {
      return { ...result, data: filteredRows } as unknown as SupabaseReadResult<ItineraryStopRow>;
    }
  }

  return result as unknown as SupabaseReadResult<ItineraryStopRow>;
}
