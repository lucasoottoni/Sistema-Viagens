export type TripDataResource = "core" | "itinerary" | "shopping" | "invitations";
export type TripDataScope = "all" | TripDataResource;
export type TripDataRequestCounters = Record<TripDataResource, number>;
export type TripDataAbortControllers = Partial<Record<TripDataResource, AbortController>>;

const TRIP_DATA_RESOURCES: TripDataResource[] = ["core", "itinerary", "shopping", "invitations"];

export function abortTripDataRequests(
  scope: TripDataScope,
  controllers: TripDataAbortControllers,
  reason?: unknown,
) {
  if (!controllers) return;
  const resources = scope === "all" ? TRIP_DATA_RESOURCES : [scope];
  resources.forEach((resource) => {
    const controller = controllers[resource];
    if (controller) {
      try {
        controller.abort(reason);
      } catch {
        controller.abort();
      }
      delete controllers[resource];
    }
  });
}

export function beginTripDataRequest(scope: TripDataScope, counters: TripDataRequestCounters) {
  const resources = scope === "all" ? TRIP_DATA_RESOURCES : [scope];
  const requestIds = new Map<TripDataResource, number>();
  resources.forEach((resource) => {
    counters[resource] += 1;
    requestIds.set(resource, counters[resource]);
  });
  return { resources, requestIds };
}

export function isTripDataRequestCurrent(
  request: ReturnType<typeof beginTripDataRequest>,
  resource: TripDataResource,
  counters: TripDataRequestCounters,
) {
  return request.requestIds.get(resource) === counters[resource];
}

export function shouldLoadTripData(scope: TripDataScope, resource: TripDataResource) {
  return scope === "all" || scope === resource;
}

export function normalizeTripIds(tripIds?: (string | null | undefined)[] | null): string[] | null {
  if (!tripIds || !Array.isArray(tripIds)) return null;
  const normalized = [
    ...new Set(
      tripIds
        .map((id) => (typeof id === "string" ? id.trim() : ""))
        .filter(Boolean),
    ),
  ];
  return normalized.length ? normalized : null;
}

export function mergeTripDataForTrips<T>(
  current: T[],
  refreshed: T[],
  tripIds: (string | null | undefined)[] | null | undefined,
  getTripId: (row: T) => string,
): T[] {
  const normalizedTripIds = normalizeTripIds(tripIds);
  if (!normalizedTripIds?.length) return refreshed;
  const refreshedTripIds = new Set(normalizedTripIds);
  const scopedRefreshed = refreshed.filter((row) => refreshedTripIds.has(getTripId(row)));
  return [
    ...current.filter((row) => !refreshedTripIds.has(getTripId(row))),
    ...scopedRefreshed,
  ];
}
