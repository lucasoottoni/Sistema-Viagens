"use client";

import type { ChangeEvent, FormEventHandler } from "react";
import { DateField } from "@/lib/date-field";
import { DateRangeField } from "@/lib/date-range-field";
import { SelectField } from "@/lib/select-field";
import { calculateMilesTotalCents, parseMoneyToCents } from "@/lib/money";
import type { BookingCostStatus, BookingPaymentStatus } from "@/lib/booking-finance";
import type { Trip } from "@/features/trips/model";
import { ReservationCategoryIcon } from "@/features/bookings/row";
import {
  AttachmentCard,
  formatFileSize,
  ImageFallbackIcon,
  PdfDocumentIcon,
} from "@/features/bookings/attachments";
import {
  VersionedDraftNotice,
  type VersionedDraftChange,
} from "@/features/forms/versioned-draft-notice";
import type { BookingAttachment, ReservationItem } from "@/features/bookings/model";

const moneyWithCents = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const BOOKING_CATEGORY_OPTIONS = [
  { value: "flight", label: "Voo" },
  { value: "lodging", label: "Hospedagem" },
  { value: "car_rental", label: "Carro" },
  { value: "insurance", label: "Seguro" },
  { value: "fuel", label: "Combustível" },
  { value: "food", label: "Alimentação" },
  { value: "activity", label: "Passeio" },
  { value: "transport", label: "Transporte" },
  { value: "toll", label: "Pedágio" },
  { value: "parking", label: "Estacionamento" },
  { value: "connectivity", label: "Internet / chip" },
  { value: "baggage", label: "Bagagem" },
  { value: "visa", label: "Visto" },
  { value: "other", label: "Outro" },
] as const;

export const BOOKING_STATUS_OPTIONS = [
  { value: "planned", label: "Previsto" },
  { value: "reserved", label: "Reservado" },
  { value: "paid", label: "Pago" },
  { value: "cancelled", label: "Cancelado" },
] as const;

export const BOOKING_PAYMENT_STATUS_OPTIONS: { value: BookingPaymentStatus; label: string }[] = [
  { value: "unknown", label: "Não informado" },
  { value: "pending", label: "Pendente" },
  { value: "paid", label: "Pago" },
];

export const BOOKING_COST_STATUS_OPTIONS: { value: BookingCostStatus; label: string }[] = [
  { value: "known", label: "Valor já informado" },
  { value: "unknown", label: "Ainda não sei o valor" },
];

export type BookingFormDraft = Readonly<Record<string, string>>;

export interface BookingFormProps {
  trips: Pick<Trip, "id" | "title" | "destination" | "startsOn" | "endsOn">[];
  initialTripId?: string;
  draft: BookingFormDraft;
  editingBooking: ReservationItem | null;
  onDraftChange: (field: string, value: string) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onCancel: () => void;
  busy: boolean;
  error?: string | null;
  hasStaleDraft?: boolean;
  staleDraftChanges?: VersionedDraftChange[];
  onAcknowledgeStaleDraft?: () => void;
  selectedFile: File | null;
  selectedFilePreview: string;
  fileInputKey: number;
  onSelectFile: (event: ChangeEvent<HTMLInputElement>) => void;
  onClearSelectedFile: () => void;
  confirmRemoveAttachmentId: string;
  removingAttachmentId: string;
  onConfirmAndRemoveAttachment: (attachment: BookingAttachment) => void;
  onKeepAttachment: () => void;
  previewAttachment?: (attachment: BookingAttachment) => Promise<void> | void;
  downloadAttachment?: (attachment: BookingAttachment) => Promise<void> | void;
  confirmDeleteBooking: boolean;
  onStartDeleteBooking: () => void;
  onPerformDeleteBooking: () => void;
  onCancelDeleteBooking: () => void;
  createSignedUrl?: (storagePath: string, options: { expiresIn: number; downloadFileName?: string }) => Promise<string>;
}

export function BookingForm({
  trips,
  initialTripId,
  draft,
  editingBooking,
  onDraftChange,
  onSubmit,
  onCancel,
  busy,
  error,
  hasStaleDraft = false,
  staleDraftChanges = [],
  onAcknowledgeStaleDraft,
  selectedFile,
  selectedFilePreview,
  fileInputKey,
  onSelectFile,
  onClearSelectedFile,
  confirmRemoveAttachmentId,
  removingAttachmentId,
  onConfirmAndRemoveAttachment,
  onKeepAttachment,
  previewAttachment = () => {},
  downloadAttachment = () => {},
  confirmDeleteBooking,
  onStartDeleteBooking,
  onPerformDeleteBooking,
  onCancelDeleteBooking,
  createSignedUrl,
}: BookingFormProps) {
  const tripSelectOptions = [
    { value: "", label: "Selecione a viagem" },
    ...trips.map((trip) => ({
      value: trip.id,
      label: trip.title,
      description: trip.destination,
    })),
  ];

  const bookingType = draft.category || editingBooking?.category || "flight";
  const paymentType = draft.paymentType || editingBooking?.paymentKind || "cash";
  const costStatus = (draft.costStatus || editingBooking?.costStatus || "known") as BookingCostStatus;

  const previewMilesCents = draft.miles && draft.mileCost
    ? calculateMilesTotalCents(
        Number(draft.miles.replace(/\D/g, "")),
        parseMoneyToCents(draft.mileCost),
        parseMoneyToCents(draft.fees) ?? 0,
      )
    : null;

  const selectedTrip = trips.find((trip) => trip.id === (draft.tripId || initialTripId));

  return (
    <form className="app-form booking-form modal-form-shell" onSubmit={onSubmit} noValidate>
      <div className="modal-body">
        {hasStaleDraft && (
          <VersionedDraftNotice
            changes={staleDraftChanges}
            onAcknowledge={onAcknowledgeStaleDraft ?? (() => {})}
            disabled={busy}
          />
        )}
        <section className="form-section">
          <header className="form-section-header">
            <h3>Contexto</h3>
            <p>A qual viagem esta reserva pertence</p>
          </header>
          <div className="field">
            <span className="field-label">Viagem</span>
            <SelectField
              name={editingBooking ? undefined : "tripId"}
              required
              aria-label="Viagem da reserva"
              value={draft.tripId || ""}
              disabled={Boolean(editingBooking)}
              onChange={(next) => onDraftChange("tripId", next)}
              options={tripSelectOptions}
              placeholder="Selecione a viagem"
            />
          </div>
          {editingBooking && <input type="hidden" name="tripId" value={draft.tripId || ""} />}
        </section>

        <section className="form-section">
          <header className="form-section-header">
            <h3>Tipo da reserva</h3>
            <p>Escolha o que melhor descreve o item</p>
          </header>
          <input type="hidden" name="category" value={bookingType} />
          <div className="category-tiles" role="group" aria-label="Tipo de reserva">
            {BOOKING_CATEGORY_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`category-tile cat-${option.value} ${bookingType === option.value ? "selected" : ""}`}
                aria-pressed={bookingType === option.value}
                onClick={() => onDraftChange("category", option.value)}
              >
                <span className="category-tile-icon" aria-hidden="true">
                  <ReservationCategoryIcon category={option.value} />
                </span>
                <span>{option.label}</span>
              </button>
            ))}
          </div>
          <label className="field">
            <span className="field-label">Descrição</span>
            <input
              data-dialog-initial-focus
              className="field-control"
              name="title"
              minLength={2}
              maxLength={160}
              placeholder={bookingType === "flight" ? "Companhia e trecho" : "Nome do fornecedor ou reserva"}
              value={draft.title || ""}
              onChange={(event) => onDraftChange("title", event.target.value)}
              required
            />
          </label>
        </section>

        <section className="form-section">
          <header className="form-section-header">
            <h3>Período</h3>
            <p>
              {bookingType === "lodging"
                ? "Escolha check-in e check-out no mesmo calendário"
                : bookingType === "car_rental"
                  ? "Escolha retirada e devolução no mesmo calendário"
                  : "Selecione início e fim no mesmo calendário"}
            </p>
          </header>
          <div className="field">
            <span className="field-label">
              {bookingType === "lodging" ? "Check-in e check-out" : bookingType === "car_rental" ? "Retirada e devolução" : "Início e fim"}
            </span>
            <DateRangeField
              startName="start"
              endName="end"
              startValue={draft.start || ""}
              endValue={draft.end || ""}
              onChange={({ start, end }) => {
                onDraftChange("start", start);
                onDraftChange("end", end);
              }}
              startRequired
              allowSameDay={bookingType !== "lodging"}
              min={selectedTrip?.startsOn}
              max={selectedTrip?.endsOn}
              startLabel={bookingType === "lodging" ? "Check-in" : bookingType === "car_rental" ? "Retirada" : "Início"}
              endLabel={bookingType === "lodging" ? "Check-out" : bookingType === "car_rental" ? "Devolução" : "Fim"}
              categoryHint={bookingType}
              aria-label="Período da reserva"
            />
          </div>
        </section>

        <section className="form-section">
          <header className="form-section-header">
            <h3>Pagamento</h3>
            <p>Valor em reais ou equivalente em milhas</p>
          </header>
          <fieldset className="payment-toggle">
            <legend className="field-label">Situação do custo</legend>
            {BOOKING_COST_STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={costStatus === option.value ? "selected" : ""}
                onClick={() => onDraftChange("costStatus", option.value)}
              >
                {option.label}
              </button>
            ))}
          </fieldset>
          <input type="hidden" name="costStatus" value={costStatus} />
          {costStatus === "unknown" ? (
            <div className="cost-unknown-callout" role="status">
              <strong>Custo ainda não informado</strong>
              <span>A reserva será salva sem valor e não entrará nos totais conhecidos até você preencher o custo.</span>
            </div>
          ) : (
            <>
              <fieldset className="payment-toggle">
                <legend className="field-label">Forma de pagamento</legend>
                <button
                  type="button"
                  className={paymentType === "cash" ? "selected" : ""}
                  onClick={() => onDraftChange("paymentType", "cash")}
                >
                  Em reais
                </button>
                <button
                  type="button"
                  className={paymentType === "miles" ? "selected" : ""}
                  onClick={() => onDraftChange("paymentType", "miles")}
                >
                  Com milhas
                </button>
              </fieldset>
              {paymentType === "cash" ? (
                <label className="field">
                  <span className="field-label">Valor</span>
                  <div className="input-prefix">
                    <span>R$</span>
                    <input
                      name="cashAmount"
                      inputMode="decimal"
                      placeholder="0,00"
                      value={draft.cashAmount || ""}
                      onChange={(event) => onDraftChange("cashAmount", event.target.value)}
                      required
                    />
                  </div>
                </label>
              ) : (
                <div className="form-grid three">
                  <label className="field">
                    <span className="field-label">Milhas</span>
                    <input
                      className="field-control"
                      name="miles"
                      inputMode="numeric"
                      placeholder="42.000"
                      value={draft.miles || ""}
                      onChange={(event) => onDraftChange("miles", event.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Custo do milheiro</span>
                    <div className="input-prefix">
                      <span>R$</span>
                      <input
                        name="mileCost"
                        inputMode="decimal"
                        placeholder="28,00"
                        value={draft.mileCost || ""}
                        onChange={(event) => onDraftChange("mileCost", event.target.value)}
                        required
                      />
                    </div>
                  </label>
                  <label className="field">
                    <span className="field-label">Taxas</span>
                    <div className="input-prefix">
                      <span>R$</span>
                      <input
                        name="fees"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={draft.fees || ""}
                        onChange={(event) => onDraftChange("fees", event.target.value)}
                      />
                    </div>
                  </label>
                </div>
              )}
              {paymentType === "miles" && draft.miles && draft.mileCost && (
                <div className="cost-preview">
                  <small>Valor equivalente</small>
                  <strong>{previewMilesCents === null ? "—" : moneyWithCents.format(previewMilesCents / 100)}</strong>
                  <span>
                    {draft.miles} milhas × {moneyWithCents.format((parseMoneyToCents(draft.mileCost) || 0) / 100)}/milheiro
                    {draft.fees ? ` + ${moneyWithCents.format((parseMoneyToCents(draft.fees) || 0) / 100)} em taxas` : ""}
                  </span>
                </div>
              )}
            </>
          )}
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Estado</span>
              <select
                className="field-control"
                name="status"
                value={draft.status || "planned"}
                onChange={(event) => onDraftChange("status", event.target.value)}
              >
                {BOOKING_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Status financeiro</span>
              <select
                className="field-control"
                name="paymentStatus"
                value={draft.paymentStatus || "unknown"}
                onChange={(event) => onDraftChange("paymentStatus", event.target.value)}
              >
                {BOOKING_PAYMENT_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Cancelamento grátis até</span>
              <DateField
                name="cancelUntil"
                value={draft.cancelUntil || ""}
                onChange={(next) => onDraftChange("cancelUntil", next)}
                aria-label="Cancelamento grátis até"
              />
            </label>
          </div>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Desembolso efetivo (opcional)</span>
              <div className="input-prefix">
                <span>R$</span>
                <input
                  name="disbursedAmount"
                  inputMode="decimal"
                  placeholder="Quanto saiu do bolso"
                  value={draft.disbursedAmount || ""}
                  onChange={(event) => onDraftChange("disbursedAmount", event.target.value)}
                />
              </div>
              <small className="field-help">Use para registrar o dinheiro realmente pago. Em branco = não informado.</small>
            </label>
            <label className="field">
              <span className="field-label">Reembolso recebido (opcional)</span>
              <div className="input-prefix">
                <span>R$</span>
                <input
                  name="refundAmount"
                  inputMode="decimal"
                  placeholder="Deixe em branco se não souber"
                  value={draft.refundAmount || ""}
                  onChange={(event) => onDraftChange("refundAmount", event.target.value)}
                />
              </div>
              <small className="field-help">Informe R$ 0,00 quando confirmar que não houve reembolso.</small>
            </label>
          </div>
        </section>

        <section className="form-section">
          <header className="form-section-header">
            <h3>Detalhes e comprovante</h3>
            <p>Fornecedor, confirmação, política e documento da reserva</p>
          </header>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Fornecedor / nome do link</span>
              <input
                className="field-control"
                name="externalUrlLabel"
                maxLength={80}
                placeholder="Ex.: Airbnb Alpine, Hotel Plaza…"
                value={draft.externalUrlLabel || ""}
                onChange={(event) => onDraftChange("externalUrlLabel", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Código de confirmação</span>
              <input
                className="field-control"
                name="confirmationCode"
                maxLength={120}
                placeholder="Ex.: ABC123"
                value={draft.confirmationCode || ""}
                onChange={(event) => onDraftChange("confirmationCode", event.target.value)}
              />
            </label>
          </div>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">URL do anúncio ou fornecedor</span>
              <input
                className="field-control"
                name="externalUrl"
                type="url"
                inputMode="url"
                placeholder="https://www.airbnb.com.br/rooms/…"
                value={draft.externalUrl || ""}
                onChange={(event) => onDraftChange("externalUrl", event.target.value)}
              />
            </label>
          </div>
          <small className="field-help">A URL abre em uma nova aba; o fornecedor aparece na linha da reserva mesmo sem link.</small>
          <label className="field">
            <span className="field-label">Política de cancelamento</span>
            <textarea
              className="field-control booking-textarea"
              name="cancellationPolicy"
              maxLength={1000}
              rows={3}
              placeholder="Ex.: reembolso integral até 30/10; depois, sem reembolso."
              value={draft.cancellationPolicy || ""}
              onChange={(event) => onDraftChange("cancellationPolicy", event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Observações</span>
            <textarea
              className="field-control booking-textarea"
              name="notes"
              maxLength={2000}
              rows={3}
              placeholder="Check-in, bagagem, endereço, contato ou qualquer detalhe útil."
              value={draft.notes || ""}
              onChange={(event) => onDraftChange("notes", event.target.value)}
            />
          </label>
          {editingBooking && editingBooking.attachments.length > 0 && (
            <div className="existing-attachments" aria-label="Comprovantes salvos">
              <div className="attachment-section-heading">
                <span>Comprovantes salvos</span>
                <small>
                  {editingBooking.attachments.length} {editingBooking.attachments.length === 1 ? "arquivo" : "arquivos"}
                </small>
              </div>
              {editingBooking.attachments.map((attachment) => (
                <AttachmentCard
                  key={attachment.id}
                  attachment={attachment}
                  previewAttachment={previewAttachment}
                  downloadAttachment={downloadAttachment}
                  createSignedUrl={createSignedUrl}
                  removeAction={
                    <button
                      type="button"
                      className={confirmRemoveAttachmentId === attachment.id ? "confirm-remove" : "remove-attachment"}
                      disabled={Boolean(removingAttachmentId)}
                      onClick={() => onConfirmAndRemoveAttachment(attachment)}
                    >
                      {removingAttachmentId === attachment.id
                        ? "Removendo…"
                        : confirmRemoveAttachmentId === attachment.id
                          ? "Confirmar remoção"
                          : attachment.lifecycleStatus === "pending_delete"
                            ? "Tentar remoção"
                            : "Remover"}
                    </button>
                  }
                />
              ))}
              {confirmRemoveAttachmentId && (
                <button type="button" className="keep-attachment" onClick={onKeepAttachment}>
                  Manter arquivo
                </button>
              )}
            </div>
          )}
          <div className="attachment-picker">
            <label className="file-field">
              <span className="upload-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M12 16V5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  <path d="m8 9 4-4 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M5 19h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </span>
              <span>
                <strong>{selectedFile ? "Trocar comprovante" : "Selecionar comprovante"}</strong>
                <small>Arraste mentalmente: clique para escolher o arquivo</small>
              </span>
              <input
                key={fileInputKey}
                name="attachment"
                type="file"
                accept=".pdf,image/png,image/jpeg"
                onChange={onSelectFile}
              />
            </label>
            {selectedFile && (
              <article className="file-chip selected-file-chip" aria-live="polite">
                <span className={`file-chip-icon ${selectedFile.type.startsWith("image/") ? "image" : "pdf"} has-preview`} aria-hidden="true">
                  {selectedFilePreview
                    ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={selectedFilePreview} alt="" />
                    )
                    : selectedFile.type === "application/pdf" ? <PdfDocumentIcon /> : <ImageFallbackIcon />}
                </span>
                <div className="file-chip-body">
                  <strong>{selectedFile.name}</strong>
                  <span>{formatFileSize(selectedFile.size)} · Pronto para enviar ao salvar</span>
                </div>
                <div className="file-chip-actions">
                  <button type="button" className="remove-attachment" onClick={onClearSelectedFile}>
                    Remover
                  </button>
                </div>
              </article>
            )}
          </div>
        </section>

        {error && <p className="form-error">{error}</p>}
      </div>
      <div className={`booking-modal-footer${confirmDeleteBooking ? " is-confirming-delete" : ""}`}>
        {confirmDeleteBooking && editingBooking && (
          <div className="delete-impact-box booking-delete-impact" role="alert">
            <span className="impact-icon" aria-hidden="true">⚠️</span>
            <div>
              <strong>Excluir “{editingBooking.title}”?</strong>
              <p>
                {editingBooking.attachments.length > 0
                  ? `A reserva${editingBooking.attachments.length === 1 ? " e o comprovante" : ` e os ${editingBooking.attachments.length} comprovantes`} serão removidos permanentemente. Os totais da viagem serão atualizados.`
                  : "A reserva será removida permanentemente e os totais da viagem serão atualizados."}
              </p>
            </div>
          </div>
        )}
        <div className="modal-actions booking-modal-actions">
          {editingBooking && (
            <button
              type="button"
              className={confirmDeleteBooking ? "danger-button" : "secondary-button danger-outline-button"}
              disabled={busy}
              onClick={() => {
                if (confirmDeleteBooking) onPerformDeleteBooking();
                else onStartDeleteBooking();
              }}
            >
              {busy && confirmDeleteBooking
                ? "Excluindo…"
                : confirmDeleteBooking
                  ? "Sim, excluir"
                  : "Excluir reserva"}
            </button>
          )}
          <span className="modal-actions-spacer" />
          {confirmDeleteBooking ? (
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={onCancelDeleteBooking}
            >
              Manter reserva
            </button>
          ) : (
            <>
              <button type="button" className="secondary-button" onClick={onCancel}>
                Cancelar
              </button>
              <button className="primary-button" disabled={busy || !trips.length || hasStaleDraft}>
                {busy ? (selectedFile ? "Enviando comprovante…" : "Salvando…") : editingBooking ? "Salvar alterações" : "Salvar reserva"}
              </button>
            </>
          )}
        </div>
      </div>
    </form>
  );
}
