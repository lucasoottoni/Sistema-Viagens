export type ReservationSort =
  | "date_asc"
  | "date_desc"
  | "type"
  | "value_desc"
  | "value_asc";

type SortableReservation = {
  id: string;
  kind: string;
  category?: string;
  startsOn: string;
  title: string;
  valueCents: number | null;
};

const CATEGORY_PRIORITIES: Record<string, number> = {
  flight: 10,
  voo: 10,
  voos: 10,
  transport: 20,
  transporte: 20,
  car_rental: 30,
  aluguel_carro: 30,
  "aluguel de carro": 30,
  fuel: 40,
  combustível: 40,
  combustivel: 40,
  toll: 45,
  pedágio: 45,
  pedagio: 45,
  parking: 46,
  estacionamento: 46,
  baggage: 50,
  bagagem: 50,
  insurance: 55,
  seguro: 55,
  visa: 60,
  visto: 60,
  activity: 70,
  passeios: 70,
  passeio: 70,
  atividades: 70,
  food: 80,
  alimentação: 80,
  alimentacao: 80,
  connectivity: 85,
  conectividade: 85,
  lodging: 100,
  hospedagem: 100,
  hotel: 100,
  other: 900,
  outros: 900,
};

function getCategoryRank(res: SortableReservation): number {
  const catKey = (res.category || "").toLowerCase().trim();
  if (catKey && catKey in CATEGORY_PRIORITIES) {
    return CATEGORY_PRIORITIES[catKey];
  }
  const kindKey = (res.kind || "").toLowerCase().trim();
  if (kindKey && kindKey in CATEGORY_PRIORITIES) {
    return CATEGORY_PRIORITIES[kindKey];
  }
  return 500;
}

function compareCategoryPriority(a: SortableReservation, b: SortableReservation) {
  const rankA = getCategoryRank(a);
  const rankB = getCategoryRank(b);
  if (rankA !== rankB) {
    return rankA - rankB;
  }
  return (a.kind || "").localeCompare(b.kind || "", "pt-BR");
}

function compareDates(a: SortableReservation, b: SortableReservation, direction = 1) {
  if (!a.startsOn && !b.startsOn) return 0;
  if (!a.startsOn) return 1;
  if (!b.startsOn) return -1;
  return a.startsOn.localeCompare(b.startsOn) * direction;
}

function compareFallback(a: SortableReservation, b: SortableReservation) {
  return compareDates(a, b)
    || compareCategoryPriority(a, b)
    || (a.title || "").localeCompare(b.title || "", "pt-BR")
    || (a.id || "").localeCompare(b.id || "");
}

function compareValues(a: number | null, b: number | null, direction: 1 | -1) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (a === b) return 0;
  return a > b ? direction : -direction;
}

export function sortReservations<T extends SortableReservation>(
  reservations: T[],
  sort: ReservationSort,
) {
  return [...reservations].sort((a, b) => {
    if (sort === "date_desc") {
      return compareDates(a, b, -1) || compareFallback(a, b);
    }
    if (sort === "type") {
      return compareCategoryPriority(a, b) || compareFallback(a, b);
    }
    if (sort === "value_desc") {
      return compareValues(a.valueCents, b.valueCents, -1) || compareFallback(a, b);
    }
    if (sort === "value_asc") {
      return compareValues(a.valueCents, b.valueCents, 1) || compareFallback(a, b);
    }
    return compareFallback(a, b);
  });
}
