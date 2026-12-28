// Notifications sur le téléphone (Web Push) : message chiffré pour l'appareil (RFC 8291) et signé par le serveur (RFC 8292).
import { seal, open, b64u, unb64u, now, all, Fail } from './util.js';
const te = new TextEncoder(),
  HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/;
const cat = (...a) => {
  const o = new Uint8Array(a.reduce((n, x) => n + x.byteLength, 0));
  let i = 0;
  for (const x of a) {
    o.set(new Uint8Array(x.buffer ?? x, x.byteOffset ?? 0, x.byteLength), i);
    i += x.byteLength;
  }
  return o;
};
const EC = { name: 'ECDH', namedCurve: 'P-256' };
/* Paire de clés du serveur, créée une fois et gardée chiffrée. */
export async function keys(env) {
  const get = async () => (await env.DB.prepare(`SELECT v FROM kv WHERE k='vapid'`).first())?.v;
  let v = await get();
  if (!v) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']),
      pub = b64u(await crypto.subtle.exportKey('raw', k.publicKey));
    await env.DB.prepare(`INSERT OR IGNORE INTO kv VALUES('vapid',?)`)
      .bind(JSON.stringify({ pub, key: await seal(env, JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey))) }))
      .run();
    v = await get();
  }
  return JSON.parse(v);
}
export async function encrypt(sub, text) {
  const ua = unb64u(sub.keys.p256dh),
    auth = unb64u(sub.keys.auth),
    pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']),
    pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
    salt = crypto.getRandomValues(new Uint8Array(16)),
    secret = await crypto.subtle.deriveBits(
      { name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, EC, false, []) },
      pair.privateKey,
      256,
    ),
    hkdf = async (ikm, s, info, n) =>
      new Uint8Array(
        await crypto.subtle.deriveBits(
          { name: 'HKDF', hash: 'SHA-256', salt: s, info },
          await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
          n * 8,
        ),
      ),
    ikm = await hkdf(secret, auth, cat(te.encode('WebPush: info\0'), ua, pub), 32),
    key = await crypto.subtle.importKey('raw', await hkdf(ikm, salt, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, [
      'encrypt',
    ]),
    iv = await hkdf(ikm, salt, te.encode('Content-Encoding: nonce\0'), 12),
    box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, cat(te.encode(text), new Uint8Array([2])));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, new Uint8Array(box));
}
async function vapid(env, endpoint) {
  const k = await keys(env),
    me = (await env.DB.prepare(`SELECT v FROM kv WHERE k='origine'`).first())?.v || 'https://foulee.example', // contact demandé par les services de notification
    e = o => b64u(te.encode(JSON.stringify(o))),
    t = `${e({ typ: 'JWT', alg: 'ES256' })}.${e({ aud: new URL(endpoint).origin, exp: now() + 12 * 3600, sub: me })}`,
    key = await crypto.subtle.importKey('jwk', JSON.parse(await open(env, k.key)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return `vapid t=${t}.${b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(t)))}, k=${k.pub}`;
}
export function checkSub(env, s) {
  let u;
  try {
    u = new URL(s?.endpoint);
  } catch {}
  const test = env.PUSH_TEST_URL && u?.origin === new URL(env.PUSH_TEST_URL).origin;
  if (
    !u ||
    !(test || (u.protocol === 'https:' && HOSTS.test(u.hostname))) ||
    !/^[\w-]{80,100}$/.test(s.keys?.p256dh || '') ||
    !/^[\w-]{20,30}$/.test(s.keys?.auth || '')
  )
    throw new Fail(400, 'Ce navigateur ne permet pas les notifications de Foulée.');
  return { endpoint: u.href, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}
/* Envoie à tous les appareils de la personne. Un appareil qui n'existe plus est oublié. Renvoie le nombre d'envois réussis. */
export async function send(env, uid, msg) {
  let n = 0;
  for (const r of await all(env, 'SELECT id, data FROM pushsubs WHERE user_id=?', uid)) {
    try {
      const s = JSON.parse(r.data),
        a = await fetch(s.endpoint, {
          method: 'POST',
          headers: {
            Authorization: await vapid(env, s.endpoint),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            TTL: '43200',
            Urgency: 'normal',
          },
          body: await encrypt(s, JSON.stringify(msg)),
          signal: AbortSignal.timeout(10000),
        });
      if (a.ok) n++;
      else if (a.status === 404 || a.status === 410) await env.DB.prepare('DELETE FROM pushsubs WHERE id=?').bind(r.id).run();
      else console.error('push', a.status, (await a.text()).slice(0, 200));
    } catch (e) {
      console.error('push', e.message);
    }
  }
  return n;
}
/* Même chose, seulement si la personne veut ce type de notification. */
export async function notify(env, uid, kind, msg) {
  const u = await env.DB.prepare('SELECT profile FROM users WHERE id=?').bind(uid).first(),
    p = u && JSON.parse(u.profile).notif;
  return p && p[kind] !== false ? send(env, uid, msg) : 0;
}
