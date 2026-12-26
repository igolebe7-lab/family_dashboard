import { describe, expect, it } from 'vitest';

import type { DayAnnotation } from '$lib/types/domain';
import { getAnnotationsForDate } from '$lib/day-annotations/day-annotations';
import { createMonthCalendarViewModel, createYearCalendarViewModel } from './year-calendar';

const birthday: DayAnnotation = {
  id: 'birthday_vladimir',
  family: 'family_1',
  kind: 'birthday',
  title: 'День рождения Владимира',
  month: 3,
  day: 12,
  recurrence: 'yearly',
  color: 'blue',
  tone: 'positive',
  visibility: 'family',
  source: 'manual',
  readonly: false,
  personName: 'Владимир',
  personRelation: 'коллега'
};

const holiday: DayAnnotation = {
  id: 'new_year_2026',
  family: 'family_1',
  kind: 'public_holiday',
  title: 'Новый год',
  month: 1,
  day: 1,
  year: 2026,
  recurrence: 'one_time',
  color: 'gray',
  tone: 'system',
  visibility: 'family',
  source: 'nager_date',
  readonly: true,
  countryCode: 'RU'
};

describe('createYearCalendarViewModel', () => {
  it('creates twelve month cards with week rows and ISO week numbers', () => {
    const model = createYearCalendarViewModel(2026, []);

    expect(model.year).toBe(2026);
    expect(model.months).toHaveLength(12);
    expect(model.months[0].label).toBe('Январь');
    expect(model.months[0].weeks[0].weekNumber).toBe(1);
    expect(model.months[0].weeks[0].days[0]).toMatchObject({
      dateKey: '2025-12-29',
      inCurrentMonth: false
    });
  });

  it('marks weekends and attaches day annotations to matching dates', () => {
    const model = createYearCalendarViewModel(2026, [birthday, holiday]);
    const januaryFirst = model.daysByDate.get('2026-01-01');
    const marchTwelfth = model.daysByDate.get('2026-03-12');
    const januaryThird = model.daysByDate.get('2026-01-03');

    expect(januaryFirst?.annotations.map((annotation) => annotation.id)).toEqual(['new_year_2026']);
    expect(marchTwelfth?.annotations.map((annotation) => annotation.id)).toEqual(['birthday_vladimir']);
    expect(januaryThird?.isWeekend).toBe(true);
  });

  it('limits visible markers while preserving overflow count', () => {
    const annotations = [
      birthday,
      { ...birthday, id: 'a2', title: 'Вторая дата', kind: 'family_date' as const },
      { ...birthday, id: 'a3', title: 'Третья дата', kind: 'observance' as const },
      { ...birthday, id: 'a4', title: 'Четвёртая дата', kind: 'memorial' as const }
    ];

    const model = createYearCalendarViewModel(2026, annotations, { markerLimit: 2 });
    const day = model.daysByDate.get('2026-03-12');

    expect(day?.visibleAnnotations).toHaveLength(2);
    expect(day?.hiddenAnnotationCount).toBe(2);
  });
});
describe('single-month calendar projection', () => {
  it('matches date lookup on leap days, shared cells, and adjacent years', () => {
    const annotations = [
      birthday, holiday,
      { ...birthday, id: 'later', birthDate: '2027-03-12' },
      { ...birthday, id: 'leap', month: 2, day: 29 },
      { ...birthday, id: 'jan', month: 1, day: 1 },
      { ...holiday, id: 'dec', month: 12, day: 31, year: 2025 }
    ];
    for (const year of [2024, 2026]) {
      const { months } = createYearCalendarViewModel(year, annotations);
      for (const month of months) {
        expect(createMonthCalendarViewModel(year, month.month, annotations)).toEqual(month);
        for (const week of month.weeks) {
          for (const day of week.days) {
            expect(day.annotations).toEqual(getAnnotationsForDate(annotations, day.dateKey));
          }
        }
      }
    }
  });

  it('matches every yearly month, including leading/trailing weeks', () => {
    const year = createYearCalendarViewModel(2026, [], { markerLimit: 2 });
    for (const month of year.months) expect(createMonthCalendarViewModel(2026, month.month, [], { markerLimit: 2 })).toEqual(month);
    expect(createMonthCalendarViewModel(2026, 0, [])).toBeUndefined();
  });
});
