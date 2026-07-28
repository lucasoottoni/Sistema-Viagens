type TripValidationInput = {
  title: string;
  destination: string;
  startsOn: string;
  endsOn: string;
  budgetRaw: string;
  budgetCents: number | null;
};

type BookingValidationInput = {
  tripId: string;
  title: string;
  startsOn: string;
  endsOn: string;
  paymentKind: "cash" | "miles";
  cashRaw: string;
  cashAmountCents: number | null;
  milesAmount: number | null;
  mileCostRaw: string;
  mileThousandCostCents: number | null;
  feesRaw: string;
  feesCents: number | null;
  externalUrl?: string;
  externalUrlLabel?: string;
  attachment: { size: number; type: string } | null;
};

export function validateExternalUrl(raw: string | null | undefined) {
  const value = (raw || "").trim();
  if (!value) return null;
  if (value.length > 2000) return "O link deve ter no máximo 2000 caracteres.";
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return "Informe um link válido começando com http:// ou https://.";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "O link deve começar com http:// ou https://.";
  }
  return null;
}

export function validateExternalUrlLabel(raw: string | null | undefined) {
  const value = (raw || "").trim();
  if (!value) return null;
  if (value.length > 80) return "O nome do link deve ter no máximo 80 caracteres.";
  return null;
}

const allowedAttachmentTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);
const maxAttachmentBytes = 10 * 1024 * 1024;

export function validateAttachmentInput(attachment: { size: number; type: string } | null) {
  if (!attachment) return null;
  if (!allowedAttachmentTypes.has(attachment.type)) {
    return "O comprovante deve ser PDF, JPG ou PNG.";
  }
  if (attachment.size > maxAttachmentBytes) {
    return "O comprovante deve ter no máximo 10 MB.";
  }
  if (attachment.size <= 0) {
    return "O comprovante selecionado está vazio.";
  }
  return null;
}

export function validateTripInput(input: TripValidationInput) {
  if (input.title.trim().length < 2) return "Informe um nome de viagem com pelo menos 2 caracteres.";
  if (input.title.trim().length > 120) return "O nome da viagem deve ter no máximo 120 caracteres.";
  if (input.destination.trim().length < 2) return "Informe o destino da viagem.";
  if (!input.startsOn) return "Informe a data de saída.";
  if (!input.endsOn) return "Informe a data de chegada.";
  if (input.endsOn < input.startsOn) return "A data de chegada deve ser igual ou posterior à data de saída.";
  if (input.budgetRaw && input.budgetCents === null) return "Informe um orçamento válido.";
  if (input.budgetCents !== null && input.budgetCents < 0) return "O orçamento não pode ser negativo.";
  return null;
}

export function validateBookingInput(input: BookingValidationInput) {
  if (!input.tripId) return "Selecione a viagem desta reserva.";
  if (input.title.trim().length < 2) return "Informe uma descrição com pelo menos 2 caracteres.";
  if (input.title.trim().length > 160) return "A descrição deve ter no máximo 160 caracteres.";
  if (!input.startsOn) return "Informe a data de início da reserva.";
  if (input.endsOn && input.endsOn < input.startsOn) {
    return "A data final da reserva deve ser igual ou posterior à data inicial.";
  }

  if (input.paymentKind === "cash") {
    if (!input.cashRaw || input.cashAmountCents === null) return "Informe um valor válido em reais.";
    if (input.cashAmountCents < 0) return "O valor da reserva não pode ser negativo.";
  } else {
    if (!input.milesAmount || input.milesAmount <= 0) return "Informe uma quantidade de milhas maior que zero.";
    if (!input.mileCostRaw || input.mileThousandCostCents === null) return "Informe o custo do milheiro.";
    if (input.mileThousandCostCents < 0) return "O custo do milheiro não pode ser negativo.";
  }

  if (input.feesRaw && input.feesCents === null) return "Informe um valor válido para as taxas.";
  if (input.feesCents !== null && input.feesCents < 0) return "As taxas não podem ser negativas.";

  const urlError = validateExternalUrl(input.externalUrl);
  if (urlError) return urlError;
  const labelError = validateExternalUrlLabel(input.externalUrlLabel);
  if (labelError) return labelError;
  if ((input.externalUrlLabel || "").trim() && !(input.externalUrl || "").trim()) {
    return "Informe a URL do anúncio junto com o nome do link.";
  }

  return validateAttachmentInput(input.attachment);
}

export function explainAppError(cause: unknown, fallback: string) {
  const error = cause && typeof cause === "object" ? cause as Record<string, unknown> : null;
  const message = cause instanceof Error
    ? cause.message
    : typeof error?.message === "string"
      ? error.message
      : "";
  const code = typeof error?.code === "string" ? error.code : "";
  const details = typeof error?.details === "string" ? error.details : "";
  const diagnostic = `${message} ${details}`.toLowerCase();

  if (diagnostic.includes("trips_valid_period")) {
    return "A data de chegada deve ser igual ou posterior à data de saída.";
  }
  if (diagnostic.includes("bookings_valid_period")) {
    return "A data final da reserva deve ser igual ou posterior à data inicial.";
  }
  if (diagnostic.includes("bookings_valid_payment")) {
    return "Revise os valores e a forma de pagamento da reserva.";
  }
  if (diagnostic.includes("trip_invitations_one_pending_per_email") || code === "23505") {
    return "Já existe um convite pendente para este usuário nesta viagem.";
  }
  if (code === "42501" || diagnostic.includes("row-level security")) {
    return "Você não tem permissão para realizar esta ação.";
  }
  if (diagnostic.includes("external_url") || diagnostic.includes("bookings_external_url")) {
    return "Para salvar o link, aplique a migração de external_url no Supabase (SQL em supabase/migrations/202607270001_booking_external_url.sql).";
  }
  return message || fallback;
}
