// 둘러보기: 세계 지도, 찾기, 목록, 도시 카드. 처음 열 때만 불러온다. 여행 자료는 만지지 않고, 담기와 여행 만들기는 app.js가 넘겨준 함수(H)로 한다
window.Explore = (() => {
const COLOR = { rat: '#56627c', ox: '#96481c', tiger: '#e8720c', rabbit: '#1b2f8f', dragon: '#0f7f4f', snake: '#648a10', horse: '#c4142f', sheep: '#0e7c93', monkey: '#a87400', rooster: '#7d1c3f', dog: '#3d2b1f', pig: '#ef3f7a' };
const PATHS = { find: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', world: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c-5 5-5 12 0 17M12 3.5c5 5 5 12 0 17"/>' };
const k = n => `<svg class="k" viewBox="0 0 24 24" aria-hidden="true">${PATHS[n]}</svg>`, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), TAU = 6.2832, WH = 510, Y0 = -315;
const arr = v => (Array.isArray(v) ? v : []), obj = v => v && typeof v === 'object' && !Array.isArray(v), norm = s => str(s).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
// 자료를 믿지 않는다: 링크는 https만, 글은 모두 esc()를 거친다
const safeUrl = v => { try { const u = new URL(str(v)); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch { return null; } };
const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
const day = d => { const m = /^\d{4}-(\d\d)-(\d\d)/.exec(str(d)); return m ? `${+m[1]}월 ${+m[2]}일` : ''; };

function init(data, land, H) {
const T = arr(data.cities).filter(c => obj(c) && /^[a-z0-9-]{1,40}$/.test(c.i) && str(c.k) && Number.isFinite(c.x) && Number.isFinite(c.y) && Object.hasOwn(COLOR, c.a)), IDS = new Map(T.map((c, n) => { c.n = n; c.q = norm([c.k, c.e, c.c, c.ce].map(str).join(' ')); return [c.i, c]; }));
const CR = arr(data.crew).filter(c => obj(c) && T.some(t => t.a === c.a)).map((c, n) => ({ a: c.a, n, ar: str(c.ar), sh: str(c.sh) || str(c.ar), c: COLOR[c.a], ink: lum(COLOR[c.a]) > .19 ? '#111' : '#fff', my: T.filter(t => t.a === c.a) })), AN = Object.fromEntries(CR.map(c => [c.a, c])), at = T.filter(t => AN[t.a]);
const pic = a => animalSvg(a, a === 'rabbit' ? 1 : 0, a === 'rabbit' ? 1 : AN[a].n % 5).replace('role="img"', 'aria-hidden="true"').replace(/aria-label="[^"]*"/, '');
const root = document.createElement('div'); root.className = 'xp'; root.innerHTML = `<div class="top2"><div class="q">${k('find')}<input type="search" id="xq" placeholder="도시나 나라 이름" aria-label="도시나 나라 이름으로 찾기" autocomplete="off" maxlength="60"><button type="button" class="cl" data-x="clear" aria-label="지우기" hidden>${k('x')}</button></div><div class="seg" role="group" aria-label="보는 방법"><button data-x="map" aria-pressed="true">지도</button><button data-x="list" aria-pressed="false">목록</button></div></div>
<div class="body"><div class="res" hidden></div><section class="map" aria-label="세계 지도"><canvas tabindex="0" role="application" aria-label="세계 지도. 화살표로 움직이고 더하기, 빼기로 크기를 바꿔요. 도시는 목록에서도 고를 수 있어요"></canvas><div class="was"></div><div class="ct"><b>${T.length}</b><span>개 도시</span><p><i class="tick">${k('ok')}</i>${T.filter(c => c.ok).length}곳 조사 완료</p></div>
<div class="zz"><button data-x="in" aria-label="크게">${k('plus')}</button><button data-x="out" aria-label="작게">${k('minus')}</button><button data-x="all" aria-label="전체 보기">${k('world')}</button></div><div class="rg" role="group" aria-label="지역">${CR.map(c => `<button data-x="region" data-a="${c.a}" aria-pressed="false" title="${esc(c.ar)}">${pic(c.a)}${esc(c.sh)} <small>${c.my.length}</small></button>`).join('')}</div></section><section class="lst" aria-label="도시 목록" hidden></section></div>
<aside class="card" role="dialog" aria-label="도시 정보" tabindex="-1"></aside>`;
const $ = s => root.querySelector(s), wm = $('.map'), cv = $('canvas'), cx = cv.getContext('2d', { alpha: false }), was = $('.was'), card = $('.card'), res = $('.res'), lst = $('.lst'), inp = $('#xq'), btn = n => $(`[data-x="${n}"]`);
const calm = matchMedia('(prefers-reduced-motion:reduce)'), LO = new Path2D(land.lo), HI = new Path2D(land.hi), OR = arr(land.orn).map(o => ({ ...o, p: o.p.map(([d, c]) => [new Path2D(d), c]) })), WV = new Path2D('M-5 0q2.5-3.2 5 0t5 0'), CK = new Path2D('M-3 .2l2.2 2.2L3.3-2.2');
let W = 0, HH = 0, dpr = 1, k0 = 1, V = { k: 1, x: 0, y: 0 }, col = {}, dirty = true, fly = null, vel = null, on = false, last = 0, focus = '', sel = null, moving = 0, S = 46, G = null, back = null, tab = 'see', listed = false;
const order = [...at].sort((a, b) => (a.ok || 0) - (b.ok || 0) || a.y - b.y), wide = () => innerWidth >= 900;

/* ---------- 지도: 땅, 물결, 핀은 캔버스 한 장. 동물은 transform만 바꾼다 ---------- */
const probe = document.createElement('i'); probe.style.cssText = 'position:absolute;visibility:hidden'; wm.append(probe);
function colors() { for (const n of ['sea', 'sea2', 'wave', 'land']) { probe.style.color = `var(--${n})`; col[n] = getComputedStyle(probe).color; } pics.clear(); dirty = true; kick(); }
const pad = () => (W < 700 ? { t: 112, b: 82 } : { t: 30, b: 84 }), home = () => { const p = pad(); return { k: k0, x: (W - 1000 * k0) / 2, y: p.t + (HH - p.t - p.b - WH * k0) / 2 - Y0 * k0 }; };
function size() {
  const w = wm.clientWidth, h = wm.clientHeight; if (!w || !h || (w === W && h === HH)) return; const all = !W || Math.abs(V.k / k0 - 1) < .01, mx = (W / 2 - V.x) / V.k, my = (HH / 2 - V.y) / V.k; if (!W) colors();
  W = w; HH = h; pics.clear(); dpr = Math.min(devicePixelRatio || 1, 2.5); cv.width = Math.round(W * dpr); cv.height = Math.round(HH * dpr); const p = pad(); k0 = Math.max(.15, Math.min(W / 1000, (HH - p.t - p.b) / (WH - 30))); S = W < 700 ? 45 : 66;
  if (all) V = home(); else { V.k = Math.max(V.k, k0); V.x = W / 2 - mx * V.k; V.y = HH / 2 - my * V.k; } fix(); relax(); ui(); dirty = true; if (want) { const c = want; want = null; center(c, 1); } kick();
}
function fix() { V.k = clamp(V.k, k0, 40); const h = home(), s = V.k / k0, mw = 1000 * V.k, g = 90 * Math.min(1, (s - 1) * 2), r = clamp((s - 1) * 2, 0, 1); V.x = mw <= W ? (W - mw) / 2 : clamp(V.x, W - mw - g, g); const lo = Math.min(h.y, HH - (Y0 + WH) * V.k - 130), hi = Math.max(h.y, -Y0 * V.k + 130); V.y = s < 1.005 ? h.y : clamp(V.y, h.y + (lo - h.y) * r, h.y + (hi - h.y) * r); }
// 동물 자리: 지역이 여럿이면 다른 동물과 가장 먼 곳. 전체 보기에서는 겹치지 않게 조금씩 민다
{ const mid = A => { const d = c => A.reduce((s, t) => s + Math.hypot(t.x - c.x, t.y - c.y), 0); return A.reduce((p, q) => (d(q) < d(p) ? q : p)); }, done = [];
  for (const c of CR) c.rs = [...new Set(c.my.map(t => t.r))].map(r => mid(c.my.filter(t => t.r === r)));
  for (const c of [...CR].sort((a, b) => a.rs.length - b.rs.length)) { const far = p => Math.min(1e9, ...done.map(q => Math.hypot(q.x - p.x, q.y - p.y))); c.home = c.rs.reduce((p, q) => (far(q) > far(p) ? q : p)); done.push(c.home); } }
for (const c of CR) { const b = c.el = document.createElement('button'); b.className = 'wa'; b.setAttribute('aria-label', `${c.ar} 보기, ${c.my.length}개 도시`); b.innerHTML = `<span class="in">${pic(c.a)}</span>`; b.onclick = e => { if (V.k / k0 > 2 && e.detail) tap(P(e), 24); else region(c.a); }; was.append(b); }
function relax() {
  const h = home(), w = S * 1.02, t = S * .84, A = CR.map(c => { const x = c.home.x * k0 + h.x, y = c.home.y * k0 + h.y; return { c, x, y, ax: x, ay: y }; });
  for (let n = 0; n < 260; n++) { for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) { const a = A[i], b = A[j], dx = b.x - a.x, dy = b.y - a.y, ox = w - Math.abs(dx), oy = t - Math.abs(dy); if (ox > 0 && oy > 0) { if (ox / w < oy / t) { const m = ox * .3 * (dx < 0 ? -1 : 1); a.x -= m; b.x += m; } else { const m = oy * .3 * (dy < 0 ? -1 : 1); a.y -= m; b.y += m; } } }
    for (const a of A) { a.x = clamp(a.x + (a.ax - a.x) * .02, w / 2 + 3, W - w / 2 - 3); a.y = clamp(a.y + (a.ay - a.y) * .02, W < 700 ? 100 + t : t + 8, HH - 74); } }
  for (const a of A) { a.c.ox = a.x - a.ax; a.c.oy = a.y - a.ay; }
}
function put(c) {
  const s = V.k / k0, z = S / 100 * clamp(1 + Math.log2(s) * .13, 1, 1.4), x = c.home.x * V.k + V.x + c.ox / s - (1 - 1 / s) * S * .62, y = c.home.y * V.k + V.y + c.oy / s, hide = x < -80 || x > W + 80 || y < -20 || y > HH + 90;
  if (hide !== c.hid) { c.hid = hide; c.el.style.visibility = hide ? 'hidden' : ''; } if (hide) return; const cov = !!sel && !fly && Math.abs(sel.x * V.k + V.x - x) < S * .8 && Math.abs(sel.y * V.k + V.y - y + S * .4) < S * .7; if (cov !== c.cov) { c.cov = cov; c.el.style.opacity = cov ? .25 : ''; }
  c.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; if (c.z !== z) { c.z = z; c.el.firstChild.style.transform = `scale(${z.toFixed(3)})`; c.el.style.setProperty('--z', z); }
}
// 핀과 이름은 한 번 그려 두고 붙인다
const pics = new Map(), FONT = '700 13px "Noto Sans KR",sans-serif', wid = new Map(), tw = t => { if (!wid.has(t)) wid.set(t, cx.measureText(t).width); return wid.get(t); };
function stamp(key, w, h, f) { let p = pics.get(key); if (!p) { if (pics.size > 700) pics.clear(); p = document.createElement('canvas'); p.w = Math.ceil(w * dpr) / dpr; p.h = Math.ceil(h * dpr) / dpr; p.width = Math.round(p.w * dpr); p.height = Math.round(p.h * dpr); const g = p.getContext('2d'); g.scale(dpr, dpr); g.lineCap = g.lineJoin = 'round'; f(g, p); pics.set(key, p); } return p; }
const pin = (color, r) => { const R = Math.round(r * 4) / 4; return stamp(color + R, R * 2 + 6, R * 2.55 + 6, (g, p) => { const X = p.w / 2, Y = p.h - 3, y = Y - R * 1.55; g.beginPath(); g.moveTo(X, Y); g.bezierCurveTo(X - R * .45, Y - R * .65, X - R, y + R * .7, X - R, y); g.arc(X, y, R, Math.PI, 0); g.bezierCurveTo(X + R, y + R * .7, X + R * .45, Y - R * .65, X, Y); g.closePath(); g.lineWidth = Math.max(2.4, R * .42); g.strokeStyle = '#17181c'; g.stroke(); g.fillStyle = color; g.fill(); g.beginPath(); g.arc(X, y, R * .58, 0, TAU); g.fillStyle = '#fff'; g.fill(); if (R > 6.5) { g.translate(X, y); g.scale(R / 8.5, R / 8.5); g.strokeStyle = '#17181c'; g.lineWidth = 2; g.stroke(CK); } }); };
const label = (t, w) => stamp('n' + t, w + 6, 22, g => { g.font = FONT; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = col.land; g.strokeText(t, 3, 11); g.fillStyle = '#17181c'; g.fillText(t, 3, 11); });
const pinR = () => clamp(5.2 + Math.log2(V.k / k0) * 1.5, 5.2, 11) * (W < 700 ? 1 : 1.25);
function draw() {
  dirty = false; const { k, x, y } = V, s = k / k0, g = cx, u = W < 700 ? 1 : 1.55, set = (z, X, Y) => g.setTransform(dpr * z, 0, 0, dpr * z, X * dpr, Y * dpr); set(1, 0, 0); g.fillStyle = col.sea; g.fillRect(0, 0, W, HH);
  g.strokeStyle = col.wave; g.lineWidth = 1; g.lineCap = g.lineJoin = 'round'; const wz = u * clamp(Math.sqrt(s), 1, 2.4) * .82; for (const [a, b] of arr(land.waves)) { const X = a * k + x, Y = b * k + y; if (X < -20 || X > W + 20 || Y < -20 || Y > HH + 20) continue; set(wz, X, Y); g.stroke(WV); }
  const hi = s > 2.3 && !(moving && s < 9), L = hi ? HI : LO, q = k * (hi ? .01 : .1); set(q, x, y + u * clamp(s, 1, 3) * 2.3); g.fillStyle = col.sea2; g.fill(L); set(q, x, y); g.fillStyle = col.land; g.fill(L);
  const oa = clamp(1.6 - s / 7, 0, 1); if (oa > 0) { g.globalAlpha = oa; for (const o of OR) { const z = o.sz * u * clamp(s ** .8, 1, 4) / 100, X = o.x * k + x, Y = o.y * k + y; if (X < -90 || X > W + 90 || Y < -20 || Y > HH + 160) continue; set(z, X - 50 * z, Y - 100 * z); for (const [d, c] of o.p) { g.fillStyle = c; g.fill(d); } } g.globalAlpha = 1; } set(1, 0, 0);
  if (sel) { g.beginPath(); g.arc(sel.x * k + x, sel.y * k + y, 15, 0, TAU); g.fillStyle = '#ff2d7838'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#ff2d78'; g.stroke(); }
  const r = clamp(2.3 + Math.log2(s) * .85, 2.3, 6) * (W < 700 ? 1 : 1.3), R = pinR();
  for (const c of sel ? [...order.filter(c => c !== sel), sel] : order) { const X = c.x * k + x, Y = c.y * k + y; if (X < -30 || X > W + 30 || Y < -10 || Y > HH + 40) continue; const f = AN[c.a].c; g.globalAlpha = focus && focus !== c.a ? .3 : 1; if (c.ok) { const p = pin(f, R); g.drawImage(p, X - p.w / 2, Y - p.h + 3, p.w, p.h); } else { g.beginPath(); g.arc(X, Y, r, 0, TAU); g.lineWidth = Math.min(3, r * .75); g.strokeStyle = col.land; g.stroke(); g.fillStyle = f; g.fill(); } } g.globalAlpha = 1;
  if (s > 2.2 || sel) { g.font = FONT; const B = []; for (const c of new Set([...(sel ? [sel] : []), ...[...order].reverse()])) { if (c !== sel && (s <= 2.2 || (focus && focus !== c.a))) continue; const X = c.x * k + x, Y = c.y * k + y; if (X < -10 || X > W || Y < 6 || Y > HH) continue; const w = tw(c.k), rx = c === sel ? 18 : c.ok ? R + 4 : r + 4, ly = c.ok ? Y - R * 1.4 : Y; let bx = X + rx; if (bx + w > W - 4) bx = X - rx - w; if (B.some(b => bx < b[0] + b[2] + 5 && bx + w + 5 > b[0] && Math.abs(ly - b[1]) < 17)) continue; B.push([bx, ly, w]); const p = label(c.k, w); g.drawImage(p, bx - 3, ly - 11, p.w, p.h); } }
}
const ez = t => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
function step(now) {
  const dt = Math.min(.05, Math.max(.001, (now - last) / 1000)); last = now; let more = false; if (!root.isConnected) { on = false; return; }
  if (fly) { fly.t = Math.min(1, fly.t + dt / fly.T); V = fly.at(ez(fly.t)); if (fly.t >= 1) { fly = null; moving = 0; fix(); ui(); } dirty = more = true; }
  else if (vel) { V.x += vel.x * dt; V.y += vel.y * dt; const d = Math.exp(-dt * 5); vel.x *= d; vel.y *= d; fix(); dirty = more = true; if (Math.hypot(vel.x, vel.y) < 12) { vel = null; moving = 0; } }
  if (dirty && W) { draw(); CR.forEach(put); } if (more) requestAnimationFrame(step); else on = false;
}
function kick() { if (on || !root.isConnected) return; on = true; last = performance.now(); requestAnimationFrame(step); }
function to(b, fast) { // 부드러운 이동 (van Wijk & Nuij)
  vel = null; const a = { ...V }; if (fast || calm.matches || !root.isConnected) { V = { ...b }; fly = null; moving = 0; fix(); ui(); dirty = true; return kick(); }
  const w0 = W / a.k, w1 = W / b.k, x0 = (W / 2 - a.x) / a.k, y0 = (HH / 2 - a.y) / a.k, dx = (W / 2 - b.x) / b.k - x0, dy = (HH / 2 - b.y) / b.k - y0, d2 = dx * dx + dy * dy, r = 1.41421; let F, Z;
  if (d2 < 1e-6) { Z = Math.log(w1 / w0) / r; F = t => [x0, y0, w0 * Math.exp(r * t * Z)]; } else { const d1 = Math.sqrt(d2), b0 = (w1 * w1 - w0 * w0 + 4 * d2) / (4 * w0 * d1), b1 = (w1 * w1 - w0 * w0 - 4 * d2) / (4 * w1 * d1), r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1); Z = (r1 - r0) / r; F = t => { const s = t * Z, u = w0 / (2 * d1) * (Math.cosh(r0) * Math.tanh(r * s + r0) - Math.sinh(r0)); return [x0 + u * dx, y0 + u * dy, w0 * Math.cosh(r0) / Math.cosh(r * s + r0)]; }; }
  moving = 1; fly = { t: 0, T: clamp(Math.abs(Z) * .55, .35, 1.7), at: t => { if (t >= 1) return { ...b }; const [X, Y, w] = F(t), k = W / w; return { k, x: W / 2 - X * k, y: HH / 2 - Y * k }; } }; wm.classList.toggle('in2', b.k > k0 * 1.15); kick();
}
function lim(b) { const o = V; V = { ...b }; fix(); const r = V; V = o; return r; }
function zoom(f, px = W / 2, py = HH / 2, fast) { const c = V, k = clamp(c.k * f, k0, 40), q = k / c.k, b = lim({ k, x: px - (px - c.x) * q, y: py - (py - c.y) * q }); if (fast) { V = b; dirty = true; ui(); kick(); } else to(b); }
function ui() { const s = V.k / k0; wm.classList.toggle('in2', s > 1.15); btn('out').disabled = btn('all').disabled = s < 1.005; btn('in').disabled = V.k > 39.9; }
const room = () => { const r = { l: 24, r: 66, t: 50, b: 84 }; if (card.classList.contains('on')) wide() ? (r.r = clamp(452, 66, W / 2)) : (r.b = clamp(card.offsetHeight + 16, 84, HH - 120)); return r; };
function bounds(A, kmax = 26) { const X = A.map(c => c.x), Y = A.map(c => c.y), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), r = room(), w = W - r.l - r.r, h = HH - r.t - r.b, k = clamp(Math.min(w / (x1 - x0 + .01), h / (y1 - y0 + .01)) * .86, k0, kmax); return lim({ k, x: r.l + w / 2 - (x0 + x1) / 2 * k, y: r.t + h / 2 - (y0 + y1) / 2 * k }); }
let want = null; function center(c, fast) { if (!W || lst.hidden === false) { want = c; return; } const r = room(), k = clamp(V.k, k0 * 5, 40), o = lim({ k, x: r.l + (W - r.l - r.r) / 2 - c.x * k, y: 0 }); to({ k, x: o.x, y: r.t + (HH - r.t - r.b) / 2 - c.y * k }, fast); }
function mark(a) { focus = a; for (const c of CR) c.el.classList.toggle('fade', !!focus && c.a !== focus); for (const b of $('.rg').children) { const p = b.dataset.a === focus; b.setAttribute('aria-pressed', p); if (p) $('.rg').scrollTo({ left: b.offsetLeft - 60, behavior: calm.matches ? 'auto' : 'smooth' }); } dirty = true; kick(); }
function region(a) { const same = focus === a; if (sel) H.nav(''); hideCard(); mark(same ? '' : a); to(same ? home() : bounds(AN[a].my, k0 * 9)); }

/* 손가락과 마우스 */
const P = t => { const b = wm.getBoundingClientRect(); return [t.clientX - b.left, t.clientY - b.top]; }, free = e => !e.target.closest('button:not(.wa),.rg');
function start(p, mode) { fly = vel = null; moving = 1; G = { p, p0: p, t: performance.now(), v: [0, 0], mode }; }
function pan(p) { const n = performance.now(), dt = Math.max(1, n - G.t) / 1000, dx = p[0] - G.p[0], dy = p[1] - G.p[1]; V.x += dx; V.y += dy; G.v = [G.v[0] * .6 + dx / dt * .4, G.v[1] * .6 + dy / dt * .4]; G.p = p; G.t = n; fix(); dirty = true; kick(); }
function end() { if (!G) return; vel = performance.now() - G.t < 60 && Math.hypot(...G.v) > 90 && G.mode === 'pan' && !calm.matches ? { x: clamp(G.v[0], -2200, 2200), y: clamp(G.v[1], -2200, 2200) } : null; if (!vel) moving = 0; G = null; dirty = true; ui(); kick(); }
wm.addEventListener('touchstart', e => { if (!free(e)) return; if (e.touches.length === 2) { const a = P(e.touches[0]), b = P(e.touches[1]); start([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 'pinch'); G.d = Math.hypot(a[0] - b[0], a[1] - b[1]); e.preventDefault(); } else if (e.touches.length === 1) { start(P(e.touches[0]), 'tap'); G.wa = e.target.closest('.wa'); } }, { passive: false });
wm.addEventListener('touchmove', e => { if (!G) return; e.preventDefault(); if (e.touches.length === 2 && G.mode === 'pinch') { const a = P(e.touches[0]), b = P(e.touches[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = Math.hypot(a[0] - b[0], a[1] - b[1]), k = clamp(V.k * d / G.d, k0, 40), q = k / V.k; V.x = m[0] - (G.p[0] - V.x) * q; V.y = m[1] - (G.p[1] - V.y) * q; V.k = k; G.p = m; G.d = d; fix(); wm.classList.toggle('in2', V.k > k0 * 1.15); dirty = true; return kick(); }
  if (e.touches.length !== 1 || G.mode === 'pinch' || G.mode === 'done') return; const p = P(e.touches[0]); if (G.mode === 'tap') { if (Math.hypot(p[0] - G.p0[0], p[1] - G.p0[1]) < 8) return; G.mode = 'pan'; G.p = p; G.t = performance.now(); } pan(p); }, { passive: false });
wm.addEventListener('touchend', e => { if (!G) return; if (G.mode === 'tap') { const p = G.p0, w = G.wa; G = null; moving = 0; dirty = true; kick(); e.preventDefault(); w && V.k / k0 <= 2 ? region(CR.find(c => c.el === w).a) : tap(p, 24); } else if (!e.touches.length) end(); else if (G.mode === 'pinch') { moving = 0; G.mode = 'done'; } }, { passive: false });
wm.addEventListener('touchcancel', () => { G = null; moving = 0; dirty = true; kick(); });
cv.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' || e.button) return; cv.setPointerCapture(e.pointerId); start(P(e), 'm'); });
cv.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; const p = P(e); if (!G) { cv.style.cursor = near(p, 12).length ? 'pointer' : 'grab'; return; } if (G.mode === 'm' && Math.hypot(p[0] - G.p0[0], p[1] - G.p0[1]) > 4) { G.mode = 'pan'; cv.style.cursor = 'grabbing'; } if (G.mode === 'pan') pan(p); });
cv.addEventListener('pointerup', e => { if (e.pointerType === 'touch' || !G) return; if (G.mode === 'm') { const p = G.p0; G = null; moving = 0; tap(p, 14); } else end(); }); cv.addEventListener('dblclick', e => zoom(2.2, ...P(e)));
let wt = 0; wm.addEventListener('wheel', e => { if (e.target.closest('.rg')) { const r = $('.rg'); if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && r.scrollWidth > r.clientWidth + 2) { e.preventDefault(); r.scrollLeft += e.deltaY; } return; } e.preventDefault(); fly = vel = null; moving = 1; zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 20 : 1), -160, 160) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? .012 : .0035)), ...P(e), 1); clearTimeout(wt); wt = setTimeout(() => { moving = 0; dirty = true; kick(); }, 160); }, { passive: false });
cv.addEventListener('keydown', e => { const m = { ArrowLeft: [70, 0], ArrowRight: [-70, 0], ArrowUp: [0, 70], ArrowDown: [0, -70] }[e.key]; if (m) to(lim({ ...V, x: V.x + m[0], y: V.y + m[1] })); else if (e.key === '+' || e.key === '=') zoom(1.8); else if (e.key === '-') zoom(1 / 1.8); else if (e.key === '0') to(home()); else if (e.key === 'Enter') { const n = near([W / 2, HH / 2], 60); if (n[0]) go(n[0]); } else return; e.preventDefault(); });
// 핀 고르기: 여러 개가 붙어 있으면 목록으로 묻는다
function near(p, r) { const R = pinR(), A = []; for (const c of at) { const X = c.x * V.k + V.x, Y = c.y * V.k + V.y, d = Math.min(Math.hypot(p[0] - X, p[1] - Y), c.ok ? Math.hypot(p[0] - X, p[1] - Y + R * 1.55) : 1e9); if (d < r) A.push([d, c]); } A.sort((a, b) => a[0] - b[0]); near.d = A.map(a => a[0]); return A.map(a => a[1]); }
function tap(p, r) { const A = near(p, r); if (!A.length) return close(); if (A.length === 1 || near.d[1] - near.d[0] > 9) return go(A[0]); if (sel) H.nav(''); pickOne(A); }
function pickOne(A) { sel = null; card.classList.remove('full'); const s = A.slice(0, 40); card.innerHTML = `<div class="cb"><div class="near"><p>여기 도시가 ${A.length}곳 있어요</p>${s.map(cityBtn).join('')}</div></div><div class="pn"><button data-x="closer">크게 보기</button><button data-x="close">닫기</button></div>`; card.setAttribute('aria-label', '가까운 도시'); card.near = s; showCard(); }
const cityBtn = c => `<button data-x="city" data-i="${c.i}"><i class="dot" style="--c:${COLOR[c.a]}"></i><span>${esc(c.k)} <small>${esc(c.c)}</small></span>${c.ok ? '<span class="okm">조사 완료</span>' : ''}</button>`;

/* ---------- 도시 카드 ---------- */
const go = c => H.nav(c.i), close = () => { if (sel) H.nav(''); hideCard(); };
function showCard(quiet) { if (!card.classList.contains('on')) back = document.activeElement; card.classList.add('on'); res.hidden = true; if (!quiet) card.focus({ preventScroll: true }); }
function hideCard() { if (!card.classList.contains('on')) return; const had = card.contains(document.activeElement); card.classList.remove('on'); sel = null; dirty = true; kick(); if (had && back?.isConnected) back.focus({ preventScroll: true }); }
const link = (u, what, small) => { u = safeUrl(u); return u ? `<a class="src" href="${esc(u.href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(what)} 출처, ${esc(u.hostname.replace(/^www\./, ''))}, 새 창"><span>${small ? '출처' : '출처 ' + esc(u.hostname.replace(/^www\./, ''))}</span></a>` : ''; };
const orig = b => str(b.o) || str(b.n), gmap = b => `<a class="src gl" href="${esc('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([orig(b), str(sel.e) || sel.k, str(sel.ce) || str(sel.c)].filter(Boolean).join(', ').replace(/[\ud800-\udfff]/gu, '')))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(b.n)} 구글 지도에서 보기, 새 창"><span>구글 지도에서 보기</span></a>`;
const addBtn = (kind, i, b) => { const d = H.added(`${sel.i}|${kind}|${orig(b)}`); return `<button class="ad${d ? ' did' : ''}" data-x="add" data-k="${kind}" data-n="${i}" aria-label="${esc(b.n)} ${d ? esc(d) + '. 다시 담기' : '내 일정에 담기'}">${k(d ? 'ok' : 'plus')}${d ? esc(d) : '내 일정에 담기'}</button>`; };
const items = v => arr(v).filter(b => obj(b) && str(b.n)), closed = z => (str(z) ? (/휴무|휴업|쉼|쉬/.test(z) ? str(z) : str(z) + ' 휴무') : ''), nowl = q => `<span class="now"><b>지금 확인</b>${esc(q.p)}${link(q.u, q.p, 1)}</span>`;
const rows = (A, kind, on = () => true) => `<ul class="rows">${A.map((b, i) => !on(b) ? '' : `<li><div class="h"><b>${esc(b.n)}</b>${str(b.g) ? `<span class="chip">${esc(b.g)}</span>` : ''}${closed(b.z) ? `<span class="chip cz">${esc(closed(b.z))}</span>` : ''}</div>${str(b.o) ? `<span class="or">${esc(b.o)}</span>` : ''}${str(b.d) ? `<p class="di">${esc(b.d)}</p>` : ''}${str(b.w) ? `<p>${esc(b.w)}</p>` : ''}${items(b.q === undefined ? [] : arr(b.q).map(q => ({ ...q, n: str(q?.p) }))).map(nowl).join('')}<div class="ln2">${kind ? addBtn(kind, i, b) : ''}${kind && kind !== 'see' ? gmap(b) : ''}${kind === 'see' ? '' : link(b.u, b.n) || '<span class="none">출처 링크 없음</span>'}</div></li>`).join('')}</ul>`;
// 쇼핑 거르기: 옷 / 기념품 / 기타(모르는 종류). 5곳부터 보인다
const GROUP = { 옷: '옷', 편집숍: '옷', 빈티지: '옷', 백화점: '옷', '쇼핑 거리': '옷', 아웃렛: '옷', 기념품: '기념품', 시장: '기념품', '슈퍼·약국': '기념품' }, groupOf = b => (Object.hasOwn(GROUP, b.g || '') ? GROUP[b.g] : '기타');
let shopF = '';
function shop(A, T) {
  const G = ['옷', '기념품', '기타'].filter(g => A.some(b => groupOf(b) === g)), chips = A.length >= 5 && G.length > 1; if (!chips || !G.includes(shopF)) shopF = '';
  return `${T.length ? `<ul class="tips" aria-label="쇼핑 도움말">${T.map(t => `<li>${esc(t.n)}${link(t.u, t.n, 1)}</li>`).join('')}</ul>` : ''}${chips ? `<div class="fil" role="group" aria-label="종류">${['', ...G].map(g => `<button data-x="shopf" data-f="${g}" aria-pressed="${g === shopF}">${g || '전체'}</button>`).join('')}</div>` : ''}${rows(A, 'shop', b => !shopF || groupOf(b) === shopF)}`;
}
const LISTS = { see: 's', food: 'm', bar: 'b', shop: 'sh', stay: 'h' }, info = c => (obj(c.v) ? c.v : {});
function panel(t) {
  tab = t; const p = card.querySelector('.pan'), d = info(sel), A = items(d[LISTS[t]]), sub = (h, x) => `<div class="sub2"><h3>${h}</h3>${x || ''}</div>`;
  for (const b of card.querySelectorAll('[role=tab]')) { const o = b.dataset.t === t; b.setAttribute('aria-selected', o); b.tabIndex = o ? 0 : -1; if (o) p.setAttribute('aria-labelledby', b.id); }
  p.innerHTML = t === 'food' ? rows(A, 'food') : t === 'bar' ? `<p class="sub2">음주는 만 19세부터</p>${rows(A, 'bar')}` : t === 'shop' ? shop(A, items(d.st)) : t === 'stay' ? (items(d.a).length ? sub('머물 동네') + rows(items(d.a)) : '') + (A.length ? sub('호텔') + rows(A, 'stay') : '')
    : `${sub('볼 것', sel.ok && !/볼 것/.test(str(d.k)) ? '<span class="bdg">기본 정보</span>' : '')}${rows(A, 'see')}${arr(d.f).length ? `<div class="blk"><h3>먹을 것</h3><ul class="eat">${arr(d.f).map(v => `<li>${esc(v)}</li>`).join('')}</ul></div>` : ''}${items(arr(d.q).map(q => ({ ...q, t: str(q?.n), n: str(q?.p) }))).map(q => `<div class="blk">${q.t ? `<h3>${esc(q.t)}</h3>` : ''}${nowl(q)}</div>`).join('')}${str(d.t) ? `<div class="blk"><h3>알아 둘 것</h3><p>${esc(d.t)}</p></div>` : ''}${str(d.w) ? `<div class="blk"><h3>좋은 때</h3><p>${esc(d.w)}</p></div>` : ''}`;
}
function openCity(c, quiet) {
  const a = AN[c.a], Q = a.my, i = Q.indexOf(c), pv = Q[(i - 1 + Q.length) % Q.length], nx = Q[(i + 1) % Q.length], d = info(c), n = obj(d.no) && str(d.no.l) ? d.no : null, TB = [['see', '볼 것·먹을 것', 1], ['food', '음식점', items(d.m).length], ['bar', '술집', items(d.b).length], ['shop', '쇼핑', items(d.sh).length || items(d.st).length], ['stay', '숙소', items(d.a).length || items(d.h).length]].filter(t => t[2]);
  sel = c; if (focus && focus !== c.a) mark(''); card.style.setProperty('--c', a.c); card.style.setProperty('--ci', a.ink); if (!quiet || !TB.some(t => t[0] === tab)) tab = 'see'; shopF = ''; card.classList.toggle('full', TB.length > 1);
  card.innerHTML = `<div class="ch"><h2${c.k.length > 6 ? ' class="long"' : ''}>${esc(c.k)}</h2><p>${esc(c.e)}</p><em>${esc(c.c)}</em>${pic(c.a)}<button class="x" data-x="close" aria-label="닫기">${k('x')}</button></div><div class="pf2"></div><div class="cb"><span class="bdg${c.ok ? ' ok' : ''}">${c.ok ? esc(`${str(d.k) || '정보'} 확인${day(d.d) ? ' · ' + day(d.d) : ''}`) : '기본 정보'}</span>${n ? `<p class="no2"><b>${/경보|여행/.test(n.l) ? '' : '여행경보 '}${esc(n.l)}</b>${str(n.a) ? ', ' + esc(n.a) : ''}${day(n.d) ? ` (${day(n.d)} 기준)` : ''}${link(n.u, '여행경보', 1)}</p>` : ''}${str(d.n) ? `<p class="no2">${esc(d.n)}</p>` : ''}
<button class="mk" data-x="trip">${k('plus')}이 도시로 여행 만들기</button>${TB.length > 1 ? `<div class="tabs2"><div role="tablist" aria-label="${esc(c.k)} 정보 종류">${TB.map(t => `<button role="tab" id="xt-${t[0]}" data-x="tab" data-t="${t[0]}" aria-controls="xtp">${t[1]}</button>`).join('')}</div></div>` : ''}<div class="pan" id="xtp"${TB.length > 1 ? ' role="tabpanel" tabindex="0"' : ''}></div><p class="ask">가기 전에 영업일을 확인해 주세요</p></div>
${Q.length > 1 ? `<div class="pn"><button data-x="city" data-i="${pv.i}" aria-label="이전 도시 ${esc(pv.k)}">${k('prev')}${esc(pv.k)}</button><button data-x="city" data-i="${nx.i}" aria-label="다음 도시 ${esc(nx.k)}">${esc(nx.k)}${k('next')}</button></div>` : ''}`;
  card.setAttribute('aria-label', c.k + ' 정보'); panel(tab); showCard(quiet); center(c); dirty = true; kick();
}
function turn(b) { const s = card.querySelector('.cb'), h = b.closest('.tabs2'), stuck = h.getBoundingClientRect().top <= s.getBoundingClientRect().top + 1; panel(b.dataset.t); if (stuck) { h.style.position = 'static'; const y = h.offsetTop - s.offsetTop; h.style.position = ''; s.scrollTop = y; } }

/* ---------- 찾기와 목록 ---------- */
const search = v => { const q = norm(v), st = c => norm(c.k).startsWith(q) || norm(c.e).startsWith(q); return q ? at.filter(c => c.q.includes(q)).sort((a, b) => st(b) - st(a) || (b.ok || 0) - (a.ok || 0)) : []; };
function list() { listed = true; const v = inp.value, A = v.trim() ? new Set(search(v)) : null; lst.innerHTML = CR.map(c => { const M = c.my.filter(t => !A || A.has(t)); return M.length ? `<section><h2>${pic(c.a)}${esc(c.ar)} <small>${M.length}</small></h2><ul>${M.map(t => `<li><button data-x="city" data-i="${t.i}"><span>${esc(t.k)}<small>${esc(t.c)}</small></span>${t.ok ? `<i class="tick" role="img" aria-label="조사 완료">${k('ok')}</i>` : ''}</button></li>`).join('')}</ul></section>` : ''; }).join('') || '<p style="margin-top:20px">찾는 도시가 아직 없어요</p>'; }
function find() { const v = inp.value; btn('clear').hidden = !v; if (!lst.hidden) return list(); listed = false; const A = search(v); res.hidden = !v.trim(); res.innerHTML = A.length ? `<ul>${A.slice(0, 30).map(c => `<li>${cityBtn(c)}</li>`).join('')}</ul>` : '<p>찾는 도시가 아직 없어요</p>'; }
function view(m) { const L = m === 'list'; if (L === !lst.hidden) return; close(); lst.hidden = !L; wm.hidden = L; btn('map').setAttribute('aria-pressed', !L); btn('list').setAttribute('aria-pressed', L); res.hidden = true; if (L) { if (!listed) list(); } else size(); }
inp.addEventListener('input', find); inp.addEventListener('focus', () => { if (inp.value.trim() && lst.hidden) find(); });
inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { const A = search(inp.value); if (A[0]) { res.hidden = true; inp.blur(); go(A[0]); } } });
root.addEventListener('click', e => {
  const b = e.target.closest('[data-x]'); if (!b) { if (!e.target.closest('.res,.q')) res.hidden = true; return; } const x = b.dataset.x, c = IDS.get(b.dataset.i);
  if (x === 'city' && c) { const pn = b.closest('.pn'), last = pn && !b.nextElementSibling; quiet = !!pn; go(c); quiet = false; if (pn) card.querySelectorAll('.pn button')[last ? 1 : 0]?.focus({ preventScroll: true }); }
  else if (x === 'close') close(); else if (x === 'tab') turn(b); else if (x === 'shopf') { shopF = b.dataset.f; panel('shop'); card.querySelector(`[data-x=shopf][data-f="${shopF}"]`)?.focus({ preventScroll: true }); } else if (x === 'region') region(b.dataset.a); else if (x === 'in') zoom(2); else if (x === 'out') zoom(.5); else if (x === 'all') { focus ? region(focus) : to(home()); } else if (x === 'map' || x === 'list') view(x);
  else if (x === 'clear') { inp.value = ''; find(); inp.focus(); } else if (x === 'closer') { const A = card.near; hideCard(); to(bounds(A, Math.min(40, V.k * 5))); }
  else if (x === 'trip' && sel) H.trip({ id: sel.i, name: sel.k, color: COLOR[sel.a] });
  else if (x === 'add' && sel) { const v = items(info(sel)[LISTS[b.dataset.k]])[+b.dataset.n]; if (v) H.add({ city: sel.i, cityKo: sel.k, cityEn: str(sel.e) || sel.k, kind: b.dataset.k, name: str(v.n), orig: orig(v), note: str(v.w), key: `${sel.i}|${b.dataset.k}|${orig(v)}` }); }
});
let quiet = false;
card.addEventListener('keydown', e => { const b = e.target.closest('[role=tab]'), d = { ArrowRight: 1, ArrowLeft: -1, Home: 'a', End: 'z' }[e.key]; if (!b || !d) return; e.preventDefault(); const A = [...b.parentNode.children], n = d === 'a' ? A[0] : d === 'z' ? A.at(-1) : A[(A.indexOf(b) + d + A.length) % A.length]; turn(n); n.focus({ preventScroll: true }); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !root.isConnected || document.querySelector('dialog[open]')) return; if (!res.hidden) res.hidden = true; else close(); });
new ResizeObserver(size).observe(wm); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', colors); document.fonts?.ready.then(() => { wid.clear(); pics.clear(); dirty = true; kick(); });
return {
  root, has: id => IDS.has(id), size: () => { size(); dirty = true; kick(); },
  show(id) { const c = IDS.get(id); if (c) { if (sel !== c || !card.classList.contains('on')) openCity(c, quiet); } else if (sel) hideCard(); },
  refresh() { if (!sel) return; const f = document.activeElement, i = card.contains(f) ? [...card.querySelectorAll('button,a')].indexOf(f) : -1; panel(tab); if (i >= 0) card.querySelectorAll('button,a')[i]?.focus({ preventScroll: true }); },
  _: { get V() { return V; }, get k0() { return k0; }, T, CR, zoom, region, draw, set(v) { V = v; fix(); dirty = true; draw(); CR.forEach(put); } },
};
}
return { init };
})();
