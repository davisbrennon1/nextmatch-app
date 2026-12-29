// The Apple map inside the iPhone app (see map-frame.html and frameMap() in app.js).
// Messages in (from the app): init, view, pin, move-pin, clear, size. Messages out: ready, shown, move, click, pin, error.
import { APPLE_MAPS_TOKEN } from './apple-maps.js';

const el = document.getElementById('m');
const send = m => parent.postMessage({ nmMap: 1, ...m }, '*'); // only map positions and taps go out
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const text = (v, n) => String(v ?? '').slice(0, n);
const color = v => /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(String(v || '')) ? v : '';
let mk, am, size = () => ({ x: el.clientWidth || 360, y: el.clientHeight || 360 });
const pins = new Map();

function rect(lat, lng, z) {
  const sc = 256 * 2 ** z, s = size(), x = (lng + 180) / 360, sin = Math.sin(lat * Math.PI / 180), y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  return new mk.MapRect(x - s.x / sc / 2, y - s.y / sc / 2, s.x / sc, s.y / sc);
}
function where() {
  const c = am.center, w = am.visibleMapRect.size.width, b = am.region.toBoundingRegion();
  return { c: [c.latitude, c.longitude], z: w > 0 ? Math.log2(size().x / (256 * w)) : 12, b: { n: b.northLatitude, s: b.southLatitude, e: b.eastLongitude, w: b.westLongitude } };
}

function start(d) {
  if (am) return;
  const col = d.colors || {};
  if (color(col.hoops)) document.documentElement.style.setProperty('--hoops', col.hoops);
  if (color(col.flag)) document.documentElement.style.setProperty('--flag', col.flag);
  if (color(col.hoops) || color(col.flag)) { const st = document.createElement('style'); st.textContent = `${color(col.hoops) ? '.sport-hoops{--sport:var(--hoops)}' : ''}${color(col.flag) ? '.sport-flag{--sport:var(--flag)}' : ''}`; document.head.appendChild(st) }
  am = new mk.Map(el, { showsCompass: mk.FeatureVisibility.Hidden, showsScale: mk.FeatureVisibility.Hidden, showsMapTypeControl: false,
    showsZoomControl: true, showsUserLocationControl: false, isRotationEnabled: false, showsPointsOfInterest: true,
    colorScheme: d.dark ? mk.Map.ColorSchemes.Dark : mk.Map.ColorSchemes.Light });
  am.addEventListener('region-change-end', () => send({ t: 'move', ...where() }));
  am.addEventListener('single-tap', e => { const c = am.convertPointOnPageToCoordinate(e.pointOnPage); send({ t: 'click', lat: c.latitude, lng: c.longitude }) });
  view(d);
  send({ t: 'shown' });
}
function view(d) {
  if (!am || !Array.isArray(d.c) || !num(d.c[0], -90, 90) || !num(d.c[1], -180, 180) || !num(d.z, 0, 22)) return;
  const go = () => am.setVisibleMapRectAnimated(rect(d.c[0], d.c[1], d.z), !!d.animate);
  el.clientWidth ? go() : requestAnimationFrame(go);
}
function pin(d) {
  if (!am || !num(d.lat, -90, 90) || !num(d.lng, -180, 180)) return;
  const id = text(d.id, 20);
  const a = new mk.Annotation(new mk.Coordinate(d.lat, d.lng), () => {
    const s = document.createElement('span'), b = document.createElement('b');
    s.className = ['pin', d.community ? 'pin-c' : 'pin-u', d.sport === 'flag' ? 'sport-flag' : 'sport-hoops'].join(' ');
    b.textContent = text(d.icon, 4); s.appendChild(b); return s;
  }, { calloutEnabled: false, title: '', accessibilityLabel: text(d.label, 80) || 'Place', displayPriority: mk.FeatureDisplayPriority.Required });
  a.addEventListener('select', () => { send({ t: 'pin', id }); setTimeout(() => { a.selected = false }, 0) });
  if (pins.has(id)) am.removeAnnotation(pins.get(id));
  pins.set(id, a); am.addAnnotation(a);
}

addEventListener('message', e => {
  if (e.source !== parent || !e.data || typeof e.data !== 'object') return;
  const d = e.data;
  if (d.t === 'init') start(d);
  else if (d.t === 'view') view(d);
  else if (d.t === 'pin') pin(d);
  else if (d.t === 'move-pin' && pins.has(text(d.id, 20)) && num(d.lat, -90, 90) && num(d.lng, -180, 180)) pins.get(text(d.id, 20)).coordinate = new mk.Coordinate(d.lat, d.lng);
  else if (d.t === 'clear' && am) { am.removeAnnotations([...pins.values()]); pins.clear() }
});

(async () => {
  try {
    if (!APPLE_MAPS_TOKEN) throw new Error('no Apple Maps key on the site');
    await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.js'; s.onload = ok; s.onerror = () => bad(new Error('Apple’s map code didn’t download')); document.head.appendChild(s) });
    mk = window.mapkit;
    mk.init({ authorizationCallback: done => done(APPLE_MAPS_TOKEN), language: 'en' });
    mk.addEventListener('error', e => send({ t: 'error', why: 'Apple said: ' + (e?.status || 'error') }));
    send({ t: 'ready' });
  } catch (e) { send({ t: 'error', why: e?.message || String(e) }) }
})();
