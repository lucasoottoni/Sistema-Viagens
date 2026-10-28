import type {
  ItineraryItem,
  ItineraryItemDraft,
  ItineraryStop,
  ItineraryStopDraft,
} from "@/lib/itinerary";
import type { supabase } from "@/lib/supabase";

type SupabaseClient = typeof supabase;

function isMissingPlanningColumn(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === "42703" || error.code === "PGRST204" || /duration_minutes|travel_minutes|priority/i.test(error.message || "")));
}

function isMissingLocationColumn(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === "42703" || error.code === "PGRST204" || /location_precision|location_source/i.test(error.message || "")));
}

export async function saveItineraryStop(
  client: SupabaseClient,
  draft: ItineraryStopDraft,
  userId: string,
  stopId?: string,
  updatedAt?: string,
) {
  const payload = {
    trip_id: draft.tripId,
    city_name: draft.cityName,
    region: draft.region || null,
    country: draft.country || null,
    starts_on: draft.startsOn,
    ends_on: draft.endsOn,
    notes: draft.notes || null,
    source_booking_id: draft.sourceBookingId || null,
    position: draft.position || 0,
  };

  if (stopId) {
    const { error } = await client
      .from("itinerary_stops")
      .update(payload)
      .eq("id", stopId)
      .eq("updated_at", updatedAt || "")
      .select("id")
      .single();
    if (error) throw error;
    return;
  }

  const { error } = await client
    .from("itinerary_stops")
    .insert({ ...payload, created_by: userId });
  if (error) throw error;
}

export async function saveItineraryItem(
  client: SupabaseClient,
  draft: ItineraryItemDraft,
  userId: string,
  itemId?: string,
  updatedAt?: string,
) {
  const payload = {
    stop_id: draft.stopId,
    category: draft.category,
    title: draft.title,
    planned_on: draft.plannedOn || null,
    planned_time: draft.status !== "idea" && draft.plannedOn && draft.plannedTime ? draft.plannedTime : null,
    ends_on: draft.endsOn || null,
    ends_time: draft.endsOn && draft.endsTime ? draft.endsTime : null,
    source_booking_id: draft.sourceBookingId || null,
    location_name: draft.locationName || null,
    address: draft.address || null,
    map_url: draft.mapUrl || null,
    location_precision: draft.locationPrecision || "unverified",
    location_source: draft.locationSource || null,
    external_url: draft.externalUrl || null,
    details: draft.details || null,
    status: draft.status,
    duration_minutes: draft.durationMinutes ?? null,
    travel_minutes: draft.travelMinutes ?? null,
    priority: draft.priority || "normal",
    position: draft.position || 0,
  };

  if (draft.tagIds !== undefined && draft.tagTripId) {
    const { error } = await client.rpc("save_itinerary_item_with_tags", {
      requested_trip_id: draft.tagTripId,
      requested_item_id: itemId || null,
      expected_updated_at: updatedAt || null,
      item_data: payload,
      requested_tag_ids: draft.tagIds,
    });
    if (error) throw error;
    return;
  }

  const planningPayload = Object.fromEntries(
    Object.entries(payload).filter(([key]) => !["location_precision", "location_source"].includes(key)),
  );
  const locationPayload = Object.fromEntries(
    Object.entries(payload).filter(([key]) => !["duration_minutes", "travel_minutes", "priority"].includes(key)),
  );
  const legacyPayload = Object.fromEntries(
    Object.entries(payload).filter(([key]) => !["duration_minutes", "travel_minutes", "priority", "location_precision", "location_source"].includes(key)),
  );

  const write = (nextPayload: Record<string, unknown>) => itemId
    ? client
      .from("itinerary_items")
      .update(nextPayload)
      .eq("id", itemId)
      .eq("updated_at", updatedAt || "")
      .select("id")
      .single()
    : client
      .from("itinerary_items")
      .insert(nextPayload)
      .select("id")
      .single();

  const withOwner = (nextPayload: Record<string, unknown>) => itemId ? nextPayload : { ...nextPayload, created_by: userId };
  let result = await write(withOwner(payload));
  if (result.error && isMissingLocationColumn(result.error)) {
    result = await write(withOwner(planningPayload));
  }
  if (result.error && isMissingPlanningColumn(result.error)) {
    result = await write(withOwner(locationPayload));
  }
  if (result.error && isMissingLocationColumn(result.error)) {
    result = await write(withOwner(legacyPayload));
  }
  if (result.error) throw result.error;
}

export async function importLodgingItems(
  client: SupabaseClient,
  drafts: ItineraryStopDraft[],
  userId: string,
  existingStops: ItineraryStop[],
) {
  if (!drafts.length) return 0;
  const tripIds = new Set(drafts.map((draft) => draft.tripId));
  if (tripIds.size === 1 && typeof client.rpc === "function") {
    const [tripId] = tripIds;
    const rpcResult = await client.rpc("import_lodging_items", {
      requested_trip_id: tripId,
      requested_items: drafts.map((draft) => ({
        tripId: draft.tripId,
        cityName: draft.cityName,
        region: draft.region || "",
        country: draft.country || "",
        startsOn: draft.startsOn || "",
        endsOn: draft.endsOn || "",
        notes: draft.notes || "",
        sourceBookingId: draft.sourceBookingId || "",
        lodgingName: draft.lodgingName || "",
        lodgingType: draft.lodgingType || "",
        lodgingAddress: draft.lodgingAddress || "",
        lodgingMapUrl: draft.lodgingMapUrl || "",
        checkInTime: draft.checkInTime || "15:00",
        checkOutTime: draft.checkOutTime || "11:00",
      })),
    });
    if (!rpcResult.error) return Number(rpcResult.data || 0);
    const missingRpc = rpcResult.error.code === "42883"
      || /import_lodging_items|schema cache|does not exist/i.test(rpcResult.error.message || "");
    if (!missingRpc) throw rpcResult.error;
  }

  const normalizeCity = (value: string) => value.trim().toLocaleLowerCase("pt-BR");
  const dateDistance = (left: string, right: string) => {
    const leftMs = Date.parse(`${left}T12:00:00Z`);
    const rightMs = Date.parse(`${right}T12:00:00Z`);
    return Math.abs(leftMs - rightMs) / 86400000;
  };
  const linkedBookings = await client
    .from("itinerary_items")
    .select("source_booking_id")
    .not("source_booking_id", "is", null);
  if (linkedBookings.error) throw linkedBookings.error;
  const importedBookingIds = new Set(
    (linkedBookings.data || [])
      .map((row) => row.source_booking_id)
      .filter((id): id is string => Boolean(id)),
  );
  const localStops = existingStops.map((stop) => ({ ...stop, items: [...stop.items] }));
  let importedCount = 0;

  for (const draft of drafts) {
    if (!draft.sourceBookingId || importedBookingIds.has(draft.sourceBookingId)) continue;
    if (!draft.startsOn || !draft.endsOn) {
      throw new Error(`Informe o período da hospedagem “${draft.lodgingName || draft.cityName}” antes de importar.`);
    }
    const city = normalizeCity(draft.cityName);
    const existing = localStops.find((stop) => (
      stop.tripId === draft.tripId
      && normalizeCity(stop.cityName) === city
      && stop.startsOn <= draft.endsOn
      && stop.endsOn >= draft.startsOn
    )) || localStops.find((stop) => (
      stop.tripId === draft.tripId
      && normalizeCity(stop.cityName) === city
      && (dateDistance(stop.endsOn, draft.startsOn) <= 1 || dateDistance(stop.startsOn, draft.endsOn) <= 1)
    ));

    let stopId = existing?.id || "";
    let stopStartsOn = existing?.startsOn || draft.startsOn;
    let stopEndsOn = existing?.endsOn || draft.endsOn;
    if (existing) {
      stopStartsOn = stopStartsOn < draft.startsOn ? stopStartsOn : draft.startsOn;
      stopEndsOn = stopEndsOn > draft.endsOn ? stopEndsOn : draft.endsOn;
      if (stopStartsOn !== existing.startsOn || stopEndsOn !== existing.endsOn) {
        const update = await client
          .from("itinerary_stops")
          .update({ starts_on: stopStartsOn, ends_on: stopEndsOn })
          .eq("id", existing.id)
          .eq("updated_at", existing.updatedAt)
          .select("id,updated_at")
          .single();
        if (update.error) throw update.error;
        existing.startsOn = stopStartsOn;
        existing.endsOn = stopEndsOn;
        existing.updatedAt = update.data.updated_at;
      }
    } else {
      const creation = await client
        .from("itinerary_stops")
        .insert({
          trip_id: draft.tripId,
          created_by: userId,
          city_name: draft.cityName,
          region: draft.region || null,
          country: draft.country || null,
          starts_on: draft.startsOn,
          ends_on: draft.endsOn,
          notes: draft.notes || null,
          source_booking_id: null,
          position: draft.position || localStops.filter((stop) => stop.tripId === draft.tripId).length,
        })
        .select("id,trip_id,city_name,region,country,starts_on,ends_on,notes,source_booking_id,position,updated_at")
        .single();
      if (creation.error) throw creation.error;
      stopId = creation.data.id;
      localStops.push({
        id: creation.data.id,
        tripId: creation.data.trip_id,
        cityName: creation.data.city_name,
        region: creation.data.region || "",
        country: creation.data.country || "",
        startsOn: creation.data.starts_on,
        endsOn: creation.data.ends_on,
        notes: creation.data.notes || "",
        sourceBookingId: null,
        position: creation.data.position || 0,
        updatedAt: creation.data.updated_at,
        canEdit: true,
        items: [],
      });
    }

    const stopForItem = localStops.find((stop) => stop.id === stopId);
    const item = await client.from("itinerary_items").insert({
      stop_id: stopId,
      created_by: userId,
      source_booking_id: draft.sourceBookingId,
      category: "lodging",
      title: draft.lodgingName || `${draft.cityName} · hospedagem`,
      planned_on: draft.startsOn,
      planned_time: draft.checkInTime || "15:00",
      ends_on: draft.endsOn,
      ends_time: draft.checkOutTime || "11:00",
      location_name: draft.lodgingType || null,
      address: draft.lodgingAddress || null,
      map_url: draft.lodgingMapUrl || null,
      details: draft.notes || null,
      status: "booked",
      position: stopForItem?.items.length || 0,
    });
    if (item.error) throw item.error;
    importedBookingIds.add(draft.sourceBookingId);
    importedCount += 1;
    stopForItem?.items.push({
      id: crypto.randomUUID(),
      stopId,
      category: "lodging",
      title: draft.lodgingName || `${draft.cityName} · hospedagem`,
      plannedOn: draft.startsOn,
      plannedTime: draft.checkInTime || "15:00",
      endsOn: draft.endsOn,
      endsTime: draft.checkOutTime || "11:00",
      sourceBookingId: draft.sourceBookingId,
      locationName: draft.lodgingType || "",
      address: draft.lodgingAddress || "",
      mapUrl: draft.lodgingMapUrl || "",
      locationPrecision: "unverified",
      locationSource: draft.lodgingMapUrl ? "Reserva importada" : "",
      externalUrl: "",
      details: draft.notes || "",
      status: "booked",
      durationMinutes: null,
      travelMinutes: null,
      priority: "normal",
      position: stopForItem.items.length,
      updatedAt: new Date().toISOString(),
    } satisfies ItineraryItem);
  }

  return importedCount;
}

export async function deleteItineraryStop(client: SupabaseClient, stopId: string) {
  const { data, error } = await client
    .from("itinerary_stops")
    .delete()
    .eq("id", stopId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) throw new Error("A cidade não foi removida do roteiro. Atualize a tela e tente novamente.");
  return data.id as string;
}

export async function deleteItineraryItem(client: SupabaseClient, itemId: string) {
  const { data, error } = await client
    .from("itinerary_items")
    .delete()
    .eq("id", itemId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) throw new Error("A atividade não foi removida do roteiro. Atualize a tela e tente novamente.");
  return data.id as string;
}
