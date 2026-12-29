// Travaille en arrière-plan : ouverture sans réseau, notifications, fichiers partagés vers Foulée.
const BOX = 'foulee-appli',
  FILES = [
    '/',
    '/app.css',
    '/app.js',
    '/manifest.webmanifest',
    '/icon-192.png',
    '/fonts/archivo.woff2',
    ...[
      'analysis',
      'charts',
      'coach',
      'context',
      'fit',
      'geo',
      'gym',
      'import',
      'map',
      'motion',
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
addEventListener('install', e => {
  skipWaiting();
  e.waitUntil(caches.open(BOX).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))));
});
addEventListener('activate', e => e.waitUntil(clients.claim()));
/* Réseau d'abord. La décision se prend à l'ouverture de la page et vaut pour tous ses fichiers : on ne mélange pas deux versions. */
let away = 0;
const keep = async (key, r) => {
  if (r.ok) await (await caches.open(BOX)).put(key, r.clone());
  return r;
};
async function start(req) {
  const old = await (await caches.open(BOX)).match('/'),
    net = fetch(req).then(r => keep('/', r));
  net.catch(() => {});
  if (!old) return net;
  const r = await Promise.race([net.catch(() => null), new Promise(f => setTimeout(f, 4000, null))]);
  away = r ? 0 : Date.now() + 20000;
  return r || old;
}
async function serve(req, key) {
  const old = await (await caches.open(BOX)).match(key);
  if (old && Date.now() < away) return old;
  return fetch(req)
    .then(r => keep(key, r))
    .catch(e => {
      if (old) return old;
      throw e;
    });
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
  if (e.request.mode === 'navigate') e.respondWith(start(e.request));
  else if (FILES.includes(u.pathname) || u.pathname.startsWith('/plans/')) e.respondWith(serve(e.request, u.pathname));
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
