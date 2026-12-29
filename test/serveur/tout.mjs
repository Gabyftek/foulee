// Vérifie le serveur de bout en bout, sur une base vide et avec un faux COROS.
// Dans la racine du projet :
//   node test/mock-coros.mjs &
//   node test/mock-garmin.mjs &
//   npx wrangler dev --port 8787 --test-scheduled --var OAUTH_TEST_BACK:http://127.0.0.1:9922/cb --var CLAUDE_TEST_URL:http://127.0.0.1:9923 --var PUSH_TEST_URL:http://127.0.0.1:9924
// .dev.vars doit contenir SETUP_CODE=installe-moi, un TOKEN_KEY de test, COROS_TEST_URL=http://127.0.0.1:9911/mcp et GARMIN_TEST_URL=http://127.0.0.1:9912
// Puis, dans test/serveur : npm install && node tout.mjs
import http from 'node:http';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import * as ece from 'http_ece';
import { Client } from '@modelcontextprotocol/client';
import * as V2 from '@modelcontextprotocol/client';
import { Client as C1 } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport as T1 } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { generate } from '../../public/lib/plan.js';
const B = 'http://127.0.0.1:8787',
  M = 'http://127.0.0.1:9911';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
let ok = 0;
const t = (n, c) => {
  assert.ok(c, n);
  ok++;
  console.log('  ✓', n);
};
function user() {
  let ck = '';
  const f = async (path, body, o = {}) => {
    const r = await fetch(B + '/api/' + path, {
      redirect: 'manual',
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: { Cookie: ck, Origin: B, 'Content-Type': 'application/json' },
    });
    const c = r.headers.get('set-cookie');
    if (c) ck = c.split(';')[0];
    const j = r.status === 302 ? { loc: r.headers.get('location') } : await r.json();
    if (!o.raw && !r.ok && r.status !== 302) throw Object.assign(new Error(j.error), { status: r.status });
    return j;
  };
  f.cookie = () => ck;
  return f;
}
const fails = async (p, re) => {
  try {
    await p;
  } catch (e) {
    return re ? re.test(e.message) : true;
  }
  return false;
};
const key = 'a'.repeat(64);
const A = user(),
  Z = user();
await A('signup', { email: 'a@x.fr', name: 'Ana', key, code: 'installe-moi', consent: true });
const inv = (await A('invite', {})).link.split('=')[1];
await Z('signup', { email: 'z@x.fr', name: 'Zoe', key, code: inv, consent: true });
console.log('Plans');
const mk = (name, days = 5) => {
  const g = generate({
    goal: '10k',
    name,
    start: today,
    raceDate: add(today, 60),
    ref: { m: 10000, sec: 2400 },
    days,
    longDay: 6,
    km: 50,
    lthr: 175,
  });
  return { workouts: g.workouts, meta: { name, goal: '10k', raceDate: add(today, 60), paces: g.paces, weeks: g.weeks, target: g.target } };
};
const p1 = (await A('plans', mk('Un'))).id,
  p2 = (await A('plans', mk('Deux'))).id;
let s = await A('state');
t('le dernier plan est actif', s.plans.find(p => p.active).id === p2 && s.plans.length === 2);
t('un autre compte ne peut pas supprimer', await fails(Z('plans/delete', { id: p2 })));
await A('plans/delete', { id: p2 });
s = await A('state');
t('plan en cours supprimé, aucun plan actif', !s.plans.some(p => p.active) && s.workouts.length === 0 && s.trash.length === 1);
await A('plans/activate', { id: p2 });
s = await A('state');
t(
  'plan rétabli',
  s.plans.find(p => p.active).id === p2 && !s.trash.length && s.workouts.length > 10 && !s.plans.find(p => p.id === p2).deletedAt,
);
await A('plans/delete', { id: p1 });
t('suppression définitive refusée si actif', await fails(A('plans/delete', { id: p2, forever: true })));
await A('plans/delete', { id: p1, forever: true });
t('suppression définitive', (await A('state')).trash.length === 0);
const w0 = s.workouts.slice(0, 3).map(w => ({ ...w, km: 5, title: 'Court' }));
await A('plans/update', { id: p2, meta: { name: 'Renommé' }, workouts: w0 });
s = await A('state');
t(
  'plan renommé et séances changées ensemble',
  s.plans[0].name === 'Renommé' && s.workouts.filter(w => w.title === 'Court').length === 3 && s.plans[0].weeks.length > 3,
);
const wx = s.workouts[5];
await Z('plans', mk('De Zoe'));
const zp = (await Z('state')).plans[0].id;
await Z('plans/update', { id: zp, workouts: [{ ...wx, title: 'Pirate' }] });
t('mise à jour cloisonnée', !(await A('state')).workouts.some(w => w.title === 'Pirate'));
console.log('COROS');
const co = await A('coros/connect', { consent: true });
const cb = await fetch(co.url, { redirect: 'manual' });
const back = new URL(cb.headers.get('location'));
await A('coros/callback' + back.search);
await A('coros/sync', { today });
let more = true,
  n = 0;
while (more && n++ < 20) more = (await A('coros/laps', { today })).more;
s = await A('state');
const rec = s.runs.filter(r => r.date >= add(today, -20));
t(
  'sorties, tours et météo lus',
  s.runs.length > 100 &&
    rec.every(r => r.laps && r.meta?.wx[0] === 8.2 && r.meta.hrr[1] === 134 && r.meta.cad === 169 && r.meta.load === 103) &&
    rec.some(r => r.meta.strap) &&
    rec.some(r => !r.meta.strap),
);
const F = s.workouts.filter(w => w.date > today).slice(0, 4);
await A('coros/push', { id: F[0].id, today });
await A('coros/push', { id: F[1].id, today });
s = await A('state');
t('envoyées', s.workouts.find(w => w.id === F[0].id).watch === 'ok');
await A('workouts/move', { id: F[0].id, date: F[1].date });
s = await A('state');
t('après échange, à remettre à jour', s.workouts.find(w => w.id === F[0].id).watch === 'other');
await A('coros/push', { id: F[0].id, today });
await A('coros/push', { id: F[1].id, today });
let cal = (await (await fetch(M + '/_set')).json()).cal;
t(
  'aucun doublon dans COROS après un échange',
  Object.keys(cal).length === 2 &&
    Object.values(cal).some(c => c.course.courseName === F[0].title && c.date === F[1].date.replaceAll('-', '')),
);
await A('workouts/save', { workout: { ...F[0], date: F[1].date, title: 'Changée' } });
t('modifiée : ancienne version sur la montre', (await A('state')).workouts.find(w => w.id === F[0].id).watch === 'stale');
await A('plans/delete', { id: p2 });
t('séances restées dans COROS signalées', (await A('state')).strays.length === 2);
await A('plans', mk('Trois'));
s = await A('state');
const same = s.workouts.find(w => w.date === F[1].date);
t('nouveau plan : même jour à remplacer', same.watch === 'other');
await A('coros/push', { id: same.id, today });
cal = (await (await fetch(M + '/_set')).json()).cal;
t('remplacée sans doublon', Object.keys(cal).length === 2);
await fetch(M + '/_set?clear=1');
await A('coros/push', { id: same.id, today });
cal = (await (await fetch(M + '/_set')).json()).cal;
t('effacée côté COROS : recréée', Object.keys(cal).length === 1);
await A('coros/forget', { date: s.strays[0]?.date || F[0].date });
console.log('Connexion à Claude');
const un = await fetch(B + '/mcp', { method: 'POST', body: '{}' });
t(
  '401 avec adresse des métadonnées',
  un.status === 401 &&
    /resource_metadata="http:\/\/127\.0\.0\.1:8787\/\.well-known\/oauth-protected-resource\/mcp"/.test(un.headers.get('www-authenticate')),
);
const pr = await (await fetch(B + '/.well-known/oauth-protected-resource/mcp')).json(),
  as = await (await fetch(B + '/.well-known/oauth-authorization-server')).json();
t(
  'métadonnées',
  pr.resource === B + '/mcp' && pr.authorization_servers[0] === B && as.issuer === B && as.code_challenge_methods_supported[0] === 'S256',
);
t(
  'inscription refusée hors Claude',
  (await fetch(as.registration_endpoint, { method: 'POST', body: JSON.stringify({ redirect_uris: ['https://pirate.com/cb'] }) })).status ===
    400,
);
// fournisseur OAuth du client officiel
const BACK = 'http://127.0.0.1:9922/cb';
let saved = {},
  goTo;
const provider = {
  redirectUrl: BACK,
  clientMetadata: {
    client_name: 'Claude',
    redirect_uris: [BACK],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  },
  clientInformation: () => saved.client,
  saveClientInformation: c => (saved.client = c),
  tokens: () => saved.tokens,
  saveTokens: x => (saved.tokens = x),
  redirectToAuthorization: u => (goTo = u),
  saveCodeVerifier: v => (saved.v = v),
  codeVerifier: () => saved.v,
  saveResourceUrl() {},
  resourceUrl: () => undefined,
  saveAuthorizationServerUrl() {},
  saveDiscoveryState(x) {
    saved.d = x;
  },
  discoveryState: () => saved.d,
};
let tr = new T1(new URL(B + '/mcp'), { authProvider: provider }),
  c = new C1({ name: 'test', version: '1' });
await c.connect(tr).catch(e => assert.match(String(e), /Unauthorized/));
t('le client officiel est renvoyé vers Foulée', goTo?.pathname === '/oauth/authorize' && goTo.searchParams.get('resource') === B + '/mcp');
const bad = await fetch(String(goTo).replace(encodeURIComponent(BACK), encodeURIComponent('https://pirate.com/cb')), {
  redirect: 'manual',
});
t('adresse de retour inconnue refusée', bad.status === 400);
const az = await fetch(goTo, { redirect: 'manual' }),
  ask = az.headers.get('location');
t('écran d’accord dans Foulée', az.status === 302 && /^\/#claude=[\w-]{20,}$/.test(ask));
const no = await fetch(B + '/api/claude/approve', {
  method: 'POST',
  body: JSON.stringify({ id: ask.split('=')[1], ok: true }),
  headers: { Origin: B },
});
t('accord impossible sans être connecté', no.status === 401);
const ap = await A('claude/approve', { id: ask.split('=')[1], ok: true }),
  ru = new URL(ap.url);
t(
  'retour vers Claude avec code, state et iss',
  ru.origin + ru.pathname === BACK && ru.searchParams.get('code') && ru.searchParams.get('iss') === B,
);
t('accord utilisable une seule fois', await fails(A('claude/approve', { id: ask.split('=')[1], ok: true })));
await tr.finishAuth(ru.searchParams.get('code'));
t('jetons reçus', /^fa_/.test(saved.tokens.access_token) && saved.tokens.expires_in === 28800);
tr = new T1(new URL(B + '/mcp'), { authProvider: provider });
c = new C1({ name: 'test', version: '1' });
await c.connect(tr);
const tools = (await c.listTools()).tools;
t(
  'ancien protocole : 8 outils annotés',
  tools.length === 8 &&
    tools.every(x => x.annotations.title && typeof x.annotations.readOnlyHint === 'boolean' && x.inputSchema.type === 'object') &&
    /entraîneur/.test(c.getInstructions()),
);
const call = async (name, a = {}, k = c) => {
  const r = await k.callTool({ name, arguments: a });
  return { t: r.content[0].text, e: r.isError };
};
let r = await call('seances_a_commenter');
t(
  'séances à commenter',
  /à commenter/.test(r.t) && /Réalisé : /.test(r.t) && /Conditions : 8 °C/.test(r.t) && /Note calculée|sortie libre/.test(r.t),
);

const D = [...r.t.matchAll(/\(date : (\d{4}-\d\d-\d\d)\)/g)].map(m => m[1]);
r = await call('commenter_seance', {
  date: D[3],
  resume: 'Sortie bien gérée.',
  commentaire: 'Allure régulière malgré la pente.',
  conseil: 'Garde ce rythme demain.',
});
t('commentaire enregistré', !r.e && /enregistré/.test(r.t));
s = await A('state');
t(
  'visible dans l’appli',
  s.comments[0].k === 'j:' + D[3] && s.comments[0].body.conseil === 'Garde ce rythme demain.' && s.claude.links.length === 1,
);
t('pas chez les autres', !(await Z('state')).comments.length);
r = await call('commenter_seance', { date: add(today, 3), resume: 'x', commentaire: 'y' });
t('refus sans sortie', r.e && /Aucune sortie/.test(r.t));
r = await call('commenter_seance', { date: D[2], resume: 'x'.repeat(201), commentaire: 'y' });
t('refus trop long', r.e && /200/.test(r.t));
r = await call('voir_plan');
t('plan lisible', /« /.test(r.t) && /Plan actif : « Trois »/.test(r.t));
r = await call('voir_forme');
t('forme lisible', /VO2max 55/.test(r.t) && /Volume des 8/.test(r.t));
console.log(r.t);
const nx = s.workouts.find(w => w.date > today && w.kind === 'Q');
r = await call('proposer_modification', {
  date: nx.date,
  action: 'remplacer',
  raison: 'VFC basse, on allège.',
  titre: 'Footing court',
  etapes: '6 km facile à 5:00-5:20',
});
t('proposition', !r.e && /Footing court/.test(r.t));
console.log('   ', r.t);
r = await call('proposer_modification', { date: nx.date, action: 'remplacer', raison: 'x', etapes: 'bla bla' });
t('proposition illisible refusée', r.e);
s = await A('state');
t('proposition visible, plan inchangé', s.proposals.length === 1 && s.workouts.find(w => w.id === nx.id).title === nx.title);
await A('proposals', { id: s.proposals[0].id, ok: true });
s = await A('state');
t('acceptée', !s.proposals.length && s.workouts.find(w => w.id === nx.id).title === 'Footing court');
r = await call('proposer_modification', { date: nx.date, action: 'deplacer', raison: 'x', nouvelle_date: add(nx.date, 1) });
s = await A('state');
await A('proposals', { id: s.proposals[0].id, ok: true });
t('déplacée', (await A('state')).workouts.find(w => w.id === nx.id).date === add(nx.date, 1));
const WL = [1, 3, 5, 8, 10, 12].map(i => `${add(today, i)} | Footing | 6 km facile à 5:20-5:50`);
r = await call('creer_plan', {
  nom: 'Mon 10',
  objectif: '10k',
  explication: 'Simple.',
  seances: WL.join('\n') + `\n${add(today, 13)} | X | blabla`,
});
t('plan illisible : rien d’enregistré, passage signalé', r.e && /blabla/.test(r.t) && !(await A('state')).draft);
r = await call('creer_plan', {
  nom: 'Mon 10',
  objectif: '10k',
  explication: 'Simple.',
  seances: `${add(today, -3)} | F | 6 km facile à 5:20\n` + WL.join('\n'),
});
t('plan commençant dans le passé refusé', r.e && /avant aujourd/.test(r.t));
r = await call('creer_plan', {
  nom: 'Mon 10',
  objectif: '10k',
  date_course: add(today, 14),
  temps_vise: '45:00',
  explication: 'Simple.',
  seances: WL.join('\n') + `\n${add(today, 14)} | Course 10 km | 10 km à 4:30`,
});
console.log('   ', r.t);
s = await A('state');
t(
  'plan déposé en brouillon',
  !r.e && s.draft.n === 7 && s.draft.target === 2700 && s.draft.raceDate === add(today, 14) && s.plans.find(p => p.active).name === 'Trois',
);
t('brouillon invisible pour les autres', !(await Z('state')).draft && (await fails(Z('draft'), /plus là/)));
await A('draft/delete', {});
const wm = r => r;
const mon = (() => {
  const d = new Date(today + 'T12:00:00Z');
  return add(today, -((d.getUTCDay() + 6) % 7) - 7);
})();
r = await call('commenter_semaine', { lundi: mon, resume: 'Bonne semaine.', commentaire: 'Volume tenu.' });
t('bilan de semaine', !r.e);
r = await call('commenter_semaine', { lundi: add(mon, 1), resume: 'a', commentaire: 'b' });
t('lundi exigé', r.e && r.t.includes(mon));
// nouveau protocole
const c2 = new Client({ name: 'test2', version: '1' }, { versionNegotiation: { mode: 'auto' } });
await c2.connect(
  new V2.StreamableHTTPClientTransport(new URL(B + '/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + saved.tokens.access_token } },
  }),
);
const l2 = await c2.listTools();
t('nouveau protocole : outils', l2.tools.length === 8);
r = await c2.callTool({ name: 'voir_seance', arguments: { date: D[3] } });
t('nouveau protocole : appel', /Commentaire enregistré le/.test(r.content[0].text));
console.log('    version négociée :', c2.getNegotiatedProtocolVersion?.() ?? c2.getServerVersion?.());
const raw = async (m, h = {}, k = saved.tokens.access_token) => {
  const r = await fetch(B + '/mcp', {
    method: 'POST',
    body: JSON.stringify(m),
    headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/json', ...h },
  });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const me = v => ({
  _meta: {
    'io.modelcontextprotocol/protocolVersion': v,
    'io.modelcontextprotocol/clientInfo': { name: 'x', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  },
});
let q = await raw({ jsonrpc: '2.0', id: 1, method: 'server/discover', params: me('2099-01-01') }, { 'MCP-Protocol-Version': '2099-01-01' });
t('version inconnue : 400 et liste', q.s === 400 && q.j.error.code === -32022 && q.j.error.data.supported.includes('2026-07-28'));
q = await raw({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: me('2026-07-28') }, { 'MCP-Protocol-Version': '2025-11-25' });
t('en-têtes incohérents refusés', q.s === 400 && q.j.error.code === -32020);
q = await raw({ jsonrpc: '2.0', method: 'notifications/initialized' });
t('notification : 202', q.s === 202);
t('jeton inconnu refusé', (await raw({ jsonrpc: '2.0', id: 1, method: 'ping' }, {}, 'fa_zzz')).s === 401);
t('origine étrangère refusée', (await raw({ jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'https://pirate.com' })).s === 403);
t('GET : 405', (await fetch(B + '/mcp', { headers: { Authorization: 'Bearer ' + saved.tokens.access_token } })).status === 405);
const form = o =>
  fetch(B + '/oauth/token', { method: 'POST', body: new URLSearchParams(o) }).then(async r => ({ s: r.status, j: await r.json() }));
const R0 = saved.tokens.refresh_token,
  [x1, x2] = await Promise.all([
    form({ grant_type: 'refresh_token', refresh_token: R0, client_id: 'claude' }),
    form({ grant_type: 'refresh_token', refresh_token: R0, client_id: 'claude' }),
  ]);
t('renouvellement, même simultané', x1.s === 200 && x2.s === 200 && x1.j.access_token === x2.j.access_token && x1.j.refresh_token !== R0);
t(
  'ancien jeton d’accès périmé',
  (await raw({ jsonrpc: '2.0', id: 1, method: 'ping' })).s === 401 &&
    (await raw({ jsonrpc: '2.0', id: 1, method: 'ping' }, {}, x1.j.access_token)).s === 200,
);
q = await form({ grant_type: 'refresh_token', refresh_token: 'fr_faux' });
t('jeton de renouvellement faux : invalid_grant', q.s === 400 && q.j.error === 'invalid_grant');
q = await form({ grant_type: 'authorization_code', code: ru.searchParams.get('code'), redirect_uri: BACK, code_verifier: saved.v });
t('code réutilisé : invalid_grant', q.j.error === 'invalid_grant');
await A('claude/disconnect', {});
t('déconnexion de Claude', (await raw({ jsonrpc: '2.0', id: 1, method: 'ping' }, {}, x1.j.access_token)).s === 401);
console.log('Clé API');
let seen = [],
  flow = [],
  answer = '**RÉSUMÉ :** Séance solide.\n\n**COMMENTAIRE :** Tu as tenu.\n\n**CONSEIL :** Repose-toi.';
const fake = http
  .createServer((q, s) => {
    let b = '';
    q.on('data', c => (b += c)).on('end', () => {
      seen.push({ u: q.url, h: q.headers, b });
      const J = (o, c = 200) => {
        s.writeHead(c, { 'Content-Type': 'application/json' });
        s.end(JSON.stringify(o));
      };
      if (q.headers['x-api-key'] !== 'sk-ant-' + 'k'.repeat(40)) return J({ error: { message: 'invalid x-api-key' } }, 401);
      if (q.url.startsWith('/v1/models')) return J({ data: [] });
      if (JSON.parse(b).stream) {
        s.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const n = flow.shift() || [{ type: 'text', text: 'Ça va.' }],
          ev = o => s.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
        if (n === 'coupe') return s.end();
        ev({ type: 'message_start', message: {} });
        n.forEach((c, index) => {
          const { input, text, thinking, ...o } = c;
          ev({
            type: 'content_block_start',
            index,
            content_block: {
              ...o,
              ...(text ? { text: '' } : {}),
              ...(input ? { input: {} } : {}),
              ...(thinking ? { thinking: '', signature: '' } : {}),
            },
          });
          if (thinking)
            (ev({ type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking } }),
              ev({ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: 'SIG' } }));
          if (text)
            for (const x of text.match(/[\s\S]{1,7}/g)) ev({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: x } });
          if (input)
            for (const x of JSON.stringify(input).match(/[\s\S]{1,9}/g))
              ev({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: x } });
          ev({ type: 'content_block_stop', index });
        });
        ev({ type: 'message_delta', delta: { stop_reason: n.some(c => c.input) ? 'tool_use' : 'end_turn' } });
        ev({ type: 'message_stop' });
        return s.end();
      }
      J({
        content: [
          { type: 'thinking', thinking: '…' },
          { type: 'text', text: answer },
        ],
      });
    });
  })
  .listen(9923);
t('clé mal formée refusée', await fails(A('claude/key', { key: 'abc', model: 'claude-sonnet-5-6' }), /ressemble/));
t('clé refusée par Claude', await fails(A('claude/key', { key: 'sk-ant-' + 'z'.repeat(40), model: 'claude-sonnet-5-6' }), /refuse/));
await A('claude/key', { key: 'sk-ant-' + 'k'.repeat(40), model: 'claude-sonnet-5-6' });
const g = await A('claude/comment', { date: D[2] });
t('commentaire rédigé', g.body.resume === 'Séance solide.' && g.body.texte === 'Tu as tenu.' && g.body.conseil === 'Repose-toi.');
const rq = seen.at(-1);
t(
  'en-têtes et corps attendus',
  rq.h['anthropic-version'] === '2026-10-21' &&
    JSON.parse(rq.b).model === 'claude-sonnet-5-6' &&
    !/temperature/.test(rq.b) &&
    !JSON.stringify(await A('state')).includes('kkkk') &&
    !JSON.stringify(await A('export')).includes('kkkk'),
);
const line = i => `${add(today, i)} | Footing | ${6 + (i % 3)} km facile à 5:20-5:50`,
  PLAN = [1, 3, 5, 8, 10, 12].map(line).join('\n') + `\n${add(today, 14)} | 10 km | 10 km à 4:30`;
{
  const old = answer;
  answer = 'EXPLICATION : Un plan court et facile.\n\n' + PLAN + '\n\nBonne route !';
  await A('claude/plan', { goal: '10k', date: add(today, 14), target: 2700, days: 3, km: 30, more: 'Jamais le mercredi' });
  answer = old;
  const s1 = await A('state'),
    d1 = await A('draft'),
    q1 = JSON.parse(seen.at(-1).b);
  t(
    'plan écrit avec la clé, gardé en brouillon',
    s1.draft.n === 7 && s1.draft.note === 'Un plan court et facile.' && !s1.draft.text && d1.text.split('\n').length === 7,
  );
  t(
    'la demande contient objectif, contraintes et forme',
    /10 km/.test(q1.messages[0].content) &&
      /mercredi/.test(q1.messages[0].content) &&
      /Volume des 8/.test(q1.messages[0].content) &&
      /EXPLICATION/.test(q1.system),
  );
  t('un plan illisible est refusé', await fails(A('claude/plan', { goal: 'forme', days: 3 }), /inutilisable/));
  t('le plan en cours ne change pas', s1.workouts.length === (await A('state')).workouts.length);
  await A('draft/delete', {});
  t('brouillon écarté', !(await A('state')).draft);
}
console.log('Discussion');
{
  const ask = JAR => async body => {
    const r = await fetch(B + '/api/chat', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { Origin: B, 'Content-Type': 'application/json', Cookie: JAR },
      }),
      x = await r.text();
    if (!r.ok) return { e: JSON.parse(x).error };
    const L = x
      .trim()
      .split('\n\n')
      .map(l => JSON.parse(l.slice(5)));
    return { t: L.map(l => l.t || '').join(''), s: L.filter(l => l.s).map(l => l.s), ok: L.at(-1).ok, e: L.find(l => l.e)?.e };
  };
  const say = ask(A.cookie()),
    s0 = await A('state'),
    nx = s0.workouts.find(w => w.date > today && w.kind !== 'C' && !w.skipped);
  flow = [
    [
      { type: 'thinking', thinking: 'Voyons.' },
      { type: 'text', text: 'Je te propose plus léger.' },
      { type: 'tool_use', id: 't1', name: 'proposer_modification', input: { date: nx.date, action: 'repos', raison: 'Fatigue.' } },
    ],
    [{ type: 'text', text: 'À toi de valider.' }],
  ];
  const n0 = seen.length,
    r1 = await say({ text: 'Je suis fatigué, on allège ?', day: D[2] }),
    [q1, q2] = seen.slice(n0).map(x => JSON.parse(x.b)),
    s1 = await A('state');
  t(
    'réponse au fil de l’eau, avec état',
    r1.ok === 1 && r1.t === 'Je te propose plus léger.\n\nÀ toi de valider.' && /changement/.test(r1.s[0]),
  );
  t(
    'proposition créée, plan inchangé',
    s1.proposals.some(p => p.date === nx.date && p.action === 'repos') && !s1.workouts.find(w => w.id === nx.id).skipped,
  );
  t(
    'Claude reçoit la séance et la forme',
    /La séance dont vous parlez/.test(q1.system[1].text) &&
      /Volume des 8/.test(q1.system[1].text) &&
      q1.messages.at(-1).content.includes(D[2]),
  );
  t(
    'réflexion et résultat rendus au tour suivant',
    q2.messages.at(-2).content[0].signature === 'SIG' &&
      q2.messages.at(-2).content[2].input.action === 'repos' &&
      q2.messages.at(-1).content[0].tool_use_id === 't1' &&
      !q2.messages.at(-1).content[0].is_error,
  );
  t('discussion enregistrée', s1.chat.length === 2 && s1.chat[1].role === 'assistant' && s1.chat[1].day === D[2]);
  await say({ text: 'Et demain ?' });
  const q3 = JSON.parse(seen.at(-1).b).messages;
  t(
    'la suite garde le fil, tours alternés',
    q3.length === 3 && q3.map(m => m.role).join() === 'user,assistant,user' && /générale/.test(q3[2].content),
  );
  flow = ['coupe'];
  const r4 = await say({ text: 'Allô ?' });
  t('réponse coupée : erreur claire, message non gardé', /coupée/.test(r4.e) && (await A('state')).chat.length === 4);
  t('sans clé : refus', /clé API/.test((await ask(Z.cookie())({ text: 'x' })).e) && !(await Z('state')).chat.length);
  t('message vide refusé', /Écris/.test((await say({ text: ' ' })).e));
  t('dans l’export', (await A('export')).chat.length === 4);
  await A('chat/clear', {});
  t('discussion effacée', !(await A('state')).chat.length);
}
console.log('Notifications');
const rx = crypto.createECDH('prime256v1');
rx.generateKeys();
const auth = crypto.randomBytes(16);
let got = [],
  code = 201;
const ps = http
  .createServer((q, s) => {
    const L = [];
    q.on('data', c => L.push(c)).on('end', () => {
      got.push({ h: q.headers, b: Buffer.concat(L) });
      s.writeHead(code);
      s.end();
    });
  })
  .listen(9924);
const sub = {
  endpoint: 'http://127.0.0.1:9924/x',
  keys: { p256dh: rx.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
};
t('adresse de notification étrangère refusée', await fails(A('push/on', { sub: { ...sub, endpoint: 'https://pirate.com/x' } })));
const vk = (await A('push/key')).key;
await A('push/on', { sub });
t('envoi de test', (await A('push/test', {})).sent === 1);
const dec = b => JSON.parse(ece.decrypt(b, { version: 'aes128gcm', privateKey: rx, authSecret: auth }).toString());
t('message déchiffré par l’appareil', dec(got[0].b).title === 'Foulée' && got[0].h['content-encoding'] === 'aes128gcm');
const [, jwt, kk] = got[0].h.authorization.match(/^vapid t=(.+), k=(.+)$/),
  [h1, p1_, sg] = jwt.split('.');
const raw65 = Buffer.from(kk, 'base64url');
const pk = crypto.createPublicKey({
  key: { kty: 'EC', crv: 'P-256', x: raw65.subarray(1, 33).toString('base64url'), y: raw65.subarray(33).toString('base64url') },
  format: 'jwk',
});
t(
  'signature du serveur valide',
  kk === vk &&
    crypto.verify('sha256', Buffer.from(h1 + '.' + p1_), { key: pk, dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url')) &&
    JSON.parse(Buffer.from(p1_, 'base64url')).aud === 'http://127.0.0.1:9924',
);
console.log('Passage en arrière-plan');
await fetch(M + '/_set?run=9.5');
got = [];
await A('prefs', { notif: { heure: 12, matin: true, bilan: true, semaine: true, claude: true }, tz: 'Europe/Paris' });
const cron = () => fetch(B + '/cdn-cgi/handler/scheduled?cron=*+*+*+*+*').then(r => r.text());
await cron();
t('rien avant l’heure', got.length === 0);
const sql = async q =>
  (await import('node:child_process'))
    .execFileSync('npx', ['wrangler', 'd1', 'execute', 'foulee', '--local', '--json', '--command', q], {
      cwd: new URL('../..', import.meta.url).pathname,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    .toString();
// Une douleur signalée : le coach doit proposer de lever le pied, une seule fois.
await A('feel', { pain: true, today });
await sql('UPDATE jobs SET next=1');
await sql('UPDATE coros SET synced=synced-7200');
await cron();
await new Promise(r => setTimeout(r, 1500));
const msgs = got.map(x => dec(x.b));
console.log(msgs);
t(
  'nouvelle sortie relevée, commentée et annoncée',
  msgs.some(m => m.tag === 'seance' && m.body === 'Séance solide.'),
);
s = await A('state');
t(
  'commentaire de la sortie du jour',
  s.comments.some(c => c.k === 'j:' + s.runs.at(-1).date && c.src === 'cle'),
);
t('proposition du coach annoncée une fois', msgs.filter(m => m.tag === 'coach' && m.url === '/#jour/coach').length === 1);
await sql('UPDATE jobs SET next=1');
const L0 = got.length;
await cron();
await new Promise(r => setTimeout(r, 1000));
t('pas de doublon', got.length === L0);
code = 410;
await A('push/test', {});
t('appareil disparu oublié', (await A('state')).push === 0);
console.log('Étape au bouton Lap et itinéraires');
{
  const w0 = (await A('state')).workouts.find(w => w.date > add(today, 1) && !w.skipped && w.watch !== 'unsure'),
    steps = [
      { t: 'warm', m: 3000, p: null, hr: null, lap: true },
      { t: 'work', m: 5000, p: [230, 240], hr: null },
    ];
  await A('workouts/save', { workout: { ...w0, steps, kind: 'Q', km: 8, sec: 2400 } });
  await A('coros/push', { id: w0.id, today });
  const sent = (await (await fetch(M + '/_log')).json()).at(-1)[1].course.sections;
  t('échauffement libre envoyé à COROS', sent[0].targetType === 4 && !('targetValue' in sent[0]) && sent[1].targetValue === 5000);
  const R = await import('../../public/lib/route.js'),
    L = Array.from({ length: 80 }, (_, i) => R.toward([45.7448, 4.2275], i * 4.5, 900)),
    route = {
      name: 'Tour du stade',
      mode: 'boucle',
      start: { label: 'Stade', lat: 45.7448, lon: 4.2275 },
      via: [],
      line: R.encode(L),
      alt: [340, 352, 341],
    };
  const { id } = await A('routes', { route });
  let q = (await A('state')).routes[0];
  t(
    'itinéraire enregistré, distance et D+ recalculés',
    q.id === id && Math.abs(q.km - R.length(L) / 1000) < 0.02 && q.up === 12 && !q.line && q.thumb,
  );
  await A('routes', { id, route: { ...route, name: 'Stade' } });
  q = (await A('route?id=' + id)).route;
  t('itinéraire renommé et relu', q.name === 'Stade' && q.line === route.line && q.alt.length === 3);
  t('tracé illisible refusé', await fails(A('routes', { route: { ...route, line: '\u0001' } })));
  t('itinéraire privé', (await fails(Z('route?id=' + id), /introuvable/)) && (await fails(Z('routes', { id, route }), /introuvable/)));
  await A('coros/route', { id });
  const up = (await (await fetch(M + '/_log')).json()).at(-1);
  t(
    'itinéraire envoyé à COROS',
    up[0] === 'route' && up[1].routeName === 'Stade' && up[1].fileName === 'stade.gpx' && (await A('state')).routes[0].sent > 0,
  );
  await A('workouts/save', { workout: { ...w0, steps, kind: 'Q', km: 8, sec: 2400, route: id } });
  t('itinéraire lié à la séance', (await A('state')).workouts.find(w => w.id === w0.id).route === id);
  await A('prefs', { places: [{ id: 'm1', name: 'Maison', label: '1 rue du Stade, Feurs', lat: 45.74, lon: 4.22 }] });
  t('adresse favorite', (await A('state')).user.profile.places[0].name === 'Maison');
  t('favori incorrect refusé', await fails(A('prefs', { places: [{ id: 'm1', name: '', label: '', lat: 95, lon: 0 }] })));
  t('itinéraires dans l’export', (await A('export')).routes.length === 1);
  await A('routes', { id, route: { ...route, name: 'Stade', zone: [500, 1500], note: 'Zone plate' } });
  q = (await A('state')).routes[0];
  t('zone des efforts gardée, à renvoyer après modification', q.zone[1] === 1500 && q.note === 'Zone plate' && !q.sent);
  const both = await A('coros/push', { id: w0.id, today });
  const end = (await (await fetch(M + '/_log')).json()).slice(-2).map(x => x[0]);
  t('la séance emporte son itinéraire', both.route === true && end[1] === 'route' && (await A('state')).routes[0].sent > 0);
  t('déjà envoyé : pas de deuxième envoi', !(await A('coros/push', { id: w0.id, today })).route);
  await A('routes/delete', { id });
  t('itinéraire supprimé', (await A('state')).routes.length === 0);
}
console.log('Suivi du groupe');
{
  const P = (await A('people')).people,
    z = P.find(p => p.email === 'z@x.fr');
  t('rien de partagé par défaut', !z.partage && (await fails(A('people/view?id=' + z.id), /ne partage pas/)));
  t(
    'réservé à l’administrateur',
    (await fails(Z('people'), /Réservé/)) &&
      (await fails(Z('people/view?id=' + P[0].id), /Réservé/)) &&
      (await fails(Z('people/ask', { id: P[0].id }), /Réservé/)),
  );
  await A('people/ask', { id: z.id });
  let zs = await Z('state');
  t('demande visible chez le membre', zs.user.profile.demande > 0 && zs.user.host === P[0].name);
  t(
    'un membre ne peut pas être forcé par les réglages',
    !(await Z('prefs', { partage: { plan: true, forme: true } }).then(() => Z('state'))).user.profile.partage,
  );
  await Z('plans', mk('Plan Z'));
  await Z('feel', { pain: true, legs: 1, today });
  await Z('partage', { plan: true });
  const v = await A('people/view?id=' + z.id),
    txt = JSON.stringify(v);
  t('plan partagé, forme non', v.plan.name && v.workouts.length > 0 && !v.forme && v.volume.length === 8);
  t('ni ressenti, ni FC, ni notes, ni adresse', !/feel|pain|"hr"|rpe|"note"|places|email/.test(txt));
  zs = await Z('state');
  t('demande effacée, consultation notée', !zs.user.profile.demande && zs.user.profile.partage.vu > 0);
  await Z('partage', { plan: true, forme: true });
  t('forme partagée', !!(await A('people/view?id=' + z.id)).forme);
  await Z('partage', {});
  t('partage arrêté : accès coupé', await fails(A('people/view?id=' + z.id), /ne partage pas/));
}
console.log('Coach');
{
  const st = await A('state'),
    p = st.plans.find(x => x.active);
  t('date du plan connue', p.created > 1e9);
  await A('plans/update', { id: p.id, meta: { coach: { log: [], no: { 'x:1': today } } }, workouts: [] });
  const q = (await A('state')).plans.find(x => x.id === p.id);
  t('mémoire du coach gardée avec le plan', q.coach.no['x:1'] === today && q.name === p.name);
}
console.log('Partage et compte');
const sh = await A('shares', { plan: { foulee: 1, name: 'P', workouts: [] } });
t('plan partagé lisible par un membre', (await Z('share?c=' + sh.link.split('=')[1])).plan.name === 'P');
t(
  'chaussure enregistrée',
  (await A('runs/shoe', { ids: [s.runs.at(-1).id], shoe: 's1' })).ok && (await A('state')).runs.at(-1).meta.shoe === 's1',
);
t(
  'réglage incorrect refusé',
  (await fails(A('prefs', { crit: 'n’importe' }))) && (await fails(A('prefs', { city: { n: 'x', lat: 200, lon: 0 } }))),
);
await A('prefs', {
  shoes: [{ id: 's1', name: 'Pegasus', km0: 120, max: 800, since: today, use: ['E'] }],
  city: { n: 'Lyon', lat: 45.7, lon: 4.8 },
});
t('chaussures et ville', (await A('state')).user.profile.shoes[0].name === 'Pegasus');
await Z('account/delete', { key });
t(
  'compte supprimé',
  (
    await sql(
      "SELECT (SELECT COUNT(*) FROM plans p JOIN users u ON u.id=p.user_id WHERE u.email='z@x.fr') n, (SELECT COUNT(*) FROM users) u",
    )
  ).includes('"u": 1'),
);
{
  console.log('Garmin');
  const G = 'http://127.0.0.1:9912',
    KEY = 'cle-garmin-de-test-123',
    L = user(),
    gset = async q => (await fetch(G + '/_set?' + q)).json();
  await L('signup', { email: 'l@x.fr', name: 'Lea', key, code: (await A('invite', {})).link.split('=')[1], consent: true });
  t('accord sur le risque obligatoire', await fails(L('garmin/connect', { key: KEY, consent: true }), /accords/));
  t('clé refusée par Garmin', await fails(L('garmin/connect', { key: 'mauvaise-cle-123', consent: true, risk: true }), /refuse cette clé/));
  t('clé illisible', await fails(L('garmin/connect', { key: 'a b', consent: true, risk: true }), /illisible/));
  t(
    'COROS déjà reliée : pas de Garmin',
    await fails(A('garmin/connect', { key: KEY, consent: true, risk: true }), /Déconnecte d'abord COROS/),
  );
  await L('garmin/connect', { key: '  ' + KEY + '\n', consent: true, risk: true });
  let gs = await L('state');
  t('Garmin reliée, COROS non', gs.garmin && !gs.coros && !gs.garmin.full);
  t('Garmin reliée : pas de COROS', await fails(L('coros/connect', { consent: true }), /Déconnecte d'abord Garmin/));
  t('la clé est chiffrée dans la base', !(await sql('SELECT data FROM garmin')).includes(KEY));
  t('la clé ne revient jamais au navigateur', !JSON.stringify(g).includes(KEY) && !JSON.stringify(await L('export')).includes(KEY));
  await L('garmin/sync', { today });
  gs = await L('state');
  const G0 = gs.runs.length;
  t(
    'un an de sorties Garmin',
    G0 === 100 && gs.runs.every(r => r.source === 'garmin' && r.id.startsWith('gar-') && r.km > 0 && r.hrmax === 171),
  );
  t('tapis et trail reconnus', gs.runs.some(r => r.sport === 101) && gs.runs.some(r => r.sport === 102));
  t('cadence et charge gardées', gs.runs[0].meta.cad === 172 && gs.runs[0].meta.load === 96 && gs.runs[0].meta.stride === 1.19);
  const d1 = gs.daily[add(today, -1)];
  t('sommeil, VFC, repos et VO2max', d1.rhr === 47 && d1.sleepMin === 450 && d1.hrv === 62 && d1.hrvState === 'ok' && d1.vo2 === 51.3);
  t('seuil et VO2max au profil', gs.user.profile.garmin.lthr === 172 && gs.user.profile.garmin.vo2max === 51.3);
  t('pas de verrou ni d’erreur', gs.garmin.full === 1 && !gs.garmin.error);
  let more = true,
    k = 0;
  while (more && k < 80) ((more = (await L('garmin/laps', { today })).more), k++);
  gs = await L('state');
  const recent = gs.runs.filter(r => r.date >= add(today, -90)),
    laps = JSON.parse(recent.at(-1).laps);
  t('tours lus dans les fichiers .FIT', recent.every(r => r.laps) && laps.length > 5 && laps[0][0] === 1000 && laps[0][2] === 148);
  await L('plans', mk('Garmin'));
  t('pas d’envoi vers la montre COROS', await fails(L('coros/push', { id: (await L('state')).workouts[0].id, today }), /COROS/));
  await gset('expire=1');
  await gset('run=12');
  await sql('UPDATE garmin SET synced=1, full=1');
  await L('garmin/sync', { today });
  gs = await L('state');
  t('jeton expiré renouvelé, nouvelle sortie là', gs.runs.length === G0 + 1 && !gs.garmin.error);
  await gset('drop=7000001');
  await sql('UPDATE garmin SET synced=1');
  await L('garmin/sync', { today });
  t('sortie supprimée chez Garmin retirée', !(await L('state')).runs.some(r => r.id === 'gar-7000001'));
  await gset('deny=1');
  await sql('UPDATE garmin SET synced=1');
  await L('garmin/sync', { today });
  t('santé refusée : les sorties passent quand même', !(await L('state')).garmin.error);
  await gset('deny=0');
  await gset('revoke=1');
  await sql('UPDATE garmin SET synced=1');
  t('clé supprimée chez Garmin', await fails(L('garmin/sync', { today }), /refuse cette clé/));
  gs = await L('state');
  t('demande une nouvelle clé, garde les sorties', gs.garmin.error === 'reconnect' && gs.runs.length >= G0);
  await gset('revoke=0');
  await L('garmin/connect', { key: KEY, consent: true, risk: true });
  t('nouvelle clé : erreur effacée', !(await L('state')).garmin.error);
  await L('garmin/disconnect', { erase: true });
  gs = await L('state');
  t('déconnexion avec effacement', !gs.garmin && gs.runs.length === 0 && !gs.user.profile.garmin && gs.plans.length === 1);
  await L('garmin/connect', { key: KEY, consent: true, risk: true });
  await L('account/delete', { key });
  t('compte supprimé : la clé aussi', (await sql('SELECT COUNT(*) n FROM garmin')).includes('"n": 0'));
}
console.log(ok, 'vérifications réussies');
fake.close();
ps.close();
process.exit(0);
