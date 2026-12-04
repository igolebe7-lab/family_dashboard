import { getPocketBaseClient } from './pocketbase';

type Device = { id: string; member: string; paired: boolean; personal: boolean; created: string };
async function send<T>(path: string, method: string, body?: object): Promise<T> {
  const pb = getPocketBaseClient();
  if (!pb.send) throw new Error('Нет подключения к FamilyTime');
  return await pb.send('/api/familytime/widgets/' + path, { method, body, requestKey: null }) as T;
}
export const widgetDevices = (family: string) => send<{devices: Device[]}>('devices?family=' + encodeURIComponent(family), 'GET');
export const createWidget = (family: string, member: string, personal: boolean) => send<{id: string; code: string}>('devices', 'POST', { family, member, personal });
export const revokeWidget = (id: string) => send<void>('devices/' + encodeURIComponent(id), 'DELETE');
