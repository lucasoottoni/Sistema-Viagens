type TripValidationInput = {
  title: string;
  destination: string;
  description?: string;
  startsOn: string;
  endsOn: string;
  status?: string;
  budgetRaw: string;
  budgetCents: number | null;
};

type BookingValidationInput = {
  tripId: string;
  title: string;
  startsOn: string;
  endsOn: string;
  tripStartsOn?: string;
  tripEndsOn?: string;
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
  if (input.destination.trim().length > 180) return "O destino deve ter no máximo 180 caracteres.";
  if ((input.description || "").trim().length > 2000) return "A descrição deve ter no máximo 2.000 caracteres.";
  if (!input.startsOn) return "Informe a data de saída.";
  if (!input.endsOn) return "Informe a data de chegada.";
  if (input.endsOn < input.startsOn) return "A data de chegada deve ser igual ou posterior à data de saída.";
  if (input.status && !["draft", "planning", "confirmed", "completed", "cancelled"].includes(input.status)) {
    return "Selecione um status válido para a viagem.";
  }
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
  if (input.tripStartsOn && input.tripEndsOn) {
    const reservationEnd = input.endsOn || input.startsOn;
    if (input.startsOn < input.tripStartsOn || reservationEnd > input.tripEndsOn) {
      return "O período da reserva deve estar dentro das datas da viagem.";
    }
  }

  if (input.paymentKind === "cash") {
    if (!input.cashRaw || input.cashAmountCents === null) return "Informe um valor válido em reais.";
    if (!Number.isSafeInteger(input.cashAmountCents)) return "O valor da reserva é muito alto.";
    if (input.cashAmountCents < 0) return "O valor da reserva não pode ser negativo.";
  } else {
    if (!input.milesAmount || input.milesAmount <= 0) return "Informe uma quantidade de milhas maior que zero.";
    if (!Number.isSafeInteger(input.milesAmount)) return "Informe uma quantidade válida de milhas.";
    if (!input.mileCostRaw || input.mileThousandCostCents === null) return "Informe o custo do milheiro.";
    if (!Number.isSafeInteger(input.mileThousandCostCents) || input.mileThousandCostCents > 2_147_483_647) {
      return "O custo do milheiro é muito alto.";
    }
    if (input.mileThousandCostCents < 0) return "O custo do milheiro não pode ser negativo.";
  }

  if (input.feesRaw && input.feesCents === null) return "Informe um valor válido para as taxas.";
  if (input.feesCents !== null && !Number.isSafeInteger(input.feesCents)) return "O valor das taxas é muito alto.";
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

export function explainAppError(cause: unknown, fallback = "Não foi possível concluir a ação.") {
  const error = cause && typeof cause === "object" ? cause as Record<string, unknown> : null;
  const message = cause instanceof Error
    ? cause.message
    : typeof error?.message === "string"
      ? error.message
      : "";
  const code = typeof error?.code === "string" ? error.code : "";
  const details = typeof error?.details === "string" ? error.details : "";
  const diagnostic = `${message} ${details}`.toLowerCase();

  if (
    diagnostic.includes("itinerary_stops")
    && (
      code === "42P01"
      || code === "PGRST205"
      || diagnostic.includes("schema cache")
      || diagnostic.includes("could not find the table")
    )
  ) {
    return "O banco de dados do roteiro ainda não foi configurado. Aplique a migration 202607280001_itinerary.sql no Supabase.";
  }
  if (
    diagnostic.includes("itinerary_stops_valid_period")
    || diagnostic.includes("etapa deve estar dentro do período")
  ) {
    return "O período da cidade deve estar dentro das datas da viagem.";
  }
  if (
    diagnostic.includes("itinerary_items_time_requires_date")
    || diagnostic.includes("data do item deve estar dentro")
  ) {
    return "A data e o horário precisam estar dentro do período desta cidade.";
  }
  if (
    diagnostic.includes("itinerary_stops_one_source_booking")
    || diagnostic.includes("itinerary_items_one_source_booking")
  ) {
    return "Essa hospedagem já foi importada para o roteiro.";
  }
  if (diagnostic.includes("itens do roteiro devem permanecer dentro")) {
    return "Ajuste primeiro os lugares desta cidade que ficariam fora do novo período.";
  }
  if (diagnostic.includes("reservas devem permanecer dentro")) {
    return "Ajuste primeiro as reservas que ficariam fora do novo período da viagem.";
  }
  if (diagnostic.includes("reserva deve estar dentro do período da viagem")) {
    return "O período da reserva deve estar dentro das datas da viagem.";
  }
  if (diagnostic.includes("convite inválido ou expirado")) {
    return "Este convite expirou ou já foi respondido. Peça um novo convite.";
  }
  if (code === "PGRST116") {
    return "Este registro foi alterado em outra sessão. Atualize a página antes de tentar novamente.";
  }
  if (diagnostic.includes("trips_valid_period")) {
    return "A data de chegada deve ser igual ou posterior à data de saída.";
  }
  if (diagnostic.includes("etapas do roteiro devem permanecer dentro")) {
    return "Ajuste primeiro as cidades do roteiro que ficariam fora do novo período da viagem.";
  }
  if (diagnostic.includes("bookings_valid_period")) {
    return "A data final da reserva deve ser igual ou posterior à data inicial.";
  }
  if (diagnostic.includes("bookings_valid_payment")) {
    return "Revise os valores e a forma de pagamento da reserva.";
  }
  if (diagnostic.includes("trip_invitations_one_pending_per_email")) {
    return "Já existe um convite pendente para este usuário nesta viagem.";
  }
  if (code === "23505") return "Este registro já existe.";
  if (code === "42501" || diagnostic.includes("row-level security")) {
    return "Você não tem permissão para realizar esta ação.";
  }
  if (diagnostic.includes("external_url") || diagnostic.includes("bookings_external_url")) {
    return "Para salvar o link, aplique a migração de external_url no Supabase (SQL em supabase/migrations/202607270001_booking_external_url.sql).";
  }
  return message || fallback;
}
