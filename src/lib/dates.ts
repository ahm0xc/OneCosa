import type { ColumnId, Task } from "../types";

export const COLUMN_IDS: ColumnId[] = ["later", "week", "today"];

export const COLUMN_LABEL: Record<ColumnId, string> = {
  later: "Later",
  week: "This Week",
  today: "Today",
};

/** Local calendar day as YYYY-MM-DD. Never use toISOString here: it shifts the day in some time zones. */
export function dateKeyFromDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateKeyFromTimestamp(timestamp: number): string {
  return dateKeyFromDate(new Date(timestamp));
}

export function parseDateKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1, 12, 0, 0, 0);
}

export function addDays(key: string, amount: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + amount);
  return dateKeyFromDate(date);
}

/** Weeks run Monday through Sunday. */
export function weekBounds(today: string): { start: string; end: string } {
  const date = parseDateKey(today);
  const daysSinceMonday = (date.getDay() + 6) % 7;
  const start = addDays(today, -daysSinceMonday);
  return { start, end: addDays(start, 6) };
}

/**
 * The single rule that connects due dates and columns:
 * today -> Today, a later day this week -> This Week, anything else -> Later.
 */
export function classifyDate(dateKey: string, today: string): ColumnId {
  if (dateKey === today) return "today";
  if (dateKey > today && dateKey <= weekBounds(today).end) return "week";
  return "later";
}

/** The first future day still inside the current week, or null on Sunday. */
export function firstWeekDay(today: string): string | null {
  const { end } = weekBounds(today);
  const tomorrow = addDays(today, 1);
  return tomorrow <= end ? tomorrow : null;
}

/** Moving a task by hand keeps its due date in step with its new column. */
export function relocateTask(task: Task, target: ColumnId, today: string): Task {
  if (task.column === target) return task;

  let dueDate = task.dueDate;

  if (target === "today") {
    dueDate = today;
  } else if (target === "week") {
    if (!dueDate || classifyDate(dueDate, today) !== "week") {
      dueDate = firstWeekDay(today);
    }
  } else if (dueDate && classifyDate(dueDate, today) !== "later") {
    dueDate = null;
  }

  return { ...task, column: target, dueDate };
}

export function formatWeekdayLong(key: string): string {
  return parseDateKey(key).toLocaleDateString("en-US", { weekday: "long" });
}

export function formatHeaderDate(key: string): string {
  return parseDateKey(key).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function formatTodaySubtitle(key: string): string {
  return parseDateKey(key).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

export function formatWeekSubtitle(today: string): string {
  const { end } = weekBounds(today);
  if (end === today) return "Through today";
  const label = parseDateKey(end).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `Through ${label}`;
}

/** Compact label used on chips: Today, Yesterday, Tomorrow, or Dec 24 (with year when needed). */
export function formatShortDate(key: string, today: string): string {
  if (key === today) return "Today";
  if (key === addDays(today, -1)) return "Yesterday";
  if (key === addDays(today, 1)) return "Tomorrow";

  const date = parseDateKey(key);
  const sameYear = date.getFullYear() === parseDateKey(today).getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatLongDate(key: string): string {
  return parseDateKey(key).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** Pill label for a chosen due date: 19 JAN, with the year only when it differs from today's. */
export function formatDatePill(key: string, today: string): string {
  const date = parseDateKey(key);
  const month = date.toLocaleDateString("en-US", { month: "short" }).toUpperCase();
  const sameYear = date.getFullYear() === parseDateKey(today).getFullYear();
  return sameYear
    ? `${date.getDate()} ${month}`
    : `${date.getDate()} ${month} ${date.getFullYear()}`;
}

export function formatCompletedMeta(completedAt: number, today: string): string {
  const day = dateKeyFromTimestamp(completedAt);
  if (day === today) return "Completed today";
  if (day === addDays(today, -1)) return "Completed yesterday";
  return `Completed ${parseDateKey(day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })}`;
}
