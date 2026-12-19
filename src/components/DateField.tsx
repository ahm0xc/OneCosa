import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { dateKeyFromDate, formatDatePill, parseDateKey } from "../lib/dates";

interface DateFieldProps {
  value: string | null;
  onChange: (value: string | null) => void;
  today: string;
  label: string;
  emptyLabel?: string;
  className?: string;
  ariaLabel?: string;
  variant?: "chip" | "icon";
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 12);
}

function shiftMonth(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1, 12);
}

function formatMonthTitle(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function formatDayLong(key: string): string {
  return parseDateKey(key).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** Monday-first 6×7 grid covering the whole month, including the dimmed spill days. */
function buildMonthGrid(month: Date): Date[] {
  const first = startOfMonth(month);
  const offset = (first.getDay() + 6) % 7;
  return Array.from(
    { length: 42 },
    (_, index) => new Date(first.getFullYear(), first.getMonth(), 1 - offset + index, 12),
  );
}

interface CalendarPopoverProps {
  anchorEl: HTMLElement | null;
  value: string | null;
  today: string;
  align: "start" | "end";
  onSelect: (value: string | null) => void;
  onClose: () => void;
}

interface CalendarCoords {
  top: number;
  left: number;
  placement: "top" | "bottom";
}

/**
 * Custom calendar popover: Monday-first month grid, today ring, accent-filled
 * selection, Today/Clear shortcuts, and arrow-key day navigation.
 */
function CalendarPopover({
  anchorEl,
  value,
  today,
  align,
  onSelect,
  onClose,
}: CalendarPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [viewMonth, setViewMonth] = useState<Date>(() =>
    startOfMonth(parseDateKey(value ?? today)),
  );
  const [coords, setCoords] = useState<CalendarCoords | null>(null);
  const days = useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);

  const place = useCallback(() => {
    const anchor = anchorEl;
    const popover = popoverRef.current;
    if (!anchor || !popover) return;

    const rect = anchor.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const margin = 8;
    const gap = 8;

    let left = align === "end" ? rect.right - popRect.width : rect.left;
    left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - popRect.width - margin));

    let top = rect.bottom + gap;
    let placement: CalendarCoords["placement"] = "bottom";
    if (top + popRect.height > window.innerHeight - margin) {
      const above = rect.top - popRect.height - gap;
      if (above >= margin) {
        top = above;
        placement = "top";
      } else {
        top = Math.max(margin, Math.min(top, window.innerHeight - popRect.height - margin));
      }
    }

    setCoords({ top, left, placement });
  }, [anchorEl, align]);

  useLayoutEffect(() => {
    place();
  }, [place]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || anchorEl?.contains(target)) return;
      onCloseRef.current();
    };

    // Capture on window so Escape closes only the calendar, before a dialog behind it.
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      anchorEl?.focus({ preventScroll: true });
    };

    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && popoverRef.current?.contains(event.target)) return;
      onCloseRef.current();
    };

    const handleResize = () => onCloseRef.current();

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || target === anchorEl) return;
      onCloseRef.current();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);
    document.addEventListener("focusin", handleFocusIn);

    const frame = window.requestAnimationFrame(() => {
      const initialKey = value ?? today;
      const initial =
        popoverRef.current?.querySelector<HTMLButtonElement>(`[data-date="${initialKey}"]`) ??
        popoverRef.current?.querySelector<HTMLButtonElement>(".calendar-day.is-today");
      initial?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [anchorEl, today, value]);

  const focusDay = (key: string) => {
    const date = parseDateKey(key);
    setViewMonth(startOfMonth(date));
    window.requestAnimationFrame(() => {
      popoverRef.current
        ?.querySelector<HTMLButtonElement>(`[data-date="${key}"]`)
        ?.focus({ preventScroll: true });
    });
  };

  const handleGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const active = document.activeElement as HTMLElement | null;
    const key = active?.dataset.date;
    if (!key) return;

    const deltas: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };

    if (event.key in deltas) {
      event.preventDefault();
      const date = parseDateKey(key);
      date.setDate(date.getDate() + deltas[event.key]);
      focusDay(dateKeyFromDate(date));
      return;
    }

    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      const date = parseDateKey(key);
      date.setMonth(date.getMonth() + (event.key === "PageUp" ? -1 : 1));
      focusDay(dateKeyFromDate(date));
    }
  };

  return createPortal(
    <div
      ref={popoverRef}
      className={`calendar-popover ${coords?.placement === "top" ? "is-top" : ""}`.trim()}
      role="dialog"
      aria-label="Choose a date"
      style={{
        top: coords?.top ?? 0,
        left: coords?.left ?? 0,
        visibility: coords ? "visible" : "hidden",
      }}
    >
      <div className="calendar-head">
        <button
          type="button"
          className="calendar-nav"
          aria-label="Previous month"
          onClick={() => setViewMonth((month) => shiftMonth(month, -1))}
        >
          <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <span className="calendar-title" aria-live="polite">
          {formatMonthTitle(viewMonth)}
        </span>
        <button
          type="button"
          className="calendar-nav"
          aria-label="Next month"
          onClick={() => setViewMonth((month) => shiftMonth(month, 1))}
        >
          <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <div className="calendar-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>

      <div
        className="calendar-grid"
        role="group"
        aria-label={formatMonthTitle(viewMonth)}
        onKeyDown={handleGridKeyDown}
      >
        {days.map((day) => {
          const key = dateKeyFromDate(day);
          const isOutside = day.getMonth() !== viewMonth.getMonth();
          const isToday = key === today;
          const isSelected = key === value;
          return (
            <button
              key={key}
              type="button"
              data-date={key}
              className={[
                "calendar-day",
                isOutside ? "is-outside" : "",
                isToday ? "is-today" : "",
                isSelected ? "is-selected" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label={formatDayLong(key)}
              aria-pressed={isSelected}
              aria-current={isToday ? "date" : undefined}
              onClick={() => onSelect(key)}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>

      <div className="calendar-foot">
        <button
          type="button"
          className="calendar-action calendar-action-today"
          onClick={() => onSelect(today)}
        >
          Today
        </button>
        {value ? (
          <button type="button" className="calendar-action" onClick={() => onSelect(null)}>
            Clear
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Due-date control with a custom calendar popover (no native date input).
 * `chip` is the labeled field used in dialogs; `icon` is the round composer trigger.
 */
export function DateField({
  value,
  onChange,
  today,
  label,
  emptyLabel = "Any date",
  className = "",
  ariaLabel = "Due date",
  variant = "chip",
}: DateFieldProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const toggle = () => setOpen((current) => !current);

  const handleClear = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onChange(null);
  };

  const handleSelect = (next: string | null) => {
    onChange(next);
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  if (variant === "icon") {
    const triggerTitle = `${ariaLabel}: ${value ? label : emptyLabel}`;

    return (
      <div
        className={`date-field-icon ${value ? "has-value" : ""} ${className}`.trim()}
        data-today={value === today ? "true" : "false"}
      >
        <button
          ref={triggerRef}
          type="button"
          className="date-field-icon-trigger"
          title={triggerTitle}
          aria-label={triggerTitle}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={toggle}
        >
          <CalendarDays size={16} strokeWidth={1.5} aria-hidden="true" />
          {value ? (
            <span className="date-field-pill-label">{formatDatePill(value, today)}</span>
          ) : null}
        </button>
        {open ? (
          <CalendarPopover
            anchorEl={triggerRef.current}
            value={value}
            today={today}
            align="start"
            onSelect={handleSelect}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </div>
    );
  }

  const triggerLabel = `${ariaLabel}: ${value ? label : emptyLabel}`;

  return (
    <div
      className={`date-field ${value ? "has-value" : ""} ${className}`.trim()}
      data-today={value === today ? "true" : "false"}
    >
      <button
        ref={triggerRef}
        type="button"
        className="date-field-trigger"
        title={triggerLabel}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        <CalendarDays size={16} strokeWidth={1.5} aria-hidden="true" />
        <span className="date-field-label">{value ? label : emptyLabel}</span>
      </button>
      {value ? (
        <button
          type="button"
          className="date-field-clear"
          aria-label="Clear date"
          title="Clear date"
          onClick={handleClear}
        >
          <X size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
      ) : null}
      {open ? (
        <CalendarPopover
          anchorEl={triggerRef.current}
          value={value}
          today={today}
          align="end"
          onSelect={handleSelect}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}
