"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type SelectOption = {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
};

type SelectFieldProps = {
  name?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  "aria-label"?: string;
  className?: string;
};

/**
 * Custom combobox. Must close immediately on option pick.
 * Important: when nested inside a <label>, the browser can re-activate the
 * trigger button after an option click and re-open the menu — we prevent that.
 */
export function SelectField({
  name,
  value,
  onChange,
  options,
  placeholder = "Selecione",
  required,
  disabled,
  "aria-label": ariaLabel,
  className = "",
}: SelectFieldProps) {
  const autoId = useId();
  const listboxId = `${autoId}-listbox`;
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value) || null;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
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

  function pick(optionValue: string) {
    onChange(optionValue);
    setOpen(false);
  }

  return (
    <div
      className={`select-field ${open ? "open" : ""} ${disabled ? "disabled" : ""} ${className}`.trim()}
      ref={rootRef}
    >
      {name ? <input type="hidden" name={name} value={value} required={required} /> : null}
      <button
        type="button"
        id={autoId}
        className={`select-field-trigger ${selected ? "has-value" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel || placeholder}
        disabled={disabled}
        onClick={(event) => {
          // Stop label wrappers from synthesizing extra clicks.
          event.preventDefault();
          event.stopPropagation();
          if (!disabled) setOpen((current) => !current);
        }}
      >
        {selected?.icon ? <span className="select-field-option-icon" aria-hidden="true">{selected.icon}</span> : null}
        <span className="select-field-copy">
          <span className="select-field-value">{selected ? selected.label : placeholder}</span>
          {selected?.description ? <small>{selected.description}</small> : null}
        </span>
        <span className="select-field-chevron" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          id={listboxId}
          className="select-field-menu"
          role="listbox"
          aria-label={ariaLabel || placeholder}
        >
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value || "__empty"}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`select-field-option ${isSelected ? "selected" : ""}`}
                // mousedown/pointerdown: close before label can re-fire the trigger
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  pick(option.value);
                }}
              >
                {option.icon ? <span className="select-field-option-icon" aria-hidden="true">{option.icon}</span> : null}
                <span className="select-field-option-copy">
                  <strong>{option.label}</strong>
                  {option.description ? <small>{option.description}</small> : null}
                </span>
                {isSelected ? <span className="select-field-check" aria-hidden="true">✓</span> : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
