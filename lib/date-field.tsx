"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  formatDisplayDate,
  monthMatrix,
  parseDateOnly,
  shiftMonth,
  todayDateOnly,
} from "@/lib/dates";

const WEEKDAYS = ["S", "T", "Q", "Q", "S", "S", "D"];
const MONTH_LABELS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

const POPOVER_WIDTH = 304;

type DateFieldProps = {
  name?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  allowClear?: boolean;
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
};

type PopoverPos = { top: number; left: number };

export function DateField({
  name,
  value,
  onChange,
  min,
  max,
  required,
  allowClear = true,
  placeholder = "Escolher data",
  id,
  "aria-label": ariaLabel,
}: DateFieldProps) {
  const autoId = useId();
  const fieldId = id || autoId;
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ top: 0, left: 0 });
  const initial = parseDateOnly(value) || parseDateOnly(todayDateOnly())!;
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.monthIndex);

  function placePopover() {
    const trigger = rootRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 8;
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - 16);
    let left = rect.left;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - width - 8);
    }
    if (left < 8) left = 8;

    const estimatedHeight = 340;
    const spaceBelow = window.innerHeight - rect.bottom - gap;
    const openAbove = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    let top = openAbove ? rect.top - gap - estimatedHeight : rect.bottom + gap;
    if (top < 8) top = 8;
    if (top + estimatedHeight > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - estimatedHeight - 8);
    }
    setPos({ top, left });
  }

  function openPicker() {
    const parsed = parseDateOnly(value) || parseDateOnly(todayDateOnly());
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
    }
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (!open) return;
    placePopover();
  }, [open, viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onReposition() {
      placePopover();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open]);

  const cells = monthMatrix(viewYear, viewMonth);
  const today = todayDateOnly();

  function isDisabled(dateOnly: string) {
    if (min && dateOnly < min) return true;
    if (max && dateOnly > max) return true;
    return false;
  }

  function selectDay(dateOnly: string) {
    if (isDisabled(dateOnly)) return;
    onChange(dateOnly);
    setOpen(false);
  }

  function goMonth(delta: number) {
    const next = shiftMonth(viewYear, viewMonth, delta);
    setViewYear(next.year);
    setViewMonth(next.monthIndex);
  }

  return (
    <div className={`date-picker ${open ? "open" : ""}`} ref={rootRef}>
      {name ? <input type="hidden" name={name} value={value} required={required} /> : null}
      <button
        type="button"
        id={fieldId}
        className={`date-picker-trigger ${value ? "has-value" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => {
          if (open) setOpen(false);
          else openPicker();
        }}
      >
        <span className="date-picker-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <rect x="3.5" y="5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
            <path d="M3.5 10h17M8 3.5v3M16 3.5v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </span>
        <span className="date-picker-value">{value ? formatDisplayDate(value) : placeholder}</span>
        <span className="date-picker-chevron" aria-hidden="true">▾</span>
      </button>

      {open && (
        <div
          ref={popoverRef}
          className="date-picker-popover"
          role="dialog"
          aria-label="Calendário"
          style={{
            top: pos.top,
            left: pos.left,
            width: Math.min(POPOVER_WIDTH, typeof window !== "undefined" ? window.innerWidth - 16 : POPOVER_WIDTH),
          }}
        >
          <div className="date-picker-toolbar">
            <button type="button" className="date-picker-nav" aria-label="Mês anterior" onClick={() => goMonth(-1)}>‹</button>
            <strong>{MONTH_LABELS[viewMonth]} {viewYear}</strong>
            <button type="button" className="date-picker-nav" aria-label="Próximo mês" onClick={() => goMonth(1)}>›</button>
          </div>
          <div className="date-picker-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
          </div>
          <div className="date-picker-grid">
            {cells.map((cell, index) => {
              if (!cell) return <span key={`empty-${index}`} className="date-picker-day empty" />;
              const selected = cell === value;
              const isToday = cell === today;
              const disabled = isDisabled(cell);
              return (
                <button
                  key={cell}
                  type="button"
                  className={[
                    "date-picker-day",
                    selected ? "selected" : "",
                    isToday ? "today" : "",
                    disabled ? "disabled" : "",
                  ].filter(Boolean).join(" ")}
                  disabled={disabled}
                  onClick={() => selectDay(cell)}
                >
                  {Number(cell.slice(8, 10))}
                </button>
              );
            })}
          </div>
          <div className="date-picker-footer">
            <button
              type="button"
              className="date-picker-footer-btn"
              onClick={() => {
                const t = todayDateOnly();
                if (!isDisabled(t)) {
                  onChange(t);
                  setOpen(false);
                }
              }}
            >
              Hoje
            </button>
            {allowClear && (
              <button
                type="button"
                className="date-picker-footer-btn muted"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                Limpar
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
