const te = new TextEncoder();
export const b64u = b =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const sha = async s => b64u(await crypto.subtle.digest('SHA-256', te.encode(s)));
export const same = (a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};
const aes = async env => {
  if (!env.TOKEN_KEY || env.TOKEN_KEY.length < 32)
    throw new Fail(500, 'Réglage manquant sur le serveur : TOKEN_KEY (32 caractères minimum).');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', te.encode(env.TOKEN_KEY)), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
};
export async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64u(iv) + '.' + b64u(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(env), te.encode(text)));
}
export async function open(env, box) {
  const [iv, c] = box.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aes(env), unb64u(c)));
}
export class Fail extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}
export const now = () => Math.floor(Date.now() / 1000);
export const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s));
/* Empreinte liée à TOKEN_KEY : sert à fabriquer des jetons que l'on peut recalculer sans les stocker. */
export async function mac(env, text) {
  if (!env.TOKEN_KEY || env.TOKEN_KEY.length < 32)
    throw new Fail(500, 'Réglage manquant sur le serveur : TOKEN_KEY (32 caractères minimum).');
  const k = await crypto.subtle.importKey('raw', te.encode(env.TOKEN_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, te.encode(text)));
}
export const DAY = 86400;
export const json = (d, s = 200, h = {}) =>
  new Response(typeof d === 'string' ? d : JSON.stringify(d), {
    status: s,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...h },
  });
export const all = async (env, q, ...b) =>
  (
    await env.DB.prepare(q)
      .bind(...b)
      .all()
  ).results;
export async function limit(env, k, max, span) {
  const t = now(),
    r = await env.DB.prepare(
      'INSERT INTO attempts VALUES(?1,1,?2) ON CONFLICT DO UPDATE SET n=CASE WHEN reset<?3 THEN 1 ELSE n+1 END, reset=CASE WHEN reset<?3 THEN ?2 ELSE reset END RETURNING n',
    )
      .bind(k, t + span, t)
      .first();
  if (r.n > max) throw new Fail(429, 'Trop de demandes. Réessaie un peu plus tard.');
}
/* Date et heure locales de la personne, d'après son fuseau. */
export function local(tz, at = Date.now()) {
  let f;
  try {
    f = new Intl.DateTimeFormat('sv-SE', { timeZone: tz || 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
  } catch {
    f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
  }
  const [date, time] = f.format(at).split(' '),
    [h, m] = time.split(':').map(Number);
  return { date, h, m };
}
