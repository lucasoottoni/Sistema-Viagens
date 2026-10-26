export type TripStatus = "draft" | "planning" | "confirmed" | "completed" | "cancelled";

export type Trip = {
  id: string;
  title: string;
  destination: string;
  description: string;
  dates: string;
  status: "Rascunho" | "Planejando" | "Confirmada" | "Concluída" | "Cancelada";
  statusKey: TripStatus;
  budgetCents: number | null;
  total: number;
  accent: string;
  startsOn: string;
  endsOn: string;
  updatedAt: string;
  travelerCount: number;
  canEdit: boolean;
  isOwner: boolean;
};

export type TripDraft = {
  title: string;
  destination: string;
  description: string;
  startsOn: string;
  endsOn: string;
  status: TripStatus;
  budgetCents: number | null;
};
