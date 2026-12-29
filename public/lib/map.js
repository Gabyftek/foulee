// Carte : Leaflet, chargé seulement quand on en a besoin, sur le fond de plan de l'IGN.
import { h } from './ui.js';
import { marks } from './route.js';
let ready;
const lib = () =>
  (ready ||= new Promise((ok, no) => {
    document.head.append(h('link', { rel: 'stylesheet', href: '/vendor/leaflet.css' }));
    const s = h('script', { src: '/vendor/leaflet.js' });
    s.onload = () => ok(window.L);
    s.onerror = () => {
      ready = null;
      s.remove();
      no(new Error('La carte n’a pas pu se charger. Vérifie ton réseau.'));
    };
    document.head.append(s);
  }));
const pin = (L, cls, txt = '') =>
  L.divIcon({ className: 'pin ' + cls, html: h('span', txt).outerHTML, iconSize: [30, 30], iconAnchor: [15, 15] });
/* o : { tap(point), drag(i, point), via(i) } */
export async function map(box, o = {}) {
  const L = await lib(),
    m = L.map(box, {
      zoomControl: false,
      attributionControl: true,
      zoomSnap: 0.5,
      tapHold: false,
      ...(o.still ? { dragging: false, scrollWheelZoom: false } : {}),
    }).setView([46.6, 2.5], 5.5);
  m.attributionControl.setPrefix('');
  if (matchMedia('(pointer: fine)').matches)
    L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(m);
  L.tileLayer(
    'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    { maxZoom: 19, attribution: 'Plan et tracés © IGN' },
  ).addTo(m);
  const G = L.layerGroup().addTo(m),
    Z = L.layerGroup().addTo(m),
    T = L.layerGroup().addTo(m),
    N = L.layerGroup().addTo(m);
  let dot = null;
  if (o.tap) m.on('click', e => o.tap([+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)]));
  const ro = new ResizeObserver(() => box.isConnected && m.invalidateSize());
  ro.observe(box);
  return {
    /* Le tracé, avec un halo, et ses bornes kilométriques. */
    line(P, fit = true) {
      G.clearLayers();
      if (!P?.length) return;
      L.polyline(P, { className: 'rt-halo', weight: 11, interactive: false }).addTo(G);
      const l = L.polyline(P, { className: 'rt-line', weight: 4.5, interactive: false }).addTo(G);
      marks(P).forEach(k => L.marker(k.p, { icon: pin(L, 'km', k.km), interactive: false, keyboard: false }).addTo(G));
      if (fit) m.fitBounds(l.getBounds(), { padding: [34, 34], animate: false });
    },
    /* Point qui suit la lecture du profil. */
    dot(p) {
      if (!p) {
        if (dot) dot.remove();
        dot = null;
      } else if (dot) dot.setLatLng(p);
      else dot = L.marker(p, { icon: pin(L, 'cur'), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(m);
      if (p && !m.getBounds().contains(p)) m.panTo(p, { animate: false });
    },
    /* Zone des efforts, avec ses deux bouts. */
    zone(P) {
      Z.clearLayers();
      if (!P?.length) return;
      L.polyline(P, { className: 'rt-zone', weight: 7, interactive: false }).addTo(Z);
      [P[0], P.at(-1)].forEach((p, i) =>
        L.marker(p, { icon: pin(L, 'zo', 'AB'[i]), interactive: false, keyboard: false, zIndexOffset: 400 }).addTo(Z),
      );
    },
    /* Contour d'une piste. */
    ring(P) {
      T.clearLayers();
      if (P) L.polyline(P, { className: 'rt-trk', weight: 4, interactive: false }).addTo(T);
    },
    points(P) {
      N.clearLayers();
      P.forEach(p => {
        const x = L.marker(p.at, { icon: pin(L, p.cls, p.txt), draggable: !!o.drag, title: p.title, zIndexOffset: 500 }).addTo(N);
        if (o.drag)
          x.on('dragend', () => {
            const q = x.getLatLng();
            o.drag(p.i, [+q.lat.toFixed(5), +q.lng.toFixed(5)]);
          });
        if (o.via && Number.isInteger(p.i)) x.on('click', () => o.via(p.i));
      });
    },
    see: (p, z = 14.5) => m.setView(p, z),
    stop() {
      // Leaflet finit ses animations avant d'être retiré.
      ro.disconnect();
      m.stop();
      setTimeout(() => m.remove(), 700);
    },
  };
}
