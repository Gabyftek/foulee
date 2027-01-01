// Travaille en arrière-plan : ouverture sans réseau, notifications, fichiers partagés vers Foulée.
// Une version = tous les fichiers ensemble. V est leur empreinte, écrite par tools/version.mjs.
const V = '4950f0faab0efcba';
const BOX = 'foulee-appli-' + V;
const FILES = [
  '/',
  '/app.css',
  '/app.js',
  '/intro.js',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/fonts/archivo.woff2',
  ...[
    'analysis',
    'charts',
    'coach',
    'context',
    'cross',
    'fit',
    'geo',
    'gym',
    'import',
    'map',
    'motion',
    'multiplan',
    'nav',
    'notif',
    'pager',
    'plan',
    'plantools',
    'route',
    'state',
    'ui',
    'weather',
    'trace',
    'workoutfit',
  ].map(f => `/lib/${f}.js`),
  ...[
    'addplan',
    'chat',
    'trace',
    'coach',
    'coaching',
    'cross',
    'crossplan',
    'day',
    'edit',
    'gate',
    'gym',
    'home',
    'metrics',
    'parts',
    'people',
    'plan',
    'progress',
    'routes',
    'runs',
    'settings',
    'shoes',
    'sky',
    'source',
    'week',
  ].map(f => `/views/${f}.js`),
];
const wait = ms => new Promise(f => setTimeout(f, ms));
/* Télécharge toute la version et contrôle qu'aucun fichier ne vient d'une autre. */
async function fill() {
  for (let i = 0; ; i++) {
    const L = await Promise.all(FILES.map(f => fetch(new Request(f, { cache: i ? 'reload' : 'no-cache' }))));
    if (L.some(r => !r.ok)) throw new Error('Version incomplète');
    const B = await Promise.all(L.map(r => r.clone().arrayBuffer())),
      all = new Uint8Array(B.reduce((n, b) => n + b.byteLength, 0));
    let n = 0;
    for (const b of B) {
      all.set(new Uint8Array(b), n);
      n += b.byteLength;
    }
    const x = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map(v => v.toString(16).padStart(2, '0')).join('');
    if (x.slice(0, 16) === V || i === 2) {
      const c = await caches.open(BOX);
      return Promise.all(FILES.map((f, k) => c.put(f, L[k])));
    }
    await wait(4000); // mise en ligne en cours
  }
}
addEventListener('install', e => e.waitUntil(fill()));
/* La page demande le changement quand rien n'est en cours, puis se recharge. */
addEventListener('message', e => {
  if (e.data === 'passer') skipWaiting();
});
addEventListener('activate', e =>
  e.waitUntil(caches.keys().then(L => Promise.all(L.filter(k => k.startsWith('foulee-appli') && k !== BOX).map(k => caches.delete(k))))),
);
/* Toujours la version installée ; le réseau seulement s'il manque un fichier. */
const serve = async (req, key) => (await (await caches.open(BOX)).match(key)) || fetch(req);
async function plans(req, key) {
  const c = await caches.open('foulee-plans');
  try {
    const r = await fetch(req);
    if (r.ok) await c.put(key, r.clone());
    return r;
  } catch (e) {
    const old = await c.match(key);
    if (old) return old;
    throw e;
  }
}
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname === '/partager') {
    e.respondWith(
      (async () => {
        try {
          const f = await e.request.formData(),
            x = f.get('fichier'),
            t = x && typeof x !== 'string' ? await x.text() : [f.get('texte'), f.get('lien')].filter(Boolean).join('\n');
          await (await caches.open('foulee-partage')).put('/recu', new Response(t));
        } catch {}
        return Response.redirect('/#partage=1', 303);
      })(),
    );
    return;
  }
  if (e.request.method !== 'GET' || /^\/(api|oauth|mcp|\.well-known)(\/|$)/.test(u.pathname)) return;
  if (e.request.mode === 'navigate') e.respondWith(serve(e.request, '/'));
  else if (FILES.includes(u.pathname)) e.respondWith(serve(e.request, u.pathname));
  else if (u.pathname.startsWith('/plans/')) e.respondWith(plans(e.request, u.pathname));
});
addEventListener('push', e => {
  let m = {};
  try {
    m = e.data.json();
  } catch {}
  e.waitUntil(
    registration.showNotification(m.title || 'Foulée', {
      body: m.body || '',
      tag: m.tag,
      renotify: !!m.tag,
      icon: '/icon-192.png',
      badge: '/badge.png',
      data: { url: m.url || '/' },
    }),
  );
});
addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', location.origin);
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async L => {
      const w = L.find(c => new URL(c.url).origin === location.origin);
      if (!w) return clients.openWindow(url.href);
      w.postMessage({ go: url.hash || '#jour' });
      return w.focus();
    }),
  );
});
/* Le navigateur a changé l'adresse de cet appareil : on la transmet au serveur. */
addEventListener('pushsubscriptionchange', e => {
  e.waitUntil(
    (async () => {
      const s = e.newSubscription || (await registration.pushManager.subscribe(e.oldSubscription?.options || { userVisibleOnly: true }));
      await fetch('/api/push/on', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sub: s.toJSON() }),
      });
    })().catch(() => {}),
  );
});
