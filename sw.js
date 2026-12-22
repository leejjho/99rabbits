// 여행 중 인터넷이 없어도 페이지가 열리게 화면 파일만 보관한다. 일정 내용은 여기에 저장하지 않는다.
const NAME = 'app-1', OWN = ['./', 'config.js', 'core.js', 'map.js', 'store.js', 'app.js', 'pdf.js'];
const SDK = ['app', 'auth', 'firestore'].map(n => `https://www.gstatic.com/firebasejs/13.4.0/firebase-${n}.js`);
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(c => Promise.all([c.addAll(OWN), ...SDK.map(u => c.add(u).catch(() => {}))]))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== NAME).map(x => caches.delete(x)))).then(() => clients.claim())));
const keep = (req, r) => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(NAME).then(x => x.put(req, c)); } return r; };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const own = u.origin === location.origin, fixed = (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/')) || u.hostname === 'fonts.gstatic.com' || u.hostname === 'fonts.googleapis.com';
  if (fixed || (own && /\.ttf$|jspdf\.umd\.min\.js$/.test(u.pathname))) return e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(x => keep(e.request, x))));
  if (!own) return;
  // 새 파일 먼저, 4초 안에 안 오면 보관본
  e.respondWith((async () => {
    const old = () => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : undefined));
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => keep(e.request, r));
    try { return await Promise.race([net, new Promise((_, n) => setTimeout(n, 4000))]); } catch { return (await old()) || net; }
  })());
});
