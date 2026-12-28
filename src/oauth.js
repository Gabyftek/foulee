// Foulée comme serveur d'autorisation pour Claude (OAuth 2.1, PKCE). Seules les adresses de retour de Claude sont acceptées :
// un code d'accès ne peut donc partir nulle part ailleurs.
import { Fail, rand, sha, same, mac, now, json, limit, DAY } from './util.js';
const BACK = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'],
  HOSTS = ['claude.ai', 'claude.com', 'www.claude.ai', 'www.claude.com'];
const ACCESS = 8 * 3600,
  LIFE = 180 * DAY,
  GRACE = 600;
const backOk = (env, u) => BACK.includes(u) || (!!env.OAUTH_TEST_BACK && u === env.OAUTH_TEST_BACK);
/* « claude » : inscription automatique. Une adresse https chez Claude : son document d'identité public. */
function clientOk(id) {
  if (id === 'claude') return true;
  try {
    const u = new URL(id);
    return u.protocol === 'https:' && HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}
const sameResource = (r, origin) => {
  try {
    const u = new URL(r);
    return u.origin === origin && ['/mcp', '/', ''].includes(u.pathname.replace(/\/+$/, '') || '/') && !u.hash;
  } catch {
    return false;
  }
};
export const resourceMeta = o => ({
  resource: o + '/mcp',
  authorization_servers: [o],
  bearer_methods_supported: ['header'],
  scopes_supported: ['foulee'],
  resource_name: 'Foulée',
});
export const serverMeta = o => ({
  issuer: o,
  authorization_endpoint: o + '/oauth/authorize',
  token_endpoint: o + '/oauth/token',
  registration_endpoint: o + '/oauth/register',
  revocation_endpoint: o + '/oauth/revoke',
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  token_endpoint_auth_methods_supported: ['none'],
  revocation_endpoint_auth_methods_supported: ['none'],
  code_challenge_methods_supported: ['S256'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
  scopes_supported: ['foulee'],
});
const err = (e, d, s = 400) => json({ error: e, error_description: d }, s);
const page = (s, title, text) =>
  new Response(
    `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:17px/1.5 system-ui;background:#0b0e1d;color:#f3f5ff;max-width:32rem;margin:15vh auto;padding:0 1.2rem"><h1 style="font-size:1.4rem">${title}</h1><p>${text}</p>`,
    {
      status: s,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        'Cache-Control': 'no-store',
      },
    },
  );

async function register(env, req) {
  const b = await req.json().catch(() => null),
    ok = (Array.isArray(b?.redirect_uris) ? b.redirect_uris : []).filter(u => backOk(env, u));
  if (!ok.length) return err('invalid_redirect_uri', 'Only Claude callback URLs are accepted.');
  return json(
    {
      client_id: 'claude',
      client_id_issued_at: now(),
      client_name: 'Claude',
      redirect_uris: ok,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: 'foulee',
    },
    201,
  );
}
async function authorize(env, url) {
  const q = url.searchParams,
    redirect = q.get('redirect_uri') || '',
    client = q.get('client_id') || '';
  if (!clientOk(client) || !backOk(env, redirect))
    return page(400, 'Demande refusée', "Foulée n'accepte que les connexions venant de Claude. Relance la connexion depuis Claude.");
  const back = o => {
    const p = new URLSearchParams(o);
    if (q.get('state')) p.set('state', q.get('state'));
    p.set('iss', url.origin);
    return new Response(null, { status: 302, headers: { Location: `${redirect}?${p}`, 'Cache-Control': 'no-store' } });
  };
  if (q.get('response_type') !== 'code') return back({ error: 'unsupported_response_type' });
  if (q.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(q.get('code_challenge') || ''))
    return back({ error: 'invalid_request', error_description: 'PKCE with S256 is required' });
  if (q.get('resource') && !sameResource(q.get('resource'), url.origin)) return back({ error: 'invalid_target' });
  const id = rand(24);
  await env.DB.prepare(`INSERT INTO oreq VALUES(?,'ask',NULL,?,?)`)
    .bind(await sha(id), JSON.stringify({ client, redirect, challenge: q.get('code_challenge'), state: q.get('state') }), now() + 1800)
    .run();
  return new Response(null, { status: 302, headers: { Location: '/#claude=' + id, 'Cache-Control': 'no-store' } });
}
/* Appelé depuis l'écran d'accord de Foulée, par une personne connectée. */
export async function approve(env, u, b, origin) {
  const r = await env.DB.prepare(`DELETE FROM oreq WHERE id=? AND kind='ask' AND expires>? RETURNING data`)
    .bind(await sha(String(b.id || '')), now())
    .first();
  if (!r) throw new Fail(400, 'Cette demande a expiré. Relance la connexion depuis Claude.');
  const o = JSON.parse(r.data),
    p = new URLSearchParams();
  if (b.ok === true) {
    const code = rand();
    await env.DB.prepare(`INSERT INTO oreq VALUES(?,'code',?,?,?)`)
      .bind(await sha(code), u.id, JSON.stringify(o), now() + 300)
      .run();
    p.set('code', code);
  } else p.set('error', 'access_denied');
  if (o.state) p.set('state', o.state);
  p.set('iss', origin);
  return { url: `${o.redirect}?${p}` };
}
const mint = async (env, id, n) => ({ a: 'fa_' + (await mac(env, `a:${id}:${n}`)), r: 'fr_' + (await mac(env, `r:${id}:${n}`)) });
const answer = (t, left) => json({ access_token: t.a, token_type: 'Bearer', expires_in: left, refresh_token: t.r, scope: 'foulee' });

async function token(env, req) {
  const f = new URLSearchParams(await req.text()),
    t = now();
  if (f.get('grant_type') === 'authorization_code') {
    const c = await env.DB.prepare(`DELETE FROM oreq WHERE id=? AND kind='code' AND expires>? RETURNING user_id, data`)
      .bind(await sha(f.get('code') || ''), t)
      .first();
    if (!c) return err('invalid_grant', 'Unknown or expired code');
    const o = JSON.parse(c.data);
    if (
      f.get('redirect_uri') !== o.redirect ||
      (f.has('client_id') && f.get('client_id') !== o.client) ||
      !same(await sha(f.get('code_verifier') || ''), o.challenge)
    )
      return err('invalid_grant', 'Code verification failed');
    const id = crypto.randomUUID(),
      k = await mint(env, id, 1);
    await env.DB.prepare('INSERT INTO grants VALUES(?,?,?,1,?,?,?,NULL,0,?,?,?)')
      .bind(id, c.user_id, o.client, await sha(k.a), t + ACCESS, await sha(k.r), t + LIFE, t, t)
      .run();
    return answer(k, ACCESS);
  }
  if (f.get('grant_type') === 'refresh_token') {
    const h = await sha(f.get('refresh_token') || ''),
      g = await env.DB.prepare('SELECT * FROM grants WHERE (refresh=?1 OR (prev=?1 AND prev_exp>?2)) AND expires>?2').bind(h, t).first();
    if (!g) return err('invalid_grant', 'Unknown or expired refresh token');
    // Deux renouvellements simultanés reçoivent les mêmes jetons au lieu de s'annuler.
    if (g.refresh !== h) return answer(await mint(env, g.id, g.n), Math.max(60, g.access_exp - t));
    const k = await mint(env, g.id, g.n + 1);
    const done = await env.DB.prepare(
      'UPDATE grants SET n=n+1, access=?, access_exp=?, prev=refresh, prev_exp=?, refresh=?, expires=?, used=? WHERE id=? AND n=? RETURNING id',
    )
      .bind(await sha(k.a), t + ACCESS, t + GRACE, await sha(k.r), t + LIFE, t, g.id, g.n)
      .first();
    if (!done) return answer(k, ACCESS); // un autre renouvellement vient de passer : mêmes jetons, recalculés
    return answer(k, ACCESS);
  }
  return err('unsupported_grant_type', 'Use authorization_code or refresh_token');
}
async function revoke(env, req) {
  const h = await sha(new URLSearchParams(await req.text()).get('token') || '');
  await env.DB.prepare('DELETE FROM grants WHERE refresh=?1 OR access=?1 OR prev=?1').bind(h).run();
  return new Response(null, { status: 200 });
}
/* La personne derrière un jeton d'accès, ou null. */
export async function bearer(env, req) {
  const m = /^Bearer (fa_[\w-]+)$/.exec(req.headers.get('Authorization') || '');
  if (!m) return null;
  const t = now(),
    u = await env.DB.prepare(
      'SELECT u.*, g.id gid, g.used FROM grants g JOIN users u ON u.id=g.user_id WHERE g.access=? AND g.access_exp>?',
    )
      .bind(await sha(m[1]), t)
      .first();
  if (u && t - u.used > 3600) await env.DB.prepare('UPDATE grants SET used=? WHERE id=?').bind(t, u.gid).run();
  return u;
}
export async function route(env, req, url) {
  const p = url.pathname,
    post = req.method === 'POST',
    ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (/^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(p))
    return json(resourceMeta(url.origin), 200, { 'Cache-Control': 'max-age=300' });
  if (/^\/\.well-known\/(oauth-authorization-server|openid-configuration)(\/mcp)?$/.test(p))
    return json(serverMeta(url.origin), 200, { 'Cache-Control': 'max-age=300' });
  if (p === '/oauth/authorize' && req.method === 'GET') {
    await limit(env, 'authorize:' + ip, 30, 900);
    return authorize(env, url);
  }
  if (p === '/oauth/register' && post) return register(env, req);
  if (p === '/oauth/token' && post) {
    await limit(env, 'token:' + ip, 200, 900);
    return token(env, req);
  }
  if (p === '/oauth/revoke' && post) return revoke(env, req);
  return json({ error: 'not_found' }, 404);
}
