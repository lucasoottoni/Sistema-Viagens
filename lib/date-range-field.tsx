"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  daysBetween,
  formatLongDate,
  formatShortDate,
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

type DateRangeFieldProps = {
  startName?: string;
  endName?: string;
  startValue: string;
  endValue: string;
  onChange: (next: { start: string; end: string }) => void;
  startRequired?: boolean;
  endRequired?: boolean;
  allowSameDay?: boolean;
  min?: string;
  max?: string;
  startLabel?: string;
  endLabel?: string;
  /** Used for the period hint under the control (noites/dias). */
  categoryHint?: string;
  "aria-label"?: string;
};

type PopoverPos = { top: number; left: number; width: number };

function MonthGrid({
  year,
  monthIndex,
  startValue,
  endValue,
  hoverDate,
  selectingEnd,
  allowSameDay,
  min,
  max,
  onSelect,
  onHover,
}: {
  year: number;
  monthIndex: number;
  startValue: string;
  endValue: string;
  hoverDate: string;
  selectingEnd: boolean;
  allowSameDay: boolean;
  min?: string;
  max?: string;
  onSelect: (dateOnly: string) => void;
  onHover: (dateOnly: string) => void;
}) {
  const cells = monthMatrix(year, monthIndex);
  const today = todayDateOnly();
  const previewEnd = selectingEnd && startValue && hoverDate && hoverDate >= startValue
    ? hoverDate
    : endValue;

  function dayClass(dateOnly: string) {
    const isStart = Boolean(startValue && dateOnly === startValue);
    const isEnd = Boolean(endValue && dateOnly === endValue);
    const inRange = Boolean(
      startValue
      && previewEnd
      && dateOnly > startValue
      && dateOnly < previewEnd,
    );
    const isPreviewEnd = Boolean(selectingEnd && startValue && hoverDate === dateOnly && hoverDate >= startValue);
    const outOfBounds = Boolean((min && dateOnly < min) || (max && dateOnly > max));
    const disabled = outOfBounds || Boolean(selectingEnd && startValue && (
      allowSameDay ? dateOnly < startValue : dateOnly <= startValue
    ));
    return [
      "range-day",
      isStart ? "is-start" : "",
      isEnd || isPreviewEnd ? "is-end" : "",
      inRange ? "in-range" : "",
      dateOnly === today ? "is-today" : "",
      disabled ? "is-disabled" : "",
      selectingEnd && startValue && !disabled ? "is-selectable-end" : "",
    ].filter(Boolean).join(" ");
  }

  return (
    <div className="range-month">
      <header className="range-month-title">{MONTH_LABELS[monthIndex]} {year}</header>
      <div className="range-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day, index) => <span key={`${year}-${monthIndex}-${day}-${index}`}>{day}</span>)}
      </div>
      <div className="range-grid">
        {cells.map((cell, index) => {
          if (!cell) return <span key={`e-${year}-${monthIndex}-${index}`} className="range-day empty" />;
          const disabled = Boolean((min && cell < min) || (max && cell > max))
            || Boolean(selectingEnd && startValue && (
              allowSameDay ? cell < startValue : cell <= startValue
            ));
          return (
            <button
              key={cell}
              type="button"
              className={dayClass(cell)}
              disabled={disabled}
              onMouseEnter={() => onHover(cell)}
              onFocus={() => onHover(cell)}
              onClick={() => onSelect(cell)}
            >
              <span>{Number(cell.slice(8, 10))}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DateRangeField({
  startName = "start",
  endName = "end",
  startValue,
  endValue,
  onChange,
  startRequired,
  endRequired,
  allowSameDay = true,
  min,
  max,
  startLabel = "Início",
  endLabel = "Fim",
  categoryHint,
  "aria-label": ariaLabel,
}: DateRangeFieldProps) {
  const autoId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ top: 0, left: 0, width: 320 });
  const [hoverDate, setHoverDate] = useState("");
  // When only start is set (or user is re-picking), next click is end.
  const [selectingEnd, setSelectingEnd] = useState(Boolean(startValue && !endValue));
  const seed = parseDateOnly(startValue) || parseDateOnly(todayDateOnly())!;
  const [viewYear, setViewYear] = useState(seed.year);
  const [viewMonth, setViewMonth] = useState(seed.monthIndex);

  const second = useMemo(() => shiftMonth(viewYear, viewMonth, 1), [viewYear, viewMonth]);
  const showTwoMonths = pos.width >= 560;

  function placePopover() {
    const trigger = rootRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 8;
    const preferTwo = window.innerWidth >= 640;
    const width = Math.min(preferTwo ? 584 : 320, window.innerWidth - 16);
    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
    if (left < 8) left = 8;

    const estimatedHeight = 380;
    const spaceBelow = window.innerHeight - rect.bottom - gap;
    const openAbove = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    let top = openAbove ? rect.top - gap - estimatedHeight : rect.bottom + gap;
    if (top < 8) top = 8;
    setPos({ top, left, width });
  }

  function openPicker() {
    const parsed = parseDateOnly(startValue) || parseDateOnly(todayDateOnly());
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
    }
    setSelectingEnd(Boolean(startValue && !endValue));
    setHoverDate("");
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
      setHoverDate("");
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setHoverDate("");
      }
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

  function selectDay(dateOnly: string) {
    if ((min && dateOnly < min) || (max && dateOnly > max)) return;
    if (!selectingEnd || !startValue) {
      onChange({ start: dateOnly, end: "" });
      setSelectingEnd(true);
      setHoverDate("");
      return;
    }

    if (allowSameDay ? dateOnly < startValue : dateOnly <= startValue) {
      onChange({ start: dateOnly, end: "" });
      setSelectingEnd(true);
      setHoverDate("");
      return;
    }

    onChange({ start: startValue, end: dateOnly });
    setSelectingEnd(false);
    setHoverDate("");
    setOpen(false);
  }

  function clearRange() {
    onChange({ start: "", end: "" });
    setSelectingEnd(false);
    setHoverDate("");
  }

  function goMonth(delta: number) {
    const next = shiftMonth(viewYear, viewMonth, delta);
    setViewYear(next.year);
    setViewMonth(next.monthIndex);
  }

  const triggerStart = startValue ? formatLongDate(startValue) : startLabel;
  const triggerEnd = endValue ? formatLongDate(endValue) : selectingEnd && startValue ? "Escolher fim" : endLabel;
  const hasValue = Boolean(startValue || endValue);

  const periodText = (() => {
    if (!startValue || !endValue || endValue < startValue) return null;
    const delta = daysBetween(startValue, endValue);
    if (categoryHint === "lodging") {
      if (delta <= 0) return `${formatShortDate(startValue)} – ${formatShortDate(endValue)}`;
      return `${formatShortDate(startValue)} – ${formatShortDate(endValue)} · ${delta === 1 ? "1 noite" : `${delta} noites`}`;
    }
    if (categoryHint === "car_rental" || categoryHint === "transport") {
      const days = Math.max(delta, 1);
      return `${formatShortDate(startValue)} – ${formatShortDate(endValue)} · ${days === 1 ? "1 dia" : `${days} dias`}`;
    }
    return `${formatShortDate(startValue)} – ${formatShortDate(endValue)}`;
  })();

  return (
    <div className={`date-range-field ${open ? "open" : ""}`} ref={rootRef}>
      <input type="hidden" name={startName} value={startValue} required={startRequired} />
      <input type="hidden" name={endName} value={endValue} required={endRequired} />
      <button
        type="button"
        id={autoId}
        className={`date-range-trigger ${hasValue ? "has-value" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel || `${startLabel} e ${endLabel}`}
        onClick={() => {
          if (open) {
            setOpen(false);
            setHoverDate("");
          } else openPicker();
        }}
      >
        <span className="date-range-half">
          <small>{startLabel}</small>
          <strong className={startValue ? "" : "placeholder"}>{triggerStart}</strong>
        </span>
        <span className="date-range-divider" aria-hidden="true" />
        <span className="date-range-half">
          <small>{endLabel}</small>
          <strong className={endValue ? "" : "placeholder"}>{triggerEnd}</strong>
        </span>
        <span className="date-range-chevron" aria-hidden="true">▾</span>
      </button>

      {periodText && <p className="period-hint">{periodText}</p>}

      {open && (
        <div
          ref={popoverRef}
          className={`date-range-popover ${showTwoMonths ? "two-months" : "one-month"}`}
          role="dialog"
          aria-label="Selecionar período"
          style={{ top: pos.top, left: pos.left, width: pos.width }}
        >
          <div className="date-range-toolbar">
            <button type="button" className="date-picker-nav" aria-label="Mês anterior" onClick={() => goMonth(-1)}>‹</button>
            <p className="date-range-step">
              {!startValue
                ? `Selecione a data de ${startLabel.toLowerCase()}`
                : selectingEnd || !endValue
                  ? `Selecione a data de ${endLabel.toLowerCase()}`
                  : "Período selecionado — clique para alterar"}
            </p>
            <button type="button" className="date-picker-nav" aria-label="Próximo mês" onClick={() => goMonth(1)}>›</button>
          </div>

          <div className="date-range-months">
            <MonthGrid
              year={viewYear}
              monthIndex={viewMonth}
              startValue={startValue}
              endValue={endValue}
              hoverDate={hoverDate}
              selectingEnd={selectingEnd || Boolean(startValue && !endValue)}
              allowSameDay={allowSameDay}
              min={min}
              max={max}
              onSelect={selectDay}
              onHover={setHoverDate}
            />
            {showTwoMonths && (
              <MonthGrid
                year={second.year}
                monthIndex={second.monthIndex}
                startValue={startValue}
                endValue={endValue}
                hoverDate={hoverDate}
                selectingEnd={selectingEnd || Boolean(startValue && !endValue)}
                allowSameDay={allowSameDay}
                min={min}
                max={max}
                onSelect={selectDay}
                onHover={setHoverDate}
              />
            )}
          </div>

          <div className="date-range-footer">
            <button type="button" className="date-picker-footer-btn muted" onClick={clearRange}>
              Limpar datas
            </button>
            <button
              type="button"
              className="date-picker-footer-btn"
              disabled={!startValue}
              onClick={() => {
                setOpen(false);
                setHoverDate("");
              }}
            >
              {endValue || !startRequired ? "Pronto" : "Continuar"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
