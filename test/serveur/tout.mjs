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
    const at = o.at || f.at;
    const r = await fetch(B + '/api/' + path, {
      redirect: 'manual',
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: { Cookie: ck, Origin: B, 'Content-Type': 'application/json', ...(at ? { 'X-Athlete': at } : {}) },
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
  'ancien protocole : 13 outils annotés',
  tools.length === 13 &&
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
t('nouveau protocole : outils', l2.tools.length === 13);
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
console.log('Coach');
const line = i => `${add(today, i)} | Footing | ${6 + (i % 3)} km facile à 5:20-5:50`,
  PLAN = [1, 3, 5, 8, 10, 12].map(line).join('\n') + `\n${add(today, 14)} | 10 km | 10 km à 4:30`,
  URL_ = 'https://api.anthropic.com/v1/claude_code/routines/trig_01TESTTEST/fire',
  TOK = 'sk-ant-oat01-' + 'j'.repeat(40);
let fires = [],
  code_ = 200;
const fake = http
  .createServer((q, s) => {
    q.resume().on('end', () => {
      fires.push({ u: q.url, h: q.headers });
      const c = q.headers.authorization === 'Bearer ' + TOK ? code_ : 401;
      s.writeHead(c, { 'Content-Type': 'application/json', ...(c === 429 ? { 'Retry-After': '1200' } : {}) });
      s.end('{"type":"routine_fire"}');
    });
  })
  .listen(9923);
{
  // Nouvelle liaison, comme une personne qui relie Claude de nouveau.
  saved = {};
  tr = new T1(new URL(B + '/mcp'), { authProvider: provider });
  c = new C1({ name: 'test', version: '1' });
  await c.connect(tr).catch(() => {});
  const id = (await fetch(goTo, { redirect: 'manual' })).headers.get('location').split('=')[1];
  await tr.finishAuth(new URL((await A('claude/approve', { id, ok: true })).url).searchParams.get('code'));
  tr = new T1(new URL(B + '/mcp'), { authProvider: provider });
  c = new C1({ name: 'test', version: '1' });
  await c.connect(tr);
  t('adresse étrangère refusée', await fails(A('claude/hook', { url: 'https://pirate.com/v1/x/fire', token: TOK }), /adresse/));
  t('sans connecteur : refus', await fails(Z('claude/hook', { url: URL_, token: TOK }), /connecteur/));
  t(
    'mauvais jeton refusé, rien gardé',
    (await fails(A('claude/hook', { url: URL_, token: 'sk-ant-oat01-' + 'z'.repeat(40) }), /jeton/)) &&
      !(await A('state')).claude.coach &&
      !(await A('state')).chat.length,
  );
  await A('claude/hook', { url: `curl -X POST ${URL_} \\`, token: `Bearer ${TOK}` });
  let s1 = await A('state');
  t(
    'activé, premier message parti',
    s1.claude.coach && s1.asks.length === 1 && s1.chat.length === 1 && fires.at(-1).u === '/v1/claude_code/routines/trig_01TESTTEST/fire',
  );
  t('jeton jamais rendu', !JSON.stringify(s1).includes('jjjj') && !JSON.stringify(await A('export')).includes('jjjj'));
  r = await call('demandes_du_coach');
  t(
    'Claude reçoit la demande et la forme',
    /répondre à son dernier message/.test(r.t) && /Bonjour coach/.test(r.t) && /Volume des 8/.test(r.t),
  );
  t('un second réveil ne la reprend pas', /Aucune demande/.test((await call('demandes_du_coach')).t));
  r = await call('repondre', { demande: s1.asks[0].id, texte: 'Bonjour ! Tu es en forme.' });
  s1 = await A('state');
  t(
    'réponse visible, demande close',
    !r.e && !s1.asks.length && s1.chat[1].role === 'assistant' && s1.chat[1].text === 'Bonjour ! Tu es en forme.',
  );
  t('pas de double réponse', (await call('repondre', { demande: 1, texte: 'x' })).e);
  await A('chat', { text: 'Pourquoi cette note ?', day: D[2] });
  await A('claude/comment', { date: D[2] });
  const n = fires.length;
  await A('claude/comment', { date: D[2] });
  t('même demande : un seul réveil', fires.length === n && (await A('asks')).asks.length === 2);
  r = await call('demandes_du_coach');
  t(
    'séance jointe une seule fois, deux demandes',
    r.t.split('Tours (distance').length === 2 && /commenter_seance avec date=/.test(r.t) && /La séance dont on parle/.test(r.t),
  );
  await call('commenter_seance', { date: D[2], resume: 'Séance solide.', commentaire: 'Tu as tenu.' });
  let q0 = (await A('asks')).asks;
  t('commentaire : sa demande se ferme', q0.length === 1 && q0[0].kind === 'chat' && q0[0].taken);
  await A('asks/retry', {});
  t('relance : de nouveau disponible', /Pourquoi cette note/.test((await call('demandes_du_coach')).t));
  await A('asks/cancel', { id: q0[0].id });
  t('annulée avec son message', !(await A('asks')).asks.length && (await A('state')).chat.length === 2);
  await A('claude/plan', { goal: '10k', date: add(today, 14), target: 2700, days: 3, km: 30, more: 'Jamais le mercredi' });
  r = await call('demandes_du_coach');
  t('plan demandé avec ses contraintes', /mercredi/.test(r.t) && /AAAA-MM-JJ/.test(r.t) && /10 % de plus/.test(r.t));
  r = await call('creer_plan', { nom: 'Mon 10', objectif: '10k', date_course: add(today, 14), explication: 'Court.', seances: PLAN });
  s1 = await A('state');
  t('plan déposé, demande close', !r.e && s1.draft.n === 7 && !s1.asks.length);
  await A('draft/delete', {});
  code_ = 429;
  t(
    'limite de l’abonnement : message clair, rien de perdu',
    (await fails(A('chat', { text: 'Allô ?' }), /20 min/)) && (await A('state')).chat.length === 2,
  );
  code_ = 404;
  t(
    'tâche supprimée : signalé',
    (await fails(A('chat', { text: 'Allô ?' }), /n’existe plus/)) && /n’existe plus/.test((await A('state')).claude.coach.error),
  );
  code_ = 200;
  await A('chat', { text: 'Et là ?' });
  t('erreur effacée au retour', !(await A('state')).claude.coach.error);
  t('sans coach : refus', (await fails(Z('chat', { text: 'x' }), /Active/)) && !(await Z('state')).chat.length);
  t('message vide refusé', await fails(A('chat', { text: ' ' }), /manquant/));
  await A('chat/clear', {});
  t('discussion effacée', !(await A('state')).chat.length && !(await A('state')).asks.length);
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
  'nouvelle sortie relevée et annoncée',
  msgs.some(m => m.tag === 'seance'),
);
s = await A('state');
t(
  'avis demandé au coach pour la sortie du jour',
  s.asks.some(a => a.kind === 'comment' && a.k === s.runs.at(-1).date),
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
console.log('Plusieurs activités par jour');
{
  let q = await A('state');
  const nx = q.workouts.filter(w => w.date > today && !w.skipped && w.kind !== 'C'),
    a = nx[0],
    b = nx[1],
    now_ = async () => (await A('state')).workouts,
    slot = async w => (await now_()).find(x => x.id === w.id);
  await A('workouts/move', { id: b.id, date: a.date, add: true });
  let W = (await now_()).filter(w => w.date === a.date);
  t('deux séances le même jour', W.length === 2);
  await A('coros/push', { id: a.id, today });
  await A('coros/push', { id: b.id, today });
  t('les deux sur la montre, chacune la sienne', (await slot(a)).watch === 'ok' && (await slot(b)).watch === 'ok');
  await A('coros/push', { id: a.id, today });
  t('renvoi : mise à jour, l’autre intacte', (await slot(a)).watch === 'ok' && (await slot(b)).watch === 'ok');
  await A('workouts/move', { id: b.id, date: b.date });
  q = await A('state');
  t(
    'déplacée : son ancien envoi est signalé',
    q.strays.some(s => s.date === a.date && s.title === b.title && s.id) || q.workouts.some(w => w.date === a.date && w.watch === 'other'),
  );
  for (const s of q.strays) await A('coros/forget', { date: s.date, slot: s.id });
  t('envoi oublié un par un', !(await A('state')).strays.length && (await slot(a)).watch === 'ok');
  t(
    'autres sports relevés',
    q.others
      .map(o => o.kind)
      .sort()
      .join() === 'natation,renfo,tri,velo' &&
      q.others.find(o => o.kind === 'velo').km === 32.18 &&
      !q.runs.some(r => r.name === 'Salle'),
  );
  // Vélo, natation, triathlon
  for (let i = 0; i < 40 && (await A('coros/laps', { today })).more; i++);
  q = await A('state');
  const vel = q.others.find(o => o.kind === 'velo'),
    tri = q.others.find(o => o.kind === 'tri');
  t(
    'vélo : puissance, FTP déduite, tours',
    vel.meta.np === 240 && vel.meta.ftp === 300 && vel.meta.laps.length === 8 && vel.meta.up === 320,
  );
  t(
    'natation : séries regroupées',
    q.others
      .find(o => o.kind === 'natation')
      .meta.laps.map(l => l[0])
      .join() === '250,250,250',
  );
  t(
    'triathlon : trois parties, la course rejoint les courses',
    tri.meta.segs.length === 3 && q.runs.some(r => r.of === tri.id && r.km === 10),
  );
  t('FC au seuil retrouvée dans l’historique quand le résumé l’omet', q.user.profile.coros.lthr > 90);
  const step = { t: 'work', s: 480, p: null, f: [95, 100], hr: null },
    V = {
      date: add(today, 4),
      sport: 'velo',
      ht: true,
      kind: 'Q',
      title: 'Seuil',
      why: '',
      km: 25,
      sec: 3300,
      steps: [
        { t: 'warm', s: 900, f: [50, 65] },
        { rep: 4, sets: [step, { t: 'rec', s: 240, f: [45, 55] }] },
      ],
    },
    { id: vid } = await A('workouts', { workout: V }),
    { id: nid } = await A('workouts', {
      workout: {
        date: add(today, 4),
        sport: 'natation',
        kind: 'E',
        title: 'Nage',
        km: 1,
        sec: 1200,
        steps: [{ t: 'easy', m: 1000, p: [1100, 1140] }],
      },
    });
  q = await A('state');
  t(
    'séances de vélo et de natation à part de la course',
    q.cross.length === 2 && !q.workouts.some(w => w.sport) && q.cross.find(w => w.id === vid).ht,
  );
  await A('coros/push', { id: vid, today });
  t('vélo envoyé', (await A('state')).cross.find(w => w.id === vid).watch === 'ok');
  t('natation refusée par COROS, dit clairement', await fails(A('coros/push', { id: nid, today }), /natation/));
  await A('prefs', { ftp: 280, css: 105, lthrv: 160, watts: true });
  t('FTP changée : envoi à refaire', (await A('state')).cross.find(w => w.id === vid).watch === 'stale');
  await A('workouts/save', { workout: { ...V, id: vid, steps: [{ t: 'work', s: 600, f: [107, 107], w: [300, 300] }] } });
  t('watts exacts gardés', (await A('state')).cross.find(w => w.id === vid).steps[0].w.join() === '300,300');
  await A('workouts/save', { workout: { ...V, id: vid } });
  t('repère absurde refusé', await fails(A('prefs', { ftp: 5000 })));
  t('étape absurde refusée', await fails(A('workouts', { workout: { ...V, steps: [{ t: 'work', s: 60, f: [5, 900] }] } })));
  await A('prefs', { ftp: null, css: null, lthrv: null, watts: null });
  r = await call('voir_plan', {});
  t('Claude voit le vélo et la natation', /home trainer/.test(r.t) && /natation/.test(r.t) && !/undefined|NaN/.test(r.t));
  r = await call('voir_seance', { date: tri.date });
  t('Claude lit le triathlon', /Enchaînement/.test(r.t) && /natation 1.500 m/.test(r.t));
  r = await call('proposer_modification', {
    date: add(today, 4),
    action: 'remplacer',
    seance: 'Seuil',
    titre: 'Home trainer : sweet spot',
    etapes: '15 min échauffement + 3 x 10 min à 88-94 % récup 4 min',
    raison: 'Moins dur',
  });
  t('Claude propose du vélo', /sweet spot/i.test(r.t) && /W, sweet spot/.test(r.t));
  q = await A('state');
  await A('proposals', { id: q.proposals.find(p => p.raison === 'Moins dur').id, ok: true });
  t('acceptée : elle reste du home trainer', (await A('state')).cross.find(w => w.id === vid).ht === true);
  t('un autre compte ne lit pas ces détails', !(await Z('state')).others.length);
  for (const i of [vid, nid]) await A('workouts/delete', { id: i });
  for (const x of (await A('state')).strays) await A('coros/forget', { date: x.date, slot: x.id });
  // Renforcement
  const G1 = { title: 'Gainage', items: [{ n: 'Planche', sets: 3, s: 45, rest: 30 }] };
  const d1 = add(today, 1);
  const { ids } = await A('gym/save', { session: G1, dates: [d1, add(today, 8)] });
  q = await A('state');
  t('renfo répété sur deux semaines', ids.length === 2 && q.gym.length === 2 && q.gym[0].min > 0);
  await A('gym/save', { session: { ...q.gym[0], done: { at: 1, sec: 900, rpe: 6 }, note: 'Dur' } });
  t('séance validée', (await A('state')).gym[0].done.rpe === 6);
  await A('gym/save', { session: G1, model: true });
  t('modèle gardé à part', (await A('state')).models.length === 1 && (await A('state')).gym.length === 2);
  t('séance vide refusée', await fails(A('gym/save', { session: { title: 'x', items: [] }, dates: [d1] }), /exercice/));
  t('la séance d’un autre est intouchable', await fails(Z('gym/save', { session: { ...q.gym[0] } }), /introuvable/));
  await Z('gym/delete', { id: ids[0] });
  t('ni effaçable', (await A('state')).gym.length === 2);
  // Claude
  r = await call('voir_plan', {});
  t('Claude voit le renfo dans le plan', /renforcement « Gainage »/.test(r.t));
  r = await call('proposer_renfo', {
    date: d1,
    titre: 'Hanches',
    exercices: 'Pont fessier 3 x 15, repos 30 s\nTruc 12 bidule',
    raison: 'Stabilité.',
  });
  t('exercice illisible refusé', r.e && /bidule/.test(r.t));
  await call('proposer_renfo', { date: d1, titre: 'Hanches', exercices: 'Pont fessier 3 x 15, repos 30 s', raison: 'Stabilité.' });
  let pr = (await A('state')).proposals.find(p => p.action === 'renfo');
  await A('proposals', { id: pr.id, ok: true });
  t(
    'renfo proposé puis accepté',
    (await A('state')).gym.some(g => g.title === 'Hanches' && g.date === d1),
  );
  await A('workouts/move', { id: b.id, date: a.date, add: true });
  r = await call('proposer_modification', { date: a.date, action: 'repos', raison: 'Fatigue.' });
  t('deux séances : Claude doit préciser laquelle', r.e && /Précise/.test(r.t));
  await call('proposer_modification', { date: a.date, action: 'repos', raison: 'Fatigue.', seance: b.title });
  await call('proposer_modification', {
    date: a.date,
    action: 'ajouter',
    raison: 'Volume.',
    titre: 'Footing du soir',
    etapes: '5 km facile à 5:30',
  });
  const ps = (await A('state')).proposals.filter(p => p.date === a.date);
  t('les deux propositions coexistent', ps.length === 2);
  for (const p of ps) await A('proposals', { id: p.id, ok: true });
  W = (await now_()).filter(w => w.date === a.date);
  t(
    'la bonne séance au repos, une autre ajoutée',
    W.length === 3 && W.find(w => w.id === b.id).skipped && !W.find(w => w.id === a.id).skipped,
  );
  await A('workouts/delete', { id: W.find(w => w.title === 'Footing du soir').id });
  await A('workouts/save', { workout: { ...W.find(w => w.id === b.id), date: b.date, skipped: false } });
  await A('gym/delete', { ids: (await A('state')).gym.map(g => g.id) });
}
console.log('Tracés');
{
  const raw = async (u, id) => {
      const r = await fetch(B + '/api/trace?id=' + id, { headers: { Cookie: u.cookie() } });
      return r.ok ? { n: (await r.arrayBuffer()).byteLength, c: r.headers.get('cache-control') } : { e: (await r.json()).error };
    },
    C = (await A('state')).runs.filter(r => r.source === 'coros'),
    good = C.find(r => !r.id.endsWith('9')),
    bad = C.find(r => r.id.endsWith('9')),
    f = await raw(A, good.id);

  t('fichier d’origine transmis, sans mise en cache', f.n > 50000 && /no-store/.test(f.c));
  t('adresse hors de COROS refusée', /inattendue/.test((await raw(A, bad.id)).e));
  t('la sortie d’un autre reste inaccessible', /introuvable/.test((await raw(Z, good.id)).e));
  t('liaison COROS intacte après une erreur', !(await A('state')).link?.error);
}
console.log('Suivi du groupe');
const mondayOf = d => add(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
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
  // Avis de coach pour un membre
  const zd = add(today, -1),
    ad = (await A('state')).runs.some(r => r.date === zd);
  await Z('import', {
    runs: [
      {
        id: 'z1',
        source: 'fichier',
        date: zd,
        start: Date.parse(zd + 'T08:00:00Z') / 1000,
        sport: 'run',
        name: 'Chez Zoe',
        km: 7.7,
        sec: 2772,
        hr: 141,
        hrmax: 160,
      },
    ],
  });
  t('avis : accord obligatoire', await fails(A('avis/ask', { id: z.id, date: zd }), /accord/));
  t('avis : réservé à qui gère', await fails(Z('avis/ask', { id: P[0].id, date: zd }), /Réservé/));
  await A('people/ask', { id: z.id, coach: true });
  t('accord demandé', (await Z('state')).user.profile.demandeCoach > 0);
  await Z('partage', { plan: true, forme: false, coach: true });
  const vz = await A('people/view?id=' + z.id);
  t('sorties à commenter listées', vz.shares.coach && vz.recent.days.some(x => x.d === zd && x.km === 7.7));
  t('avis : sortie nécessaire', await fails(A('avis/ask', { id: z.id, date: add(today, 3) }), /Aucune sortie/));
  await A('avis/ask', { id: z.id, date: zd });
  await A('chat', { text: 'Et moi, demain ?' });
  const m1 = await call('demandes_du_coach'),
    q1 = (await A('asks')).asks.find(x => x.kind === 'chat');
  t(
    'd’abord ses propres demandes, sans rien du membre',
    /Et moi, demain/.test(m1.t) && !/7,7 km|Zoe/.test(m1.t) && /autre personne/.test(m1.t),
  );
  await call('repondre', { demande: q1.id, texte: 'Footing.' });
  const m2 = await call('demandes_du_coach'),
    q2 = (await A('asks')).asks.find(x => x.kind === 'member');
  t(
    'puis le membre, et lui seul',
    /concerne Zoe, pas Ana/.test(m2.t) && /7,7 km/.test(m2.t) && /Plan Z/.test(m2.t) && !/« Trois »|Et moi|Footing\.|VO2max 55/.test(m2.t),
  );
  t('ni douleur, ni ressenti, ni sommeil', !/douleur signalée|jambes|sommeil|VFC/.test(m2.t));
  if (ad)
    t(
      'commenter_seance arrêté : mauvaise personne',
      /autre personne/.test((await call('commenter_seance', { date: zd, resume: 'x', commentaire: 'y' })).t),
    );
  t('mauvais prénom refusé', (await call('avis_membre', { demande: q2.id, prenom: 'Ana', resume: 'x', commentaire: 'y' })).e);
  await call('avis_membre', {
    demande: q2.id,
    prenom: 'Zoe',
    resume: 'Belle sortie.',
    commentaire: 'Tu es restée facile.',
    conseil: 'Continue.',
  });
  let as = await A('state');
  t(
    'brouillon chez Ana, rien chez Zoe',
    as.avis.length === 1 &&
      as.avis[0].name === 'Zoe' &&
      !as.asks.some(x => x.kind === 'member') &&
      !(await Z('state')).comments.some(c => c.k === 'j:' + zd) &&
      !as.comments.some(c => c.body.resume === 'Belle sortie.'),
  );
  t('un autre ne peut pas l’envoyer', await fails(Z('avis/send', { id: as.avis[0].id, resume: 'x', commentaire: 'y' }), /n’existe plus/));
  await A('avis/send', { id: as.avis[0].id, resume: 'Belle sortie !', commentaire: 'Corrigé.', conseil: '' });
  const zc = (await Z('state')).comments.find(c => c.k === 'j:' + zd);
  t(
    'envoyé corrigé, signé, au bon profil',
    zc.src === 'proche' &&
      zc.body.de === 'Ana' &&
      zc.body.texte === 'Corrigé.' &&
      !(await A('state')).avis.length &&
      !(await A('state')).comments.some(c => c.body.texte === 'Corrigé.'),
  );
  await A('avis/ask', { id: z.id, week: mondayOf(zd) });
  await Z('partage', { plan: true, coach: false });
  t(
    'accord retiré : la demande disparaît',
    !(await A('asks')).asks.some(x => x.kind === 'member') && (await fails(A('avis/ask', { id: z.id, date: zd }), /accord/)),
  );
  await A('chat/clear', {});
  await Z('partage', {});
  t('partage arrêté : accès coupé', await fails(A('people/view?id=' + z.id), /ne partage pas/));

  console.log('Personal coaching');
  const at = { at: z.id },
    codeOf = async r => (await Z('coaching/invite', { rights: r })).link.split('=')[1],
    all = { edit: true, forme: true, ressenti: true, claude: true };
  t('sans lien : rien', await fails(A('state', undefined, at), /ne partage plus/));
  const old = await codeOf({}),
    c1 = await codeOf({});
  t('un nouveau lien annule l’ancien', await fails(A('coaching/invite?c=' + old), /plus valable/));
  const left = +(await sql("SELECT MAX(expires)-unixepoch() n FROM codes WHERE kind LIKE 'coaching:%'")).match(/"n": (\d+)/)[1] / 86400;
  t('lien valable trois mois', left > 89 && left <= 90);
  const pv = await A('coaching/invite?c=' + c1);
  t('le lien dit qui invite, sans adresse', pv.name === 'Zoe' && !pv.rights.edit && !JSON.stringify(pv).includes('@'));
  t('pas son propre coach', await fails(Z('coaching/accept', { c: c1 }), /ton propre lien/));
  const N = user();
  t(
    'le lien d’un simple membre n’ouvre pas de compte',
    await fails(N('signup', { email: 'n@x.fr', name: 'Nina', key, code: c1, consent: true, coaching: true }), /demande une invitation/),
  );
  t(
    'un lien de coach n’est pas une invitation',
    await fails(N('signup', { email: 'n@x.fr', name: 'Nina', key, code: c1, consent: true }), /plus valable/),
  );
  await A('coaching/accept', { c: c1 });
  t('le lien sert une fois', await fails(A('coaching/accept', { c: c1 }), /plus valable/));
  t('chacun voit l’autre', (await A('state')).coaching.athletes[0].name === 'Zoe' && (await Z('state')).coaching.coaches[0].name === 'Ana');
  // Lecture seule
  await Z('feel', { pain: true, legs: 1, energy: 2, today });
  await Z('prefs', {
    places: [{ id: 'm', name: 'Maison', label: '1 rue Secrète', lat: 45, lon: 4 }],
    city: { n: 'Villesecrète', lat: 45, lon: 4 },
  });
  let zw = (await Z('state')).workouts.filter(w => w.date > today)[0];
  await Z('workouts/save', { workout: { ...zw, note: 'Note intime', rpe: 7 } });
  let v0 = await A('state', undefined, at);
  t(
    'le coach voit le plan et les séances',
    v0.as.name === 'Zoe' && v0.workouts.length > 5 && v0.runs.some(r => r.km === 7.7) && v0.user.name === 'Zoe',
  );
  t(
    'rien de privé : ressenti, notes, adresses, e-mail, ville, liaison',
    !/Secr|secr|intime|"pain":true|"rpe":7|z@x\.fr|"places"|"city"/.test(JSON.stringify(v0)) &&
      !v0.coros &&
      !v0.garmin &&
      !v0.chat.length &&
      !Object.keys(v0.daily).length,
  );
  t('lecture seule', await fails(A('workouts/save', { workout: zw }, at), /droit de modifier/));
  t('Claude refusé sans accord', await fails(A('chat', { text: 'Et Zoe ?' }, at), /Claude/));
  for (const [k, b] of [
    ['prefs', { crit: 'fc' }],
    ['account/delete', { key }],
    ['export'],
    ['coaching/rights', { coach: 'x', rights: all }],
    ['plans/delete', { id: 'x' }],
    ['trace?id=x'],
    ['claude/hook', { url: null }],
    ['invite', {}],
    ['route?id=x'],
  ])
    t(`interdit au coach : ${k.split('?')[0]}`, await fails(A(k, b, at), /Seul Zoe/));
  t('mes_athletes : personne sans accord', /n’entraîne personne/.test((await call('mes_athletes')).t));
  t('un autre membre n’y a pas accès', await fails(Z('state', undefined, { at: P[0].id }), /ne partage plus/));
  // Tous les droits
  const ana = (await Z('state')).coaching.coaches[0].id;
  t('seul l’athlète change les droits', await fails(A('coaching/rights', { coach: ana, rights: all }), /plus accès/));
  await Z('coaching/rights', { coach: ana, rights: all });
  v0 = await A('state', undefined, at);
  t('ressenti et note partagés', v0.daily[today].feel.pain === true && v0.workouts.find(w => w.id === zw.id).note === 'Note intime');
  t('adresses toujours cachées', !/Secr|secr/.test(JSON.stringify(v0)));
  await A('workouts/save', { workout: { ...zw, title: 'Changée par Ana', note: 'piraté', rpe: 1, route: 'aaaaaaaaaa' } }, at);
  let zs2 = await Z('state'),
    w2 = zs2.workouts.find(w => w.id === zw.id);
  t('séance modifiée, note et ressenti intacts', w2.title === 'Changée par Ana' && w2.note === 'Note intime' && w2.rpe === 7 && !w2.route);
  t('changement noté chez l’athlète', /devient « Changée par Ana »/.test(zs2.coaching.coaches[0].log.at(-1).t));
  t('le plan d’Ana n’a pas bougé', !(await A('state')).workouts.some(w => w.title === 'Changée par Ana'));
  const extra = (await A('workouts', { workout: { ...zw, title: 'En plus', date: add(today, 2) } }, at)).id;
  await A('workouts/move', { id: extra, date: add(today, 4), add: true }, at);
  t('ajout et déplacement', (await Z('state')).workouts.find(w => w.id === extra).date === add(today, 4));
  await A('workouts/delete', { id: extra }, at);
  const aw = (await A('state')).workouts[0];
  await A('workouts/delete', { id: aw.id }, at);
  t(
    'impossible de viser une séance d’un autre compte',
    (await A('state')).workouts.some(w => w.id === aw.id),
  );
  await A(
    'plans/update',
    { id: v0.plans.find(p => p.active).id, meta: { name: 'Plan Z2', coach: { log: [{ t: 'faux' }] } }, workouts: [] },
    at,
  );
  t(
    'journal du coach automatique protégé',
    (await Z('state')).plans.some(p => p.name === 'Plan Z2' && !JSON.stringify(p.coach || {}).includes('faux')),
  );
  // Avis écrit à la main
  await A('coaching/comment', { date: zd, texte: 'Belle sortie. Continue comme ça.' }, at);
  const cj = (await Z('state')).comments.find(c => c.k === 'J:' + zd);
  t(
    'avis écrit à la main, à côté de l’autre',
    cj.body.resume === 'Belle sortie.' &&
      cj.body.texte === 'Continue comme ça.' &&
      cj.body.main &&
      (await Z('state')).comments.some(c => c.k === 'j:' + zd),
  );
  // Claude du coach
  await A('chat', { text: 'Zoe est-elle fatiguée ?' }, at);
  t(
    'la discussion sur Zoe reste chez Zoe',
    (await A('state', undefined, at)).chat.length === 1 &&
      !(await A('state')).chat.some(m => /Zoe/.test(m.text)) &&
      !JSON.stringify(await Z('state')).includes('fatiguée ?'),
  );
  const qa = (await A('asks', undefined, at)).asks[0];
  t('demande vue comme une discussion', qa.kind === 'chat');
  const ma = await call('demandes_du_coach');
  t(
    'Claude reçoit Zoe seule',
    /vient de Ana, qui entraîne Zoe/.test(ma.t) && /Changée par Ana/.test(ma.t) && /fatiguée \?/.test(ma.t) && !/Secr|« Trois »/.test(ma.t),
  );
  t('oubli du nom arrêté', /concerne un athlète/.test((await call('voir_plan', {})).t));
  t('athlète inconnu', /Choisis parmi : Zoe/.test((await call('voir_plan', { athlete: 'Bob' })).t));
  t('plan de l’athlète lu', /Plan Z2/.test((await call('voir_plan', { athlete: 'zoe' })).t));
  const pr = await call('proposer_modification', {
    date: zw.date,
    action: 'repos',
    raison: 'Elle est fatiguée.',
    athlete: 'Zoe',
    seance: 'Changée par Ana',
  });
  t(
    'proposition déposée chez le coach',
    !pr.e &&
      (await A('state', undefined, at)).proposals.length === 1 &&
      !(await Z('state')).proposals.length &&
      !(await A('state')).proposals.some(x => /fatiguée/.test(x.raison)),
  );
  const pid = (await A('state', undefined, at)).proposals[0].id;
  t('l’athlète ne peut pas la deviner', await fails(Z('proposals', { id: pid, ok: true }), /actualité/));
  await A('proposals', { id: pid, ok: true }, at);
  t('le coach l’applique', (await Z('state')).workouts.find(w => w.id === zw.id).skipped === true);
  await call('repondre', { demande: qa.id, texte: 'Oui, un peu.' });
  t(
    'réponse au coach',
    (await A('state', undefined, at)).chat.at(-1).text === 'Oui, un peu.' && !(await A('asks', undefined, at)).asks.length,
  );
  const pl = await call('creer_plan', {
    nom: 'Pour Zoe',
    objectif: '10k',
    date_course: add(today, 14),
    explication: 'Simple.',
    seances: PLAN,
    athlete: 'Zoe',
  });
  t(
    'plan déposé pour le coach',
    !pl.e &&
      (await A('state', undefined, at)).draft.name === 'Pour Zoe' &&
      !(await Z('state')).draft &&
      (await A('state')).draft?.name !== 'Pour Zoe' &&
      (await A('draft', undefined, at)).text.length > 50,
  );
  await A('claude/comment', { date: zd }, at);
  t('avis demandé', (await A('asks', undefined, at)).asks[0].kind === 'comment');
  const mb = await call('demandes_du_coach'),
    qb = (await A('asks')).asks.find(x => x.kind === 'member');
  t('avis : données de Zoe', /concerne Zoe, pas Ana/.test(mb.t));
  await call('avis_membre', { demande: qb.id, prenom: 'Zoe', resume: 'Bien.', commentaire: 'Facile.' });
  const av = (await A('state', undefined, at)).avis[0];
  await A('avis/send', { id: av.id, resume: 'Très bien.', commentaire: 'Facile.' }, at);
  t('avis relu et envoyé', (await Z('state')).comments.find(c => c.k === 'J:' + zd).body.resume === 'Très bien.');
  t(
    'athlète sans droit de modifier',
    (await Z('coaching/rights', { coach: ana, rights: { claude: true } })) &&
      /sans rien proposer/.test((await call('proposer_modification', { date: zw.date, action: 'repos', raison: 'x', athlete: 'Zoe' })).t),
  );
  // Fin
  await A('chat', { text: 'Encore' }, at);
  await Z('coaching/end', { coach: ana });
  t(
    'accès retiré aussitôt',
    (await fails(A('state', undefined, at), /ne partage plus/)) &&
      !(await A('state')).coaching.athletes.length &&
      !(await A('asks')).asks.some(x => x.kind === 'ath'),
  );
  t('Claude aussi', /Aucun athlète/.test((await call('voir_plan', { athlete: 'Zoe' })).t));
  // Qui gère Foulée peut faire venir un coach sans compte
  const cn = (await A('coaching/invite', { rights: { edit: true } })).link.split('=')[1];
  await N('signup', { email: 'n@x.fr', name: 'Nina', key, code: cn, consent: true, coaching: true });
  const ns = await N('state');
  t('compte créé avec le lien, athlète relié', ns.coaching.athletes[0].name === 'Ana' && !ns.user.admin);
  t('un coach n’est pas administrateur', await fails(N('people'), /Réservé/));
  await N('coaching/end', { athlete: ns.coaching.athletes[0].id });
  t('le coach peut arrêter', !(await A('state')).coaching.coaches.length);
  await N('account/delete', { key });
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
  t(
    'la clé ne revient jamais au navigateur',
    !JSON.stringify(await L('state')).includes(KEY) && !JSON.stringify(await L('export')).includes(KEY),
  );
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
  t('tracé Garmin transmis', (await fetch(B + '/api/trace?id=' + recent.at(-1).id, { headers: { Cookie: L.cookie() } })).status === 200);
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
{
  console.log('Intervals.icu');
  const set = async q => (await fetch('http://127.0.0.1:9913/_set?' + (q || ''))).json(),
    H = user();
  await H('signup', { email: 'h@x.fr', name: 'Hugo', key, code: (await A('invite', {})).link.split('=')[1], consent: true });
  t('liaison proposée quand elle est prête', (await H('state')).icuOn === true);
  t('accord obligatoire', await fails(H('icu/connect', {}), /accord/));
  t('une seule montre par compte', await fails(A('icu/connect', { consent: true }), /Déconnecte d'abord COROS/));
  const join = async () => {
    const back = (await fetch((await H('icu/connect', { consent: true })).url, { redirect: 'manual' })).headers.get('location'),
      r = await fetch(back, { redirect: 'manual', headers: { Cookie: H.cookie() } });
    return { back, to: decodeURIComponent(r.headers.get('location')) };
  };
  const j1 = await join();
  t('compte relié', j1.to.endsWith('/#icu=ok'));
  t(
    'retour utilisable une seule fois',
    /expiré/.test(
      decodeURIComponent((await fetch(j1.back, { redirect: 'manual', headers: { Cookie: H.cookie() } })).headers.get('location')),
    ),
  );
  t(
    'droits demandés : lecture, et calendrier',
    (await set()).calls.some(c => /ACTIVITY%3AREAD%2CWELLNESS%3AREAD%2CCALENDAR%3AWRITE/.test(c)),
  );
  t(
    'jeton chiffré, jamais rendu',
    !(await sql('SELECT data FROM icu')).includes('jeton-icu') &&
      !JSON.stringify(await H('state')).includes('jeton-icu') &&
      !JSON.stringify(await H('export')).includes('jeton-icu'),
  );
  t('pas de COROS en plus', await fails(H('coros/connect', { consent: true }), /Déconnecte d'abord Intervals/));
  await H('icu/sync', { today });
  let hs = await H('state');
  const n0 = hs.runs.length;
  t('un an de courses, sans celles de Strava', n0 === 100 && hs.runs.every(r => r.source === 'icu' && r.km === 9 && r.hrmax === 170));
  t('cadence des deux pieds, trail reconnu', hs.runs[0].meta.cad === 172 && hs.runs.some(r => r.sport === 102));
  const v = hs.others.find(o => o.kind === 'velo' && o.km === 40);
  t(
    'vélo, natation et renfo',
    v.meta.np === 200 && v.meta.ftp === 250 && ['natation', 'renfo'].every(k => hs.others.some(o => o.kind === k)),
  );
  t('home trainer reconnu', hs.others.find(o => o.km === 30).meta.ht === true);
  t(
    'sommeil, repos et VO2max',
    hs.daily[add(today, -1)].sleepMin === 450 && hs.daily[add(today, -1)].rhr === 51 && hs.user.profile.icu.vo2max === 54.2,
  );
  let more = true,
    k = 0;
  while (more && k < 60) ((more = (await H('icu/laps', { today })).more), k++);
  hs = await H('state');
  const rec = hs.runs.filter(r => r.date >= add(today, -90)),
    lp = JSON.parse(rec.at(-1).laps);
  t('tours lus', rec.every(r => r.laps) && lp.length > 5 && lp[0][0] === 1000 && lp[0][2] === 146);
  const tr = await fetch(B + '/api/trace?id=' + rec.at(-1).id, { headers: { Cookie: H.cookie() } }),
    bytes = new Uint8Array(await tr.arrayBuffer());
  t('tracé rendu décompressé', tr.status === 200 && String.fromCharCode(...bytes.slice(8, 12)) === '.FIT');
  // Envoi des séances
  await H('plans', mk('Huawei'));
  hs = await H('state');
  const fut = hs.workouts.filter(w => w.date > today),
    [w1, w2] = fut;
  await H('icu/push', { id: w1.id, today, ePace: 330 });
  await H('icu/push', { id: w1.id, today, ePace: 330 });
  let ev = (await set()).events;
  t(
    'séance dans le calendrier, sans doublon',
    ev.length === 1 &&
      ev[0].external_id === w1.id &&
      ev[0].type === 'Run' &&
      /km Pace/.test(ev[0].description) &&
      ev[0].start_date_local.startsWith(w1.date),
  );
  hs = await H('state');
  t('état : envoyée', hs.workouts.find(w => w.id === w1.id).watch === 'ok' && !hs.icu.extra);
  await H('icu/push', { id: w2.id, today });
  const free = add(today, 40);
  await H('workouts/move', { id: w1.id, date: free, add: true });
  hs = await H('state');
  t(
    'déplacée : à mettre à jour, rien d’autre ne bouge',
    hs.workouts.find(w => w.id === w1.id).watch === 'stale' && hs.workouts.find(w => w.id === w2.id).watch === 'ok' && !hs.strays.length,
  );
  await H('icu/push', { id: w1.id, today });
  ev = (await set()).events;
  t('le calendrier suit le déplacement', ev.length === 2 && ev.find(e => e.external_id === w1.id).start_date_local.startsWith(free));
  t('la séance d’un autre est refusée', await fails(H('icu/push', { id: (await A('state')).workouts[0].id, today }), /introuvable/));
  await H('workouts/delete', { id: w1.id });
  t('supprimée ici : à retirer', (await H('state')).icu.extra === true);
  await H('icu/tidy', { today });
  ev = (await set()).events;
  t('retirée du calendrier, l’autre reste', ev.length === 1 && ev[0].external_id === w2.id && !(await H('state')).icu.extra);
  // Suite et pannes
  await set('run=12');
  await set('drop=i100');
  await sql('UPDATE icu SET synced=1');
  await H('icu/sync', { today });
  hs = await H('state');
  t('nouvelle sortie là', hs.runs.at(-1).km === 12);
  await set('deny=wellness');
  await sql('UPDATE icu SET synced=1');
  await H('icu/sync', { today });
  t('récupération refusée : les sorties passent', !(await H('state')).icu.error);
  await set('deny=');
  await set('revoke=1');
  await sql('UPDATE icu SET synced=1');
  t('accès retiré là-bas', await fails(H('icu/sync', { today }), /retiré l’accès/));
  t('demande de relier, garde les sorties', (await H('state')).icu.error === 'reconnect' && (await H('state')).runs.length >= n0);
  t('relié de nouveau', (await join()).to.endsWith('ok') && !(await H('state')).icu.error);
  await H('icu/push', { id: w2.id, today });
  await H('icu/disconnect', { erase: true });
  hs = await H('state');
  const end = await set();
  t(
    'déconnexion : séances retirées, accès rendu, données effacées',
    !hs.icu && !hs.runs.length && !hs.others.length && !hs.user.profile.icu && !end.events.length && !end.tokens,
  );
  await H('account/delete', { key });
}
console.log(ok, 'vérifications réussies');
fake.close();
ps.close();
process.exit(0);
