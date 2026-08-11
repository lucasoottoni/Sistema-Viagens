"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  formatTimeValue,
  nearestMinuteOption,
  parseTimeValue,
} from "@/lib/time";

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

export { formatTimeValue, nearestMinuteOption, parseTimeValue } from "@/lib/time";

type TimeFieldProps = {
  name?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  allowClear?: boolean;
  placeholder?: string;
  "aria-label"?: string;
};

/**
 * Custom time control matching DateField chrome.
 * Avoids native input[type=time], which cannot be styled consistently.
 */
export function TimeField({
  name,
  value,
  onChange,
  disabled = false,
  allowClear = true,
  placeholder = "Escolher horário",
  "aria-label": ariaLabel,
}: TimeFieldProps) {
  const autoId = useId();
  const listboxId = `${autoId}-popover`;
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const parsed = parseTimeValue(value);
  const [hour, setHour] = useState(parsed?.hour || "12");
  const [minute, setMinute] = useState(
    parsed ? nearestMinuteOption(parsed.minute) : "00",
  );
  const [pos, setPos] = useState({ top: 0, left: 0, width: 220 });

  useEffect(() => {
    const next = parseTimeValue(value);
    if (next) {
      setHour(next.hour);
      setMinute(nearestMinuteOption(next.minute));
    }
  }, [value]);

  function placePopover() {
    const trigger = rootRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 8;
    const width = Math.min(240, window.innerWidth - 16);
    let left = rect.left;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - width - 8);
    }
    const estimatedHeight = 220;
    const spaceBelow = window.innerHeight - rect.bottom - gap;
    const openAbove = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    let top = openAbove ? rect.top - gap - estimatedHeight : rect.bottom + gap;
    if (top < 8) top = 8;
    setPos({ top, left, width });
  }

  function openPicker() {
    if (disabled) return;
    placePopover();
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (!open) return;
    placePopover();
    function onResize() {
      placePopover();
    }
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function apply(nextHour: string, nextMinute: string) {
    setHour(nextHour);
    setMinute(nextMinute);
    onChange(formatTimeValue(nextHour, nextMinute));
  }

  function clear() {
    onChange("");
    setOpen(false);
  }

  const display = parsed ? formatTimeValue(parsed.hour, parsed.minute) : "";

  return (
    <div className={`date-picker time-picker ${open ? "open" : ""} ${disabled ? "disabled" : ""}`.trim()} ref={rootRef}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        type="button"
        id={autoId}
        className={`date-picker-trigger ${display ? "has-value" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel || placeholder}
        disabled={disabled}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (open) setOpen(false);
          else openPicker();
        }}
      >
        <span className="date-picker-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.7" />
            <path d="M12 7.75V12l2.75 1.75" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="date-picker-value">{display || placeholder}</span>
        <span className="date-picker-chevron" aria-hidden="true">▾</span>
      </button>

      {open && (
        <div
          ref={popoverRef}
          id={listboxId}
          className="time-picker-popover"
          role="dialog"
          aria-label="Escolher horário"
          style={{ top: pos.top, left: pos.left, width: pos.width }}
        >
          <div className="time-picker-wheels">
            <label className="time-picker-col">
              <span>Hora</span>
              <select
                aria-label="Hora"
                value={hour}
                onChange={(event) => apply(event.target.value, minute)}
                size={6}
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </label>
            <span className="time-picker-sep" aria-hidden="true">:</span>
            <label className="time-picker-col">
              <span>Min</span>
              <select
                aria-label="Minuto"
                value={minute}
                onChange={(event) => apply(hour, event.target.value)}
                size={6}
              >
                {MINUTES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
                {/* Keep exact minute if not on 5-min grid */}
                {parsed && !MINUTES.includes(parsed.minute) && (
                  <option value={parsed.minute}>{parsed.minute}</option>
                )}
              </select>
            </label>
          </div>
          <div className="time-picker-footer">
            {allowClear && (
              <button type="button" className="date-picker-footer-btn muted" onClick={clear}>
                Limpar
              </button>
            )}
            <button type="button" className="date-picker-footer-btn" onClick={() => setOpen(false)}>
              Pronto
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
