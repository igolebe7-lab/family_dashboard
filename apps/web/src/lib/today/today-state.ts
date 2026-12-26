import { writable } from 'svelte/store';
import { listActivity } from '$lib/api/activity.api';
import { countUnreadNotifications } from '$lib/api/notifications.api';
import type { ActiveFamilyContext } from '$lib/api/pocketbase';
import { listOccurrencesInRange } from '$lib/api/occurrences.api';
import type { TodayNavigationView } from '$lib/calendar/today-navigation';
import type { FamilyMember, ItemOccurrence } from '$lib/types/domain';
import { getDateTimeFormatter } from '$lib/utils/date-format';
import { createTodayViewModelFromOccurrences, getTodayOccurrenceRange, loadTodayViewModelFromOccurrences } from './today-data';
import { createTodayViewModel, type TodayFeedItem, type TodayViewModel } from './today-view-model';

type TodayInput = { context: ActiveFamilyContext; date: Date; view: TodayNavigationView; members: FamilyMember[]; timezone?: string };
type TodayState = {
  model: TodayViewModel;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  feedItems: TodayFeedItem[];
  feedError: string | null;
  notificationCount: number;
  notificationError: string | null;
};

export function createTodayState(dependencies: {
  loadToday?: typeof loadTodayViewModelFromOccurrences;
  listOccurrences?: typeof listOccurrencesInRange;
  listActivity?: typeof listActivity;
  countNotifications?: typeof countUnreadNotifications;
} = {}) {
  let generation = 0;
  let occurrenceRequest = 0;
  let feedRequest = 0;
  let notificationRequest = 0;
  let input: TodayInput | null = null;
  let scopeKey: string | null = null;
  let cache: { key: string; rows: ItemOccurrence[]; loadedAt: number } | null = null;
  let pending: { key: string; promise: Promise<void> } | null = null;
  const scope = (next: TodayInput) => JSON.stringify([next.context, next.timezone, next.members]);
  const rangeFor = (next: TodayInput) => getTodayOccurrenceRange(next.date, next.view, next.timezone);
  const project = (next: TodayInput, rows: ItemOccurrence[]) => createTodayViewModelFromOccurrences({
    ...next, activeMemberId: next.context.memberId, occurrences: rows
  });
  const empty = (date = new Date()): TodayState => ({
    model: createTodayViewModel(date), status: 'idle', error: null,
    feedItems: [], feedError: null, notificationCount: 0, notificationError: null
  });
  const store = writable(empty());

  function refreshOccurrences(range = input && rangeFor(input)) {
    if (!input || !range) return Promise.resolve();
    const captured = input;
    const key = JSON.stringify(range);
    const epoch = generation;
    const request = ++occurrenceRequest;
    const current = () => epoch === generation && request === occurrenceRequest;
    const load = async () => {
      let model: TodayViewModel;
      if (dependencies.loadToday) {
        model = await dependencies.loadToday(captured.context, captured);
        if (!current()) return;
      } else {
        const { items } = await (dependencies.listOccurrences ?? listOccurrencesInRange)(captured.context, range);
        if (!current() || !input) return;
        // Navigation within the same range may have moved to another day while loading.
        model = project(input, items);
        cache = { key, rows: items, loadedAt: Date.now() };
      }
      store.update(state => ({ ...state, model, status: 'ready' }));
    };
    const promise = load().catch(() => {
      if (!current()) return;
      cache = null;
      store.update(state => ({ ...state, status: 'error', error: 'Не удалось загрузить расписание. Проверьте подключение и попробуйте ещё раз.' }));
    }).finally(() => { if (current()) pending = null; });
    pending = { key, promise };
    store.update(state => ({ ...state, status: 'loading', error: null }));
    return promise;
  }

  async function refreshActivity() {
    if (!input) return;
    const captured = input;
    const epoch = generation;
    const request = ++feedRequest;
    try {
      const records = await (dependencies.listActivity ?? listActivity)(captured.context, 8);
      if (epoch !== generation || request !== feedRequest) return;
      const feedItems = records.map((record): TodayFeedItem => ({
        id: record.id,
        actor: captured.members.find((member) => member.id === record.actor)?.displayName ?? 'Семья',
        body: record.summary,
        timeLabel: Number.isFinite(Date.parse(record.created))
          ? getDateTimeFormatter('ru-RU', { timeZone: captured.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(record.created)) : '',
        icon: record.action === 'assignment.approved' ? 'badge-check' : record.action === 'assignment.rejected' ? 'rotate-ccw' : 'message-square-text',
        color: record.action === 'assignment.approved' ? 'green' : record.action === 'assignment.rejected' ? 'peach' : 'blue'
      }));
      store.update((state) => ({ ...state, feedItems, feedError: null }));
    } catch {
      if (epoch === generation && request === feedRequest) store.update((state) => ({ ...state, feedError: 'Не удалось загрузить семейную ленту.' }));
    }
  }

  async function refreshNotifications() {
    if (!input) return;
    const captured = input;
    const epoch = generation;
    const request = ++notificationRequest;
    try {
      const count = await (dependencies.countNotifications ?? countUnreadNotifications)(captured.context);
      if (epoch === generation && request === notificationRequest) store.update((state) => ({ ...state, notificationCount: count, notificationError: null }));
    } catch {
      if (epoch === generation && request === notificationRequest) store.update((state) => ({ ...state, notificationError: 'Не удалось проверить уведомления.' }));
    }
  }

  const refresh = () => Promise.all([refreshOccurrences(), refreshActivity(), refreshNotifications()]);
  return {
    subscribe: store.subscribe,
    refresh, refreshOccurrences: () => refreshOccurrences(), refreshActivity, refreshNotifications,
    invalidate() {
      generation++; cache = null; pending = null;
      if (input) store.set(empty(input.date));
    },
    reset(date?: Date) { generation++; input = null; scopeKey = null; cache = null; pending = null; store.set(empty(date)); },
    load(next: TodayInput) {
      const nextScope = scope(next);
      const changedScope = scopeKey !== nextScope;
      if (changedScope) { generation++; cache = null; pending = null; scopeKey = nextScope; }
      input = next;
      if (changedScope) {
        store.set(empty(next.date));
        return refresh();
      }
      const range = rangeFor(next);
      const key = JSON.stringify(range);
      if (cache?.key === key && Date.now() - cache.loadedAt < 60000) {
        // Keep an in-flight refresh of this week authoritative after a day/view change.
        if (pending && pending.key !== key) { occurrenceRequest++; pending = null; }
        const model = project(next, cache.rows);
        store.update(state => ({ ...state, model, status: 'ready', error: null }));
        return Promise.resolve();
      }
      store.update(state => ({ ...state, model: createTodayViewModel(next.date) }));
      if (pending?.key === key && !dependencies.loadToday) return pending.promise;
      return refreshOccurrences(range);
    }
  };
}
