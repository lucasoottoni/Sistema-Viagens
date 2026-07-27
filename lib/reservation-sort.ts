export type ReservationSort =
  | "date_asc"
  | "date_desc"
  | "type"
  | "value_desc"
  | "value_asc";

type SortableReservation = {
  id: string;
  kind: string;
  startsOn: string;
  title: string;
  valueCents: number;
};

function compareDates(a: SortableReservation, b: SortableReservation, direction = 1) {
  if (!a.startsOn && !b.startsOn) return 0;
  if (!a.startsOn) return 1;
  if (!b.startsOn) return -1;
  return a.startsOn.localeCompare(b.startsOn) * direction;
}

function compareFallback(a: SortableReservation, b: SortableReservation) {
  return compareDates(a, b)
    || a.kind.localeCompare(b.kind, "pt-BR")
    || a.title.localeCompare(b.title, "pt-BR")
    || a.id.localeCompare(b.id);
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
      return a.kind.localeCompare(b.kind, "pt-BR") || compareFallback(a, b);
    }
    if (sort === "value_desc") {
      return b.valueCents - a.valueCents || compareFallback(a, b);
    }
    if (sort === "value_asc") {
      return a.valueCents - b.valueCents || compareFallback(a, b);
    }
    return compareFallback(a, b);
  });
}
