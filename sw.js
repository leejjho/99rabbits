// 여행 중 인터넷이 없어도 페이지가 열리게 화면 파일만 보관한다. 일정 내용은 여기에 저장하지 않는다.
const NAME = 'onyva-6', OWN = ['./', 'config.js', 'core.js', 'map.js', 'animals.js', 'priv.js', 'store.js', 'app.js', 'explore-names.json', 'pdf.js', 'leaflet.js', 'leaflet.css', 'manifest.json', 'onyva-192.png', 'onyva.svg'];
// 둘러보기는 한 번이라도 연 기기에서만 미리 받는다. 처음 열 때 아래 fetch가 보관하고, 판이 바뀌면 새 판으로 옮겨 둔다
const LAZY = ['explore.js', 'explore.css', 'explore.json', 'explore-land.json'];
const SDK = ['app', 'auth', 'firestore'].map(n => `https://www.gstatic.com/firebasejs/13.4.0/firebase-${n}.js`);
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(c => Promise.all([c.addAll(OWN), caches.match('explore.json').then(x => x && c.addAll(LAZY)).catch(() => {}), ...SDK.map(u => c.add(u).catch(() => {}))]))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== NAME).map(x => caches.delete(x)))).then(() => clients.claim())));
const keep = (req, r) => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(NAME).then(x => x.put(req, c)); } return r; };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const own = u.origin === location.origin, fixed = (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/')) || u.hostname === 'fonts.gstatic.com' || u.hostname === 'fonts.googleapis.com';
  if (fixed || (own && /\.ttf$|jspdf\.umd\.min\.js$/.test(u.pathname))) return e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(x => keep(e.request, x))));
  if (!own || u.pathname.endsWith('.enc')) return;
  // 페이지를 열 때는 주소의 글(공유받은 내용)을 떼고 요청한다. 서버로 보내지도, 보관하지도 않는다
  const page = e.request.mode === 'navigate' && /\/(index\.html)?$/.test(u.pathname), req = page ? new Request('./', { cache: 'no-cache' }) : e.request;
  // 새 파일 먼저, 4초 안에 안 오면 보관본
  e.respondWith((async () => {
    const old = () => caches.match(req, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : undefined));
    const net = fetch(req, { cache: 'no-cache' }).then(r => keep(req, r));
    try { return await Promise.race([net, new Promise((_, n) => setTimeout(n, 4000))]); } catch { return (await old()) || net; }
  })());
});
