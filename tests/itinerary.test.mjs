import assert from "node:assert/strict";
import test from "node:test";
import {
  compareItineraryItems,
  compareItineraryStops,
  inferItineraryCityName,
  validateItineraryItem,
  validateItineraryStop,
} from "../lib/itinerary.ts";

const trip = {
  startsOn: "2026-11-02",
  endsOn: "2026-11-20",
};

const validStop = {
  tripId: "trip-id",
  cityName: "Austin",
  region: "Texas",
  country: "Estados Unidos",
  startsOn: "2026-11-02",
  endsOn: "2026-11-05",
  notes: "",
};

test("suggests a cleaner city name from common lodging titles", () => {
  assert.equal(inferItineraryCityName("Hotel Austin"), "Austin");
  assert.equal(inferItineraryCityName("Pousada - Paraty"), "Paraty");
  assert.equal(inferItineraryCityName("San Antonio"), "San Antonio");
});

test("validates itinerary stops inside the trip period", () => {
  assert.equal(validateItineraryStop(validStop, trip), null);
  assert.equal(
    validateItineraryStop({ ...validStop, startsOn: "2026-11-01" }, trip),
    "O período da cidade deve estar dentro das datas da viagem.",
  );
  assert.equal(
    validateItineraryStop({ ...validStop, endsOn: "2026-11-01" }, trip),
    "A saída da cidade não pode ser anterior à chegada.",
  );
});

test("validates itinerary item dates and external links", () => {
  const validItem = {
    stopId: "stop-id",
    category: "restaurant",
    title: "Franklin Barbecue",
    plannedOn: "2026-11-03",
    plannedTime: "12:00",
    locationName: "East Austin",
    address: "900 E 11th St",
    mapUrl: "https://maps.google.com/example",
    externalUrl: "https://franklinbbq.com",
    details: "Chegar cedo.",
    status: "planned",
  };

  assert.equal(validateItineraryItem(validItem, validStop), null);
  assert.equal(
    validateItineraryItem({ ...validItem, plannedOn: "2026-11-06" }, validStop),
    "A data deve estar dentro do período desta cidade.",
  );
  assert.match(
    validateItineraryItem({ ...validItem, mapUrl: "maps.example" }, validStop) || "",
    /Localização:.+http/i,
  );
});

test("orders cities and itinerary items chronologically with ideas last", () => {
  const stops = [
    { id: "b", startsOn: "2026-11-10", position: 0, cityName: "Taos" },
    { id: "a", startsOn: "2026-11-02", position: 0, cityName: "Austin" },
    { id: "c", startsOn: "2026-11-10", position: 1, cityName: "Durango" },
  ];
  assert.deepEqual([...stops].sort(compareItineraryStops).map((stop) => stop.id), ["a", "b", "c"]);

  const items = [
    { id: "undated", plannedOn: "", plannedTime: "", position: 0, title: "Ideia" },
    { id: "late", plannedOn: "2026-11-03", plannedTime: "19:30", position: 0, title: "Jantar" },
    { id: "early", plannedOn: "2026-11-03", plannedTime: "09:00", position: 0, title: "Museu" },
    { id: "first", plannedOn: "2026-11-02", plannedTime: "", position: 0, title: "Chegada" },
  ];
  assert.deepEqual(
    [...items].sort(compareItineraryItems).map((item) => item.id),
    ["first", "early", "late", "undated"],
  );
});
