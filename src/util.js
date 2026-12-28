const te = new TextEncoder();
export const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const sha = async s => b64u(await crypto.subtle.digest('SHA-256', te.encode(s)));
export const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const aes = async env => { if (!env.TOKEN_KEY || env.TOKEN_KEY.length < 32) throw new Fail(500, "Réglage manquant sur le serveur : TOKEN_KEY (32 caractères minimum)."); return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', te.encode(env.TOKEN_KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']); };
export async function seal(env, text) { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64u(iv) + '.' + b64u(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(env), te.encode(text))); }
export async function open(env, box) { const [iv, c] = box.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aes(env), unb64u(c))); }
export class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const now = () => Math.floor(Date.now() / 1000);
export const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s));
