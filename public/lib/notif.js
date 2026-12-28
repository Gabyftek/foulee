// Notifications de cet appareil.
import { api } from './state.js';
export const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const mine = async () => (can() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null);
export async function on() {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('Ton navigateur bloque les notifications de Foulée. Autorise-les dans les réglages du site, puis réessaie.');
  const reg = await navigator.serviceWorker.ready,
    { key } = await api('push/key');
  let s = await reg.pushManager.getSubscription();
  const same = s?.options?.applicationServerKey && String(new Uint8Array(s.options.applicationServerKey)) === String(bytes(key));
  if (s && !same) {
    await s.unsubscribe();
    s = null;
  }
  s ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await api('push/on', { sub: s.toJSON() });
}
export async function off() {
  const s = await mine();
  await api('push/off', { endpoint: s?.endpoint });
  await s?.unsubscribe();
}
