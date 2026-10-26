"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BookingAttachment } from "@/features/bookings/model";
import { useDialogFocus } from "@/lib/use-dialog-focus";

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

const svgIconProps = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  "aria-hidden": true as const,
};

export function PdfDocumentIcon() {
  return (
    <svg {...svgIconProps}>
      <path d="M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5H7z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" />
      <path d="M14 3.5V9h5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" />
      <path d="M9 13.5h6M9 16.5h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function ImageFallbackIcon() {
  return (
    <svg {...svgIconProps}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.8" fill="none" />
      <circle cx="8.5" cy="9.5" r="1.3" fill="currentColor" />
      <path d="M5.5 16.5 9.2 12.8 12.5 16l2.8-2.8 3.2 3.3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export function AttachmentThumbnail({
  attachment,
  createSignedUrl,
}: {
  attachment: BookingAttachment;
  createSignedUrl?: (storagePath: string, options: { expiresIn: number; downloadFileName?: string }) => Promise<string>;
}) {
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const isImage = attachment.contentType.startsWith("image/");

  useEffect(() => {
    if (!isImage || attachment.lifecycleStatus !== "ready" || !createSignedUrl) return;
    let active = true;
    void createSignedUrl(attachment.storagePath, { expiresIn: 300 })
      .then((signedUrl) => {
        if (active) setThumbnailUrl(signedUrl);
      })
      .catch(() => {
        if (active) setThumbnailUrl("");
      });
    return () => {
      active = false;
    };
  }, [attachment.lifecycleStatus, attachment.storagePath, isImage, createSignedUrl]);

  if (isImage && attachment.lifecycleStatus === "ready" && thumbnailUrl) {
    return (
      <span className="file-chip-icon image has-preview" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumbnailUrl} alt="" />
      </span>
    );
  }

  return (
    <span className={`file-chip-icon ${isImage ? "image" : "pdf"}`} aria-hidden="true">
      {isImage ? <ImageFallbackIcon /> : <PdfDocumentIcon />}
    </span>
  );
}

export function AttachmentCard({
  attachment,
  previewAttachment,
  downloadAttachment,
  removeAction,
  createSignedUrl,
}: {
  attachment: BookingAttachment;
  previewAttachment: (attachment: BookingAttachment) => Promise<void> | void;
  downloadAttachment: (attachment: BookingAttachment) => Promise<void> | void;
  removeAction?: ReactNode;
  createSignedUrl?: (storagePath: string, options: { expiresIn: number; downloadFileName?: string }) => Promise<string>;
}) {
  const kindLabel = attachment.contentType === "application/pdf" ? "PDF" : "Imagem";
  const lifecycleLabel: Record<BookingAttachment["lifecycleStatus"], string> = {
    pending_upload: "Envio pendente · selecione novamente para continuar",
    ready: "",
    failed: "Envio interrompido · selecione novamente para tentar",
    pending_delete: "Remoção pendente · tente novamente",
  };
  return (
    <article className="file-chip">
      <AttachmentThumbnail attachment={attachment} createSignedUrl={createSignedUrl} />
      <div className="file-chip-body">
        <strong title={attachment.fileName}>{attachment.fileName}</strong>
        <span>{formatFileSize(attachment.sizeBytes)} · {kindLabel}</span>
        {lifecycleLabel[attachment.lifecycleStatus] && (
          <small className="attachment-lifecycle-status">{lifecycleLabel[attachment.lifecycleStatus]}</small>
        )}
      </div>
      <div className="file-chip-actions">
        {attachment.lifecycleStatus === "ready" && (
          <>
            <button
              type="button"
              aria-label={`Visualizar ${attachment.fileName}`}
              onClick={() => void previewAttachment(attachment)}
            >
              Ver
            </button>
            <button
              type="button"
              aria-label={`Baixar ${attachment.fileName}`}
              onClick={() => void downloadAttachment(attachment)}
            >
              Baixar
            </button>
          </>
        )}
        {removeAction}
      </div>
    </article>
  );
}

export function AttachmentPreviewDialog({
  attachment,
  signedUrl,
  close,
  download,
}: {
  attachment: BookingAttachment;
  signedUrl: string;
  close: () => void;
  download: (attachment: BookingAttachment) => Promise<void> | void;
}) {
  const isImage = attachment.contentType.startsWith("image/");
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, attachment.id);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  return (
    <div className="attachment-preview-backdrop" role="presentation">
      <section ref={dialogRef} tabIndex={-1} className="attachment-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="attachment-preview-title">
        <header>
          <div>
            <small>COMPROVANTE</small>
            <h2 id="attachment-preview-title">{attachment.fileName}</h2>
          </div>
          <button type="button" data-dialog-initial-focus onClick={close} aria-label="Fechar comprovante">×</button>
        </header>
        <div className={`attachment-preview-content ${isImage ? "image" : "pdf"}`}>
          {isImage
            ? <div style={{ backgroundImage: `url("${signedUrl}")` }} role="img" aria-label={`Pré-visualização de ${attachment.fileName}`} />
            : <iframe src={signedUrl} title={`Pré-visualização de ${attachment.fileName}`} />}
        </div>
        <footer>
          <span>{formatFileSize(attachment.sizeBytes)}</span>
          <button type="button" className="primary-button" onClick={() => void download(attachment)}>Baixar arquivo</button>
        </footer>
      </section>
    </div>
  );
}
