import { afterEach, describe, expect, it, vi } from 'vitest';
import { countUnreadNotifications } from './notifications.api';
import { resetPocketBaseClient, setPocketBaseClient } from './pocketbase';

afterEach(resetPocketBaseClient);

describe('unread notification count', () => {
  it('requests a single ID and uses the total for the active family member', async () => {
    const getList = vi.fn().mockResolvedValue({ totalItems: 63, items: [{ id: 'n' }] });
    setPocketBaseClient({ authStore: { token: 't', record: {}, isValid: true, clear() {} }, collection: () => ({ getList }) });

    expect(await countUnreadNotifications({ familyId: 'f', memberId: 'm' })).toBe(63);
    expect(getList).toHaveBeenCalledWith(1, 1, {
      filter: 'family = "f" && recipient_member = "m" && read_at = ""',
      fields: 'id', requestKey: null, headers: { 'X-Family-Member-Id': 'm' }
    });
  });
});
