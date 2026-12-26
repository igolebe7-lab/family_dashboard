import type { DayAnnotation } from '$lib/types/domain';
import { annotationInfo, formatAnnotationCount } from '$lib/day-annotations/day-annotations';
import type { YearCalendarDay } from './year-calendar';

export type DayDetailItem = ReturnType<typeof annotationInfo> & {
  source: DayAnnotation['source'];
};

export type DayDetailViewModel = {
  dateKey: string;
  title: string;
  subtitle: string;
  items: DayDetailItem[];
};

const MONTH_LABELS = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря'
];

export function createDayDetailViewModel(day: YearCalendarDay): DayDetailViewModel {
  const year = Number(day.dateKey.slice(0, 4));
  return {
    dateKey: day.dateKey,
    title: `${day.day} ${MONTH_LABELS[day.month - 1] ?? ''}`.trim(),
    subtitle: formatAnnotationCount(day.annotations.length),
    items: day.annotations.map(annotation => ({ ...annotationInfo(annotation, year), source: annotation.source }))
  };
}
