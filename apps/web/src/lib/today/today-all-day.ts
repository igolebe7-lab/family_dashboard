import { annotationInfo, formatAnnotationCount, getAnnotationsForDate } from '$lib/day-annotations/day-annotations';
import type { DayAnnotation } from '$lib/types/domain';
import { formatDateKey } from './today-view-model';

export type TodayAllDayInfoItem = ReturnType<typeof annotationInfo>;

export type TodayAllDayInfoViewModel = {
  dateKey: string;
  title: string;
  subtitle: string;
  items: TodayAllDayInfoItem[];
};

export type TodayAllDayInfoInput = {
  date: Date;
  annotations: readonly DayAnnotation[];
};

export function createTodayAllDayInfoViewModel(
  input: TodayAllDayInfoInput
): TodayAllDayInfoViewModel {
  const dateKey = formatDateKey(input.date);
  const annotations = getAnnotationsForDate(input.annotations, dateKey);

  return {
    dateKey,
    title: 'Информация о дне',
    subtitle: formatAnnotationCount(annotations.length),
    items: annotations.map((annotation) => annotationInfo(annotation, input.date.getFullYear()))
  };
}
