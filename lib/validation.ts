import {
  calculateBookingEquivalentCents,
  isBookingCostStatus,
  isBookingPaymentStatus,
} from "./booking-finance.ts";

type TripValidationInput = {
  title: string;
  destination: string;
  description?: string;
  startsOn: string;
  endsOn: string;
  status?: string;
  budgetRaw?: string;
  budgetCents?: number | null;
};

type BookingValidationInput = {
  tripId: string;
  title: string;
  startsOn: string;
  endsOn: string;
  tripStartsOn?: string;
  tripEndsOn?: string;
  paymentKind: "cash" | "miles";
  costStatus?: string;
  cashRaw: string;
  cashAmountCents: number | null;
  milesAmount: number | null;
  mileCostRaw: string;
  mileThousandCostCents: number | null;
  feesRaw: string;
  feesCents: number | null;
  paymentStatus?: string;
  refundedRaw?: string;
  refundedAmountCents?: number | null;
  disbursedRaw?: string;
  disbursedAmountCents?: number | null;
  totalValueCents?: number | null;
  externalUrl?: string;
  externalUrlLabel?: string;
  confirmationCode?: string;
  cancellationPolicy?: string;
  notes?: string;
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
  const budgetRaw = (input.budgetRaw || "").trim();
  const hasBudget = input.budgetCents !== null && input.budgetCents !== undefined;
  if (budgetRaw && !hasBudget) return "Informe um orçamento válido.";
  if (hasBudget) {
    if (input.budgetCents! < 0) return "O orçamento não pode ser negativo.";
    if (!Number.isSafeInteger(input.budgetCents)) return "Informe um orçamento válido.";
  }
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

  const costStatus = input.costStatus || "known";
  if (!isBookingCostStatus(costStatus)) return "Selecione se o custo da reserva já é conhecido.";

  if (costStatus === "unknown") {
    // Cost fields are intentionally omitted from the persistence payload by
    // the form. Do not force a placeholder zero just to satisfy the legacy
    // payment validation.
  } else if (input.paymentKind === "cash") {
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

  const calculatedTotalCents = costStatus === "known"
    ? calculateBookingEquivalentCents(
      costStatus,
      input.paymentKind,
      input.cashAmountCents,
      input.milesAmount,
      input.mileThousandCostCents,
      input.feesCents ?? 0,
    )
    : null;
  if (costStatus === "known" && calculatedTotalCents === null) {
    return "O custo total da reserva é muito alto ou inválido.";
  }

  const paymentStatus = input.paymentStatus || "unknown";
  if (!isBookingPaymentStatus(paymentStatus)) return "Selecione um status financeiro válido.";
  if (input.refundedRaw && input.refundedAmountCents === null) return "Informe um valor válido para o reembolso.";
  if (input.disbursedRaw && input.disbursedAmountCents === null) return "Informe um valor válido para o desembolso.";
  if (input.disbursedAmountCents !== null && input.disbursedAmountCents !== undefined) {
    if (!Number.isSafeInteger(input.disbursedAmountCents)) return "O valor do desembolso é muito alto.";
    if (input.disbursedAmountCents < 0) return "O desembolso não pode ser negativo.";
  }
  if (input.refundedAmountCents !== null && input.refundedAmountCents !== undefined) {
    if (!Number.isSafeInteger(input.refundedAmountCents)) return "O valor do reembolso é muito alto.";
    if (input.refundedAmountCents < 0) return "O reembolso não pode ser negativo.";
    const refundLimit = input.disbursedAmountCents
      ?? (costStatus === "known" ? calculatedTotalCents : input.totalValueCents);
    if (refundLimit !== null && refundLimit !== undefined && input.refundedAmountCents > refundLimit) {
      return "O reembolso não pode ser maior que o desembolso ou custo informado.";
    }
  }

  const urlError = validateExternalUrl(input.externalUrl);
  if (urlError) return urlError;
  const labelError = validateExternalUrlLabel(input.externalUrlLabel);
  if (labelError) return labelError;
  if ((input.externalUrlLabel || "").trim() && !(input.externalUrl || "").trim()) {
    return "Informe a URL do anúncio junto com o nome do link.";
  }
  if ((input.confirmationCode || "").trim().length > 120) return "O código de confirmação deve ter no máximo 120 caracteres.";
  if ((input.cancellationPolicy || "").trim().length > 1000) return "A política de cancelamento deve ter no máximo 1.000 caracteres.";
  if ((input.notes || "").trim().length > 2000) return "As observações da reserva devem ter no máximo 2.000 caracteres.";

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
  const statusValue = error?.status ?? error?.statusCode;
  const status = typeof statusValue === "number" ? statusValue : Number(statusValue);

  if (
    diagnostic.includes("client_request_id")
    && (code === "42703" || code === "PGRST204" || diagnostic.includes("schema cache"))
  ) {
    return "A proteção contra gravações duplicadas ainda não foi configurada no banco. Aplique a migration 202609200001_mutation_idempotency.sql antes de usar esta versão.";
  }
  if (
    diagnostic.includes("lifecycle_status")
    || diagnostic.includes("transition_booking_attachment")
  ) {
    if (code === "42703" || code === "PGRST202" || code === "PGRST204" || code === "PGRST205" || diagnostic.includes("schema cache")) {
      return "A recuperação de comprovantes ainda não foi configurada no banco. Aplique a migration 202609200002_attachment_lifecycle.sql antes de usar esta versão.";
    }
  }
  if (
    /failed to fetch|networkerror|network request failed|load failed|timed? ?out|timeout|aborted|aborterror/.test(diagnostic)
    || (Number.isFinite(status) && (status === 0 || status >= 500))
  ) {
    return "O serviço está temporariamente indisponível. A gravação pode não ter sido confirmada; confira a lista antes de repetir.";
  }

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
  if (code === "PGRST116" || diagnostic.includes("pgrst116")) {
    return "Este registro foi alterado em outra sessão e o salvamento não foi confirmado. Preserve seu rascunho, recarregue a página para comparar antes de tentar de novo.";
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
  if (diagnostic.includes("bookings_cost_status_valid")) {
    return "Informe se o custo da reserva já é conhecido.";
  }
  if (diagnostic.includes("bookings_payment_status_valid")) {
    return "Revise o status financeiro da reserva.";
  }
  if (diagnostic.includes("bookings_refunded_amount_valid")) {
    return "O reembolso não pode ser negativo.";
  }
  if (diagnostic.includes("bookings_disbursed_amount_valid")) {
    return "O desembolso não pode ser negativo.";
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
  // Provider errors include raw SQL/PostgREST/Storage diagnostics. Keep those
  // out of the interface; plain Error messages originate in our own validation
  // and use-case code, while provider error objects carry a code or status.
  if (cause instanceof Error && !code && !Number.isFinite(status)) return message || fallback;
  return fallback;
}
