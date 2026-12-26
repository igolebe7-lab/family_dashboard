import { getISOWeek } from 'date-fns';

import { getAnnotationsForDate } from '$lib/day-annotations/day-annotations';
import type { DayAnnotation } from '$lib/types/domain';

export type YearCalendarDay = {
  dateKey: string;
  day: number;
  month: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
  annotations: DayAnnotation[];
  visibleAnnotations: DayAnnotation[];
  hiddenAnnotationCount: number;
};

export type YearCalendarWeek = {
  weekNumber: number;
  days: YearCalendarDay[];
};

export type YearCalendarMonth = {
  month: number;
  label: string;
  weeks: YearCalendarWeek[];
};

export type YearCalendarViewModel = {
  year: number;
  months: YearCalendarMonth[];
  daysByDate: Map<string, YearCalendarDay>;
};

export type YearCalendarOptions = {
  markerLimit?: number;
};

const MONTH_LABELS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь'
];

const DAYS_IN_WEEK = 7;

// Group by month and day only. Boundary weeks can contain dates from another year.
function groupByMonthDay(annotations: readonly DayAnnotation[]) {
  const groups = new Map<number, DayAnnotation[]>();
  for (const annotation of annotations) {
    const key = annotation.month * 100 + annotation.day;
    const group = groups.get(key);
    if (group) group.push(annotation);
    else groups.set(key, [annotation]);
  }
  return groups;
}

export function createMonthCalendarViewModel(year: number, month: number,
  annotations: readonly DayAnnotation[], options: YearCalendarOptions = {}): YearCalendarMonth | undefined {
  const label = MONTH_LABELS[month - 1];
  if (!label) return undefined;
  return { month, label, weeks: createMonthWeeks(year, month, groupByMonthDay(annotations), options.markerLimit ?? 3) };
}

export function createYearCalendarViewModel(
  year: number,
  annotations: readonly DayAnnotation[],
  options: YearCalendarOptions = {}
): YearCalendarViewModel {
  const markerLimit = options.markerLimit ?? 3;
  const daysByDate = new Map<string, YearCalendarDay>();
  const groups = groupByMonthDay(annotations);
  const months = MONTH_LABELS.map((label, index) => {
    const month = index + 1;
    const weeks = createMonthWeeks(year, month, groups, markerLimit, daysByDate);

    return {
      month,
      label,
      weeks
    };
  });

  return {
    year,
    months,
    daysByDate
  };
}

function createMonthWeeks(
  year: number,
  month: number,
  groups: ReadonlyMap<number, DayAnnotation[]>,
  markerLimit: number,
  daysByDate?: Map<string, YearCalendarDay>
): YearCalendarWeek[] {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const gridStart = addUtcDays(firstOfMonth, -getMondayBasedWeekday(firstOfMonth));
  const lastOfMonth = new Date(Date.UTC(year, month, 0));
  const gridEnd = addUtcDays(lastOfMonth, DAYS_IN_WEEK - 1 - getMondayBasedWeekday(lastOfMonth));
  const weeks: YearCalendarWeek[] = [];

  for (let cursor = gridStart; cursor <= gridEnd; cursor = addUtcDays(cursor, DAYS_IN_WEEK)) {
    const days = Array.from({ length: DAYS_IN_WEEK }, (_, dayIndex) => {
      const date = addUtcDays(cursor, dayIndex);
      const day = createCalendarDay(date, month, groups, markerLimit);
      daysByDate?.set(day.dateKey, day);
      return day;
    });

    weeks.push({
      weekNumber: getISOWeek(cursor),
      days
    });
  }

  return weeks;
}

function createCalendarDay(
  date: Date,
  currentMonth: number,
  groups: ReadonlyMap<number, DayAnnotation[]>,
  markerLimit: number
): YearCalendarDay {
  const dateKey = formatDateKey(date);
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const candidates = groups.get(month * 100 + day);
  const dayAnnotations = candidates ? getAnnotationsForDate(candidates, dateKey) : [];

  return {
    dateKey,
    day,
    month,
    inCurrentMonth: month === currentMonth,
    isWeekend: date.getUTCDay() === 0 || date.getUTCDay() === 6,
    annotations: dayAnnotations,
    visibleAnnotations: dayAnnotations.slice(0, markerLimit),
    hiddenAnnotationCount: Math.max(0, dayAnnotations.length - markerLimit)
  };
}

function getMondayBasedWeekday(date: Date): number {
  return (date.getUTCDay() + 6) % DAYS_IN_WEEK;
}

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function formatDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
