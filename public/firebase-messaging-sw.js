// 1) Shows push notifications when NextMatch isn't open. The app passes its Firebase settings in the address
//    when it registers this file.
// 2) Saves the app's own files on the phone so NextMatch opens even with no signal. The newest version is
//    always fetched first; the saved copy is used only when the network is down or takes over 4 seconds.
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
const config = JSON.parse(new URL(self.location).searchParams.get('config') || '{}');
if (config.apiKey) {
  firebase.initializeApp(config);
  firebase.messaging();
}

const CACHE = 'nm-app-v1';
const SHELL = ['/', '/index.html', '/app.js', '/config.js', '/styles.css', '/auth.css', '/manifest.webmanifest', '/icon-192.png', '/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => { })); self.skipWaiting() });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('nm-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())) });

self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // Firebase SDK files and fonts never change at the same address: use the saved copy.
  if (u.host === 'www.gstatic.com' || u.host === 'fonts.gstatic.com' || u.host === 'fonts.googleapis.com' || u.host === 'cdnjs.cloudflare.com') {
    e.respondWith(caches.open(CACHE).then(async c => (await c.match(r)) || fetch(r).then(res => { if (res.ok || res.type === 'opaque') c.put(r, res.clone()); return res })));
    return;
  }
  if (u.origin !== location.origin || u.pathname.startsWith('/__/')) return;
  // The app's own files: newest first, saved copy if offline or slow.
  e.respondWith(caches.open(CACHE).then(c => {
    const net = fetch(r).then(res => { if (res.ok) c.put(r.mode === 'navigate' ? '/index.html' : r, res.clone()); return res });
    const saved = () => c.match(r.mode === 'navigate' ? '/index.html' : r, { ignoreSearch: true });
    const slow = new Promise(ok => setTimeout(ok, 4000)).then(saved);
    return Promise.race([net.catch(saved), slow.then(x => x || net)]).then(x => x || net);
  }));
});
