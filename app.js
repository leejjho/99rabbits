// 화면 + 공동 편집. 일정 내용은 전부 Firestore에 있고, 문서 하나 = 항목 하나.
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ic = (n, c = '') => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const U = { view: 'plan', day: '', sort: false, map: null, smap: null, saved: false, arc: false };  // 화면 상태. map: null(기본) | {q,label,item} | 'mine'
const server = Object.fromEntries(COLS.map(c => [c, new Map()]));
const live = new Set(), got = new Set();                      // 서버 확인을 마친 / 한 번이라도 받은 모음
let cur = '', trips = new Map(), tripsLive = false, tripsGot = false, ghost = null, mainEmpty = false; // 지금 연 여행 · 여행 목록
// 여행 세 종류: trip(처음부터 셋이 쓰던 것) · room(초대 링크로 같이) · mine(나만 보기, 잠금). 이름표의 모양으로 가른다
let legacy = false, rooms = new Map(), roomsLive = false, roomsGot = false;
const CLOSED = Store.CLOSED, kindOf = Store.kind, mineOf = () => Store.mine(), lockSt = () => mineOf()?.state() || 'load', homeLive = () => (legacy ? tripsLive : roomsLive);
const docOf = id => { const k = kindOf(id); return k === 'mine' ? mineOf()?.trips().get(id) : k === 'room' ? rooms.get(id) : trips.get(id); };
const seeWho = id => (kindOf(id) === 'mine' ? '나만 볼 수 있어요.' : '모두에게 보여요.');
let phase = 'boot', email = '', gateMsg = '', wasLive = false, slow = false, saveErr = '', busyReset = null, slowT = 0;

// ---------- 데이터 ----------
const isLive = () => live.size === COLS.length;
const hasData = () => server.days.size > 0;
const isOff = () => navigator.onLine === false || (cur ? wasLive && !isLive() : (legacy ? tripsGot : roomsGot) && !homeLive() && !slow && wasList);
let wasList = false;
const canEdit = () => phase === 'in' && !!cur && !busyReset && got.size === COLS.length && (isLive() || hasData());
function put(path, op, data) {
  if (!canEdit()) return;
  const [c, id] = path.split('/'), m = server[c] = new Map(server[c]);   // 화면에 먼저 반영하고 보낸다
  if (op === 'delete') m.delete(id); else m.set(id, op === 'set' ? data : { ...m.get(id), ...data });
  saveErr = ''; Store.write(path, op, data); draw();
}
const lastSeen = new Map();
function failed(path, op, data, code, t) {
  if (kindOf(t) === 'mine' && code === 'locked') return toast('내 여행이 잠겨서 저장하지 못했어요. 열고 다시 고쳐 주세요.');
  if (code === 'unreadable') return toast('읽지 못한 항목이라 덮어쓰지 않았어요.');
  if (t !== cur && path) return toast('다른 여행에 저장하지 못한 내용이 있어요.');
  const [c, id] = path.split('/');
  if (!path) { saveErr = t === cur && cur ? '저장하지 못했어요. 다시 고쳐 주세요.' : ''; toast(code === 'permission-denied' ? '이 계정에는 권한이 없어 저장하지 못했어요.' : '저장하지 못했어요. 인터넷을 확인하고 다시 해 주세요.'); } else if (code === 'not-found' && op === 'update') {
    const full = { ...lastSeen.get(path), ...data };
    if (S?.path === path) closeSheet(true);
    toast('다른 사람이 지운 항목이라 저장하지 못했어요.', '다시 살리기', () => put(path, 'set', full));
  } else if (code === 'permission-denied') { saveErr = '이 계정에는 권한이 없어 저장하지 못했어요.'; toast(saveErr); }
  else { saveErr = code === 'resource-exhausted' ? '오늘 무료 사용량을 다 써서 저장하지 못했어요. 내일 다시 해 주세요.' : '저장하지 못했어요. 다시 고쳐 주세요.'; toast(saveErr); }
  console.warn('write', ...(kindOf(t) === 'mine' ? [] : [c, id]), code); draw();
}
const all = c => server[c];
const list = (c, f) => { const o = []; for (const [id, d] of all(c)) { const x = { ...d, id }; if (!f || f(x)) o.push(x); } return o.sort(byOrder); };
const one = path => { const [c, id] = path.split('/'); const d = all(c).get(id); return d ? { ...d, id } : null; };
const days = () => list('days', d => !d.off).sort((a, b) => (str(a.date) < str(b.date) ? -1 : str(a.date) > str(b.date) ? 1 : byOrder(a, b)));
const itemsOf = d => (d ? list('items', x => x.day === d) : orphans(days()));
const rowsOf = t => list('rows', x => x.table === t);
const mapDocs = () => list('maps', x => okPic(x.id));
const savedList = () => list('saved').sort((a, b) => num(b.addedAt) - num(a.addedAt) || (a.id < b.id ? -1 : 1));
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const snapshotData = () => ({
  meta: one('meta/trip') || {}, days: days(), items: list('items'), lodging: list('lodging'), tables: list('tables'), rows: list('rows'), checks: list('checks'), maps: mapDocs(), board: boardOf(cur),
});
const tripName = () => { const y = str(days()[0]?.date).slice(0, 4), t = str(one('meta/trip')?.title).replace(/[\\/:*?"<>|\u0000-\u001f\ud800-\udfff]/g, ' ').replace(/ +/g, ' ').trim().slice(0, 60).trim() || '여행'; return /^\d{4}$/.test(y) && !t.includes(y) ? `${t} ${y}` : t; };

// ---------- 상태 표시 ----------
function status() {
  const el = $('#state'), pend = phase === 'in' && Store.pending(); let s, t;
  document.body.classList.toggle('gate', phase !== 'in'); document.body.classList.toggle('home', phase === 'in' && !cur && !X); document.body.classList.toggle('explore', phase === 'in' && !!X); const kd = phase === 'in' && cur && !X ? kindOf(cur) : '', ke = $('#kind'), shut = kd === 'mine' && lockSt() !== 'open'; const hb = $('#homebtn'), hx = phase === 'in' && X ? '뒤로' : '여행 목록'; if (hb.getAttribute('aria-label') !== hx) { hb.setAttribute('aria-label', hx); hb.innerHTML = X ? ic('back') : '<svg class="logo" aria-hidden="true"><use href="#mk"/></svg>'; } ke.hidden = !kd; if (ke.dataset.k !== kd) { ke.dataset.k = kd; ke.innerHTML = kd ? `${ic(kd === 'mine' ? 'lock' : 'people')}${kd === 'mine' ? '나만 보기' : '같이 쓰기'}` : ''; } document.body.classList.toggle('shut', shut);
  if (saveErr) [s, t] = ['err', '저장 못 함'];
  else if (shut) [s, t] = lockSt() === 'locked' || lockSt() === 'none' ? ['ro', '잠김'] : ['load', '확인 중'];
  else if (isOff()) [s, t] = ['off', pend ? '오프라인 · 저장 대기' : '오프라인'];
  else if (cur ? !isLive() : !homeLive()) [s, t] = slow ? ['off', '연결 지연'] : ['load', '불러오는 중'];
  else if (pend || busyReset || (S && dirtyCount())) [s, t] = ['busy', '저장 중'];
  else [s, t] = ['ok', '저장됨'];
  if (el.textContent !== t) el.textContent = t; el.dataset.s = s;
  const b = $('#banner'); let m = '';
  if (phase !== 'in') m = '';
  else if (isOff()) m = pend ? '인터넷이 끊겼어요. 고친 내용은 이 기기에 보관했다가 연결되면 저장됩니다.' : '인터넷이 끊겼어요. 이 기기에 저장된 일정을 보여 주고 있고, 열어 본 여행은 고칠 수도 있어요.';
  else if (shut) m = '';
  else if (slow && !(cur ? isLive() : homeLive())) m = (cur ? hasData() : trips.size + rooms.size) ? '서버 확인이 늦어지고 있어요. 이 기기에 저장된 일정을 먼저 보여 드려요.' : '일정을 아직 불러오지 못했어요. 인터넷 연결을 확인해 주세요. 연결되면 자동으로 나타납니다.';
  if (b.textContent !== m) b.textContent = m; b.hidden = !m;
}
addEventListener('online', () => { if (phase === 'nocheck') Store.retry(); Store.myCode(); if (phase === 'in') mineChanged(); draw(); });
addEventListener('beforeunload', e => { if (Store.sealing()) { e.preventDefault(); e.returnValue = ''; } }); // 잠그는 중인 글이 있으면 붙잡는다
addEventListener('offline', () => { ensureMain(); draw(); });
let toastT;
function toast(msg, label, fn) {
  const t = $('#toast'); clearTimeout(toastT); t.textContent = '';
  const s = document.createElement('span'); s.textContent = msg; t.append(s);
  if (label) { const b = document.createElement('button'); b.textContent = label; const at = cur; b.onclick = () => { t.hidden = true; if (at === cur) fn(); }; t.append(b); }
  else t.style.paddingRight = '16px';
  const host = $('#sheet').open ? $('#sheet') : $('#zoom').open ? $('#zoom') : document.body; host.append(t);
  t.hidden = false; toastT = setTimeout(() => { t.hidden = true; }, label ? 10000 : 5000);
}

// ---------- 바뀐 부분만 다시 그리기 ----------
function make(h) { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; }
function patch(el, parts) {
  const old = new Map(); for (const c of [...el.children]) c._k ? old.set(c._k, c) : c.remove();
  let at = null;
  for (const p of parts) {
    let n = old.get(p.k); old.delete(p.k);
    if (!n || n._h !== p.h) {
      const f = make(p.h); f._k = p.k; f._h = p.h;
      if (n) {
        const q = 'button,a,input,tr', i = n.contains(document.activeElement) ? [n, ...$$(q, n)].indexOf(document.activeElement) : -1;
        n.replaceWith(f); if (i >= 0) [f, ...$$(q, f)][i]?.focus({ preventScroll: true });
      }
      n = f;
    }
    const want = at ? at.nextSibling : el.firstChild;
    if (n !== want || !n.parentNode) el.insertBefore(n, want);
    at = n;
    for (const s in p.kids || {}) { const host = $(s, n); if (host) patch(host, p.kids[s]); }
  }
  for (const n of old.values()) n.remove();
}
let dq = 0;
function draw() { if (!dq) dq = requestAnimationFrame(() => { dq = 0; render(); }); }

// ---------- 조각들 ----------
const chk = (d, show = true) => (d.flag ? `<p class="fl"><span class="chk">확인 필요</span>${show && str(d.flagNote) ? ' ' + esc(d.flagNote) : ''}</p>` : '');
const placeQ = (p, city) => (str(p.name).trim() ? placeQuery(p.name, city) : p.url ? nameFromUrl(p.url) : '');
const pins = (d, city, onMap = true) => {
  const p = placesOf(d); return p.length ? `<div class="pp">${p.map((x, i) => {
    const q = placeQ(x, city), href = esc(placeLink(x, city)), open = `target="_blank" rel="noopener noreferrer" href="${href}"`;
    return onMap && q ? `<span class="pin2"><button class="pin" data-act="show" data-p="${esc(d.id)}" data-i="${i}">${ic('pin')}${esc(placeLabel(x))}</button><a class="pin" ${open} aria-label="${esc(placeLabel(x))} 구글지도 앱으로 열기">${ic('out')}</a></span>` : `<a class="pin" ${open}>${ic('pin')}${esc(placeLabel(x))}</a>`;
  }).join('')}</div>` : '';
};
const pic = (n, cls = '', alt = '') => (n && okPic(n) ? `<img class="${cls}" data-img="${esc(n)}" alt="${esc(alt)}">` : '');
// 사진은 데이터베이스에서 받아 넣는다. 화면 가까이 온 것부터
const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); fillPic(e.target); } }, { rootMargin: '600px' });
async function fillPic(el) { const r = await Store.image(el.dataset.img); if (r) { el.src = r.url; el.hidden = false; } else { el.hidden = true; delete el.dataset.on; } }
function hydrate(root = document) { for (const el of $$('img[data-img]:not([data-on])', root)) { el.dataset.on = 1; io.observe(el); } }
let fetched = false;
async function keepPics() { // 여행 중 오프라인에서도 보이게 사진을 미리 받아 둔다
  if (fetched || !isLive() || navigator.connection?.saveData) return; fetched = true; const t = cur;
  for (const id of Object.keys(server.meta.get('images')?.names || {})) { if (cur !== t) return; if (okPic(id)) await Store.image(id); await wait(60); }
}
const editBtn = (path, label, cls = '') => (canEdit() ? `<button class="ic ghost ${cls}" data-act="edit" data-p="${esc(path)}" aria-label="${esc(label)} 수정">${ic('edit')}</button>` : '');

function vPlan() {
  const ds = days();
  if (!ds.length) return [emptyPart()];
  if (U.day === 'all') return vAll(ds);
  if (U.day === 'none') return vNone(ds);
  const i = Math.max(0, ds.findIndex(d => d.id === U.day)), d = ds[i], city = CITY[d.city] ? d.city : '', dt = dateOf(d.date);
  const its = itemsOf(d.id), rt = routeOf(its, city), pv = ds[i - 1], nx = ds[i + 1];
  const way = rt.segs.length ? `<div class="way">${rt.segs.map((s, k) => `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(s.url)}">${ic('route')}${rt.segs.length > 1 ? `구글지도 앱 ${k + 1}/${rt.segs.length}` : '구글지도 앱으로 열기'}</a>`).join('')}</div>` : '';
  const hint = [rt.segs.length > 1 ? `휴대폰 구글지도는 한 번에 5곳까지라 앱에서는 ${rt.segs.length}구간으로 나눠 열어요.` : '', rt.skipped ? `공유 링크로 넣은 ${rt.skipped}곳은 동선에서 빠져요. 장소 이름으로 적으면 들어갑니다.` : ''].filter(Boolean).join(' ');
  const hero = `<article class="hero tk"><div class="tk-m">${pic(d.pic, 'pic')}<div class="in"><div class="big"><b>${dt ? dt.day : '–'}</b><span><strong>${esc(cityOf(city).ko)}</strong>${dt ? `${dt.m}월 ${dt.w}요일` : '날짜 없음'} · DAY ${i + 1}</span>${editBtn('days/' + d.id, '이 날의 제목·메모')}</div>
<h2>${esc(d.title) || '제목 없음'}</h2>${str(d.tag) ? `<p>${esc(d.tag)}</p>` : ''}${str(d.note) ? `<p>${esc(d.note)}</p>` : ''}${d.flag ? `<p><span class="chk">확인 필요</span> ${esc(d.flagNote)}</p>` : ''}</div></div>${str(d.stay) ? `<div class="tk-s"><span class="n">숙소</span><b>${esc(d.stay)}</b></div>` : ''}</article>`;
  const cont = server.meta.get('import')?.done === false ? prepBtn() : '';
  const mp = mapPart(d, its, rt, way + (hint ? `<small>${hint}</small>` : ''));
  const tools = canEdit() ? `<div class="bar"><button class="dark-btn" data-act="add" data-c="items" data-day="${esc(d.id)}">${ic('plus')}일정 추가</button>${its.length > 1 ? `<button data-act="sort" aria-pressed="${U.sort}">${U.sort ? '순서 바꾸기 끝' : '순서 바꾸기'}</button>` : ''}</div>` : '<div></div>';
  const nav = `<div class="nx">${[pv && [pv, '이전 날'], nx && [nx, '다음 날']].filter(Boolean).map(([x, t]) => `<button data-c="${esc(x.city)}" data-act="day" data-d="${esc(x.id)}">${t}<b>${mmdd(x.date)} ${dateOf(x.date)?.w || ''}</b>${esc(x.title)}</button>`).join('')}</div>`;
  return [{ k: 'day-' + d.id, h: `<section class="day" data-c="${city}"><div class="lc"><div class="hh"></div><div class="mm" id="daymap"></div><div class="qs"></div></div><div class="plan"><ol id="timeline"></ol><div class="t2"></div></div></section>`, kids: {
    '.hh': [{ k: 'hero', h: hero }, ...xLink(d, its)], '.mm': mp, '.qs': quickSaved(city),
    '#timeline': its.length ? its.map((x, k) => itemPart(x, city, k, its.length)) : [{ k: 'none', h: '<li class="empty">이 날은 아직 일정이 없어요.</li>' }],
    '.t2': [...(cont ? [{ k: 'cont', h: `<p class="warnbox" style="margin-bottom:10px">일정을 가져오다 멈췄어요. ${cont}</p>` }] : []), { k: 'tools', h: tools }, { k: 'nav', h: nav }],
  } }];
}
// 구글지도 틀. 내 여행은 누르기 전에는 구글에 아무것도 보내지 않는다 (지도마다 한 번씩 누른다)
const gmOk = new Set(), gmAsk = src => kindOf(cur) === 'mine' && !gmOk.has(src), gmBtn = src => `<div class="gm off"><p style="margin-bottom:12px">지도를 보면 장소 이름이 구글로 전송돼요.</p><button data-act="gmap" data-src="${esc(src)}">${ic('map')}지도 보기</button></div>`;
// 그날의 구글지도. 고른 것이 바뀔 때만 iframe이 새로 만들어진다
function mapPart(d, its, rt, links) {
  const mine = myMapsEmbed(one('meta/trip')?.mymaps), sel = U.map === 'mine' ? (mine ? 'mine' : null) : U.map, pins = sel === 'pins', stops = rt.stops.slice(0, MAP_STOPS());
  let src = '', cap = '';
  if (sel === 'mine') { src = mine; cap = '우리 지도'; }
  else if (pins) { const s = dayStops(); cap = `핀 지도${s.none ? ` · 위치 없음 ${s.none}곳` : ''}`; }
  else if (sel) { src = embedUrl({ q: sel.q }); cap = sel.label; }
  else if (stops.length > 1) { src = embedUrl({ stops }); cap = `전체 동선 · ${stops.length}곳${rt.stops.length > stops.length ? ` (앞 ${stops.length}곳만)` : ''}`; }
  else if (stops.length) { src = embedUrl({ q: stops[0] }); cap = stops[0].split(',')[0]; }
  const some = pins || dayStops().out.length; if (!src && !mine && !some) return [];
  const off = navigator.onLine === false, b = (on, act, t) => `<button data-act="${act}" aria-pressed="${on}">${t}</button>`;
  return [{ k: 'bar', h: `<div class="mbar"><p>${ic('map')}<b>${esc(cap) || '지도'}</b></p><div>${stops.length && (sel || mine) ? b(!sel, 'route', '전체 동선') : ''}${some ? b(pins, 'pins', '핀 지도') : ''}${mine ? b(sel === 'mine', 'mine', '우리 지도') : ''}${sel && sel.item ? '<button data-act="back">일정으로</button>' : ''}</div></div>` },
    ...(pins ? [pinBox(), ...pinCard()] : [{ k: 'map-' + (off ? 'off' : (src && gmAsk(src) ? 'ask-' : '') + src), h: !off && src && gmAsk(src) ? gmBtn(src) : off || !src ? `<div class="gm off"><p>${off ? '인터넷이 연결되면 구글지도가 보여요.' : '위에서 볼 지도를 골라 주세요.'}</p></div>` : `<div class="gm"><iframe title="구글지도: ${esc(cap)}" src="${esc(src)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>` }]),
    ...(links ? [{ k: 'links', h: `<div class="mlinks">${links}</div>` }] : [])];
}
const orphans = ds => { const ok = new Set(ds.map(d => d.id)); return list('items', x => !ok.has(x.day)); };
function vNone(ds) {
  const L = orphans(ds);
  return [{ k: 'none', h: '<section class="wrap" data-c=""><h2>날짜 미정</h2><p class="mut" style="margin-bottom:14px">연필을 눌러 날짜를 고르면 그 날로 옮겨져요.</p><ol id="timeline"></ol><div class="t2"></div></section>', kids: { '#timeline': L.length ? L.map((x, k) => itemPart(x, '', k, L.length)) : [{ k: 'x', h: '<li class="empty">날짜가 없는 일정이 없어요.</li>' }], '.t2': [{ k: 'a', h: canEdit() ? `<div class="bar"><button class="dark-btn" data-act="add" data-c="items" data-day="">${ic('plus')}일정 추가</button></div>` : '<div></div>' }] } }];
}
function itemPart(x, city, k, n) {
  const t = str(x.time).trim(), wide = t && !/^[\d:.~\-– ]{1,7}$/.test(t);
  const side = !canEdit() ? '' : U.sort ? `<div style="display:flex"><button class="ic" data-act="up" data-p="items/${esc(x.id)}" aria-label="위로" ${k ? '' : 'disabled'}>${ic('up')}</button><button class="ic" style="margin-left:4px" data-act="down" data-p="items/${esc(x.id)}" aria-label="아래로" ${k < n - 1 ? '' : 'disabled'}>${ic('dn')}</button></div>` : editBtn('items/' + x.id, str(x.title));
  return { k: x.id, h: `<li class="it${t ? '' : ' sub'}">${str(x.move) ? `<div class="mv"><span></span><i></i><p>${ic('route')}${esc(x.move)}</p></div>` : ''}<div class="row"><time class="${wide ? 'w' : t.length > 5 ? 'l' : ''}">${esc(t)}</time><span class="rail"></span><div class="bd"><h3>${esc(x.title) || '<span class="mut">제목 없음</span>'}</h3>${str(x.note) ? `<p class="nt">${esc(x.note)}</p>` : ''}${chk(x)}${pins(x, city)}${pic(x.pic, 'ph', str(x.title))}</div>${side}</div></li>` };
}
function vAll(ds) {
  const out = [], seq = [], T = tripList().find(t => t.id === cur), B = T && boardOf(cur); if (B && (B.flights.length || B.pax.length)) out.push({ k: 'pass', h: '<section class="wrap" style="padding-bottom:20px"><div class="pass"></div></section>', kids: { '.pass': [tripCard(T, true)] } });
  for (const d of ds) { const c = CITY[d.city] ? d.city : '', l = seq[seq.length - 1]; l && l.c === c ? l.d.push(d) : seq.push({ c, d: [d] }); }
  for (const g of seq) {
    const a = mmdd(g.d[0].date), b = mmdd(g.d[g.d.length - 1].date);
    out.push({ k: 'city-' + g.c + g.d[0].id, h: `<section class="city" data-c="${g.c}">${pic(cityOf(g.c).pic)}<div class="in"><h2>${esc(cityOf(g.c).en || cityOf(g.c).ko || '일정')}<small>${cityOf(g.c).en ? esc(cityOf(g.c).ko) + ' · ' : ''}${a === b ? a : a + ' – ' + b}</small></h2><div class="ovr"></div></div></section>`, kids: {
      '.ovr': g.d.map(d => ({ k: d.id, h: `<button data-act="day" data-d="${esc(d.id)}"><b>${mmdd(d.date)}<small>${dateOf(d.date)?.w || ''}요일</small></b><span>${esc(daySummary(d, itemsOf(d.id))) || '일정 없음'}${d.flag ? ' <span class="chk">확인 필요</span>' : ''}${str(d.stay) ? `<em>숙소 · ${esc(d.stay)}</em>` : ''}</span>${ic('rt')}</button>` })) } });
  }
  out.push({ k: 'ovt', h: '<section class="wrap"><div class="cards"></div></section>', kids: { '.cards': [...tablesFor(t => t.view === 'plan'), addTable('plan')] } });
  return out;
}
const addTable = (view, city = '') => ({ k: 'add', h: canEdit() ? `<div class="bar"><button data-act="addt" data-v="${view}" data-c="${esc(city)}">${ic('plus')}표 추가</button></div>` : '<div></div>' });
const addPic = () => (canEdit() ? '<label class="btn" for="upimg">사진·지도 올리기</label><input class="vh" type="file" id="upimg" data-act="upimg" accept="image/jpeg,image/png,image/webp">' : '');
function tablesFor(f) {
  return list('tables', f).map(t => {
    const cols = (Array.isArray(t.cols) && t.cols.length ? t.cols : ['내용']).slice(0, 5).map(str), rs = rowsOf(t.id), nm = cols.length > 1 && rs.length && rs.every(r => cols.every((_, i) => /^[\d:.\s★]*$/.test(str(r[CELLS[i]])))), ed = canEdit();
    const head = `<div class="hdr"><div><h3>${esc(t.title)}</h3>${str(t.sub) ? `<p class="mut" style="margin:0">${esc(t.sub)}</p>` : ''}</div>${editBtn('tables/' + t.id, str(t.title))}</div>`;
    const foot = `${str(t.note) ? `<p class="mut">${esc(t.note)}</p>` : ''}${chk(t)}${ed ? `<button class="add" data-act="add" data-c="rows" data-table="${esc(t.id)}">${ic('plus')}줄 추가</button>` : ''}`;
    const act = r => (ed ? `data-act="edit" data-p="rows/${esc(r.id)}" tabindex="0" role="button" aria-label="${esc(r.a)} 수정"` : '');
    if (rs.some(r => (r.pic && okPic(r.pic)))) return { k: t.id, h: `<div class="tb full" data-c="${esc(t.city)}">${head}<div class="shots"></div>${foot}</div>`, kids: { '.shots': rs.map(r => ({ k: r.id, h: `<${ed ? 'button' : 'div'} ${ed ? `data-act="edit" data-p="rows/${esc(r.id)}"` : ''}>${pic(r.pic)}<b>${esc(r.a)}</b>${esc(r.b)}${r.flag ? ' <span class="chk">확인 필요</span>' : ''}</${ed ? 'button' : 'div'}>` })) } };
    return { k: t.id, h: `<div class="tb${cols.length > 4 ? ' full' : ''}" data-c="${esc(t.city)}">${head}<table class="${nm ? 'nm' : 't3'}">${cols.length > 1 ? `<thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>` : ''}<tbody></tbody></table>${foot}</div>`, kids: { tbody: rs.length ? rs.map(r => ({ k: r.id, h: `<tr class="${r.mark ? 'mk' : ''}" ${act(r)}>${cols.map((_, i) => `<td>${esc(r[CELLS[i]])}${i === cols.length - 1 && r.flag ? ' <span class="chk">확인 필요</span>' : ''}</td>`).join('')}</tr>` })) : [{ k: 'none', h: `<tr><td colspan="${cols.length}" class="mut">내용 없음</td></tr>` }] } };
  });
}
// ---------- 저장한 장소와 폴더 ----------
const F = { on: new Set(), city: '*', q: '', sel: null, more: 60, noloc: false, pin: '', focus: false }; // 거르기 상태. sel: 고르는 중이면 Set
const folders = () => list('folders');
const folderOf = s => (server.folders.has(s.folder) ? s.folder : '');
const cityTag = s => (Object.hasOwn(CITY, s.city) ? s.city : str(s.area).trim() ? 'a:' + str(s.area).trim() : '');
const folderCity = f => (Object.hasOwn(CITY, f.city) ? f.city : guessCity(f.name));
function savedView(first) { // 거른 목록. first: 먼저 보일 도시
  const q = plain(F.q), nm = new Map(folders().map(f => [f.id, str(f.name)]));
  const L = savedList().filter(s => (!F.on.size || F.on.has(folderOf(s))) && (!F.noloc || !okLL(s)) && (F.city === '*' || cityTag(s) === F.city) && (!q || plain([s.name, s.addr, s.area, s.note, s.category, nm.get(s.folder)].map(str).join(' ')).includes(q)));
  return first ? [...L.filter(s => s.city === first), ...L.filter(s => s.city !== first)] : L;
}
function planned() { // 어느 날 일정에 들어 있는지 한 번에
  const m = new Map(), D = new Map(days().map(d => [d.id, d])); for (const i of list('items', x => D.has(x.day))) for (const p of placesOf(i)) for (const k of [p.url && okMapUrl(p.url), placeQ(p, D.get(i.day).city)]) if (k) m.set(k, (m.get(k) || new Set()).add(mmdd(D.get(i.day).date))); return m;
}
function savedCard(s, on) {
  const q = savedQ(s), d = new Date(num(s.addedAt)), at = on.get(okMapUrl(s.url)) || on.get(q), f = server.folders.get(s.folder), sel = F.sel?.has(s.id);
  const by = [f && F.on.size !== 1 && esc(f.name), esc(s.category), esc(s.addr) || esc(s.area), str(s.addedBy).trim() && `${esc(str(s.addedBy).trim().slice(0, 40))} 등록`, num(s.addedAt) > 0 && `${d.getMonth() + 1}/${d.getDate()}`].filter(Boolean).join(' · ');
  const body = `<b>${esc(s.name) || '이름 없음'}</b>${at ? `<em>${[...at].join(', ')} 일정에 있음</em>` : ''}${str(s.note) ? `<span class="nt">${esc(s.note)}</span>` : ''}${by ? `<span>${by}</span>` : ''}`, c = f ? safeColor(str(f.color)) : CITY[s.city]?.color || '#8a8a8a', dot = `--fc:${tone(c)}`;
  return { k: s.id, h: F.sel ? `<label class="sp pick" style="${dot}"><input type="checkbox" data-act="spick" data-s="${esc(s.id)}" ${sel ? 'checked' : ''}><span class="nm">${body}</span></label>`
    : `<article class="sp${F.pin === s.id ? ' cur' : ''}" style="${dot}"><button class="nm" data-act="sshow" data-s="${esc(s.id)}" ${q ? '' : 'disabled'} aria-label="${esc(s.name)} 지도에서 보기">${body}</button>${canEdit() && F.noloc ? `<button data-act="locate" data-s="${esc(s.id)}">위치 찾기</button>` : canEdit() && days().length ? `<button class="ic ghost" data-act="splan" data-s="${esc(s.id)}" aria-label="${esc(s.name)} 일정에 넣기">${ic('plus')}</button>` : ''}<a class="btn ic ghost" target="_blank" rel="noopener noreferrer" href="${esc(savedLink(s))}" aria-label="${esc(s.name)} 구글지도 앱으로 열기">${ic('out')}</a>${editBtn('saved/' + s.id, str(s.name))}</article>` };
}
const tone = c => `light-dark(${c},${darkOf(c)})`; // 어두운 화면에서는 밝힌 색
const addBtn = () => (canEdit() ? `<button class="dark-btn" data-act="padd">${ic('plus')}장소 등록</button>` : '');
function savedParts(first) {
  const all = savedList(), n = new Map(); for (const s of all) n.set(folderOf(s), (n.get(folderOf(s)) || 0) + 1);
  for (const i of F.on) if (i && !server.folders.has(i)) F.on.delete(i); if (F.sel) for (const id of F.sel) if (!server.saved.has(id)) F.sel.delete(id);
  let FS = folders(); if (first) FS = [...FS.filter(f => folderCity(f) === first), ...FS.filter(f => folderCity(f) !== first)];
  const chip = (id, name, c, color) => `<button data-act="sfold" data-f="${esc(id)}" aria-pressed="${id === '*' ? !F.on.size : F.on.has(id)}">${color ? `<i style="--fc:${tone(color)}"></i>` : ''}${esc(name)} <b>${c}</b></button>`;
  const tags = [...new Set(all.map(cityTag))].filter(Boolean), tn = t => (t.startsWith('a:') ? t.slice(2) : CITY[t].ko), only = F.on.size === 1 ? [...F.on][0] : '', f = server.folders.get(only), url = f && okMapUrl(f.url), L = savedView(first), on = planned();
  if (F.city !== '*' && !tags.includes(F.city)) F.city = '*';
  const lost = all.filter(s => (!F.on.size || F.on.has(folderOf(s))) && !okLL(s)).length, geo = lost < all.length || all.some(okLL); if (!lost) F.noloc = false;
  const opt = tags.sort((a, b) => (tn(a) < tn(b) ? -1 : 1)).map(t => `<option value="${esc(t)}" ${F.city === t ? 'selected' : ''}>${esc(tn(t))}</option>`).join('');
  return [
    { k: 'chips', h: FS.length || all.length ? `<div class="chips" role="group" aria-label="폴더">${chip('*', '전체', all.length)}${FS.map(x => chip(x.id, str(x.name) || '이름 없음', n.get(x.id) || 0, safeColor(str(x.color)))).join('')}${FS.length && n.get('') ? chip('', '폴더 없음', n.get(''), '#8a8a8a') : ''}</div>` : '<div></div>' },
    { k: 'fold', h: f ? `<div class="svbar">${url ? `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${ic('out')}구글지도 목록 열기</a>` : ''}${canEdit() ? `<button data-act="edit" data-p="folders/${esc(only)}">${ic('edit')}폴더 수정</button>` : ''}</div>` : '<div></div>' },
    ...(geo && U.view !== 'plan' ? [pinBox(), ...pinCard()] : []),
    ...(lost ? [{ k: 'nl', h: `<div class="svbar"><button data-act="noloc" aria-pressed="${F.noloc}">${F.noloc ? '모두 보기' : `위치 없음 ${lost}곳`}</button></div>` }] : []),
    ...(U.view !== 'plan' ? geoParts() : []),
    ...(all.length > 7 ? [{ k: 'find', h: '<div class="find"><input type="search" id="sq" maxlength="80" placeholder="장소 찾기" aria-label="장소 찾기" autocomplete="off"><div class="fc"></div></div>', kids: { '.fc': tags.length > 1 ? [{ k: 'c', h: `<select id="scity" aria-label="도시"><option value="*">모든 도시</option>${opt}</select>` }] : [] } }] : []),
    ...(canEdit() && all.length > 1 ? [{ k: 'selb', h: `<div class="svbar"><button data-act="ssel">${F.sel ? '고르기 끝' : '여러 곳 고르기'}</button>${F.sel ? `<button data-act="sall">보이는 ${L.length}곳 모두</button>` : ''}</div>` }] : []),
    { k: 'list', sub: L.length ? L.slice(0, F.more).map(s => savedCard(s, on)) : [{ k: 'none', h: `<p class="mut">${all.length ? '조건에 맞는 장소가 없어요.' : '아직 저장한 장소가 없어요. 구글지도에서 찾은 곳을 등록해 보세요.'}</p>` }] },
    ...(L.length > F.more ? [{ k: 'more', h: `<button style="width:100%;margin-top:10px" data-act="smore">${L.length - F.more}곳 더 보기</button>` }] : []),
    ...(F.sel?.size ? [{ k: 'act', h: `<div class="selbar"><b>${F.sel.size}곳</b><button data-act="sfmove">폴더 옮기기</button><button data-act="sdplan">일정에 넣기</button></div>` }] : []),
  ].map(p => (p.sub ? { k: p.k, h: '<div><div class="svl"></div></div>', kids: { '.svl': p.sub } } : p));
}
function quickSaved(first) { // 날짜 화면의 지도 아래
  return [{ k: 'b', h: `<div class="svbar">${addBtn()}<button data-act="stog" aria-expanded="${U.saved}">${ic('pin')}저장한 장소에서 넣기 ${server.saved.size}</button></div>` }, ...(U.saved ? [{ k: 'l', h: '<div><div class="svin"></div></div>', kids: { '.svin': savedParts(first) } }] : [])];
}
function savedSec() {
  const m = U.smap, old = okMapUrl(one('meta/trip')?.savedList), src = m && navigator.onLine !== false ? embedUrl({ q: m.q }) : '', ed = canEdit();
  return { k: 'saved', h: '<section class="sec svsec" id="m-saved" data-c=""><div class="hd"><h2>저장한 장소</h2></div><div class="wrap"><div class="a"></div><div class="m" style="scroll-margin-top:12px"></div><div class="svin"></div></div></section>', kids: {
    '.a': [{ k: 'b', h: `<div class="svbar">${prepPlaces()}${addBtn()}${ed ? '<button data-act="fadd">폴더 만들기</button><button data-act="pimp">장소 묶음 불러오기</button>' : ''}${old ? `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(old)}">${ic('out')}우리 구글지도 목록 열기</a>${ed ? '<button data-act="slist">목록 링크 바꾸기</button>' : ''}` : ''}<button data-act="howto">바로 보내기 안내</button></div>` }],
    '.m': src ? [{ k: (gmAsk(src) ? 'ask-' : 'map-') + src, h: gmAsk(src) ? `<div style="margin-bottom:14px"><p style="padding:0 0 6px;font-weight:700">${esc(m.label)}</p>${gmBtn(src)}</div>` : `<div style="margin-bottom:14px"><p style="padding:0 0 6px;font-weight:700">${esc(m.label)}</p><div class="gm"><iframe title="구글지도: ${esc(m.label)}" src="${esc(src)}" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div></div>` }] : [],
    '.svin': savedParts() } };
}
const folderOpts = v => `<option value="">폴더 없음</option>${folders().map(f => `<option value="${esc(f.id)}" ${f.id === v ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}`;
function addFolder() { const L = folders(); openSheet('folders/' + newId('f'), { color: PALETTE.find(c => !L.some(f => f.color === c)) || PALETTE[L.length % PALETTE.length], order: orderAt(L, L.length) }); }
function pickedDialog(kind) {
  const n = F.sel?.size; if (!n || !canEdit()) return; const D = days();
  if (kind === 'day' && n > 30) return toast('한 번에 30곳까지 넣을 수 있어요.');
  dialog(kind === 'day' ? '일정에 넣기' : '폴더 옮기기', `<p><strong>${n}곳</strong>을 ${kind === 'day' ? '고른 날의 끝에 넣어요. 순서와 시각은 나중에 바꿀 수 있어요.' : '옮겨요.'}</p><div class="f"><label for="pks">${kind === 'day' ? '날짜' : '폴더'}</label><select id="pks">${kind === 'day' ? D.map(d => `<option value="${esc(d.id)}" ${d.id === U.day ? 'selected' : ''}>${mmdd(d.date)} ${dateOf(d.date)?.w || ''} · ${esc(d.title)}</option>`).join('') : folderOpts('')}</select></div><button class="dark-btn" data-act="pks-go">${kind === 'day' ? '넣기' : '옮기기'}</button>`, 'picked'); S.kind = kind;
}
const itemOf = (s, day, order) => { const url = okMapUrl(s.url), d = { day, title: str(s.name), places: [{ name: savedQ(s), ...(url ? { url } : {}), ...llOf(s) }], order }; if (str(s.note)) d.note = str(s.note); return d; };
function pickedGo() {
  const v = $('#pks').value, ids = savedView().map(s => s.id).filter(i => F.sel.has(i)), kind = S.kind, undo = []; for (const i of F.sel) if (!ids.includes(i)) ids.push(i); if (!canEdit()) return;
  if (kind === 'day') { const L = itemsOf(v); let o = orderAt(L, L.length); for (const i of ids) { const s = one('saved/' + i), id = newId('n'); if (!s) continue; put('items/' + id, 'set', itemOf(s, v, o)); o += 10; undo.push(() => put('items/' + id, 'delete')); } }
  else for (const i of ids) { const was = str(one('saved/' + i)?.folder); if (was !== v) { put('saved/' + i, 'update', { folder: v }); undo.push(() => put('saved/' + i, 'update', { folder: was })); } }
  F.sel = null; closeSheet(true); toast(kind === 'day' ? `${mmdd(one('days/' + v)?.date)} 일정에 ${undo.length}곳을 넣었어요.` : `${undo.length}곳을 옮겼어요.`, undo.length ? '되돌리기' : '', () => undo.forEach(f => f()));
}
// ---------- 장소 묶음 불러오기 ----------
let lastPack = null;
function openImport() {
  dialog('장소 묶음 불러오기', `<p>폴더와 장소가 든 파일(.json)을 한 번에 넣어요. 이미 있는 장소는 건너뜁니다.</p>${lastPack?.trip === cur ? `<button data-act="pimp-undo">방금 불러온 것 되돌리기</button>` : ''}<label class="btn" for="ppack">파일 고르기</label><input class="vh" type="file" id="ppack" data-act="ppack" accept=".json,application/json"><div id="pv"></div><p id="pim" role="status"></p><progress id="pip" hidden max="1" value="0"></progress><button class="dark-btn" id="pigo" data-act="pimp-go" disabled>불러오기</button>`, 'pimp');
}
function cityFor(text) { // 도시 글자 → {city, area}
  const t = str(text).trim(), p = plain(t); if (!p) return {}; const k = cityKeys().find(k => CITY[k].q && [CITY[k].ko, CITY[k].q, CITY[k].en].some(n => plain(n) === p)); if (k) return { city: k };
  const g = cityKeys().find(k => CITY[k].q && CITY[k].near.some(n => plain(n) === p)); return g ? { city: g, area: t.slice(0, 60) } : { area: t.slice(0, 60) };
}
const dupKey = s => `${plain(s.name)}|${Object.hasOwn(CITY, s.city) ? s.city : plain(s.area)}`;
async function readPlaces2(file) {
  if (!file || file.size > 5e6) throw Error('장소 묶음 파일이 아니에요.'); let j; try { j = JSON.parse(await file.text()); } catch { throw Error('파일을 읽지 못했어요.'); } return planPlaces(j);
}
function planPlaces(j) {
  if (!Array.isArray(j?.places) || (j.folders != null && !Array.isArray(j.folders))) throw Error('장소 묶음 파일이 아니에요.'); if (j.places.length > 1000 || (j.folders || []).length > 100) throw Error('한 번에 1,000곳, 폴더 100개까지 불러올 수 있어요.');
  const t = (v, n) => str(v).normalize('NFC').replace(/[\u0000-\u0008\u000b-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim().slice(0, n), fs = new Map(), add = (name, url) => { const k = plain(name); if (!k) return ''; const f = fs.get(k) || { name, url: '' }; f.url = f.url || okMapUrl(url); fs.set(k, f); return k; };
  for (const f of j.folders || []) if (f && typeof f === 'object') add(t(f.name, 60), f.url);
  const seen = new Set(savedList().map(dupKey)), mine = new Map(savedList().filter(x => !okLL(x)).map(x => [dupKey(x), x.id])), fill = [], P = []; let dup = 0, bad = 0;
  for (const x of j.places) {
    const name = x && typeof x === 'object' ? t(x.name, 200) : ''; if (!plain(name)) { bad++; continue; } const s = { name, ...cityFor(t(x.city, 60)) }, k = dupKey(s); if (seen.has(k)) { dup++; const l = okLL(x) || coordsFromUrl(x.url); if (l && mine.has(k)) { fill.push([mine.get(k), l]); mine.delete(k); } continue; } seen.add(k);
    for (const [a, v] of [['category', t(x.category, 60)], ['note', t(x.memo, 1000)], ['addr', t(x.address, 300)], ['url', okMapUrl(x.url)]]) if (v) s[a] = v; Object.assign(s, okLL(x) ? llOf(x) : llOf(s)); P.push({ s, f: add(t(x.folder, 60)) });
  }
  return { fs, P, dup, bad, fill };
}
function showPlaces(p) {
  S.pack = p; const n = new Map(); for (const x of p.P) n.set(x.f, (n.get(x.f) || 0) + 1);
    $('#pv').innerHTML = `<ul class="pvl">${[...p.fs].map(([k, v]) => `<li><span>${esc(v.name)}${v.url ? ' · 목록 링크 있음' : ''}</span><b>${n.get(k) || 0}</b></li>`).join('')}${n.get('') ? `<li><span>폴더 없음</span><b>${n.get('')}</b></li>` : ''}</ul>`;
    $('#pim').textContent = `새 장소 ${p.P.length}곳${p.dup ? `, 이미 있어 건너뜀 ${p.dup}곳` : ''}${p.fill.length ? `, 위치만 채움 ${p.fill.length}곳` : ''}${p.bad ? `, 이름이 없어 뺌 ${p.bad}곳` : ''}`; $('#pigo').disabled = !p.P.length && !p.fs.size && !p.fill.length;
}
async function pickPlaces(input) {
  const f = input.files?.[0]; input.value = ''; if (!f || S?.mode !== 'pimp') return; const s = S; $('#pigo').disabled = true; $('#pv').textContent = '';
  try {
    const p = await readPlaces2(f); if (S === s) showPlaces(p);
  } catch (e) { S.pack = null; $('#pim').textContent = e.message; }
}
async function runPlaces() {
  const p = S.pack, trip = cur, say = t => { const e = $('#pim'); if (e) e.textContent = t; }; if (!p || !canEdit()) return; if (!online() || !isLive()) return say('인터넷에 연결된 상태에서 해 주세요.');
  $('#pigo').disabled = true; const have = new Map(folders().map(f => [plain(f.name), f])), id = new Map(), docs = new Map(), links = [], L = folders(); let o = orderAt(L, L.length), i = 0; const now = Date.now(), by = Store.myName();
  for (const [k, f] of p.fs) {
    const h = have.get(k); if (h) { id.set(k, h.id); if (f.url && !okMapUrl(h.url)) links.push([h.id, f.url]); continue; }
    const n = newId('f') + i++, c = guessCity(f.name); id.set(k, n); docs.set('folders/' + n, { name: f.name, color: PALETTE[(L.length + i - 1) % PALETTE.length], order: o, ...(f.url ? { url: f.url } : {}), ...(c ? { city: c } : {}) }); o += 10;
  }
  p.P.forEach((x, j) => docs.set('saved/' + newId('s') + j, { ...x.s, ...(x.f ? { folder: id.get(x.f) } : {}), addedAt: now - j, ...(by ? { addedBy: by } : {}) }));
  const ops = [...docs]; for (const [f, url] of links) { const { id: _, ...d } = one('folders/' + f); ops.push(['folders/' + f, { ...d, url }]); }
  for (const [f, l] of p.fill) { const x = server.saved.get(f); if (x) ops.push(['saved/' + f, { ...x, lat: l[0], lng: l[1] }]); }
  lastPack = { trip, docs, fill: p.fill, links: links.map(x => x[0]) }; busyReset = true;
  try { await slowOk(Store.commit(ops, (a, b) => { say(`${b}개 중 ${a}개 저장`); const e = $('#pip'); if (e) { e.hidden = false; e.max = b; e.value = a; } }, trip), 180000); busyReset = null; closeSheet(true); toast(`${p.P.length ? `장소 ${p.P.length}곳을 불러왔어요.` : `${p.fill.length}곳의 위치를 채웠어요.`}`, '되돌리기', undoPlaces); }
  catch (e) { busyReset = null; say(whyNot(e) + ' 저장된 것은 다시 불러올 때 건너뜁니다.'); if ($('#pigo')) $('#pigo').disabled = false; draw(); }
}
async function undoPlaces() { // 그사이 누가 고친 것은 남긴다
  const p = lastPack; if (!p || p.trip !== cur || !online()) return toast('인터넷에 연결된 상태에서 해 주세요.'); const ops = []; let kept = 0;
  const same = (a, b) => canon(a) === canon(b); for (const [k, d] of p.docs) { const [c, i] = k.split('/'), now = server[c].get(i); if (now && same(now, d)) ops.push([k, null]); else if (now) kept++; }
  const gone = new Set(ops.map(x => x[0])); for (const [k] of [...p.docs].filter(([k]) => k.startsWith('folders/') && gone.has(k))) if ([...server.saved].some(([i, s]) => s.folder === k.slice(8) && !gone.has('saved/' + i))) { ops.splice(ops.findIndex(x => x[0] === k), 1); kept++; }
  for (const f of p.links) { const { id: _, ...d } = one('folders/' + f) || {}; if (d.name) { delete d.url; ops.push(['folders/' + f, d]); } }
  for (const [f, l] of p.fill) { const x = server.saved.get(f); if (x && x.lat === l[0] && x.lng === l[1]) { const { lat, lng, ...d } = x; ops.push(['saved/' + f, d]); } }
  if (S) closeSheet(true); busyReset = true; draw(); try { await slowOk(Store.commit(ops, () => {}, p.trip), 180000); lastPack = null; toast(`불러온 것을 되돌렸어요.${kept ? ` 고친 ${kept}개는 남겼어요.` : ''}`); } catch (e) { toast(whyNot(e)); } finally { busyReset = null; draw(); }
}
// ---------- 핀 지도 (Leaflet + OpenStreetMap) ----------
// 타일은 화면에 보이는 것만 받는다. 미리 받거나 따로 보관하지 않는다 (OSM 타일 이용 규칙)
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> 기여자';
let LM = null, lmEl = null, lmLayer = null, lmKey = '', lmIds = '', lmPins = [], leafing = null;
const leaf = () => (window.L ? Promise.resolve() : (leafing ||= loadJs('leaflet.js').finally(() => { leafing = null; })));
function newMap(el, bad) {
  const m = L.map(el, { zoomControl: true, attributionControl: true, fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false }); m.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: OSM, keepBuffer: 1, updateWhenIdle: true, referrerPolicy: 'strict-origin-when-cross-origin' }).on('tileerror', () => bad?.(true)).on('tileload', () => bad?.(false)).addTo(m); return m;
}
function stopAt(p, city) { // 일정 장소의 좌표: 자기 것 → 주소 속 좌표 → 같은 장소로 저장해 둔 것
  const a = okLL(p) || (p.url && coordsFromUrl(p.url)); if (a) return a; const q = placeQ(p, city), u = p.url && okMapUrl(p.url);
  for (const s of server.saved.values()) if ((u && s.url === u) || (q && savedQ(s) === q)) { const x = okLL(s); if (x) return x; } return null;
}
function dayStops() {
  const d = one('days/' + U.day), out = []; let n = 0, none = 0; if (!d) return { out, none };
  for (const it of itemsOf(d.id)) for (const [i, p] of placesOf(it).entries()) { n++; const ll = stopAt(p, d.city); if (!ll) { none++; continue; } const k = ll.join(), same = out.find(x => x.ll.join() === k); if (same) same.label += '·' + n; else out.push({ id: `i:${it.id}:${i}`, ll, label: String(n), color: cityOf(d.city).color, name: placeLabel(p) }); }
  return { out, none };
}
const pinColor = s => { const f = server.folders.get(s.folder); return f ? safeColor(str(f.color)) : CITY[s.city]?.color || '#3b4a5a'; };
function pinsNow() {
  const plan = U.view === 'plan', L = plan && !F.on.size ? [] : savedView(), P = L.map(s => ({ s, ll: okLL(s) })).filter(x => x.ll).map(({ s, ll }) => ({ id: s.id, ll, label: '', color: pinColor(s), name: str(s.name) }));
  return plan ? [...P, ...dayStops().out] : P;
}
function pinBox() { return navigator.onLine === false ? { k: 'pin-off', h: '<div class="gm off"><p>인터넷이 없어 지도를 못 보여 드려요. 목록은 그대로 쓸 수 있어요.</p></div>' } : { k: 'pin', h: '<div class="pinbox"><div id="pinmap" role="region" aria-label="저장한 장소 지도"></div><p id="pinmsg" role="status" hidden></p></div>' }; }
function pinCard() { // 누른 핀 정보
  const id = F.pin; if (!id) return []; let s, city, title = '', extra = '', link = '', act = '', i = 0;
  if (id.startsWith('i:')) { const [, a, n] = id.split(':'), it = one('items/' + a), p = it && placesOf(it)[+n]; if (!p) return []; city = one('days/' + it.day)?.city; title = placeLabel(p); extra = [it.time, it.title, it.note].map(str).filter(Boolean).join(' · '); link = placeLink(p, city); }
  else { s = one('saved/' + id); if (!s) return []; title = str(s.name); extra = [server.folders.get(s.folder)?.name, s.category, s.note].map(str).filter(Boolean).join(' · '); link = savedLink(s); act = `${canEdit() && days().length ? `<button data-act="splan" data-s="${esc(id)}">${ic('plus')}일정에 넣기</button>` : ''}<button data-act="srow" data-s="${esc(id)}">목록에서 보기</button>`; }
  return [{ k: 'card', h: `<div class="pcard"><div class="r"><b>${esc(title) || '이름 없음'}</b><button class="ic ghost" data-act="pinx" aria-label="닫기">${ic('x')}</button></div>${extra ? `<p>${esc(extra)}</p>` : ''}<div class="svbar"><a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(link)}">${ic('out')}구글지도로 열기</a>${act}</div></div>` }];
}
const mark = (color, label, on, n) => L.divIcon({ className: '', iconSize: n ? [40, 40] : [44, 44], iconAnchor: n ? [20, 20] : [22, 38], html: n ? `<span class="pc" style="background:${color}">${n}</span>` : `<span class="pp1${on ? ' on' : ''}"><svg viewBox="0 0 32 40" width="${on ? 38 : 30}" height="${on ? 47 : 37}"><path d="M16 38s13-13 13-23a13 13 0 0 0-26 0c0 10 13 23 13 23z" fill="${color}" stroke="${on ? '#ff2d78' : '#fff'}" stroke-width="2.500"/>${label ? '' : '<circle cx="16" cy="15" r="5" fill="#fff"/>'}</svg>${label ? `<b>${label}</b>` : ''}</span>` });
function placePins() { // 가까운 핀은 묶어서 개수로
  if (!LM) return; lmLayer.clearLayers(); const G = [];
  for (const p of lmPins) {
    const xy = LM.latLngToLayerPoint(p.ll), alone = p.label || p.id === F.pin, g = !alone && G.find(g => !g.alone && Math.abs(g.xy.x - xy.x) < 34 && Math.abs(g.xy.y - xy.y) < 34); g ? g.p.push(p) : G.push({ xy, alone, p: [p] });
  }
  for (const g of G) {
    const p = g.p[0], many = g.p.length > 1, same = g.p.every(x => x.color === p.color), on = p.id === F.pin;
    L.marker(many ? L.latLngBounds(g.p.map(x => x.ll)).getCenter() : p.ll, { icon: mark(!many || same ? p.color : '#111111', p.label, on, many ? g.p.length : 0), title: many ? `${g.p.length}곳` : p.name, alt: many ? `${g.p.length}곳` : p.name, zIndexOffset: on ? 900 : p.label ? 500 : 0 }).on('click', () => {
      if (!many) { F.pin = p.id; return render(); } const b = L.latLngBounds(g.p.map(x => x.ll)); if (LM.getZoom() < 18 && !b.getNorthWest().equals(b.getSouthEast())) LM.fitBounds(b, { padding: [40, 40], maxZoom: 18 }); else { const i = g.p.findIndex(x => x.id === g.last); F.pin = g.p[(i + 1) % g.p.length].id; render(); }
    }).addTo(lmLayer);
  }
}
async function syncPins() {
  const el = $('#pinmap'); if (!el) { if (LM) { LM.remove(); LM = lmEl = null; lmKey = lmIds = ''; } return; }
  if (!window.L) { try { await leaf(); draw(); } catch { const m = $('#pinmsg'); if (m) { m.hidden = false; m.textContent = '지도 도구를 불러오지 못했어요. 인터넷을 확인해 주세요.'; } } return; }
  if (lmEl !== el) {
    LM?.remove(); lmEl = el; lmKey = lmIds = ''; LM = newMap(el, bad => { const m = $('#pinmsg'); if (m) { m.hidden = !bad; m.textContent = bad ? '지도 그림을 불러오지 못했어요. 인터넷을 확인해 주세요.' : ''; } }); lmLayer = L.layerGroup().addTo(LM); LM.setView([46.5, 8], 4); LM.on('zoomend', placePins);
  }
  lmPins = pinsNow(); const key = JSON.stringify([lmPins, F.pin]), ids = lmPins.map(p => p.id).join(); if (key === lmKey) return; lmKey = key;
  const s = lmPins.find(p => p.id === F.pin);
  if (ids !== lmIds && lmPins.length && !(s && F.focus)) LM.fitBounds(L.latLngBounds(lmPins.map(p => p.ll)), { padding: [36, 36], maxZoom: 15 }); if (s && F.focus) LM.setView(s.ll, Math.max(LM.getZoom(), 15)); F.focus = false; lmIds = ids; placePins();
}
// ---------- 위치 찾기: 누를 때만 한 번 물어보고, 확인해야 저장한다 ----------
const found = new Map(); let askedAt = 0, locMap = null, locPin = null;
async function openLocate(id) {
  const s = one('saved/' + id); if (!s || !canEdit()) return; if (navigator.onLine === false) return toast('인터넷에 연결된 상태에서 해 주세요.');
  dialog('위치 찾기', `<p><strong>${esc(s.name)}</strong>${str(s.addr) ? `<br>${esc(s.addr)}` : ''}</p><div class="f"><label for="lq">찾을 말</label><input type="text" id="lq" maxlength="200" value="${esc(savedQ(s))}" autocomplete="off"></div><button data-act="lfind" id="lfb">OpenStreetMap에서 찾기</button><div id="lres"></div><p id="lm" role="status">찾은 곳을 고르거나, 지도를 눌러 핀을 직접 찍어 주세요.</p><div id="locmap"></div><button class="dark-btn" id="lsave" data-act="lsave" disabled>이 위치로 저장</button>`, 'loc');
  Object.assign(S, { sid: id, ll: okLL(s) }); const me = S; try { await leaf(); } catch { return; } if (S !== me) return;
  locMap = newMap($('#locmap')); const near = savedList().find(x => okLL(x) && cityTag(x) === cityTag(s)); locMap.setView(S.ll || okLL(near || {}) || [46.5, 8], S.ll ? 16 : near ? 12 : 4); if (S.ll) setLoc(S.ll); locMap.on('click', e => { setLoc([e.latlng.lat, L.Util.wrapNum(e.latlng.lng, [-180, 180], true)]); $('#lm').textContent = '누른 자리에 핀을 찍었어요. 맞으면 저장해 주세요.'; });
}
function setLoc(ll, go) { S.ll = ll.map(v => +(+v).toFixed(6)); locPin?.remove(); locPin = L.marker(S.ll, { icon: mark('#ff2d78', '', true, 0), alt: '고른 위치', interactive: false }).addTo(locMap); if (go) locMap.setView(S.ll, 16); $('#lsave').disabled = false; }
async function findLoc() {
  const q = $('#lq').value.replace(/\s+/g, ' ').trim(), me = S, say = t => { if (S === me && $('#lm')) $('#lm').textContent = t; }, b = $('#lfb'); if (!q || b.disabled) return; b.disabled = true; say('찾는 중');
  try {
    let R = found.get(q); if (!R) { const j = await nominatim('limit=3&q=' + encodeURIComponent(q)); if (S !== me) return; R = (Array.isArray(j) ? j : []).slice(0, 3).map(x => ({ name: str(x?.display_name).slice(0, 300), ll: okLL({ lat: Number(x?.lat), lng: Number(x?.lon) }) })).filter(x => x.ll); found.set(q, R); }
    if (S !== me) return; S.res = R; $('#lres').innerHTML = R.map((x, i) => `<button data-act="lpick" data-i="${i}">${esc(x.name)}</button>`).join('') + (R.length ? `<p class="mut">검색 결과 ${OSM}</p>` : ''); say(R.length ? '맞는 곳을 골라 주세요. 지도에서 확인한 뒤 저장할 수 있어요.' : '찾지 못했어요. 이름을 영어나 현지 말로 바꾸거나, 지도를 눌러 직접 찍어 주세요.');
  } catch { say('지금은 찾을 수 없어요. 잠시 뒤 다시 하거나, 지도를 눌러 직접 찍어 주세요.'); } finally { if (S === me) setTimeout(() => { b.disabled = false; }, 1000); }
}
function saveLoc() { const ll = okLL({ lat: S?.ll?.[0], lng: S?.ll?.[1] }), id = S?.sid; if (!ll || !one('saved/' + id)) return; put('saved/' + id, 'update', { lat: ll[0], lng: ll[1] }); closeSheet(true); F.pin = id; F.focus = true; toast('위치를 저장했어요.'); render(); }

// ---------- 준비된 묶음 가져오기: 함께 올려 둔 암호화 파일을 멤버만 연다 ----------
const PK = { trip: null, places: null, busy: false, memo: null, memoOf: null };
async function probePacks() { // 조용히 확인만. 없거나 못 열면 아무것도 보이지 않는다
  if (PK.busy || phase !== 'in' || !Store.invite() || navigator.onLine === false || !(cur === 'main' ? isLive() : !cur && mainEmpty)) return; const wantT = PK.trip === null && canPrep(), wantP = PK.places === null && cur === 'main' && hasData(); if (!wantT && !wantP) return; PK.busy = true;
  try {
    if (wantT) { const h = await Store.hasPack('pack-trip.enc'); PK.trip = h === true; }
    if (wantP) { PK.places = false; const t = await Store.openPack('pack-places.enc', 2); if (t) { const j = JSON.parse(t); planPlaces(j); PK.places = j; PK.memoOf = null; } }
  } catch { } finally { PK.busy = false; draw(); }
}
// 일정은 여행이 비어 있거나, 가져오다 끊긴 때만
const canPrep = () => (cur ? cur === 'main' && isLive() && (server.meta.get('import')?.done === false || !COLS.some(c => c !== 'saved' && c !== 'folders' && server[c].size)) : mainEmpty);
const prepBtn = () => (PK.trip && canPrep() ? `<button class="dark-btn" data-act="pk-trip">준비된 일정 ${server.meta.get('import')?.done === false ? '이어서 ' : ''}가져오기</button>` : '');
function prepPlaces() { // 아직 없는 장소가 있을 때만
  if (!PK.places || cur !== 'main' || !hasData() || !canEdit()) return ''; if (PK.memoOf !== server.saved) { PK.memoOf = server.saved; try { PK.memo = planPlaces(PK.places); } catch { PK.memo = null; } }
  const p = PK.memo; return p?.P.length ? `<button class="dark-btn" data-act="pk-places">준비된 장소 ${p.P.length}곳 가져오기</button>` : p?.fill.length ? `<button class="dark-btn" data-act="pk-places">준비된 위치 ${p.fill.length}곳 채우기</button>` : '';
}
async function openPrep() {
  if (!cur) { openTrip('main'); go('plan'); for (let i = 0; i < 100 && !isLive(); i++) await wait(100); } if (!canPrep() || busyReset) return;
  dialog('준비된 일정 가져오기', '<p id="rs" role="status">파일을 여는 중이에요.</p><progress id="rp" hidden max="1" value="0"></progress><div class="bar"><button class="dark-btn" data-act="pk-go" disabled>가져오기</button><button data-act="close">취소</button></div>', 'prep'); const me = S, say = t => { if (S === me && $('#rs')) $('#rs').textContent = t; };
  try { const t = await Store.openPack('pack-trip.enc', 1); if (!t) return say('준비된 파일이 없어요.'); const p = await readPack(new Blob([t])); if (S !== me) return; me.pack = p; say(`일정·요금·체크리스트 항목 ${p.docs.size}개와 사진 ${p.images.length}장을 넣어요. 초대한 친구들에게도 보여요.`); $('[data-act=pk-go]').disabled = false; }
  catch (e) { say(e?.name === 'OperationError' ? '준비된 파일을 열지 못했어요. 초대 코드가 바뀌었거나 파일이 손상됐어요.' : '준비된 파일을 읽지 못했어요. 잠시 뒤 다시 해 주세요.'); }
}
async function runPrep() {
  const p = S?.pack; if (!p || !canPrep()) return; const say = t => { const e = $('#rs'); if (e) e.textContent = t; }, bar = $('#sheet .bar'); bar.hidden = true;
  try {
    await slowOk(Store.commit([['meta/import', { done: false, at: Date.now() }]]));
    await applyPack(p, (a, b) => { say(`${b}개 중 ${a}개 저장`); const e = $('#rp'); if (e) { e.hidden = false; e.max = b; e.value = a; } }, true);
    await slowOk(Store.commit([['meta/import', { done: true, at: Date.now() }]])); closeSheet(true); fetched = false; draw(); toast('일정을 가져왔어요.');
  } catch (e) { say(whyNot(e) + ' 다시 누르면 이어서 가져와요.'); if ($('#sheet .bar')) $('#sheet .bar').hidden = false; }
}
// ---------- 핀 위치 한꺼번에 찾기 ----------
// Nominatim 이용 규칙: 사람이 눌렀을 때만, 한 브라우저에서, 한 번에 하나씩, 1.2초 넘게 띄워서. 막히면 바로 멈춘다
let G = null, lastRun = null, nomLine = Promise.resolve(); const boxes = new Map(), DAY30 = 30 * 864e5;
const runner = (() => { let id = ''; try { id = sessionStorage.getItem('geo') || ''; } catch {} if (!id) { id = newId('g'); try { sessionStorage.setItem('geo', id); } catch {} } return id; })();
function nominatim(params) { // 모든 조회가 이 한 줄을 지난다
  const job = nomLine.then(async () => {
    const w = askedAt + 1250 - Date.now(); if (w > 0) await wait(w); askedAt = Date.now(); const c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
    try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=ko&' + params, { signal: c.signal }); if (r.status === 403 || r.status === 429) throw Object.assign(Error('blocked'), { blocked: true }); if (!r.ok) throw Error('http'); const j = await r.json(); return Array.isArray(j) ? j : []; } finally { clearTimeout(t); askedAt = Date.now(); }
  });
  nomLine = job.catch(() => {}); return job;
}
const isStay = s => [server.folders.get(s.folder)?.name, s.category, s.note].some(v => str(v).includes('숙소'));
const geoCity = s => str(s.area).trim() || (CITY[s.city]?.q ? CITY[s.city].en || CITY[s.city].q : '');
const geoKey = s => `${plain(s.name)}|${plain(geoCity(s))}`;
const tried = s => s.geo && s.geo.k === geoKey(s) && Date.now() - num(s.geo.at) < DAY30;
const review = s => (!okLL(s) && s.geo?.k === geoKey(s) ? okLL(s.geo) : null);
const geoTodo = force => savedList().filter(s => !okLL(s) && !isStay(s) && !review(s) && str(s.name).trim() && geoCity(s) && (force || !tried(s)));
function openGeo() {
  const n = geoTodo().length, all = geoTodo(true).length, stay = savedList().filter(s => !okLL(s) && isStay(s)).length;
  dialog('핀 위치 한꺼번에 찾기', `<p>위치가 없는 <strong>${n}곳</strong>을 하나씩 찾아 핀을 찍어요. ${n ? `약 ${Math.max(1, Math.ceil(n * 2 / 60))}분 걸리고, 중간에 멈췄다 이어서 할 수 있어요.` : ''}</p><p class="warnbox">장소 이름과 도시가 OpenStreetMap 검색 서비스로 전송돼요.${stay ? ` 숙소 ${stay}곳은 보내지 않아요.` : ' 숙소는 보내지 않아요.'}</p>${all > n ? `<label class="opt" for="gforce"><input type="checkbox" id="gforce"><div>최근에 못 찾은 곳도 다시 찾기<span>30일 안에 찾아 본 ${all - n}곳</span></div></label>` : ''}<p>이름이 확실히 맞는 곳만 바로 저장하고, 애매한 곳은 ‘확인할 곳’에 모아 드려요. 찾는 동안 이 화면을 켜 두세요.</p><p id="gm2" role="status"></p><button class="dark-btn" id="ggo" data-act="geo-go" ${all ? '' : 'disabled'}>찾기 시작</button><p class="mut">검색 ${OSM}</p>`, 'geo');
}
async function cityBox(name) { // 도시 이름 → {w,s,e,n,big}. 도시 경계를 조금 넓힌 상자
  const k = plain(name); if (boxes.has(k)) return boxes.get(k); const R = await nominatim('limit=5&q=' + encodeURIComponent(name)); let b = null;
  for (const x of R) { const v = (Array.isArray(x?.boundingbox) ? x.boundingbox : []).map(Number); if (!['boundary', 'place'].includes(x?.category) || v.length !== 4 || !v.every(Number.isFinite) || v[1] - v[0] > 12 || v[3] - v[2] > 15) continue; b = { s: v[0] - 0.05, n: v[1] + 0.05, w: v[2] - 0.08, e: v[3] + 0.08, big: v[1] - v[0] > 1.2 || v[3] - v[2] > 1.5 }; break; }
  boxes.set(k, b); return b;
}
async function geoFind(s, city, box) { // → {ll, name, sure} 또는 null
  const v = `limit=5&namedetails=1&bounded=1&viewbox=${[box.w, box.n, box.e, box.s].map(x => x.toFixed(4)).join()}&q=`, first = `${str(s.name).trim()}, ${city}`, simple = simpleName(s.name, city); let maybe = null;
  for (const q of [first, ...(simple && simple !== first ? [simple] : [])]) {
    const r = bestMatch(await nominatim(v + encodeURIComponent(q.slice(0, 200))), s.name, city, box); if (r?.sure) return r; maybe ||= r;
  }
  return maybe;
}
async function startGeo(force) {
  if (G || !canEdit()) return; const say = t => { const e = $('#gm2'); if (e) e.textContent = t; }, trip = cur; if (!online() || !isLive()) return say('인터넷에 연결된 상태에서 해 주세요.');
  const list = geoTodo(force).map(s => s.id); if (!list.length) return say('새로 찾아볼 곳이 없어요.'); $('#ggo').disabled = true; let L;
  try { L = await slowOk(Store.geoLock(trip, runner), 20000); } catch (e) { if ($('#ggo')) $('#ggo').disabled = false; return say(whyNot(e)); }
  if (L.block || L.busy) { if ($('#ggo')) $('#ggo').disabled = false; return say(L.block ? '검색 서비스가 잠시 막았어요. 한 시간쯤 뒤에 다시 해 주세요.' : `지금 ${L.busy} 쪽에서 찾고 있어요. 끝나면 핀이 여기에도 나타나요.`); }
  if (cur !== trip || G) return; G = { trip, list, i: 0, ok: 0, ask: 0, none: 0, pause: false, stop: '', name: '', buf: [], beat: Date.now() }; lastRun = null; closeSheet(true); runGeo(G);
}
async function geoSave(g, beat) { // 모아서 저장. 그사이 누가 위치를 넣었으면 건드리지 않는다
  const b = g.buf.splice(0).filter(([id]) => g.trip !== cur || (server.saved.has(id) && !okLL(server.saved.get(id))));
  try { if (b.length) await slowOk(Store.patchDocs(b.map(([id, d]) => ['saved/' + id, d]), g.trip), 30000); } catch (e) { g.buf.unshift(...b); throw e; }
  if (beat && Date.now() - g.beat > 15000) { const L = await slowOk(Store.geoLock(g.trip, runner), 20000); if (L.busy) throw Object.assign(Error('lost'), { lost: L.busy }); g.beat = Date.now(); }
}
async function runGeo(g) {
  let bad = 0, wl = null; const awake = async () => { try { if (!document.hidden) wl = await navigator.wakeLock?.request('screen'); } catch {} }; awake(); draw();
  while (g.i < g.list.length && !g.stop) {
    if (g.pause || document.hidden || navigator.onLine === false) { g.wait = true; draw(); await wait(400); continue; }
    if (g.trip !== cur) { g.stop = 'left'; break; }
    try {
      if (g.wait) { g.wait = false; g.beat = 0; await geoSave(g, true); awake(); }
      const s = one('saved/' + g.list[g.i]); if (!s || okLL(s) || isStay(s)) { g.i++; continue; } g.name = str(s.name); draw();
      const city = geoCity(s), box = await cityBox(city), r = box ? await geoFind(s, city, box) : null; bad = 0; if (g.trip !== cur) { g.stop = 'left'; break; }
      const geo = { k: geoKey(s), at: Date.now() };
      if (r?.sure) { g.ok++; g.buf.push([s.id, { lat: r.ll[0], lng: r.ll[1], geo }]); } else if (r) { g.ask++; g.buf.push([s.id, { geo: { ...geo, lat: r.ll[0], lng: r.ll[1], name: r.name } }]); } else { g.none++; g.buf.push([s.id, { geo }]); }
      g.i++; if (g.buf.length >= 8) await geoSave(g, true);
    } catch (e) {
      if (e?.blocked) { g.stop = 'blocked'; break; } if (e?.lost) { g.stop = 'lost'; g.who = e.lost; break; } if (e?.code === 'permission-denied' || e?.code === 'resource-exhausted') { g.stop = 'save'; g.why = whyNot(e); break; }
      if (++bad >= 3) { g.stop = 'net'; break; } await wait(2500 * bad);
    }
    draw();
  }
  try { await geoSave(g); } catch {}
  if (g.stop !== 'lost') try { await slowOk(Store.geoUnlock(g.trip, runner, g.stop === 'blocked' ? Date.now() + 36e5 : 0), 10000); } catch {}
  try { await wl?.release(); } catch {} G = null; if (g.trip === cur) { lastRun = g; draw(); }
}
const GEOSTOP = { blocked: '검색 서비스가 요청을 막아서 바로 멈췄어요. 한 시간쯤 뒤에 이어서 해 주세요.', net: '인터넷이 불안정해서 멈췄어요. 다시 시작하면 이어서 찾아요.', user: '멈췄어요. 다시 시작하면 이어서 찾아요.', save: '저장하지 못해 멈췄어요.', lost: '다른 친구가 이어서 찾고 있어 멈췄어요.' };
function geoParts() {
  const out = [], g = G?.trip === cur ? G : null, r = lastRun?.trip === cur ? lastRun : null, R = savedList().filter(s => review(s) && !isStay(s)), n = geoTodo().length, sum = x => `찾음 ${x.ok}곳 · 확인할 곳 ${x.ask}곳 · 못 찾음 ${x.none}곳`;
  if (g) out.push({ k: 'geo', h: `<div class="geo" role="status"><b>${g.pause ? '잠시 멈춤' : g.wait ? '화면이 켜지고 인터넷이 연결되면 이어서 찾아요' : '핀 위치 찾는 중'} · ${g.i}/${g.list.length}</b><progress max="${g.list.length}" value="${g.i}"></progress><p>${esc(g.name)}</p><p>${sum(g)}</p><div class="svbar"><button data-act="geo-pause">${g.pause ? '계속' : '잠시 멈춤'}</button><button data-act="geo-stop">그만</button></div></div>` });
  else {
    if (r) out.push({ k: 'geor', h: `<div class="geo" role="status"><b>${r.stop ? GEOSTOP[r.stop] || '멈췄어요.' : '다 찾아봤어요'}</b><p>${sum(r)}</p>${r.none ? '<p>못 찾은 곳은 ‘위치 없음’에서 지도를 눌러 직접 찍을 수 있어요.</p>' : ''}<p class="mut">검색 ${OSM}</p></div>` });
    if (canEdit() && geoTodo(true).length) out.push({ k: 'geob', h: `<div class="svbar"><button data-act="geo">${ic('pin')}핀 위치 한꺼번에 찾기${n ? ` ${n}곳` : ''}</button></div>` });
  }
  if (R.length && canEdit()) out.push({ k: 'rev', h: '<div class="rev"><h3></h3><div class="rl"></div></div>', kids: { h3: [{ k: 't', h: `<span>확인할 곳 ${R.length}</span>` }], '.rl': R.slice(0, 15).map(s => { const l = review(s); return { k: s.id, h: `<div class="rv"><b>${esc(s.name)}</b><p>찾은 곳: ${esc(s.geo.name)}</p><div class="svbar"><button data-act="geo-yes" data-s="${esc(s.id)}">맞아요</button><button data-act="geo-no" data-s="${esc(s.id)}">아니에요</button><a class="btn" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/?mlat=${l[0]}&amp;mlon=${l[1]}#map=18/${l[0]}/${l[1]}">지도 보기</a></div></div>` }; }) } });
  return out;
}
function geoAnswer(id, yes) { const s = one('saved/' + id), l = s && review(s); if (!l || !canEdit()) return; const geo = { k: geoKey(s), at: Date.now() }; put('saved/' + id, 'update', yes ? { lat: l[0], lng: l[1], geo } : { geo }); }

function vMaps() {
  const M = mapDocs(), key = x => (CITY[x.city] ? x.city : ''), T = list('tables', t => t.view === 'ref'), cs = [...cityKeys(), ''].filter(c => M.some(m => key(m) === c) || T.some(t => key(t) === c)), mine = myMapsEmbed(one('meta/trip')?.mymaps), names = server.meta.get('images')?.names || {}, miss = M.filter(m => !Object.hasOwn(names, m.id)).length, nm = c => esc(cityOf(c).ko) || '그 밖의';
  const out = cs.length > 1 ? [{ k: 'jump', h: `<div class="jump">${cs.map(c => `<button data-c="${c}" data-act="jump" data-to="m-${c || 'etc'}">${nm(c)}${c ? '' : ' 자료'}</button>`).join('')}</div>` }] : [];
  out.push(savedSec());
  if (mine && navigator.onLine !== false) out.push({ k: (gmAsk(mine) ? 'ask-' : 'mine-') + mine, h: gmAsk(mine) ? `<div class="wrap" style="padding-top:0;padding-bottom:12px">${gmBtn(mine)}</div>` : `<div class="wrap" style="padding-top:0;padding-bottom:12px"><div class="gm big"><iframe title="우리 지도" src="${esc(mine)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div></div>` });
  if (days().length) out.push({ k: 'csv', h: `<div class="jump" style="padding-top:0"><button data-act="csv">${ic('pin')}구글 내 지도 ${mine ? '설정' : '만들기'}</button></div>` });
  if (miss && isLive() && cur === 'main') out.push({ k: 'miss', h: `<p class="wrap mut">사진 ${miss}장이 아직 없어요. 오른쪽 위 메뉴의 ‘데이터 파일 다시 불러오기’로 채울 수 있어요.</p>` });
  for (const c of cs) out.push({ k: 'c' + c, h: `<section class="sec" id="m-${c || 'etc'}" data-c="${c}"><div class="hd"><h2>${nm(c)} 지도와 자료</h2></div><div class="wrap"><div class="maps"></div><div class="cards"></div></div></section>`, kids: {
    '.maps': M.filter(m => key(m) === c).map(m => ({ k: m.id, h: `<button class="${num(m.w) > num(m.h) * 1.1 ? 'wide' : ''}" data-act="zoom" data-i="${esc(m.id)}"><img data-img="${esc(m.id)}" width="${num(m.w) || 4}" height="${num(m.h) || 3}" alt="${esc(m.title)}"><span>${esc(m.title)}${str(m.chk) ? ` <span class="chk" style="display:inline-block">${esc(m.chk)}</span>` : ''}<em>${esc(m.sub)}</em></span></button>` })),
    '.cards': tablesFor(t => t.view === 'ref' && key(t) === c) } });
  out.push({ k: 'more', h: `<section class="wrap">${cs.length ? '' : '<h2>지도와 자료</h2><p class="mut" style="margin-bottom:12px">노선도나 지도 사진을 올리고, 명소·맛집 표를 만들어 두세요.</p>'}${canEdit() ? `<div class="bar">${addPic()}<button data-act="addt" data-v="ref">${ic('plus')}표 추가</button></div>` : ''}</section>` });
  return out;
}
function vMoney() {
  const G = sections(list('tables'));
  return [...(G.length ? [] : [{ k: 'none', h: '<section class="wrap" style="padding-bottom:0"><h2>요금과 이동</h2><p class="mut">교통편, 패스 요금, 예산처럼 숫자로 정리할 것을 표로 만들어 보세요.</p></section>' }]), ...G.map(g => ({ k: 'g' + g.name, h: `<section class="sec" data-c="${esc(g.city)}"><div class="hd"><h2>${esc(g.name)}</h2></div><div class="wrap"><div class="cards"></div></div></section>`, kids: { '.cards': g.t.map(t => tablesFor(x => x.id === t.id)[0]) } })), { k: 'add', h: `<section class="wrap" style="padding-top:12px">${addTable('money').h}</section>` }];
}
function vCheck() {
  const grp = g => {
    const L = list('checks', x => (GROUPS[x.group] ? x.group : 'ticket') === g), dn = L.filter(x => x.done).length;
    return { k: g, h: `<section class="${g === 'confirm' ? 'alert' : 'gp'}"><div><h2>${GROUPS[g]} <span class="mut">${dn}/${L.length}</span></h2><div class="ls"></div>${canEdit() ? `<button data-act="add" data-c="checks" data-group="${g}">${ic('plus')}항목 추가</button>` : ''}</div></section>`, kids: { '.ls': L.map(x => ({ k: x.id, h: `<div class="ck${x.done ? ' ok' : ''}"><input type="checkbox" id="c-${esc(x.id)}" data-act="tick" data-p="checks/${esc(x.id)}" ${x.done ? 'checked' : ''} ${canEdit() ? '' : 'disabled'}><label for="c-${esc(x.id)}"><b>${esc(x.text)}</b>${str(x.note) ? `<span class="mut">${esc(x.note)}</span>` : ''}</label>${editBtn('checks/' + x.id, str(x.text)) || '<span></span>'}</div>` })) } };
  };
  const lod = list('lodging').map(l => ({ k: l.id, h: `<article data-c="${esc(l.city)}"><div class="r"><div><h3>${esc(l.name) || '이름 없음'}</h3><p>${esc(l.room)}</p></div>${editBtn('lodging/' + l.id, str(l.name))}</div><dl><div><dt>체크인</dt><dd>${esc(l.checkin) || '–'}</dd></div><div><dt>체크아웃</dt><dd>${esc(l.checkout) || '–'}</dd></div><div><dt>박수</dt><dd>${esc(l.nights) || '–'}</dd></div></dl>${str(l.note) ? `<p>${esc(l.note)}</p>` : ''}${chk(l)}${pins(l, l.city, false)}</article>` }));
  return [grp('confirm'), { k: 'rest', h: `<section class="wrap"><h2>숙소</h2><div class="lod"></div><div class="ad"></div><div class="cols"></div></section>`, kids: { '.lod': lod, '.ad': [{ k: 'a', h: canEdit() ? `<button data-act="add" data-c="lodging">${ic('plus')}숙소 추가</button>` : '<span></span>' }], '.cols': ['ticket', 'train', 'food'].map(grp) } }];
}
function emptyPart() {
  const ready = isLive(), main = cur === 'main';
  return { k: 'empty', h: `<section class="wrap"><h2>${ready ? '아직 일정이 없어요' : '일정을 불러오고 있어요'}</h2><p class="mut">${ready && !main ? '메뉴의 여행 정보 수정에서 날짜를 정해 주세요.' : ready ? '받아 둔 데이터 파일(.json)을 한 번만 불러오면 모두에게 보여요.' : '잠시만 기다려 주세요.'}</p>${ready && main ? `<div class="bar" style="margin-top:14px">${prepBtn()}<label class="btn${prepBtn() ? '' : ' dark-btn'}" for="pack">일정 데이터 불러오기</label><input class="vh" type="file" id="pack" data-act="pack" accept=".json,application/json"></div><p id="rs" role="status" style="margin-top:12px"></p><progress id="rp" hidden max="1" value="0"></progress>` : ''}</section>` };
}
// ---------- 여행 목록(홈) · 만들기 · 고치기 ----------
const APP = 'ONYVA';
const today = () => iso(new Date());
function tripList() { // [{id, kind, name, start, end, cities, archived}]
  const m = new Map(trips); if (ghost && !m.has('main')) m.set('main', ghost); for (const [k, d] of rooms) m.set(k, d); if (lockSt() === 'open') for (const [k, d] of mineOf().trips()) m.set(k, d); const o = [];
  for (const [id, t] of m) if (kindOf(id) && t && typeof t === 'object') o.push({ ...t, id, kind: kindOf(id), name: str(t.name) || '여행', start: goodDate(t.start) ? t.start : '', end: goodDate(t.end) ? t.end : '', cities: (Array.isArray(t.cities) ? t.cities : []).filter(c => c && typeof c === 'object').map(c => ({ name: str(c.name), color: safeColor(str(c.color)) })) });
  return o.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : 1));
}
function openTrip(id, keep) {
  if (id === cur) return; if ($('#sheet').open) closeSheet(); $('#toast').hidden = true; cur = id; gmOk.clear();
  for (const c of COLS) server[c] = new Map(); got.clear(); live.clear(); lastSeen.clear(); wasLive = false; fetched = false; saveErr = ''; packed = null;
  if (!keep) Object.assign(U, { view: 'plan', day: '' }); Object.assign(U, { sort: false, map: null, smap: null, saved: false }); Object.assign(F, { on: new Set(), city: '*', q: '', sel: null, more: 60, noloc: false, pin: '', focus: false });
  if (id) try { localStorage.setItem('trip', id); } catch {}
  waitSlow(); Store.open(id); if (id === 'main') loadMe();
}
const lastTrip = () => { try { const t = localStorage.getItem('trip') || ''; return kindOf(t) ? t : ''; } catch { return ''; } };
function goHome() { X = null; openTrip(''); try { history.replaceState(null, '', '#home'); } catch {} render(); scrollTo(0, 0); }
// 예전부터 쓰던 여행은 목록 문서가 없다. 내용이 있으면 목록 문서를 만들어 준다
let probing = false, probed = '';
async function ensureMain() {
  const mode = tripsLive ? 'live' : 'cache'; if (phase !== 'in' || !legacy || probing || trips.has('main') || probed === mode || (mode === 'cache' && navigator.onLine !== false && !slow)) return; probing = true;
  try {
    const m = await Store.readCol('meta', 'main', mode === 'cache');
    if (m.has('config') || m.has('trip')) {
      const D = [...(await Store.readCol('days', 'main', mode === 'cache')).values()]; ghost = tripSummary(m.get('trip')?.title, D, m.get('config')?.cities, { createdAt: Date.now(), archived: false });
      if (mode === 'live') await Store.ensureTrip('main', ghost);
    } else if (mode === 'live') { mainEmpty = true; ghost = null; }
    probed = mode;
  } catch (e) { console.warn('trip list', e?.code); } finally { probing = false; draw(); }
}
function gotTrips(m, fromCache) {
  const had = trips.has(cur); trips = m; tripsLive = !fromCache; tripsGot = true; if (m.has('main')) mainEmpty = false;
  if (tripsLive) { slow = cur ? slow : false; if (kindOf(cur) === 'trip' && !m.has(cur) && (had || cur !== 'main')) { goHome(); toast('이 여행은 지워졌거나 없는 여행이에요.'); } }
  ensureMain(); draw();
}
function gotRooms(m, isLiveNow, ready) {
  rooms = m; roomsLive = isLiveNow; roomsGot = ready; if (isLiveNow && !legacy) { wasList = true; if (!cur) slow = false; }
  if (kindOf(cur) === 'room' && isLiveNow && !m.has(cur) && !busyReset && !joining) { goHome(); toast('이 여행은 지워졌거나, 들어가 있지 않은 여행이에요.'); } draw();
}
function roomGone(id) { rooms.delete(id); if (cur === id && !busyReset) goHome(); toast('같이 쓰던 여행 하나가 없어졌어요. 여행이 지워졌거나, 만든 사람이 나를 뺐어요.'); }
// ---------- 내 여행 잠금: 비밀번호 · 복구 코드 ----------
// 비밀번호, 코드, 열쇠는 입력칸과 priv.js 안에만 있다. S나 저장소, 콘솔에 옮기지 않는다
const LOSE = '비밀번호와 복구 코드를 둘 다 잃어버리면 아무도 되살릴 수 없어요. 이 사이트를 만든 사람도 못 해요.';
const pwBox = (id, label, now) => `<div class="f"><label for="${id}">${label}</label><input type="password" id="${id}" maxlength="200" autocomplete="${now ? 'current' : 'new'}-password" autocapitalize="off" spellcheck="false"></div>`;
const pwShow = '<label class="opt" for="pwsee"><input type="checkbox" id="pwsee" data-act="pwsee"><div>비밀번호 보기</div></label>';
const pwKeep = '<label class="opt" for="pwkeep"><input type="checkbox" id="pwkeep" checked><div>이 기기에서 기억하기<span>다음에 열 때 비밀번호를 묻지 않아요. 같이 쓰는 기기라면 꺼 주세요.</span></div></label>';
const pwHint = `<p class="mut">${Priv.HINT}. 이름, 생일, 전화번호는 피해 주세요.</p>`;
const pwMsg = '<p id="pwm" role="alert"></p>', pwSay = t => { const e = $('#pwm'); if (e) e.textContent = t; };
const pwErr = e => ({ 'wrong-password': '비밀번호가 맞지 않아요.', 'wrong-code': '복구 코드가 맞지 않아요. 글자를 다시 확인해 주세요.', exists: '다른 기기에서 이미 비밀번호를 정했어요. 그 비밀번호로 열어 주세요.', changed: '그사이 다른 기기에서 바뀌었어요. 다시 해 주세요.', header: '잠금 정보를 읽지 못했어요. 새로고침한 뒤 다시 해 주세요.', nocrypto: NOCRYPTO, unavailable: '인터넷에 연결된 상태에서 해 주세요.', 'permission-denied': NORULES }[e?.code] || (/[가-힣]/.test(e?.message) ? e.message : '끝까지 하지 못했어요. 인터넷을 확인하고 다시 해 주세요.'));
const NOCRYPTO = '이 브라우저에서는 내 여행을 잠글 수 없어요. 크롬이나 사파리에서 열어 주세요.', NORULES = '아직 내 여행을 쓸 수 없어요. 새 보안 규칙이 올라가면 열려요.';
// 버튼 하나를 누르는 동안 잠그고, 실패하면 까닭을 적는다
async function pwRun(b, f, wait = '확인하는 중') { const me = S; b.disabled = true; pwSay(wait); try { await f(); } catch (e) { if (S === me) pwSay(pwErr(e)); } finally { if (S === me && b.isConnected) b.disabled = false; } }
const pwPair = () => { const a = $('#pw1').value, b = $('#pw2').value, w = Priv.weak(a, email, Store.myName()); if (w) throw Error(w); if (Priv.norm(a) !== Priv.norm(b)) throw Error('두 칸이 서로 달라요. 다시 적어 주세요.'); return a; };
const needOpen = then => { const s = lockSt(); s === 'open' ? then() : s === 'none' ? openSetup(then) : s === 'locked' ? openUnlock(then) : toast(lockWhy(s)); };
const lockWhy = s => ({ nocrypto: NOCRYPTO, norules: NORULES, wait: '인터넷에 연결되면 내 여행을 확인할게요.', err: '내 여행을 확인하지 못했어요. 새로고침해 주세요.' }[s] || '내 여행을 확인하고 있어요. 잠시 뒤 다시 눌러 주세요.');
function openSetup(then) {
  dialog('내 여행 비밀번호', `<p>내 여행은 이 비밀번호로 잠가서 저장해요. 사이트 관리자에게도 알아볼 수 없는 글자로만 보여요.</p>${pwBox('pw1', '비밀번호 (10자 이상)')}${pwHint}${pwBox('pw2', '한 번 더')}${pwShow}${pwKeep}<p class="warnbox">${LOSE}</p>${pwMsg}<button class="dark-btn" data-act="pw-make">다음</button>`, 'setup'); S.then = then; $('#pw1').focus();
}
function codeStep(title, r, done) { // 복구 코드는 이 화면에 한 번만 나온다
  dialog(title, `<p>비밀번호를 잊었을 때 쓰는 <strong>복구 코드</strong>예요. 지금 한 번만 보여 드려요.</p><p class="rcode" id="rcode"></p><button data-act="rc-copy">코드 복사</button><p>종이에 적거나, 나만 보는 곳에 넣어 두세요. ${LOSE}</p><label class="opt" for="rcok"><input type="checkbox" id="rcok" data-act="rcok"><div>적어뒀어요</div></label>${pwMsg}<button class="dark-btn" id="rcgo" data-act="rc-go" disabled>완료</button>`, 'rcode');
  $('#rcode').textContent = r.code; S.off = () => r.drop(); S.go = async b => pwRun(b, async () => { const s = S; await r.save(); s.off = null; if (S === s) { closeSheet(true); done(); } }, '저장하는 중');
}
async function makePw(b) {
  await pwRun(b, async () => { const pw = pwPair(), then = S.then, me = S, r = await mineOf().setup(pw, $('#pwkeep').checked); if (S !== me) return r.drop(); codeStep('복구 코드', r, () => { toast('내 여행을 잠갔어요.'); then?.(); }); }, '잠그는 중');
}
function openUnlock(then) {
  dialog('내 여행 열기', `${pwBox('pw0', '비밀번호', 1)}${pwShow}${pwKeep}${pwMsg}<button class="dark-btn" data-act="pw-open">열기</button><button data-act="pw-forgot">비밀번호를 잊었어요</button>`, 'unlock'); S.then = then; $('#pw0').focus();
}
async function unlockGo(b) { // 창에서도, 홈에서도
  const then = S?.then, box = $('#pw0'), sheet = !!S; b.disabled = true; pwSay('확인하는 중');
  try { await mineOf().unlock(box.value, $('#pwkeep').checked); box.value = ''; if (sheet && S?.mode === 'unlock') closeSheet(true); then?.(); render(); } catch (e) { pwSay(pwErr(e)); if (b.isConnected) b.disabled = false; }
}
function openForgot(then) {
  dialog('비밀번호를 잊었어요', `<p>적어 둔 복구 코드로 새 비밀번호를 정할 수 있어요. 여행은 그대로예요.</p><div class="f"><label for="rc0">복구 코드</label><input type="text" id="rc0" maxlength="80" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>${pwBox('pw1', '새 비밀번호 (10자 이상)')}${pwHint}${pwBox('pw2', '한 번 더')}${pwShow}${pwKeep}${pwMsg}<button class="dark-btn" data-act="pw-recover">새 비밀번호로 열기</button><p class="mut">복구 코드도 없다면 되살릴 방법이 없어요. 아래에서 모두 지우고 새로 시작할 수 있어요.</p><button class="del" data-act="pw-wipe">내 여행 모두 지우기</button>`, 'forgot'); S.then = then;
}
const recoverGo = b => pwRun(b, async () => { const pw = pwPair(), then = S.then; await mineOf().recover($('#rc0').value, pw, $('#pwkeep').checked); closeSheet(true); toast('새 비밀번호로 열었어요. 복구 코드는 그대로 쓸 수 있어요.'); then?.(); });
function openChange() { dialog('비밀번호 바꾸기', `${pwBox('pw0', '지금 비밀번호', 1)}${pwBox('pw1', '새 비밀번호 (10자 이상)')}${pwHint}${pwBox('pw2', '한 번 더')}${pwShow}${pwMsg}<button class="dark-btn" data-act="pw-change">바꾸기</button><p class="mut">다른 기기에서도 새 비밀번호를 쓰게 돼요. 복구 코드는 그대로예요.</p>`, 'change'); }
const changeGo = b => pwRun(b, async () => { const pw = pwPair(); await mineOf().change($('#pw0').value, pw); closeSheet(true); toast('비밀번호를 바꿨어요.'); });
function openRecode() { dialog('복구 코드 다시 만들기', `<p>새 코드를 만들면 전에 적어 둔 코드는 쓸 수 없어요.</p>${pwBox('pw0', '지금 비밀번호', 1)}${pwShow}${pwMsg}<button class="dark-btn" data-act="pw-recode">새 코드 만들기</button>`, 'recode'); }
const recodeGo = b => pwRun(b, async () => { const me = S, r = await mineOf().recode($('#pw0').value); if (S === me) codeStep('새 복구 코드', r, () => toast('복구 코드를 바꿨어요.')); });
const WIPE = '모두 지우기';
function openWipe() { dialog('내 여행 모두 지우기', `<p>나만 보기 여행과 비밀번호, 복구 코드를 모두 지워요. <strong>되돌릴 수 없어요.</strong> 같이 쓰는 여행은 그대로예요.</p><div class="f"><label for="wname">지우려면 ‘${WIPE}’를 그대로 적어 주세요</label><input type="text" id="wname" maxlength="40" autocomplete="off"></div>${pwMsg}<button class="del" id="wgo" data-act="wipe-go" disabled>영구히 지우기</button>`, 'wipe'); }
async function wipeGo(b) {
  if ($('#wname').value.trim() !== WIPE) return; if (navigator.onLine === false) return pwSay('인터넷에 연결된 상태에서 해 주세요.'); busyReset = true;
  await pwRun(b, async () => { if (kindOf(cur) === 'mine') openTrip('', true); await mineOf().wipe(n => pwSay(`${n}개 지웠어요`)); busyReset = null; closeSheet(true); goHome(); toast('내 여행을 모두 지웠어요.'); }, '지우는 중'); busyReset = null; draw();
}
function openLock() {
  const s = lockSt(), n = s === 'open' ? tripList().filter(t => t.kind === 'mine').length : 0;
  dialog('내 여행 잠금', s === 'open' ? `<p>내 여행 ${n}개가 열려 있어요. 비밀번호로 잠가서 저장하기 때문에 다른 사람은 볼 수 없어요. 지도를 볼 때는 장소 이름이 구글과 OpenStreetMap으로 가요.</p><button class="dark-btn" data-act="lock-now">지금 잠그기</button><button data-act="pw-chg">비밀번호 바꾸기</button><button data-act="pw-rc">복구 코드 다시 만들기</button><button data-act="pw-forgot">비밀번호를 잊었어요</button><button class="del" data-act="pw-wipe">내 여행 모두 지우기</button>`
    : s === 'locked' ? '<p>지금은 잠겨 있어요.</p><button class="dark-btn" data-act="pw-ask">내 여행 열기</button><button data-act="pw-forgot">비밀번호를 잊었어요</button><button class="del" data-act="pw-wipe">내 여행 모두 지우기</button>' + (mineOf()?.waiting() ? '<p class="mut">아직 저장하지 못한 글이 이 기기에 잠긴 채 있어요. 열면 저장돼요.</p>' : '') : s === 'none' ? '<p>아직 비밀번호를 정하지 않았어요.</p><button class="dark-btn" data-act="pw-set">비밀번호 정하기</button>' : `<p>${lockWhy(s)}</p>`, 'lock');
}
const lockNow = async () => { closeSheet(); purgeMine(); await mineOf()?.lock(); render(); toast('내 여행을 잠갔어요.'); };
// 잠그면 화면과 메모리에 풀어 둔 것도 지운다
function purgeMine() {
  if (S?.mode === 'xadd') closeSheet(true); xDone.clear(); XP?.refresh(); lastMerge = null; share && kindOf(S?.to) === 'mine' && setShare(null); $('#strip').textContent = ''; if (kindOf(cur) !== 'mine') { if (!S) $('#sheet').textContent = ''; return; } if (S && !/^(unlock|forgot|lock|setup|rcode|change|recode|wipe)$/.test(S.mode)) closeSheet(true); if ($('#zoom').open) $('#zoom').close(); if (!S) $('#sheet').textContent = ''; $('#toast').hidden = true; $('#toast').textContent = '';
  for (const c of COLS) server[c] = new Map(); got.clear(); live.clear(); lastSeen.clear(); found.clear(); boxes.clear(); packed = lastPack = lastRun = null; if (G) G.stop = 'left'; wasLive = false; U.map = U.smap = null; gmOk.clear(); U.day = ''; F.q = ''; F.pin = ''; URL.revokeObjectURL(lastUrl); Store.clearPics();
}
let lockWas = '', badTold = 0, seenMine = '';
function mineChanged() {
  const s = lockSt(), P = mineOf(); if (s !== lockWas) { if (lockWas === 'open' && s !== 'open') purgeMine(); lockWas = s; badTold = 0; }
  if (s === 'open' && P.ready()) {
    const n = P.bad(); if (n > badTold) { badTold = n; toast(`내 여행에서 읽지 못한 항목이 ${n}개 있어요. 지우지 않고 그대로 뒀어요.`); }
    if (kindOf(cur) === 'mine' && !busyReset) { if (P.trips().has(cur)) seenMine = cur; else if (P.live() || seenMine === cur) { goHome(); toast('이 여행은 지워졌거나 없는 여행이에요.'); } }
  }
  draw();
}
// 홈과 잠긴 여행 화면에서 쓰는 잠금 안내
function lockPart() {
  const s = lockSt(), box = h => ({ k: 'lock-' + s, h: `<div class="lockbox">${h}</div>` });
  if (s === 'none') return box(`<p>${ic('lock')}<span>나만 보는 여행이에요. 비밀번호로 잠가 두면 다른 사람은 볼 수 없어요.</span></p><button data-act="mnew">${ic('plus')}내 여행 만들기</button>`);
  if (s === 'locked') return box(`<p>${ic('lock')}<span>잠겨 있어요. 비밀번호를 적으면 열려요.</span></p><button class="dark-btn" data-act="pw-ask">내 여행 열기</button>`);
  return box(`<p>${ic('lock')}<span>${s === 'open' ? '내 여행을 불러오고 있어요.' : lockWhy(s)}</span></p>`);
}
// ---------- 탑승권: 항공편과 탑승객 ----------
// 같이 쓰는 여행은 여행 문서의 flights·pax 칸(이름표마다 한 칸이라 둘이 동시에 넣어도 섞이지 않는다),
// 내 여행은 잠근 meta/flt-… · meta/pax-… 문서. 생년월일은 띠를 구할 때만 쓰고 어디에도 두지 않는다
function boardOf(id) {
  if (kindOf(id) !== 'mine') { const d = docOf(id) || {}; return { flights: flightList(d.flights), pax: paxList(d.pax) }; }
  const m = lockSt() === 'open' ? mineOf().colOf(id, 'meta') : new Map(), by = p => Object.fromEntries([...m].filter(([k]) => k.startsWith(p)).map(([k, d]) => [k.slice(p.length), d])); return { flights: flightList(by('flt-')), pax: paxList(by('pax-')) };
}
const putBoard = (t, what, k, d) => (kindOf(t) === 'mine' ? Store.write(`meta/${what === 'pax' ? 'pax' : 'flt'}-${k}`, d ? 'set' : 'delete', d, t) : Store.write('', 'update', { [`${what}.${k}`]: d || Store.DEL() }, t));
const myKey = t => (kindOf(t) === 'mine' ? 'me' : Store.uid());
const canBoard = t => !busyReset && !!docOf(t) && (navigator.onLine === false || homeLive());
const flyWhen = f => { const d = dateOf(f.date); return [d ? `${d.m}. ${d.day}` : '', str(f.dep)].filter(Boolean).join(' '); };
const flyWay = f => (f.from || f.to ? `${esc(f.from) || '–'}${ic('to')}<span class="vh2">에서 </span>${esc(f.to) || '–'}` : '');
const paxName = p => [p.sur, p.given].map(esc).filter(Boolean).join(' / <wbr>');
// 같은 띠가 겹치면 몸 색을, 자리마다 가방 색을 바꾼다
const herd = P => { const Z = P.filter(p => p.animal), H = Z.slice(0, 6).map((p, i) => animalSvg(p.animal, p.colour, i)).join(''); return H ? `<span class="run${Z.length > 3 ? ' many' : ''}">${H}${Z.length > 6 ? `<span>+${Z.length - 6}</span>` : ''}</span>` : ''; };
// 여행 카드 한 장. 홈과 ‘한눈에 보기’에서 같이 쓴다. 비어 있는 줄은 뺀다
function tripCard(t, flat) {
  const n = today(), left = t.start ? diffDays(n, t.start) : null, on = t.start && t.start <= n && n <= t.end, num1 = (v, a, b = '') => `${b}<b>${v}</b>${a}`, tag = t.archived ? '보관함' : !t.start ? '날짜 없음' : on ? num1(diffDays(t.start, n) + 1, '일째', '여행 중 ') : left > 0 ? num1(left, '일 남음') : '다녀온 여행';
  const cs = t.cities.length ? t.cities : [], B = boardOf(t.id), Fl = B.flights, Px = B.pax, cap = flat ? 99 : 4, show = Px.slice(0, Px.length <= cap ? cap : cap - 1), key = i => { const c = cs[Math.max(i, 0)].color; return [c, darkOf(c)]; };
  const more = k => `<div class="one"><button class="tk-a" data-act="trip" data-t="${esc(t.id)}">${k} 더 보기</button></div>`, air = Fl.slice(0, flat ? 99 : 2).map(f => `<button class="fr" data-act="fly" data-t="${esc(t.id)}" data-f="${esc(f.id)}"><span>${esc(f.no)}</span><span>${flyWay(f)}</span><time>${esc(flyWhen(f))}</time></button>`).join('');
  const dl = `${air ? `<dt>FLIGHT</dt><dd>${air}${!flat && Fl.length > 2 ? more(`항공편 ${Fl.length - 2}개`) : ''}</dd>` : ''}${Px.length ? `<dt>PASSENGER</dt><dd>${show.map(p => `<div>${paxName(p)}</div>`).join('')}${Px.length > show.length ? more(`${Px.length - show.length}명`) : ''}</dd>` : ''}`;
  const main = t.id === 'main', run = herd(main ? [0, 1, 2].map(colour => ({ animal: 'rabbit', colour })) : Px), only = t.kind === 'mine';
  return { k: 'tk-' + t.id, h: `<article class="tk"><div class="tk-m"><div class="tk-h"><h3>${flat ? esc(t.name) : `<button class="tk-go" data-act="trip" data-t="${esc(t.id)}">${esc(t.name)}</button>`}</h3><span class="dd">${tag}</span></div>
<div class="rt">${cs.length ? `<ol aria-label="가는 곳">${cs.map((c, i) => `<li style="--a:${key(i)[0]};--d:${key(i)[1]};--pa:${key(i - 1)[0]};--pd:${key(i - 1)[1]}">${esc(c.name)}</li>`).join('')}</ol>` : ''}<p>${esc(fmtRange(t.start, t.end))}</p></div>${dl ? `<dl class="fl">${dl}</dl>` : ''}</div>
<div class="tk-s">${ic(only ? 'lock' : 'people')}<b>${only ? '나만 보기' : '같이 쓰기'}</b>${main ? '<span class="n">3명</span>' : ''}${run}</div></article>` };
}
// ---- 항공편 칸 ----
const FLY = [['no', '편명', 12], ['date', '날짜', 0], ['from', '출발 공항', 3], ['to', '도착 공항', 3], ['dep', '출발 시각', 0], ['arr', '도착 시각', 0]], BOOK = [['ref', '예약번호', 40], ['air', '항공사·예약처', 60], ['term', '터미널', 60], ['seat', '좌석', 200], ['bag', '수하물', 100], ['url', '예약 페이지 링크', 1000]];
let boxNo = 0;
function flyBox(title, d = {}, x) {
  const n = ++boxNo, inp = ([k, l, m], c = '', a = '') => `<label>${l}<input data-k="${k}" id="fb${n}-${k}" class="${c}" ${k === 'date' || k === 'dep' || k === 'arr' ? `type="${k === 'date' ? 'date' : 'time'}"` : `type="text" maxlength="${m}"`} value="${esc(d[k])}" autocomplete="off" ${a}></label>`, up = 'autocapitalize="characters" spellcheck="false"', [no, date, from, to, dep, arr] = FLY, [ref, air, term, seat, bag, url] = BOOK, has = [...BOOK.map(b => b[0]), 'memo'].some(k => str(d[k]));
  return `<section class="box fbox" data-id="${esc(d.id)}" data-leg="${esc(d.leg)}"><div class="bh"><h3>${title}</h3>${x ? `<button type="button" class="ic ghost" data-act="fbx" aria-label="이 항공편 빼기">${ic('x')}</button>` : ''}</div><div class="duo">${inp(no, 'num up', `${up} placeholder="KE901"`)}${inp(date, '')}</div><div class="airr">${inp(from, 'num up', `${up} placeholder="ICN"`)}${ic('to')}${inp(to, 'num up', `${up} placeholder="CDG"`)}</div><div class="duo">${inp(dep)}${inp(arr)}</div>
<details class="bk" ${has ? 'open' : ''}><summary>예약정보도 적기</summary><div class="bkin"><p class="note bkn">예약번호는 이 여행을 같이 쓰는 사람에게 보여요</p><div class="duo">${inp(ref, 'num', 'autocapitalize="characters" spellcheck="false"')}${inp(air)}</div><div class="duo">${inp(term)}${inp(bag)}</div>${inp(seat, '', 'placeholder="사람마다 다르면 함께 적어 주세요"')}<label>메모<textarea data-k="memo" maxlength="1000" rows="2">${esc(d.memo)}</textarea></label>${inp(url, '', 'inputmode="url" placeholder="https://"')}</div></details></section>`;
}
function readFly(el) { // → {err} | {d: null(빈칸)} | {d}
  const v = {}; for (const i of $$('[data-k]', el)) v[i.dataset.k] = i.value; if ($$('input[type=date],input[type=time]', el).some(i => i.validity.badInput)) return { err: '날짜와 시각을 끝까지 적어 주세요.' }; const r = cleanFlight(v); if (r.d && el.dataset.leg) r.d.leg = el.dataset.leg; return r;
}
function readFlys(root) { const L = []; for (const el of $$('.fbox', root)) { const r = readFly(el); if (r.err) { $('input', el).scrollIntoView({ block: 'center' }); return { err: `${$('h3', el).textContent}: ${r.err}` }; } if (r.d) L.push(r.d); } return { L }; }
const bkHint = shared => $$('.bkn').forEach(e => { e.hidden = !shared; });
// ---- 탑승객 칸 ----
const TODAY8 = () => today().replace(/-/g, '');
function paxBox(d = {}, title, x) {
  const n = ++boxNo; return `<section class="box pxf" data-animal="${esc(d.animal)}">${title ? `<div class="bh"><h3>${title}</h3>${x ? `<button type="button" class="ic ghost" data-act="pxx" aria-label="이 사람 빼기">${ic('x')}</button>` : ''}</div>` : ''}<div class="r23"><label>영어 성<input type="text" data-n="sur" id="px${n}-sur" class="num up" maxlength="40" value="${esc(d.sur)}" placeholder="HONG" autocomplete="off" autocapitalize="characters" spellcheck="false"></label><label>영어 이름<input type="text" data-n="given" id="px${n}-given" class="num up" maxlength="40" value="${esc(d.given)}" placeholder="GILDONG" autocomplete="off" autocapitalize="characters" spellcheck="false"></label></div><p class="note">여권에 적힌 철자 그대로</p>
<div><label>생년월일<small>선택</small><input type="text" data-n="bd" id="px${n}-bd" class="num" inputmode="numeric" maxlength="10" placeholder="1998.05.20" autocomplete="off"></label><p class="note">띠만 저장하고 생년월일은 저장하지 않아요</p></div><div class="me2" aria-live="polite"></div><div class="grid" hidden></div></section>`;
}
function paxPaint(b) { // 띠 그림과 고르는 칸
  const k = b.dataset.animal, open = b.dataset.open === '1', me = $('.me2', b), g = $('.grid', b);
  me.innerHTML = `${k ? animalSvg(k) : ''}<div><b>${k ? ANIMALS[k].ko + '띠' : ''}</b><button type="button" class="tk-a" data-act="ztog" aria-expanded="${open}">${k ? '띠 바꾸기' : '띠 직접 고르기'}</button></div>`; g.hidden = !open;
  g.innerHTML = open ? Object.keys(ANIMALS).map(a => `<button type="button" data-act="zpick" data-a="${a}" aria-pressed="${a === k}">${animalSvg(a)}${ANIMALS[a].ko}</button>`).join('') : '';
}
const paxInit = root => $$('.pxf', root).forEach(paxPaint);
function birthIn(t) { // 여덟 자리가 되면 띠만 남긴다
  const n = t.value.replace(/\D/g, '').slice(0, 8), v = [n.slice(0, 4), n.slice(4, 6), n.slice(6)].filter(Boolean).join('.'); if (t.value !== v) t.value = v; const b = t.closest('.pxf'), k = n.length === 8 && n <= TODAY8() ? animalOfBirth(v) : ''; if (n.length === 8 || b.dataset.by) { b.dataset.animal = k; b.dataset.by = k ? '1' : ''; paxPaint(b); }
}
function readPax(b) { // → {err} | {d: null} | {d:{sur, given, animal}}
  const v = n => $(`[data-n=${n}]`, b).value.replace(/\s+/g, ' ').trim(), sur = v('sur').toUpperCase(), given = v('given').toUpperCase(), bd = v('bd'), n = bd.replace(/\D/g, ''), animal = b.dataset.animal || '';
  if (!sur && !given && !bd) return { d: null, animal }; if (!sur || !given) return { err: '영어 성과 이름을 모두 적어 주세요.' };
  if (![sur, given].every(x => LATIN.test(x))) return { err: '이름은 여권처럼 영어로 적어 주세요.' }; if (bd && (n.length !== 8 || n > TODAY8() || !animalOfBirth(bd))) return { err: '생년월일을 다시 확인해 주세요. 예: 1998.05.20' };
  return { d: { sur, given, animal } };
}
const wipeBirth = root => $$('[data-n=bd]', root).forEach(i => { i.value = ''; i.defaultValue = ''; });
// ---- 내 정보: 한 번 적으면 다음 여행에도 ----
let me, meBusy = false; // undefined: 아직 못 읽음 | null: 없음 | {sur, given, animal, colour, seen}
const hasMe = () => !!(me && me.sur);
async function loadMe() { if (me !== undefined || meBusy || phase !== 'in' || navigator.onLine === false) return; meBusy = true; try { me = await Store.loadProfile(); } catch { } finally { meBusy = false; } draw(); }
async function keepMe(d, seen) { const p = { sur: d ? d.sur : str(me?.sur), given: d ? d.given : str(me?.given), animal: d ? d.animal : str(me?.animal), colour: num(me?.colour), seen: [...new Set([...(Array.isArray(me?.seen) ? me.seen : []), ...(seen ? [seen] : [])])].slice(0, 5) }; await slowOk(Store.saveProfile(p), 20000); me = p; }
const freeColour = (P, animal) => { let c = 0; while (P.some(p => p.animal === animal && p.colour === c)) c++; return c; };
const mePax = P => ({ sur: me.sur, given: me.given, animal: str(me.animal), colour: freeColour(P, me.animal), o: Date.now() });
function addMe(t) { const P = boardOf(t).pax; if (hasMe() && docOf(t) && !P.some(p => p.id === myKey(t))) putBoard(t, 'pax', myKey(t), mePax(P)); }
function spreadMe(first) { // 이미 이름이 있는 여행은 고치고, 처음 적었을 때는 지금 여행들에도 넣는다
  for (const t of tripList()) { const P = boardOf(t.id).pax, k = myKey(t.id), h = P.find(p => p.id === k); if (h) { if (h.sur !== me.sur || h.given !== me.given || h.animal !== me.animal) { const { id, ...o } = h; putBoard(t.id, 'pax', k, { ...o, sur: me.sur, given: me.given, animal: str(me.animal), colour: h.animal === me.animal ? h.colour : freeColour(P.filter(p => p !== h), me.animal) }); } } else if (first && !t.archived) addMe(t.id); }
}
function openMe(ask) { // ask: 유럽여행에서 한 번만 묻는 창
  dialog(ask ? '탑승권에 적을 내 이름' : '내 정보', `<div class="nv"><p>${ask ? '한 번만 적으면 다음 여행에도 저절로 들어가요.' : '내가 들어간 여행의 탑승권에 적혀요. 고치면 그 여행들에서도 바뀌어요.'}</p>${paxBox(me || {})}<p id="mem" role="alert"></p><button class="dark-btn" data-act="me-go">저장</button>${ask ? '<button data-act="close">나중에 할게요</button>' : hasMe() ? `<button class="del" data-act="me-del">내 정보 지우기</button><p class="mut">여행 탑승권에 적힌 내 이름도 함께 지워요.${lockSt() === 'locked' ? ' 지금 잠겨 있는 내 여행에는 남으니, 거기서도 지우려면 먼저 내 여행을 열어 주세요.' : ''}</p>` : ''}</div>`, 'me'); paxInit($('#sheet'));
  if (ask) S.off = () => { keepMe(null, 'main').catch(() => {}); if (me) me.seen = [...(me.seen || []), 'main']; else me = { sur: '', given: '', animal: '', colour: 0, seen: ['main'] }; };
}
async function meGo(b) {
  const r = readPax($('#sheet .pxf')), say = t => { const e = $('#mem'); if (e) e.textContent = t; }; if (r.err || !r.d) return say(r.err || '영어 성과 이름을 적어 주세요.'); b.disabled = true; const s = S, ask = !!s.off, first = !hasMe(), then = s.then;
  try { await keepMe(r.d, ask ? 'main' : ''); s.off = null; wipeBirth($('#sheet')); closeSheet(true); if (ask) addMe('main'); spreadMe(first); toast('저장했어요. 다음 여행에도 저절로 들어가요.'); then?.(); } catch (e) { say(whyNot(e)); if (b.isConnected) b.disabled = false; }
}
async function meDel(b) {
  const say = x => { const e = $('#mem'); if (e) e.textContent = x; }; if (navigator.onLine === false) return say('인터넷에 연결된 상태에서 해 주세요.'); b.disabled = true; say('지우는 중'); Store.watchRooms(); mineOf()?.ensure();
  try {
    for (let i = 0; i < 80 && (!homeLive() || !roomsLive || ['load', 'idle'].includes(lockSt()) || (lockSt() === 'open' && !mineOf().ready())); i++) await wait(100); if (!homeLive() || !roomsLive) throw Error('여행 목록을 다 불러오지 못했어요. 잠시 뒤 다시 해 주세요.'); const kept = !['open', 'none', 'norules'].includes(lockSt());
    for (const t of tripList()) if (boardOf(t.id).pax.some(p => p.id === myKey(t.id))) putBoard(t.id, 'pax', myKey(t.id), null); await keepMe({ sur: '', given: '', animal: '' }); if (S?.mode === 'me') closeSheet(true);
    toast(kept ? '내 정보를 지웠어요. 잠긴 내 여행에 적힌 이름은 그대로 남아 있어요.' : '내 정보를 지웠어요. 탑승권에서도 뺐어요.');
  } catch (e) { say(whyNot(e)); if (b.isConnected) b.disabled = false; }
}
// 유럽여행을 처음 연 날 한 번: 내 이름, 그다음 항공편. 묻기만 하고, 누르기 전에는 아무것도 쓰지 않는다
function askOnce() {
  if (cur !== 'main' || S || share || me === undefined || !Store.uid() || !online() || !isLive() || !trips.has('main') || !hasData() || $('#zoom').open || busyReset) return; const seen = Array.isArray(me?.seen) ? me.seen : [], B = boardOf('main');
  if (!seen.includes('main') && !B.pax.some(p => p.id === Store.uid())) return openMe(true);
  if (!seen.includes('main-air') && !B.flights.length) { openFlyEdit('main', '', true); }
}
// ---- 항공편 보기 · 고치기 ----
function openFly(t, id) { // 항공편 상세. 예약번호는 여기서만 보인다
  const f = boardOf(t).flights.find(x => x.id === id); if (!f) return toast('이 항공편은 지워졌어요.'); const d = dateOf(f.date), L = [['날짜', d && `${d.d.getFullYear()}. ${d.m}. ${d.day} (${d.w})`], ['시각', [f.dep && f.dep + ' 출발', f.arr && f.arr + ' 도착'].filter(Boolean).join(' · ')], ...BOOK.filter(b => b[0] !== 'url' && b[0] !== 'ref').map(([k, l]) => [l, f[k]]), ['메모', f.memo]].filter(x => x[1]), url = okHttps(f.url);
  dialog('항공편 상세', `<div class="nv"><p class="fbig"><b>${esc(f.no) || '항공편'}</b><span>${flyWay(f)}</span></p>${f.ref ? `<div class="refb"><div><span class="mut">예약번호</span><b id="fref">${esc(f.ref)}</b></div><button data-act="ref-copy">복사</button></div>` : ''}${L.length ? `<dl class="fdl">${L.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` : ''}${url ? `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${ic('out')}예약 페이지 열기</a>` : ''}${kindOf(t) !== 'mine' && f.ref ? '<p class="note">예약번호는 이 여행을 같이 쓰는 사람에게 보여요</p>' : ''}<button data-act="fly-edit" data-t="${esc(t)}" data-f="${esc(id)}">고치기</button><p id="fm" role="status"></p></div>`, 'fly');
}
function openFlyEdit(t, id, ask) {
  const L = boardOf(t).flights, f = L.find(x => x.id === id), T = docOf(t) || {};
  dialog(ask ? '타고 갈 비행기' : f ? '항공편 고치기' : '항공편 추가', `<form class="nv" autocomplete="off">${ask ? '<p>한 사람만 적으면 셋이 같이 봐요. 나중에 여행 정보 수정에서도 적을 수 있어요.</p>' : ''}${ask ? flyBox('가는 편', { leg: 'out', date: T.start }) + flyBox('오는 편', { leg: 'back', date: T.end }) : flyBox(f ? legName(f) : '항공편', f || {})}<p id="fm" role="alert"></p><button type="button" class="dark-btn" data-act="fly-go">저장</button>${ask ? '<button type="button" data-act="close">나중에 할게요</button>' : f ? '<button type="button" class="del" data-act="fly-del">이 항공편 지우기</button>' : ''}</form>`, 'flyedit'); S.t = t; S.fid = id; bkHint(kindOf(t) !== 'mine');
  if (ask) S.off = () => { keepMe(null, 'main-air').catch(() => {}); if (me) me.seen = [...(me.seen || []), 'main-air']; };
}
const legName = f => ({ out: '가는 편', back: '오는 편' }[f.leg] || '항공편');
function flyGo() {
  const r = readFlys($('#sheet')), say = x => { $('#fm').textContent = x; }; if (r.err) return say(r.err); if (!r.L.length) return say('편명이나 공항을 적어 주세요.'); const { t, fid } = S; if (!canBoard(t)) return say('지금은 고칠 수 없어요. 인터넷을 확인해 주세요.');
  const old = boardOf(t).flights.find(x => x.id === fid); r.L.forEach((d, i) => putBoard(t, 'flights', old ? fid : newId('f') + i, { ...d, ...(old?.leg ? { leg: old.leg } : {}), o: num(old?.o) || Date.now() + i })); S.off?.(); S.off = null; closeSheet(true); toast('항공편을 저장했어요.');
}
function flyDel() { const { t, fid } = S, f = boardOf(t).flights.find(x => x.id === fid); if (!f || !canBoard(t)) return; const { id, ...d } = f; putBoard(t, 'flights', fid, null); closeSheet(true); toast('항공편을 지웠어요.', '되돌리기', () => putBoard(t, 'flights', fid, d)); }
function openFlys(t) {
  const L = boardOf(t).flights; dialog('항공편', `<div class="nv"><div class="who">${L.map(f => `<div class="pr"><div><b>${esc(f.no) || legName(f)} ${flyWay(f)}</b><span>${legName(f)}${flyWhen(f) ? ' · ' + esc(flyWhen(f)) : ''}</span></div><button data-act="fly-edit" data-t="${esc(t)}" data-f="${esc(f.id)}">고치기</button></div>`).join('') || '<p class="mut">아직 적은 항공편이 없어요.</p>'}</div>${L.length < 30 ? `<button data-act="fly-edit" data-t="${esc(t)}" data-f="">${ic('plus')}항공편 추가</button>` : ''}</div>`, 'flys');
}
// ---- 탑승객 보기 · 고치기 ----
function openPax(t) {
  const P = boardOf(t).pax, mineT = kindOf(t) === 'mine', k = myKey(t), meIn = P.some(p => p.id === k);
  dialog('탑승객', `<div class="nv"><div class="who">${P.map(p => `<div class="pr">${p.animal ? animalSvg(p.animal, p.colour) : ''}<div><b>${paxName(p)}</b><span>${p.id === k ? '나' : mineT ? '같이 가는 사람' : '같이 쓰는 사람'}</span></div>${p.id === k ? `<button data-act="pax-out" data-t="${esc(t)}" data-p="${esc(k)}">빼기</button><button data-act="me">고치기</button>` : mineT ? `<button data-act="pax-edit" data-t="${esc(t)}" data-p="${esc(p.id)}">고치기</button>` : ''}</div>`).join('') || '<p class="mut">아직 적은 이름이 없어요.</p>'}</div>${meIn ? '' : hasMe() ? `<button data-act="pax-me" data-t="${esc(t)}">${ic('plus')}내 이름 넣기</button>` : `<button data-act="me">${ic('plus')}내 이름 적기</button>`}${mineT ? (P.length < 30 ? `<button data-act="pax-edit" data-t="${esc(t)}" data-p="">${ic('plus')}한 명 더</button>` : '') : '<p class="mut">같이 쓰는 사람의 이름은 각자 내 정보에 적으면 들어와요.</p>'}</div>`, 'pax');
}
function openPaxEdit(t, id) { const p = boardOf(t).pax.find(x => x.id === id); dialog(p ? '탑승객 고치기' : '같이 가는 사람', `<div class="nv">${paxBox(p || {})}<p id="mem" role="alert"></p><button class="dark-btn" data-act="pax-go">저장</button>${p ? '<button class="del" data-act="pax-del">탑승권에서 빼기</button>' : ''}</div>`, 'paxedit'); S.t = t; S.pid = id; paxInit($('#sheet')); }
function paxGo() { const r = readPax($('#sheet .pxf')), { t, pid } = S; if (r.err || !r.d) { $('#mem').textContent = r.err || '영어 성과 이름을 적어 주세요.'; return; } const P = boardOf(t).pax, old = P.find(x => x.id === pid), rest = P.filter(x => x !== old); wipeBirth($('#sheet')); putBoard(t, 'pax', old ? pid : newId('c'), { ...r.d, colour: old && old.animal === r.d.animal ? old.colour : freeColour(rest, r.d.animal), o: num(old?.o) || Date.now() }); closeSheet(true); toast('저장했어요.'); }
function vHome() {
  const L = tripList(), n = today(), rank = t => (t.start && t.start <= n && n <= t.end ? 0 : !t.start || t.start > n ? 1 : 2), sorted = A => [...A].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? (a.start < b.start ? 1 : -1) : 0)), act = L.filter(t => !t.archived), arc = L.filter(t => t.archived), sh = sorted(act.filter(t => t.kind !== 'mine')), my = sorted(act.filter(t => t.kind === 'mine')), wait = legacy ? !tripsLive || !roomsGot : !roomsLive;
  const sec = (k, title, A, tail) => ({ k, h: `<section class="wrap tsec"><h2>${title}</h2><div class="trips"></div><div class="tl"></div></section>`, kids: { '.trips': A.map(t => tripCard(t)), '.tl': tail } });
  const note = h => [{ k: 'n', h: `<p class="mut">${h}</p>` }], open = lockSt() === 'open' && mineOf().ready();
  const out = [{ k: 'dock', h: `<div class="dock"><button class="dark-btn" data-act="tnew">${ic('plus')}새 여행</button><button data-act="${!CLOSED && Store.invite() ? 'invite' : 'invh'}">친구 초대</button></div>` },
    { k: 'xp', h: `<section class="wrap xhome"><button data-act="explore">${animalSvg('rabbit', 1)}<span><b>둘러보기</b><small>세계 도시의 볼 것, 음식점, 술집, 숙소</small></span>${ic('rt')}</button></section>` },
    sec('shared', '같이 쓰는 여행', sh, sh.length ? [] : note(wait ? '여행을 불러오고 있어요.' : '아직 여행이 없어요. 새 여행에서 ‘같이 쓰기’를 고르면 친구를 초대할 수 있어요.')), sec('mine', '내 여행', my, !open ? [lockPart()] : my.length ? [] : note('아직 여행이 없어요. 새 여행에서 ‘나만 보기’를 고르면 여기에 나와요.'))];
  if (arc.length) out.push({ k: 'arc', h: `<section class="wrap tsec"><button data-act="arc" aria-expanded="${U.arc}">보관함 ${arc.length}</button>${U.arc ? '<div class="trips" style="margin-top:14px"></div>' : ''}</section>`, kids: U.arc ? { '.trips': arc.map(t => tripCard(t)) } : {} });
  if (homeLive()) out.push({ k: 'imp', h: `<section class="wrap tsec"><div class="bar">${prepBtn()}${legacy && mainEmpty ? '<button data-act="trip" data-t="main">받은 데이터 파일 불러오기</button>' : ''}<button data-act="bk">백업으로 새 여행 만들기</button></div></section>` });
  return out;
}
function vShut() { return [{ k: 'shut', h: '<section class="wrap"><h2>나만 보는 여행이에요</h2><div class="lk"></div></section>', kids: { '.lk': [lockPart()] } }]; }
const online = () => navigator.onLine !== false && homeLive();
// 도시 줄 하나
const cityRow = (r, i) => `<div class="cr" data-key="${esc(r.key || '')}"><input type="color" id="cc${i}" value="${safeColor(str(r.color))}" aria-label="도시 색"><input type="text" id="cn${i}" class="cn" maxlength="40" value="${esc(r.name)}" placeholder="도시 이름" aria-label="도시 이름" autocomplete="off"><button type="button" class="ic" data-act="crx" aria-label="도시 지우기">${ic('x')}</button><label>부터<input type="date" class="cs" id="cs${i}" value="${esc(r.start)}"></label><label>까지<input type="date" class="ce" id="ce${i}" value="${esc(r.end)}"></label></div>`;
let rowNo = 0;
function openTripForm() {
  if (!online()) return toast('인터넷에 연결된 상태에서 해 주세요.');
  const edit = true, m = one('meta/trip') || {}, D = days().filter(d => goodDate(d.date)), a = D[0]?.date || '', b = D[D.length - 1]?.date || '', runs = cityRuns(D).map(r => ({ ...r, name: CITY[r.key].ko, color: CITY[r.key].color })), room = kindOf(cur) === 'room', own = !room || rooms.get(cur)?.own;
  dialog('여행 정보 수정', `<div class="bar"><button data-act="flys" data-t="${esc(cur)}">${ic('to')}항공편</button><button data-act="paxs" data-t="${esc(cur)}">${ic('people')}탑승객</button></div><div class="f"><label for="tname">여행 이름</label><input type="text" id="tname" maxlength="80" value="${esc(m.title)}" autocomplete="off"></div>
<div class="two" style="grid-template-columns:1fr 1fr"><div class="f"><label for="tstart">출발</label><input type="date" id="tstart" value="${a}"></div><div class="f"><label for="tend">도착</label><input type="date" id="tend" value="${b}"></div></div>
<div class="f"><label class="opt" for="tshift"><input type="checkbox" id="tshift"><div>일정도 통째로 옮기기<span>출발일을 바꾼 만큼 모든 날과 도시 날짜를 함께 옮깁니다</span></div></label></div>
<div class="f"><span class="lb">도시와 날짜</span><div id="crs"></div><button type="button" data-act="cradd">${ic('plus')}도시 추가</button></div>
<div class="f"><label for="tppl">인원 (선택)</label><input type="text" id="tppl" maxlength="80" value="${esc(m.people)}" placeholder="예: 3명" autocomplete="off"></div>
<p id="tm" role="status"></p><progress id="tp" hidden max="1" value="0"></progress><button class="dark-btn" id="tsave" data-act="tsave">저장</button>
<div class="bar"><button data-act="tarc">${docOf(cur)?.archived ? '보관함에서 꺼내기' : '보관함에 넣기'}</button>${own ? '<button class="del" data-act="tdel">여행 지우기</button>' : `<button data-act="people" data-t="${esc(cur)}">같이 쓰는 사람 · 나가기</button>`}</div>`, 'trip');
  Object.assign(S, { edit, trip: cur, a0: a, b0: b, pa: a, pb: b, runs }); setRows(runs.length ? runs : [{ name: '', start: a, end: b, color: PALETTE[0] }]);
}
const setRows = R => { $('#crs').innerHTML = R.map(r => cityRow(r, rowNo++)).join(''); };
const readRows = () => $$('#crs .cr').map(e => ({ key: e.dataset.key, name: $('.cn', e).value.replace(/\s+/g, ' ').trim(), color: safeColor($('input[type=color]', e).value), start: $('.cs', e).value, end: $('.ce', e).value }));
function tripInput(t) { // 날짜를 바꾸면 여행 끝에 맞닿은 도시 날짜도 따라간다
  if (S.warn) { S.warn = false; $('#tsave').textContent = '저장'; $('#tm').textContent = ''; }
  const s = $('#tstart'), e = $('#tend');
  if ((t.id === 'tshift' || t.id === 'tstart') && $('#tshift')?.checked && goodDate(s.value) && S.a0) {
    const n = diffDays(S.a0, s.value); e.value = addDays(S.b0, n); setRows(S.runs.map(r => ({ ...r, start: addDays(r.start, n), end: addDays(r.end, n) })));
  } else if (t.id === 'tstart' || t.id === 'tend') {
    if (t.id === 'tstart' && goodDate(s.value) && (!e.value || e.value < s.value)) e.value = s.value;
    for (const r of $$('#crs .cr')) { const x = $('.cs', r), y = $('.ce', r); if (!x.value || x.value === S.pa) x.value = s.value; if (!y.value || y.value === S.pb) y.value = e.value; }
  }
  if (t.id !== 'tname') { S.pa = s.value; S.pb = e.value; }
}
// 입력 확인 → {name, start, end, rows} 또는 {err}
function checkTrip() {
  const name = $('#tname').value.replace(/\s+/g, ' ').trim(), start = $('#tstart').value, end = $('#tend').value, rows = readRows().filter(r => r.name || r.key);
  if (!name) return { err: '여행 이름을 적어 주세요.' }; if (!goodDate(start) || !goodDate(end)) return { err: '출발일과 도착일을 골라 주세요.' };
  if (end < start) return { err: '도착일이 출발일보다 빨라요.' }; if (diffDays(start, end) >= 60) return { err: '한 여행은 60일까지 만들 수 있어요.' };
  for (const r of rows) {
    if (!r.name) return { err: '이름이 빈 도시가 있어요.' }; if (!goodDate(r.start) || !goodDate(r.end)) return { err: `‘${r.name}’의 날짜를 골라 주세요.` }; if (r.end < r.start) return { err: `‘${r.name}’의 날짜 순서가 거꾸로예요.` };
    if (r.end < start || r.start > end) return { err: `‘${r.name}’의 날짜가 여행 기간 밖이에요.` };
  }
  return { name, start, end, rows, people: $('#tppl').value.trim() };
}
// 도시 줄 → {cities, at(date)}. 이름이 그대로면 같은 도시로 본다
function buildCities(rows, old) {
  const cities = {}, by = new Map(), use = [];
  for (const [k, c] of Object.entries(old)) if (!c.q && !rows.some(r => r.key === k)) cities[k] = c;
  rows.forEach((r, i) => {
    let k = by.get(r.name); const was = Object.hasOwn(old, r.key) ? old[r.key] : null;
    if (!k) {
      k = was && !cities[r.key] && (was.ko === r.name || !rows.some(x => x.key === r.key && x.name === was.ko)) ? r.key : 'c' + Date.now().toString(36).slice(-6) + i; by.set(r.name, k);
      const same = was && k === r.key && was.ko === r.name; cities[k] = { ...(same ? was : { ko: r.name, en: '', q: r.name, near: [r.name.toLowerCase()], pic: '' }), color: r.color, dark: darkOf(r.color), order: i + 1 };
    }
    use.push([r, k]);
  });
  return { cities, at: d => { let k = ''; for (const [r, x] of use) if (r.start <= d && d <= r.end) k = x; return k; } };
}
// 날짜 바꾸기: 지우지 않는다. 기간 밖의 날은 off로 숨기고, 그 날의 일정은 ‘날짜 미정’에 모인다
function planDays(all, v, C, delta) {
  const want = new Set(dateList(v.start, v.end)), by = new Map(), ops = [], ids = new Set(all.keys()), hide = [];
  const rows = [...all].filter(([, d]) => goodDate(d.date)).map(([id, d]) => ({ id, d, date: d.off || !delta ? d.date : addDays(d.date, delta) }));
  for (const r of [...rows.filter(r => !r.d.off), ...rows.filter(r => r.d.off)]) if (want.has(r.date) && !by.has(r.date)) by.set(r.date, r.id);
  for (const r of rows) {
    const on = by.get(r.date) === r.id, n = { ...r.d, date: r.date }; if (on) { delete n.off; n.city = C.at(r.date); } else n.off = true;
    if (!on && !r.d.off) hide.push(r.id); if (canon(n) !== canon(r.d)) ops.push(['days/' + r.id, n]);
  }
  let i = 0; const cnt = {}; for (const date of want) { i++; const c = C.at(date), nm = C.cities[c]?.ko || ''; cnt[c] = (cnt[c] || 0) + 1; if (by.has(date)) continue; let id = 'd' + date.replace(/-/g, ''); if (ids.has(id)) id = newId('d'); ops.push(['days/' + id, { date, city: c, title: nm ? `${nm} ${cnt[c]}일차` : `${i}일차`, order: i }]); }
  return { ops, hide };
}
// ---------- 새 여행: ① 여행 ② 항공편 ③ 탑승객 ----------
const who2 = (v, t = '누가 볼 여행이에요?') => `<fieldset class="wh"><legend>${t}</legend><div class="duo">${[['mine', 'lock', '나만 보기', '나에게만 보여요'], ['room', 'people', '같이 쓰기', '초대한 사람만 보여요']].map(([k, i, a, d]) => `<label class="who2"><input class="vh3" type="radio" name="who" value="${k}" id="who-${k}" ${k === v ? 'checked' : ''}><div class="tk"><div class="tk-m"><div class="tk-h">${ic(i)}<span class="ck2">${ic('ok')}</span></div><b>${a}</b></div><div class="tk-s">${d}</div></div></label>`).join('')}</div><p class="note" id="whon"></p></fieldset>`;
const whoNow = () => $('[name=who]:checked')?.value || 'mine';
function whoPaint() { const m = whoNow() === 'mine'; $('#whon').textContent = m ? '비밀번호로 잠가서 저장해요. 다른 사람은 볼 수 없어요.' : '초대한 사람과 이 사이트 관리자가 볼 수 있어요.'; const c = $('#tcopy'); if (c) { const v = c.value, L = tripList().filter(t => m || t.kind !== 'mine'); c.innerHTML = `<option value="">복사 안 함</option>${L.map(t => `<option value="${esc(t.id)}" ${t.id === v ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}`; $('#tcopyf').hidden = !L.length; } bkHint(!m); if (S?.step === 2) paintWho3(); }
const STEPS = ['여행', '항공편', '탑승객'];
function openNewTrip(kind = 'mine', D) { // D: (둘러보기에서 오면 도시만 채워 둔다) 잠금을 풀고 돌아올 때 적어 둔 칸
  if (!online()) return toast('인터넷에 연결된 상태에서 해 주세요.'); mineOf()?.ensure(); loadMe();
  dialog('새 여행', `<ol class="steps">${STEPS.map(s => `<li>${s}</li>`).join('')}</ol><form class="nv" autocomplete="off"><div data-step="0">${who2(kind)}
<div class="f"><label for="tname">여행 이름</label><input type="text" id="tname" maxlength="80" autocomplete="off"></div>
<div class="duo"><div class="f"><label for="tstart">출발</label><input type="date" id="tstart"></div><div class="f"><label for="tend">도착</label><input type="date" id="tend"></div></div>
<div class="f"><span class="lb">가는 도시와 날짜</span><div id="crs"></div><button type="button" data-act="cradd">${ic('plus')}도시 추가</button></div>
<div class="f"><label for="tppl">인원 (선택)</label><input type="text" id="tppl" maxlength="80" placeholder="예: 3명" autocomplete="off"></div>
<div class="f" id="tcopyf"><label for="tcopy">체크리스트 복사 (선택)</label><select id="tcopy"></select></div></div>
<div data-step="1" hidden><div id="fbs"></div><button type="button" data-act="fbadd">${ic('plus')}항공편 추가</button></div><div data-step="2" hidden><div id="pxs"></div></div>
<p id="tm" role="alert"></p><progress id="tp" hidden max="1" value="0"></progress><button type="button" class="dark-btn" id="tnext" data-act="tnext">다음</button><button type="button" class="dark-btn" id="tsave" data-act="tsave" hidden>탑승권 만들기</button><button type="button" id="tskip" data-act="tskip" hidden>나중에 할게요</button><button type="button" class="ghost" id="tback" data-act="tback" hidden>이전</button></form>`, 'trip');
  Object.assign(S, { edit: false, trip: cur, a0: '', b0: '', pa: '', pb: '', runs: [], step: 0 }); setRows(D?.rows || [{ name: '', start: '', end: '', color: PALETTE[0] }]);
  if (D) { for (const k of ['tname', 'tstart', 'tend', 'tppl']) $('#' + k).value = D[k]; S.pa = D.tstart; S.pb = D.tend; } whoPaint(); if (D) $('#tcopy').value = D.tcopy; paintStep(); if (!D) $('#tname').focus();
}
const saveDraft = () => ({ ...Object.fromEntries(['tname', 'tstart', 'tend', 'tppl', 'tcopy'].map(k => [k, $('#' + k).value])), rows: readRows() });
function paintStep() {
  const n = S.step; $$('#sheet [data-step]').forEach(e => { e.hidden = +e.dataset.step !== n; }); $$('.steps li').forEach((e, i) => { e.className = i < n ? 'done' : i === n ? 'now' : ''; i === n ? e.setAttribute('aria-current', 'step') : e.removeAttribute('aria-current'); });
  $('#tnext').hidden = n === 2; $('#tsave').hidden = n !== 2; $('#tback').hidden = !n; $('#tskip').hidden = !(n === 1 || (n === 2 && !hasMe())); $('#tm').textContent = ''; $('#sheet').scrollTop = 0;
}
async function stepNext(skip) {
  const say = t => { $('#tm').textContent = t; }, n = S.step;
  if (n === 0) {
    const v = checkTrip(); if (v.err) return say(v.err); if (whoNow() === 'mine' && lockSt() !== 'open') { const D = saveDraft(); return needOpen(() => { openNewTrip('mine', D); stepNext(); }); }
    if (!$('#fbs').children.length) { $('#fbs').innerHTML = flyBox('가는 편', { leg: 'out', date: v.start }) + flyBox('오는 편', { leg: 'back', date: v.end }); bkHint(whoNow() !== 'mine'); } S.step = 1; return paintStep();
  }
  if (n === 1) { if (skip) S.noFly = true; else { const r = readFlys($('#fbs')); if (r.err) return say(r.err); S.noFly = false; } S.step = 2; paintWho3(); return paintStep(); }
  if (skip) { S.noPax = true; saveNew(); }
}
function paintWho3() { // 내 정보가 있으면 묻지 않고 그대로 넣는다
  const h = $('#pxs'), m = whoNow() === 'mine', k = `${hasMe()}${m}`; if (h.dataset.k === k) return; h.dataset.k = k;
  h.innerHTML = `${hasMe() ? `<div class="pr">${me.animal ? animalSvg(me.animal) : ''}<div><b>${paxName(me)}</b><span>나 · 내 정보에서 가져왔어요</span></div></div>` : `<p class="note">한 번만 적으면 다음 여행에도 저절로 들어가요.</p>${paxBox({}, '나')}`}${m ? `<button type="button" data-act="pxadd">${ic('plus')}한 명 더</button>` : '<p class="note">같이 가는 사람은 초대 링크로 들어올 때 각자 적어요.</p>'}`; $('.pxf', h)?.setAttribute('data-me', '1'); paxInit(h);
}
async function saveNew() {
  const v = checkTrip(), say = t => { const e = $('#tm'); if (e) e.textContent = t; }; if (v.err) return say(v.err); if (!online()) return say('인터넷에 연결된 상태에서 해 주세요.');
  const kind = whoNow(), mine = kind === 'mine', fl = S.noFly ? { L: [] } : readFlys($('#fbs')), Px = []; let my = null; if (fl.err) return say(fl.err); if (mine && lockSt() !== 'open') return say('내 여행이 잠겼어요. 다시 열고 만들어 주세요.');
  for (const b of S.noPax ? [] : $$('#pxs .pxf')) { const r = readPax(b); if (r.err) { S.noPax = false; return say(r.err); } if (r.d) b.dataset.me ? (my = r.d) : Px.push(r.d); }
  const id = mine ? Store.newMineId() : Store.newRoomId(), C = buildCities(v.rows, {}), P = planDays(new Map(), v, C, 0), copy = $('#tcopy').value, s = S, busy = on => $$('#sheet button').forEach(b => { b.disabled = on; }); busy(true); say('만드는 중'); s.noPax = false; let made = false;
  try {
    if (my) try { await keepMe(my); } catch (e) { console.warn('me', e?.code); } const o = Date.now(), pax = {}, flights = {}, all = [], meNow = my || (hasMe() ? me : null); if (meNow) { pax[mine ? 'me' : Store.uid()] = { sur: meNow.sur, given: meNow.given, animal: str(meNow.animal), colour: 0, o }; all.push({ animal: str(meNow.animal), colour: 0 }); }
    Px.forEach((d, i) => { const colour = freeColour(all, d.animal); all.push({ animal: d.animal, colour }); pax[newId('c') + i] = { ...d, colour, o: o + i + 1 }; }); fl.L.forEach((d, i) => { flights[newId('f') + i] = { ...d, o: o + i }; });
    const ops = [['meta/config', { cities: C.cities }], ['meta/trip', { title: v.name, people: v.people, dates: fmtRange(v.start, v.end) }], ...P.ops], sum = tripSummary(v.name, P.ops.map(x => x[1]), C.cities, { createdAt: o, archived: false });
    if (copy) { if (!mine && kindOf(copy) === 'mine') throw Error('내 여행의 체크리스트는 합치기로 넣어 주세요.'); for (const [k, c] of await slowOk(Store.readCol('checks', copy))) { const { done, ...x } = c; ops.push(['checks/' + k, { ...x, done: false }]); } }
    if (mine) { for (const [k, d] of Object.entries(pax)) ops.push(['meta/pax-' + k, d]); for (const [k, d] of Object.entries(flights)) ops.push(['meta/flt-' + k, d]); ops.push(['', sum]); } // 여행 문서는 마지막에
    else { made = true; await slowOk(Store.createRoom(id, { ...sum, ...(Object.keys(pax).length ? { pax } : {}), ...(Object.keys(flights).length ? { flights } : {}) }), 30000); }
    made = true; await slowOk(Store.commit(ops, (a, b) => { const p = $('#tp'); if (p) { p.hidden = false; p.max = b; p.value = a; } }, id), 90000);
    wipeBirth($('#sheet')); closeSheet(true); openTrip(id); go('plan'); mine ? toast('나만 보는 여행을 만들었어요.') : toast('여행을 만들었어요.', '친구 초대', () => openPeople(id));
  } catch (e) { console.warn('trip', e?.code); if (made) Store.removeTrip(id).catch(() => {}); if (S === s) { say(whyNot(e)); busy(false); } draw(); }
}
async function saveTrip() {
  if (!S.edit) return saveNew();
  const v = checkTrip(), say = t => { const e = $('#tm'); if (e) e.textContent = t; }; if (v.err) return say(v.err); if (!online()) return say('인터넷에 연결된 상태에서 해 주세요.');
  const id = cur, btn = $('#tsave'), cfg = server.meta.get('config') || {}, C = buildCities(v.rows, cfg.cities || {}), delta = $('#tshift')?.checked && S.a0 ? diffDays(S.a0, v.start) : 0;
  const P = planDays(server.days, v, C, delta), lost = P.hide.reduce((a, d) => a + itemsOf(d).length, 0);
  if (lost && !S.warn) { S.warn = true; btn.textContent = '그래도 저장'; return say(`기간 밖으로 나가는 날에 일정 ${lost}개가 있어요. 지우지 않고 ‘날짜 미정’에 모아 둘게요. 다시 기간에 넣으면 원래 날로 돌아갑니다.`); }
  const ops = [], old = server.meta.get('trip') || {}, t = docOf(id); btn.disabled = true; say('저장하는 중');
  try {
    ops.push(['meta/config', { ...cfg, cities: C.cities }], ['meta/trip', { ...old, title: v.name, people: v.people, dates: fmtRange(v.start, v.end) }], ...P.ops);
    const D = new Map(server.days); for (const [p, d] of P.ops) D.set(p.slice(5), d);
    ops.push(['', tripSummary(v.name, [...D.values()], C.cities, { createdAt: num(t?.createdAt) || Date.now(), archived: !!t?.archived }), t ? 'update' : 'set']); // 목록 문서는 마지막에. 항공편과 탑승객 칸은 그대로 둔다
    busyReset = true; await slowOk(Store.commit(ops, (a, b) => { const p = $('#tp'); if (p) { p.hidden = false; p.max = b; p.value = a; } }, id), 90000);
    busyReset = null; closeSheet(true); toast('여행 정보를 바꿨어요.');
  } catch (e) { console.warn('trip', e?.code); busyReset = null; say(whyNot(e)); if (btn) btn.disabled = false; draw(); }
}
const whyNot = e => (e?.code === 'permission-denied' ? '이 계정에는 권한이 없어요.' : e?.code === 'resource-exhausted' ? '오늘 무료 사용량을 다 썼어요. 내일 다시 해 주세요.' : /[가-힣]/.test(e?.message) ? e.message : '끝까지 하지 못했어요. 인터넷을 확인하고 다시 해 주세요.');
async function archiveTrip() { const a = !docOf(cur)?.archived; if (!online() || !docOf(cur)) return toast('인터넷에 연결된 상태에서 해 주세요.'); Store.write('', 'update', { archived: a }); closeSheet(true); if (a) goHome(); toast(a ? '보관함에 넣었어요. 홈 아래쪽에서 다시 볼 수 있어요.' : '보관함에서 꺼냈어요.'); }
function openDelete() {
  if (kindOf(cur) === 'room' && !rooms.get(cur)?.own) return; const n = str(docOf(cur)?.name || one('meta/trip')?.title) || '여행';
  dialog('여행 지우기', `<p><strong>${esc(n)}</strong>의 일정, 체크리스트, 저장한 장소, 사진을 ${kindOf(cur) === 'mine' ? '' : '모두에게서 '}지웁니다. <strong>되돌릴 수 없어요.</strong> 다른 여행은 그대로예요.</p><p>먼저 백업해 두면 나중에 다시 만들 수 있어요.</p><button data-act="backup">백업 저장</button><p class="mut">백업 파일은 잠기지 않아요. 예약번호도 그대로 들어가니 잘 보관해 주세요.</p><div class="f"><label for="dname">지우려면 여행 이름 ‘${esc(n)}’을 그대로 적어 주세요</label><input type="text" id="dname" autocomplete="off" maxlength="100"></div><p id="tm" role="status"></p><button class="del" id="dgo" data-act="tdel-go" disabled>영구히 지우기</button>`, 'tdel'); S.name = n; S.trip = cur;
}
async function deleteTrip() {
  const id = S.trip, say = t => { const e = $('#tm'); if (e) e.textContent = t; }; if (S.mode !== 'tdel' || id !== cur || $('#dname').value.trim() !== S.name) return; if (!online()) return say('인터넷에 연결된 상태에서 해 주세요.');
  $('#dgo').disabled = true; busyReset = true;
  try { await slowOk(Store.removeTrip(id, n => say(`${n}개 지웠어요`)), 180000); busyReset = null; try { localStorage.removeItem('trip'); } catch {} if (id === 'main') { ghost = null; mainEmpty = true; } closeSheet(true); if (cur === id) goHome(); toast('여행을 지웠어요.'); }
  catch (e) { busyReset = null; say(whyNot(e)); if ($('#dgo')) $('#dgo').disabled = false; }
}
// ---------- 백업 ----------
async function saveBackup() {
  const docs = [], images = [], names = server.meta.get('images')?.names || {}, t0 = cur, B = boardOf(cur); toast('백업을 만드는 중이에요.');
  for (const c of COLS) for (const [id, d] of server[c]) if (`${c}/${id}` !== 'meta/images' && !(c === 'meta' && /^(pax|flt)-/.test(id))) docs.push({ path: `${c}/${id}`, data: d });
  for (const id of new Set([...Object.keys(names), ...server.maps.keys()])) if (okPic(id)) { const r = await Store.image(id); if (r) images.push({ id, type: r.type, hash: str(names[id]) || id, data: r.data }); else if (Object.hasOwn(names, id)) return toast('사진을 다 받지 못해 백업을 멈췄어요. 인터넷에 연결한 뒤 다시 해 주세요.'); }
  if (cur !== t0) return; const box = document.createElement('div'); box.hidden = true; document.body.append(box);
  saveFile(`${tripName()} 백업 ${today()}.json`, JSON.stringify({ format: 'trip-backup', version: 1, name: tripName(), docs, images, board: { flights: B.flights, pax: B.pax } }), 'application/json', box); box.remove(); toast(`백업을 저장했어요. 항목 ${docs.length}개, 사진 ${images.length}장이에요.${kindOf(cur) === 'mine' ? ' 이 파일은 잠겨 있지 않으니 잘 보관해 주세요.' : ''}`);
}
function openBk(kind = 'mine') { // 백업 → 새 여행. 누가 볼지 먼저 고른다
  mineOf()?.ensure(); dialog('백업으로 새 여행 만들기', `<div class="nv">${who2(kind)}<label class="btn dark-btn" for="bpack">백업 파일 고르기</label><input class="vh" type="file" id="bpack" data-act="bpack" accept=".json,application/json"><p id="hs" role="status"></p><progress id="hp" hidden max="1" value="0"></progress></div>`, 'bk'); whoPaint();
}
async function importBackup(input) {
  const f = input.files?.[0], say = t => { const e = $('#hs'); if (e) e.textContent = t; }; if (!f || homeBusy) return; const kind = whoNow(), mine = kind === 'mine'; if (mine && lockSt() !== 'open') { input.value = ''; return needOpen(() => openBk()); }
  homeBusy = true; const id = mine ? Store.newMineId() : Store.newRoomId(), s = S; let began = false; $$('[name=who]').forEach(x => { x.disabled = true; });
  try {
    const { docs, images, board } = await readPack(f, 'trip-backup'); if (!online()) throw Error('인터넷에 연결된 상태에서 해 주세요.');
    for (const p of [...docs.keys()]) if (/^meta\/(pax|flt)-/.test(p)) docs.delete(p); const flights = {}, pax = {}; flightList(board.flights).forEach(({ id: k, ...d }) => { const c = cleanFlight(d).d; if (c) flights[k] = { ...c, o: d.o }; }); paxList(board.pax).forEach(({ id: k, ...d }, i) => { pax[mine && k === 'me' ? 'me' : 'c' + k.replace(/^c/, '').slice(0, 30)] = d; });
    const D = [...docs].filter(([p]) => p.startsWith('days/')).map(x => x[1]), sum = tripSummary(docs.get('meta/trip')?.title, D, docs.get('meta/config')?.cities, { createdAt: Date.now(), archived: false }), ops = [...docs], total = ops.length + images.length + 2, bar = n => { say(`${total}개 중 ${n}개 저장`); const p = $('#hp'); if (p) { p.hidden = false; p.max = total; p.value = n; } }; began = true;
    if (mine) { for (const [k, d] of Object.entries(pax)) ops.push(['meta/pax-' + k, d]); for (const [k, d] of Object.entries(flights)) ops.push(['meta/flt-' + k, d]); } else await slowOk(Store.createRoom(id, { ...sum, ...(Object.keys(pax).length ? { pax } : {}), ...(Object.keys(flights).length ? { flights } : {}) }), 30000);
    await slowOk(Store.commit(ops, bar, id), 180000); let k = ops.length;
    for (const im of images) { await slowOk(Store.addImage(im, str(im.hash).slice(0, 60) || im.id, id), 90000); bar(++k); }
    if (mine) await slowOk(Store.commit([['', sum]], () => {}, id)); // 여행 문서는 마지막에
    if (S === s) closeSheet(true); openTrip(id); go('plan'); toast('백업으로 새 여행을 만들었어요.');
  } catch (e) { say(whyNot(e)); if ($('#hp')) $('#hp').hidden = true; $$('[name=who]').forEach(x => { x.disabled = false; }); if (began) Store.removeTrip(id).catch(() => {}); } finally { homeBusy = false; input.value = ''; }
}
let homeBusy = false;
// ---------- 사진 올리기: 줄여서 JPEG로 다시 그린다 (위치 정보 같은 사진 속 기록은 남지 않는다) ----------
async function shrink(src, max = 2000) {
  let b; try { b = await createImageBitmap(src, { imageOrientation: 'from-image' }); } catch { throw Error('사진을 읽지 못했어요. JPEG, PNG, WebP 사진을 골라 주세요.'); }
  const cv = document.createElement('canvas'), x = cv.getContext('2d'); let k = Math.min(1, max / Math.max(b.width, b.height)), q = 0.86;
  for (let i = 0; i < 14; i++) {
    cv.width = Math.max(1, Math.round(b.width * k)); cv.height = Math.max(1, Math.round(b.height * k)); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(b, 0, 0, cv.width, cv.height);
    const data = cv.toDataURL('image/jpeg', q).split(',')[1] || ''; if (data && data.length < 880000) { b.close(); return { data, w: cv.width, h: cv.height }; } if (q > 0.62) q -= 0.08; else k *= 0.8;
  }
  throw Error('사진을 충분히 줄이지 못했어요.');
}
async function addImage(input) {
  const f = input.files?.[0]; input.value = ''; if (!f || !canEdit()) return; const t = cur;
  if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 40e6) return toast('40MB 이하의 JPEG, PNG, WebP 사진만 올릴 수 있어요.');
  toast('사진을 줄이는 중이에요.');
  try {
    const p = await shrink(f), id = newId('u'), L = list('maps'); if (cur !== t || !canEdit()) return;
    Store.addImage({ id, type: 'image/jpeg', data: p.data }, id).catch(e => toast(whyNot(e)));
    put('maps/' + id, 'set', { title: f.name.replace(/\.\w+$/, '').normalize('NFC').slice(0, 80) || '사진', city: days().find(d => d.id === U.day)?.city || '', w: p.w, h: p.h, order: orderAt(L, L.length) }); $('#toast').hidden = true; openSheet('maps/' + id);
  } catch (e) { toast(whyNot(e)); }
}
async function pdfImage(id) { const r = await Store.image(id); if (!r || r.type === 'image/jpeg') return r; try { const j = await shrink(new Blob([r.bytes], { type: r.type })), s = atob(j.data); return { bytes: Uint8Array.from(s, c => c.charCodeAt(0)) }; } catch { return null; } }
// ---------- 장소를 다른 여행으로 ----------
function openMove(id) {
  const s = one('saved/' + id), mine = kindOf(cur) === 'mine', T = tripList().filter(t => t.id !== cur && docOf(t.id) && (t.kind === 'mine') === mine); if (!s) return; if (!T.length) return toast(mine ? '옮길 다른 내 여행이 없어요. 같이 쓰는 여행에는 ‘합치기’로 넣어 주세요.' : '옮길 다른 여행이 없어요.');
  dialog('다른 여행으로 옮기기', `<p><strong>${esc(s.name)}</strong></p><div class="f"><label for="mvto">여행</label><select id="mvto">${T.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></div><p class="mut">${mine ? '나만 보는 여행끼리만 옮겨요. 같이 쓰는 여행에는 메뉴의 ‘합치기’로 넣어 주세요.' : '옮긴 여행을 같이 쓰는 사람 모두에게 보여요.'}</p><button class="dark-btn" data-act="mv-go">옮기기</button>`, 'move'); S.sid = id;
}
async function moveSaved() {
  const p = 'saved/' + S.sid, to = $('#mvto').value, from = cur, src = server.saved.get(S.sid); if (!src || !online() || !docOf(to) || (kindOf(to) === 'mine') !== (kindOf(from) === 'mine')) return toast('인터넷에 연결된 상태에서 해 주세요.'); const { city, folder, geo, ...d } = src;
  closeSheet(true); try { await slowOk(Store.move(p, d, from, to)); toast(`‘${str(docOf(to)?.name)}’ 여행으로 옮겼어요.`, '되돌리기', () => Store.move(p, src, to, from).catch(e => toast(whyNot(e)))); } catch (e) { toast(whyNot(e)); }
}
// ---------- 같이 쓰는 여행: 초대 링크, 같이 쓰는 사람 ----------
const OLDLINK = '이 초대 링크는 이제 쓰지 않아요. 여행을 만든 사람에게 새 링크를 받아 주세요.', BADLINK = '초대 링크가 바뀌었거나 맞지 않아요. 여행을 만든 사람에게 새 링크를 받아 주세요.';
const roomText = link => `${APP}에서 여행 같이 준비하자!\n아래 링크를 크롬(아이폰은 사파리)에서 열고 본인 구글 계정으로 로그인해 줘.\n카카오톡 안에서 열면 로그인이 안 되니까 메뉴에서 ‘다른 브라우저로 열기’를 눌러 줘.\n${link}`;
let roomLinkNow = ''; // 연 창에서만 쓰고 닫으면 지운다
async function openPeople(id) {
  const own = !!rooms.get(id)?.own; roomLinkNow = '';
  dialog(own ? '친구 초대' : '같이 쓰는 사람', `${own ? `<p>링크를 받은 사람이 본인 구글 계정으로 로그인하면 이 여행만 같이 보고 고칠 수 있어요. 다른 여행은 보이지 않아요.</p><p class="warnbox">링크를 가진 사람은 누구나 들어올 수 있어요. 함께 갈 사람에게만 보내 주세요.</p><div class="bar">${navigator.share ? '<button class="dark-btn" data-act="rl-share" disabled>초대 보내기</button>' : ''}<button class="${navigator.share ? '' : 'dark-btn'}" data-act="rl-copy" disabled>초대 글 복사</button></div>` : ''}<p id="im" role="status">불러오는 중</p><div><h3>같이 쓰는 사람</h3><div id="mlist" class="who nv"></div></div>${own ? '<button data-act="rl-new">링크 새로 바꾸기</button><p class="mut">바꾸면 전에 보낸 링크로는 들어올 수 없어요. 이미 들어온 사람은 그대로예요.</p>' : '<button class="del" data-act="rm-leave">이 여행에서 나가기</button>'}`, 'people'); const s = S; s.t = id; s.off = () => { roomLinkNow = ''; };
  const say = t => { if (S === s && $('#im')) $('#im').textContent = t; };
  try { if (own) { const l = await slowOk(Store.roomLink(id), 15000); if (S !== s) return; roomLinkNow = l; for (const b of $$('[data-act^=rl-]')) b.disabled = false; } s.people = await slowOk(Store.members(id), 15000); if (S !== s) return; paintPeople(own); say(''); } catch (e) { say(whyNot(e)); }
}
function paintPeople(own) { $('#mlist').innerHTML = [...S.people].sort((a, b) => (b.role === 'owner') - (a.role === 'owner') || (a.name < b.name ? -1 : 1)).map(m => `<div class="pr"><div><b class="ko">${esc(m.name)}</b><span>${[m.role === 'owner' ? '만든 사람' : '', m.me ? '나' : ''].filter(Boolean).join(' · ') || '같이 쓰는 사람'}</span></div>${own && !m.me ? `<button data-act="rm-out" data-u="${esc(m.uid)}">내보내기</button>` : ''}</div>`).join(''); }
async function roomCopy() { const m = $('#im'); if (!roomLinkNow) return; try { await navigator.clipboard.writeText(roomText(roomLinkNow)); m.textContent = '복사했어요. 친구와의 대화방에 붙여 넣어 주세요.'; } catch { m.innerHTML = '<label for="itx">자동 복사가 막혔어요. 아래 글을 길게 눌러 복사해 주세요.</label><textarea id="itx" rows="5" readonly style="width:100%"></textarea>'; $('#itx').value = roomText(roomLinkNow); $('#itx').select(); } }
async function roomAct(b, f, okText) { const s = S, m = t => { if (S === s && $('#im')) $('#im').textContent = t; }; if (navigator.onLine === false) return m('인터넷에 연결된 상태에서 해 주세요.'); b.disabled = true; m('바꾸는 중'); try { const l = await slowOk(f(), 20000); if (S !== s) return; if (l) roomLinkNow = l; m(okText); } catch (e) { m(whyNot(e)); } finally { if (b.isConnected) b.disabled = false; } }
function askOut(uid) { const p = S.people.find(x => x.uid === uid), t = S.t; if (!p) return; dialog('내보내기', `<p><strong>${esc(p.name)}</strong> 님을 이 여행에서 내보내요. 초대 링크도 새로 바뀌어서, 전에 보낸 링크로는 다시 들어올 수 없어요.</p><p id="im" role="status"></p><button class="del" data-act="rm-out-go">내보내기</button><button data-act="people" data-t="${esc(t)}">취소</button>`, 'out'); Object.assign(S, { t, uid }); }
async function outGo(b) { const { t, uid } = S; await roomAct(b, async () => { await Store.removeMember(t, uid); }, ''); if (S?.mode === 'out' && !$('#im').textContent) { await openPeople(t); toast('내보냈어요. 새 링크로 초대해 주세요.'); } }
function askLeave() { const t = S.t; dialog('여행에서 나가기', `<p>나가면 이 여행이 내 목록에서 사라져요. 다시 보려면 초대 링크를 새로 받아야 해요. 내가 적은 일정은 남아요.</p><p id="im" role="status"></p><button class="del" data-act="rm-leave-go">나가기</button><button data-act="close">취소</button>`, 'leave'); S.t = t; }
async function leaveGo(b) { const t = S.t; if (navigator.onLine === false) return void ($('#im').textContent = '인터넷에 연결된 상태에서 해 주세요.'); b.disabled = true; try { await slowOk(Store.leaveRoom(t), 20000); closeSheet(true); if (cur === t) goHome(); toast('여행에서 나왔어요.'); } catch (e) { if ($('#im')) $('#im').textContent = whyNot(e); if (b.isConnected) b.disabled = false; } }
function inviteHome() { // 홈의 ‘친구 초대’: 내가 만든 같이 쓰는 여행 중에서 고른다
  const L = tripList().filter(t => t.kind === 'room' && rooms.get(t.id)?.own && !t.archived); if (L.length === 1) return openPeople(L[0].id);
  dialog('친구 초대', L.length ? `<p>어느 여행에 초대할까요?</p>${L.map(t => `<button data-act="people" data-t="${esc(t.id)}">${esc(t.name)}</button>`).join('')}` : `<p>‘같이 쓰기’로 새 여행을 만들면 친구를 초대할 수 있어요.</p>${legacy ? '<p class="mut">유럽여행은 지금 셋이 같이 쓰고 있고, 더 초대하지 않아요.</p>' : ''}<button class="dark-btn" data-act="tnew" data-who="room">${ic('plus')}같이 쓰는 여행 만들기</button>`, 'invh');
}
// 초대 링크로 온 사람. 들어가기 전에는 초대받았다는 것만 알려 준다
const joinForm = () => `<p class="lead">초대받은 여행이 있어요. 들어가면 일정을 같이 보고 고칠 수 있어요.</p>${hasMe() ? '' : `<p class="lead">탑승권에 적을 이름이에요. 비워 두고 나중에 적어도 돼요.</p><div class="tk"><div class="tk-m">${paxBox({})}</div><div class="tk-s">${ic('people')}<b>같이 쓰기</b></div></div>`}<p id="jm" role="alert"></p>`;
async function openJoin() {
  const d = Store.door(); if (!d || phase !== 'in' || S) return; if (await Store.roomIn(d.id)) { if (Store.door() === d) { Store.holdRoom(null); openTrip(d.id); go('plan'); } return; } await loadMe(); if (S || Store.door() !== d) return;
  dialog('같이 여행 가요!', `<div class="nv">${joinForm()}<button class="dark-btn" data-act="room-join">여행 들어가기</button><button data-act="room-no">들어가지 않기</button></div>`, 'join'); paxInit($('#sheet'));
}
async function roomJoin(b) {
  const box = $('.pxf'), r = box ? readPax(box) : { d: null }, say = t => { const e = $('#jm'); if (e) e.textContent = t; }; if (r.err) return say(r.err); if (navigator.onLine === false) return say('인터넷에 연결된 상태에서 해 주세요.'); b.disabled = true; say('들어가는 중'); joining = true;
  try {
    const id = await Store.joinRoom(); if (box) wipeBirth(document); if (S) closeSheet(true); openTrip(id); go('plan');
    if (r.d) try { await keepMe(r.d); } catch { toast('이름은 저장하지 못했어요. 메뉴의 내 정보에서 다시 적어 주세요.'); } else await loadMe();
    for (let i = 0; i < 50 && !docOf(id); i++) await wait(100); addMe(id); toast('여행에 들어왔어요. 같이 채워 봐요!');
  } catch (e) { const no = e?.code === 'permission-denied' || e?.code === 'no-door'; if (no) Store.holdRoom(null); say(no ? BADLINK : '들어가지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.'); if (b.isConnected) b.disabled = no; } finally { joining = false; draw(); }
}
let joining = false, joinHtml = ''; // joinHtml: 다시 그려도 적던 글이 지워지지 않게 한 번만 만든다
// ---------- 같이 쓰는 여행에 합치기 ----------
// 고른 것만 새 문서로 복사한다. 새 이름표는 원래 것에서 만든 뜻 없는 글자라, 이어서 하거나 다시 합쳐도 두 번 들어가지 않는다
let lastMerge = null; // {to, name, docs:[[경로, 내용]]}. 이 탭에서 되돌리기용
const mergeId = async path => 'm' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${cur}/${path}`)))].slice(0, 14).map(b => b.toString(36).padStart(2, '0')).join('');
const optBox = (id, title, sub, at = '') => `<label class="opt" for="${id}"><input type="checkbox" id="${id}" ${at}><div>${title}${sub ? `<span>${sub}</span>` : ''}</div></label>`;
const mergeWait = '내 여행을 아직 다 불러오지 못했어요. 잠시 뒤 다시 해 주세요.'; // 덜 불러온 목록으로는 합치지 않는다
function openMerge() {
  if (kindOf(cur) !== 'mine' || !canEdit()) return; if (online() && !mineOf().live()) return toast(mergeWait); const T = tripList().filter(t => t.kind !== 'mine' && !t.archived), D = days(), n = new Map(); for (const s of server.saved.values()) n.set(folderOf(s), (n.get(folderOf(s)) || 0) + 1); const lost = orphans(D).length, checks = server.checks.size, FS = [...folders().filter(f => n.get(f.id)).map(f => [f.id, str(f.name) || '이름 없음']), ...(n.get('') ? [['', '폴더 없음']] : [])];
  dialog('같이 쓰는 여행에 합치기', `<p class="warnbox">고른 것은 그 여행에 있는 사람 모두에게 보여요. 내 여행에는 그대로 남아요.</p><fieldset class="mg"><legend>어디에 넣을까요?</legend>${[...T.map(t => [t.id, esc(t.name), esc(fmtRange(t.start, t.end))]), ['new', '새로 같이 쓰는 여행 만들기', '이 여행의 날짜와 도시로 만들어요']].map(([v, a, b], i) => `<label class="opt"><input type="radio" name="mgto" value="${esc(v)}" ${!T.length && i === 0 ? 'checked' : ''}><div>${a}<span>${b}</span></div></label>`).join('')}<div class="f" id="mgnf" ${T.length ? 'hidden' : ''}><label for="mgname">새 여행 이름 (모두에게 보여요)</label><input type="text" id="mgname" maxlength="80" value="${esc(one('meta/trip')?.title)}" autocomplete="off"></div></fieldset>
<fieldset class="mg"><legend>일정</legend>${[...D.map(d => [d, itemsOf(d.id).length]).filter(x => x[1]).map(([d, c], i) => optBox('mgd' + i, `${mmdd(d.date)} (${dateOf(d.date)?.w || ''}) ${esc(d.title)}`, `일정 ${c}개`, `data-mg="day" value="${esc(d.id)}"`)), ...(lost ? [optBox('mgdn', '날짜 미정', `일정 ${lost}개`, 'data-mg="day" value=""')] : [])].join('') || '<p class="mut">넣을 일정이 없어요.</p>'}</fieldset>
<fieldset class="mg"><legend>장소</legend>${FS.map(([id, name], i) => optBox('mgf' + i, esc(name), `장소 ${n.get(id)}곳`, `data-mg="folder" value="${esc(id)}"`)).join('') || '<p class="mut">저장한 장소가 없어요.</p>'}</fieldset>
<fieldset class="mg"><legend>체크리스트</legend>${checks ? optBox('mgc', '체크리스트', `항목 ${checks}개. 체크 표시는 빼고 넣어요`, 'data-mg="check"') : '<p class="mut">체크리스트가 비어 있어요.</p>'}</fieldset>
${optBox('mgnote', '메모도 같이 넣기', '끄면 메모는 빼고 넣어요')}<p id="mgm" role="alert"></p><button class="dark-btn" data-act="mg-next">미리보기</button>`, 'merge');
}
async function mergeNext(b) {
  const say = t => { const e = $('#mgm'); if (e) e.textContent = t; }, to = $('[name=mgto]:checked')?.value, name = $('#mgname').value.replace(/\s+/g, ' ').trim(), pick = k => $$(`[data-mg=${k}]:checked`).map(x => x.value), D = pick('day'), FD = pick('folder'), ck = pick('check').length > 0, note = $('#mgnote').checked, me = S;
  if (!to) return say('넣을 여행을 골라 주세요.'); if (to === 'new' && !name) return say('새 여행 이름을 적어 주세요.'); if (!D.length && !FD.length && !ck) return say('넣을 것을 하나 이상 골라 주세요.'); if (!online()) return say('인터넷에 연결된 상태에서 해 주세요.'); if (!mineOf().live()) return say(mergeWait); b.disabled = true; say('살펴보는 중');
  try {
    const T = {}, src = days(), cfg = server.meta.get('config') || {}; let newDays = null, sum = null;
    if (to === 'new') { // 날의 제목과 메모는 옮기지 않는다
      const cities = Object.fromEntries(Object.entries(cfg.cities || {}).filter(([, c]) => c?.q).map(([k, c]) => [k, { ko: str(c.ko), en: str(c.en), q: str(c.q), near: Array.isArray(c.near) ? c.near.map(str) : [], color: safeColor(str(c.color)), dark: str(c.dark), order: num(c.order), pic: '' }])), G = src.filter(d => goodDate(d.date)); if (!G.length) throw Error('이 여행에 날짜가 없어서 새 여행을 만들 수 없어요.');
      const by = new Map(G.map(d => [d.date, cities[d.city] ? d.city : ''])), v = { start: G[0].date, end: G[G.length - 1].date }; newDays = planDays(new Map(), v, { cities, at: d => by.get(d) || '' }, 0).ops; const ND = newDays.map(x => x[1]); sum = tripSummary(name, ND, cities, { createdAt: Date.now(), archived: false });
      newDays.unshift(['meta/config', { cities }], ['meta/trip', { title: name, people: '', dates: fmtRange(v.start, v.end) }]); for (const c of ['items', 'saved', 'folders', 'checks']) T[c] = new Map(); T.days = new Map(newDays.slice(2).map(([p, d]) => [p.slice(5), d])); T.cities = cities;
    } else { await Promise.all(['days', 'items', 'saved', 'folders', 'checks', 'meta'].map(async c => { T[c] = await slowOk(Store.readCol(c, to), 30000); })); T.cities = T.meta.get('config')?.cities || {}; }
    if (S !== me) return; const TD = [...T.days].filter(([, d]) => !d.off && goodDate(d.date)).map(([id, d]) => ({ ...d, id })).sort((a, b) => (a.date < b.date ? -1 : 1));
    const M = { to, name, note, T, TD, newDays, sum, dayTo: {}, rows: [], by: Store.myName() };
    for (const id of D) { const d = one('days/' + id), hit = d && TD.find(x => x.date === d.date); M.dayTo[id] = id ? (hit ? hit.id : 'skip') : ''; for (const i of (id ? itemsOf(id) : orphans(src))) M.rows.push({ k: 'items', g: id, id: i.id, s: i, nid: await mergeId('items/' + i.id), on: true, miss: !hit }); }
    const pl = [...T.saved.values()]; for (const f of FD) for (const s of savedList().filter(s => folderOf(s) === f)) { const w = plain(s.name), u = okMapUrl(s.url), dup = pl.find(x => (u && okMapUrl(x.url) === u) || (w && plain(x.name) === w)); M.rows.push({ k: 'saved', g: f, id: s.id, s, nid: await mergeId('saved/' + s.id), on: !dup, flag: dup ? '같은 장소가 이미 있어요' : '' }); }
    if (ck) for (const c of list('checks')) { const dup = [...T.checks.values()].some(x => plain(x.text) === plain(c.text)); M.rows.push({ k: 'checks', g: 'c', id: c.id, s: c, nid: await mergeId('checks/' + c.id), on: !dup, flag: dup ? '같은 항목이 이미 있어요' : '' }); }
    for (const r of M.rows) if (T[r.k].has(r.nid)) Object.assign(r, { on: false, was: true, flag: '전에 이미 넣었어요' }); if (S !== me) return; openPreview(M);
  } catch (e) { say(whyNot(e)); } finally { if (b.isConnected) b.disabled = false; }
}
const mergeOn = M => M.rows.filter(r => r.on && !r.was && !(r.k === 'items' && M.dayTo[r.g] === 'skip'));
function mergeRows(M) { // 바뀔 때마다 다시 그린다
  const row = r => { const i = M.rows.indexOf(r), day = M.dayTo[r.g], time = str(r.s.time).trim(), same = r.k === 'items' && !r.was && time && day !== 'skip' && [...M.T.items.values()].find(x => x.day === day && str(x.time).trim() === time), flag = r.flag || (same ? `같은 시각에 ‘${esc(str(same.title).slice(0, 40))}’ 일정이 있어요` : ''); return `<label class="opt"><input type="checkbox" data-act="mgx" data-i="${i}" id="mgr${i}" ${r.on ? 'checked' : ''} ${r.was || (r.k === 'items' && day === 'skip') ? 'disabled' : ''}><div>${time ? `<b class="tm">${esc(time)}</b> ` : ''}${esc(r.s.title || r.s.name || r.s.text) || '이름 없음'}${flag ? `<span class="wn">${flag}</span>` : ''}</div></label>`; };
  const g = (title, R, extra = '') => (R.length ? `<fieldset class="mg"><legend>${title}</legend>${extra}${R.map(row).join('')}</fieldset>` : ''), opts = v => `${[['skip', '넣지 않기'], ...M.TD.map(d => [d.id, `${mmdd(d.date)} (${dateOf(d.date).w}) ${str(d.title)}`]), ['', '날짜 미정으로 넣기']].map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}`;
  $('#mgl').innerHTML = Object.keys(M.dayTo).sort((a, b) => str(one('days/' + a)?.date || '9') < str(one('days/' + b)?.date || '9') ? -1 : 1).map((id, i) => { const d = one('days/' + id), R = M.rows.filter(r => r.k === 'items' && r.g === id), miss = R[0]?.miss; return g(d ? `${mmdd(d.date)} (${dateOf(d.date)?.w || ''}) 일정` : '날짜 미정 일정', R, miss ? `<div class="f"><label for="mgday${i}">${d ? `그 여행에는 ${mmdd(d.date)}이 없어요. 어느 날에 넣을까요?` : '어느 날에 넣을까요?'}</label><select id="mgday${i}" data-mgday="${esc(id)}">${opts(M.dayTo[id])}</select></div>` : ''); }).join('')
    + [...new Set(M.rows.filter(r => r.k === 'saved').map(r => r.g))].map(f => g(`장소 · ${esc(str(server.folders.get(f)?.name) || '폴더 없음')}`, M.rows.filter(r => r.k === 'saved' && r.g === f))).join('') + g('체크리스트', M.rows.filter(r => r.k === 'checks'));
  mergeCount(M);
}
function mergeCount(M) { const L = mergeOn(M), n = k => L.filter(r => r.k === k).length, p = [[n('items'), '일정', '개'], [n('saved'), '장소', '곳'], [n('checks'), '체크리스트', '개']].filter(x => x[0]).map(x => `${x[1]} ${x[0]}${x[2]}`); $('#mgsum').textContent = p.length ? `${p.join(', ')}를 넣어요.` : '넣을 것이 없어요.'; $('#mggo').disabled = !p.length; }
function openPreview(M) {
  const nm = M.to === 'new' ? M.name : str(docOf(M.to)?.name);
  dialog('이렇게 넣을까요?', `<p class="warnbox"><strong>${esc(nm)}</strong>에 있는 사람 모두에게 보여요. 이미 있던 것은 바꾸거나 지우지 않아요.</p><p class="mut">${M.note ? '메모도 같이 넣어요.' : '메모는 빼고 넣어요.'} 뺄 것은 체크를 꺼 주세요.</p><div id="mgl"></div><p id="mgsum" role="status" style="font-weight:700"></p><p id="mgm" role="alert"></p><progress id="mgp" hidden max="1" value="0"></progress><button class="dark-btn" id="mggo" data-act="mg-go">합치기</button><button data-act="mg-back">다시 고르기</button>`, 'mergep'); S.M = M; mergeRows(M);
}
async function mergeDocs(M) { // 고른 줄 → [[경로, 내용]]
  const out = [], now = Date.now(), who = { addedAt: now, ...(M.by ? { addedBy: M.by } : {}) }, L = mergeOn(M), tc = M.T.cities, tkey = k => { const c = CITY[k]; return c?.q ? Object.keys(tc).find(x => tc[x]?.q && [tc[x].ko, tc[x].q].some(n => plain(n) && [c.ko, c.q].some(m => plain(m) === plain(n)))) || '' : ''; }, per = new Map(), fold = new Map();
  const TF = [...M.T.folders].map(([id, f]) => ({ ...f, id })).sort(byOrder); let fo = orderAt(TF, TF.length);
  for (const f of new Set(L.filter(r => r.k === 'saved' && r.g).map(r => r.g))) { const s = server.folders.get(f), nid = await mergeId('folders/' + f), h = TF.find(x => plain(x.name) === plain(s?.name)) || TF.find(x => x.id === nid); if (h) { fold.set(f, h.id); continue; } const c = tkey(s?.city); fold.set(f, nid); out.push(['folders/' + nid, { name: str(s?.name).slice(0, 80) || '이름 없음', color: safeColor(str(s?.color)), order: fo, ...(c ? { city: c } : {}), ...who }]); fo += 10; }
  for (const r of L) {
    if (r.k === 'items') {
      const day = M.dayTo[r.g], from = one('days/' + r.g)?.city, there = tc[M.TD.find(d => d.id === day)?.city]?.q || '', near = (n, p) => (p.url || !cityOf(from).q || plain(there) === plain(cityOf(from).q) ? n : placeQuery(n, from)); if (!per.has(day)) per.set(day, [...M.T.items].filter(([, x]) => x.day === day).map(([id, x]) => ({ ...x, id })).sort(byOrder));
      const K = per.get(day), at = slotFor(K, r.s.time), d = { ...mergeItem(r.s, M.note, near), day, order: orderAt(K, at), ...who }; if (!d.places.length) delete d.places; K.splice(at, 0, { ...d, id: r.nid }); out.push(['items/' + r.nid, d]);
    } else if (r.k === 'saved') { const c = tkey(r.s.city), d = { ...mergePlace(r.s, M.note), ...who }; if (c) d.city = c; else if (CITY[r.s.city]?.q && !d.area) d.area = CITY[r.s.city].ko; if (r.g) d.folder = fold.get(r.g); out.push(['saved/' + r.nid, d]); }
    else { const d = { ...mergeCheck(r.s, M.note), ...who }, K = [...M.T.checks.values(), ...out.filter(x => x[0].startsWith('checks/')).map(x => x[1])].filter(x => x.group === d.group); d.order = Math.max(0, ...K.map(x => num(x.order))) + 10; out.push(['checks/' + r.nid, d]); }
  }
  return out;
}
async function mergeGo(b) {
  const s = S, M = s.M, from = cur, say = t => { if (S === s && $('#mgm')) $('#mgm').textContent = t; }, bar = (a, n) => { const p = $('#mgp'); if (S === s && p) { p.hidden = false; p.max = n; p.value = a; } }; if (!online()) return say('인터넷에 연결된 상태에서 해 주세요.'); for (const x of $$('#sheet input,#sheet select,#sheet button')) x.disabled = true; say('넣는 중'); busyReset = true;
  try {
    M.docs = await mergeDocs(M); // 끊겨서 다시 눌러도 이름표가 같아 이미 넣은 것은 건너뛴다
    if (M.to === 'new') { M.nid ||= Store.newRoomId(); if (!M.made) { await slowOk(Store.createRoom(M.nid, { ...M.sum, ...(hasMe() ? { pax: { [Store.uid()]: mePax([]) } } : {}) }), 30000); M.made = true; } await slowOk(Store.addDocs(M.newDays, M.nid), 60000); }
    const to = M.to === 'new' ? M.nid : M.to; lastMerge = { from, to, name: M.to === 'new' ? M.name : str(docOf(to)?.name), docs: M.docs }; await slowOk(Store.addDocs(M.docs, to, bar), 180000);
    busyReset = null; closeSheet(true); toast(`‘${lastMerge.name.slice(0, 20)}’에 합쳤어요.`, '되돌리기', mergeUndo);
  } catch (e) { busyReset = null; mergeRowsOn(s); say(`${whyNot(e)} 다시 누르면 이어서 넣어요.`); draw(); }
}
function mergeRowsOn(s) { if (S !== s) return; for (const x of $$('#sheet button')) x.disabled = false; mergeCount(s.M); if (!s.M.docs) mergeRows(s.M); } // 이어서 할 때는 고른 것을 그대로 둔다
async function mergeUndo() { // 넣은 뒤 아무도 고치지 않은 것만 지운다
  const m = lastMerge; if (!m || !online()) return toast('인터넷에 연결된 상태에서 해 주세요.'); toast('되돌리는 중이에요.');
  try {
    const same = (a, b) => deepCanon(a) === deepCanon(b), isF = x => x[0].startsWith('folders/'); let kept = await slowOk(Store.undoDocs(m.docs.filter(x => !isF(x)), m.to, same), 180000); const fs = m.docs.filter(isF);
    if (fs.length) { const left = new Set([...(await slowOk(Store.readCol('saved', m.to), 30000)).values()].map(x => x.folder)), go = fs.filter(x => !left.has(x[0].slice(8))); kept += fs.length - go.length + await slowOk(Store.undoDocs(go, m.to, same), 60000); }
    if (lastMerge === m) lastMerge = null; toast(`합친 것을 되돌렸어요.${kept ? ` 그사이 고친 ${kept}개는 남겼어요.` : ''}`);
  } catch (e) { toast(whyNot(e), '다시', mergeUndo); }
}
// ---------- 처음 셋의 여행 초대 (config.js의 closed가 false일 때만) ----------
const inviteText = () => `${APP} 여행 일정표에 초대할게.\n아래 링크를 크롬(아이폰은 사파리)에서 열고 본인 구글 계정으로 로그인해 줘.\n카카오톡 안에서 열면 로그인이 안 되니까 메뉴에서 ‘다른 브라우저로 열기’를 눌러 줘.\n${Store.invite()}`;
function openInvite() {
  if (CLOSED || !Store.invite()) return;
  dialog('친구 초대', `<p>링크와 안내 글을 함께 보냅니다. 친구가 본인 구글 계정으로 로그인하면 처음 셋이 쓰는 여행을 같이 보고 고칠 수 있어요.</p><p class="warnbox">이 링크를 가진 사람은 누구나 들어올 수 있어요. 함께 갈 사람에게만 보내 주세요.</p><div class="bar">${navigator.share ? '<button class="dark-btn" data-act="ishare">초대 보내기</button>' : ''}<button class="${navigator.share ? '' : 'dark-btn'}" data-act="icopy">초대 글 복사</button></div><p id="im" role="status"></p><div><h3>친구가 카카오톡에서 열었다면</h3><p>카카오톡 안에서는 구글 로그인이 막혀요. 화면의 메뉴(⋮ 또는 공유 버튼)에서 <strong>다른 브라우저로 열기</strong>를 누르면 크롬이나 사파리로 이어집니다.</p></div>`, 'invite');
}
async function copyInvite() { const m = $('#im'); try { await navigator.clipboard.writeText(inviteText()); m.textContent = '복사했어요. 친구와의 대화방에 붙여 넣어 주세요.'; } catch { m.innerHTML = '<label for="itx">자동 복사가 막혔어요. 아래 글을 길게 눌러 복사해 주세요.</label><textarea id="itx" rows="5" readonly style="width:100%"></textarea>'; $('#itx').value = inviteText(); $('#itx').select(); } }

// 로그인 전·설정 전·권한 없음 화면
const INAPP = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|; wv\)/i.test(navigator.userAgent);
function gatePart() { // [제목, 글, 아래 버튼]
  const who = email ? `<b>${esc(email)}</b>` : '이 계정', held = Store.held() || Store.door(), B = (act, t, main) => `<button ${main ? 'class="dark-btn"' : ''} data-act="${act}">${t}</button>`;
  const again = B('retry', '다시 확인', 1) + B('switch', '로그아웃'), other = B('switch', '다른 계정으로 로그인');
  const G = {
    boot: ['여는 중이에요', '<p>잠시만 기다려 주세요.</p>'],
    noconfig: ['아직 연결 설정이 안 됐어요', '<p>config.js 파일에 Firebase 설정값을 넣어 올리면 로그인 화면이 나옵니다. 설정방법 문서를 봐 주세요.</p>'],
    sdkfail: ['연결 도구를 불러오지 못했어요', '<p>인터넷 연결을 확인해 주세요. 광고 차단 앱을 쓰고 있다면 이 페이지에서는 꺼 주세요.</p>', B('reload', '다시 열기', 1)],
    broken: ['데이터에 연결하지 못했어요', '<p>Firestore 데이터베이스를 만들었는지, 설정값이 맞는지 확인해 주세요.</p>', B('retry', '다시 연결', 1)],
    checking: ['초대받았는지 확인하고 있어요', '<p>잠시만 기다려 주세요.</p>'],
    nocheck: ['아직 확인하지 못했어요', '<p>인터넷에 연결한 뒤 다시 눌러 주세요. 이 기기에서 처음 열 때는 인터넷이 필요해요.</p>', again],
    norules: ['보안 규칙을 확인해 주세요', '<p>데이터베이스가 확인을 거절했어요. 만든 사람이 Firebase에 보안 규칙을 게시했는지 확인해 주세요. 방금 게시했다면 몇 분 걸릴 수 있어요.</p>', again],
    denied: ['일정을 열지 못했어요', '<p>초대는 확인됐지만 데이터베이스가 아직 막고 있어요. 몇 분 뒤 다시 눌러 주세요.</p>', again],
    rjoin: ['같이 여행 가요!', `<div class="gcard"><p class="lead">${who} 계정으로 들어가요.</p>${phase === 'rjoin' ? (joinHtml ||= joinForm()) : ''}</div>`, B('room-join', '여행 들어가기', 1) + other],
    join: [CLOSED ? '초대받은 사람만 쓸 수 있어요' : '초대 링크로 들어와야 볼 수 있어요', `<p>${who} 계정은 아직 초대받지 않았어요. 받은 초대 링크를 다시 열거나, 아래에 붙여 넣어 주세요.</p><div class="f"><label for="jcode">초대 링크 또는 코드</label><input type="text" id="jcode" maxlength="400" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`, B('join', '들어가기', 1) + other],
    out: ['여행마다<br>탑승권 한 장', `<p>일정, 항공편, 같이 가는 사람을<br>한 장에 모아 둬요.</p>${INAPP ? '<div class="warnbox"><b>지금은 앱 안의 브라우저예요.</b> 구글이 이런 화면에서는 로그인을 막아요. 메뉴에서 ‘다른 브라우저로 열기’를 누르거나, 주소를 복사해 크롬 또는 사파리에 붙여 넣어 주세요.</div>' : ''}`, (INAPP ? B('copy', '주소 복사', 1) + B('login', '그래도 로그인') : B('login', '구글로 로그인', 1)) + `<p>${held ? '초대 링크를 확인할게요.<br>본인 구글 계정으로 로그인해 주세요.' : '초대받은 사람만 쓸 수 있어요.<br>처음이라면 받은 초대 링크로 열어 주세요.'}</p>`],
  }[phase] || ['잠시 문제가 생겼어요', '', B('reload', '다시 열기', 1)], out = phase === 'out';
  const card = `<div class="tk"><div class="tk-m"><div class="tk-h"><span class="wm">${APP}</span><span class="lr" aria-hidden="true">${[['rabbit', 1, 1], ['tiger', 0, 0], ['horse', 0, 2], ['pig', 0, 4]].map(x => animalSvg(...x)).join('')}</span></div></div><div class="tk-s"><span>오니바</span><span>가보자</span></div></div>`;
  return { k: 'gate-' + phase + (out && held ? '-j' : ''), h: `<section class="gatebox${out ? ' login' : ''}">${out ? card : ''}<div class="tx"><h2>${G[0]}</h2>${G[1]}</div><div class="gdock"><p id="gm" role="alert"></p>${G[2] || ''}</div></section>` };
}
function renderStrip(ds) {
  const el = $('#strip'); el.hidden = U.view !== 'plan' || !ds.length; if (el.hidden) return;
  const lost = orphans(ds).length, seq = []; for (const d of ds) { const c = CITY[d.city] ? d.city : '', l = seq[seq.length - 1]; l && l.c === c ? l.d.push(d) : seq.push({ c, d: [d] }); }
  patch(el, [{ k: 'all', h: `<div class="g all"><span>${ds.length}일</span><button data-act="day" data-d="all" aria-current="${U.day === 'all'}">한눈에<br>보기</button></div>` },
    ...seq.map(g => ({ k: g.c + g.d[0].id, h: `<div class="g" data-c="${g.c}"><span>${esc(cityOf(g.c).ko) || '&nbsp;'}</span>${g.d.map(d => `<button data-act="day" data-d="${esc(d.id)}" aria-current="${U.day === d.id}" aria-label="${mmdd(d.date)} ${esc(d.title)}">${dateOf(d.date)?.day === 1 ? mmdd(d.date) : dateOf(d.date)?.day ?? '–'}<small>${dateOf(d.date)?.w || ''}</small></button>`).join('')}</div>` })), ...(lost ? [{ k: 'none', h: `<div class="g all"><span>${lost}개</span><button data-act="day" data-d="none" aria-current="${U.day === 'none'}">날짜<br>미정</button></div>` }] : [])]);
}
function pickDay(ds) {
  if (U.day === 'all' || U.day === 'none' || ds.some(d => d.id === U.day)) return;
  const n = new Date(), k = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  U.day = (ds.find(d => d.date === k) || ds[0])?.id || ''; U.map = null;
  setTimeout(centerStrip, 60);
}
function centerStrip() { const b = $('#strip [aria-current=true]'), s = $('#strip'); if (b) s.scrollLeft = b.getBoundingClientRect().left - s.getBoundingClientRect().left + s.scrollLeft - s.clientWidth / 2 + 25; }
let cityKey = '';
function paintCities() { // 도시 색은 데이터에서 온다
  setCities(server.meta.get('config')); const k = JSON.stringify(CITY); if (k === cityKey) return; cityKey = k;
  $('#citycss').textContent = cityKeys().map(c => `[data-c="${c}"]{--c:${CITY[c].color};--ct:light-dark(${CITY[c].color},${CITY[c].dark})}`).join('\n');
}
function render() {
  paintCities();
  if (phase !== 'in') { $('#strip').hidden = true; if ($('#sheet').open) closeSheet(true); patch($('#main'), [gatePart()]); $$('#main .pxf').forEach(b => { if (!$('.me2', b).firstChild) paxPaint(b); }); $('#ttl').textContent = document.title = APP; if ($('#gm') && $('#gm').textContent !== gateMsg) $('#gm').textContent = gateMsg; return status(); }
  if (X) { xDraw(); return status(); }
  if (!cur) {
    probePacks();
    $('#ttl').textContent = document.title = APP; $('#strip').hidden = true; $('#pdfbtn').hidden = true; patch($('#main'), vHome()); syncPins();
    if (share && !S && homeLive() && !joining && tripList().length) openPlace(share); return status();
  }
  if (kindOf(cur) === 'mine' && lockSt() !== 'open') { $('#ttl').textContent = '내 여행'; $('#ttlsub').textContent = ''; document.title = APP; $('#strip').hidden = true; $('#pdfbtn').hidden = true; patch($('#main'), vShut()); return status(); }
  const ds = days(); if (ds.length) pickDay(ds);
  const m = one('meta/trip'); if (!m) $('#ttl').textContent = str(docOf(cur)?.name) || '여행';
  if (m) { $('#ttl').textContent = str(m.title) || '여행'; document.title = kindOf(cur) === 'mine' ? APP : tripName() + ' · ' + APP; $('#ttlsub').textContent = [m.dates, m.people].map(str).filter(Boolean).join(' · '); }
  for (const b of $$('.tabs button')) b.dataset.v === U.view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  renderStrip(ds);
  patch($('#main'), { plan: vPlan, maps: vMaps, money: vMoney, check: vCheck }[U.view]());
  $('#pdfbtn').hidden = !ds.length;
  hydrate(); syncPins(); syncSheet(); if (S?.mode === 'place') placeMsg();
  if (share && !S && canEdit()) openPlace(share);
  status(); keepPics(); probePacks(); askOnce();
}
function go(view, day) {
  X = null;
  if (view) U.view = view; if (day) { U.day = day; U.sort = false; U.map = null; }
  const h = `#t-${cur}.` + (U.view === 'plan' && kindOf(cur) === 'mine' ? 'plan' : U.view === 'plan' ? (U.day === 'all' ? 'all' : U.day ? 'day-' + U.day.slice(1) : 'plan') : U.view);
  if (location.hash !== h) try { history.replaceState(null, '', h); } catch {}
  render(); scrollTo(0, 0); centerStrip();
}
// 초대 링크(#join=코드): 코드를 챙기고 주소창에서 지운다.
// 카카오톡 같은 앱 안에서는 로그인이 안 되니, ‘다른 브라우저로 열기’로 코드가 따라가도록 그대로 둔다
function takeCode() {
  if (location.hash.startsWith('#room=')) { const r = Store.roomOf(location.hash); if (r) Store.holdRoom(r); if (!INAPP) history.replaceState(null, '', location.pathname + location.search); return r ? 'room' : ''; }
  if (!location.hash.startsWith('#join=')) return ''; const c = Store.codeOf(location.hash);
  if (c) Store.hold(c); if (!INAPP) history.replaceState(null, '', location.pathname + location.search);
  return c;
}
const shareUrl = () => Store.doorUrl() || location.origin + location.pathname + (Store.held() ? '#join=' + Store.held() : '');
// 주소: #home, #t-여행, #t-여행.화면. 여행이 없으면 이 기기에서 마지막으로 연 여행
function readHash() {
  let h = location.hash.slice(1), want = lastTrip(); const x = /^explore(?:-([a-z0-9-]{1,40}))?$/.exec(h);
  if (x) { const st = history.state || {}; X = { city: x[1] || '', day: /^\w{1,40}$/.test(str(st.d)) ? st.d : '' }; if (X.day) { U.view = 'plan'; U.day = X.day; } return openTrip(kindOf(str(st.t)) ? st.t : '', true); }
  X = null; if (S?.mode === 'xadd') closeSheet(true); const m = /^t-((?:[pr]-)?[a-z0-9]{1,20})(?:\.(.*))?$/i.exec(h); if (m) { want = m[1]; h = m[2] || ''; } else if (h === 'home') want = '';
  if (h || want !== cur) { U.view = 'plan'; }
  if (['maps', 'money', 'check'].includes(h)) U.view = h;
  else if (h === 'all') U.day = 'all';
  else if (/^day-\w+$/.test(h)) { if (U.day !== 'd' + h.slice(4)) U.map = null; U.day = 'd' + h.slice(4); } else if (m && want !== cur) U.day = '';
  openTrip(want, true);
}
addEventListener('hashchange', () => { const c = takeCode(); if (c === 'room') { if (phase === 'in') { if (S) closeSheet(); openJoin(); } else Store.retry(); } else if (c) { if (phase === 'join') Store.join(c); else if (phase === 'in' && !legacy) { Store.hold(''); toast(OLDLINK); } } else readHash(); render(); centerStrip(); });

// ---------- 편집 창 ----------
let S = null; // {path, c, isNew, extra, dirty, timer, touched}
const FORM = {
  items: { t: '일정', f: [['two', ['time', '시각', 'time'], ['title', '제목']], ['move', '여기까지 이동', 'text', '예: 도보 5분, 기차 40분'], ['places', '장소', 'places'], ['note', '메모', 'area'], ['flag', '확인 필요', 'flag'], ['day', '날짜 옮기기', 'day']] },
  days: { t: '이 날 정보', f: [['title', '제목'], ['summary', '한눈에 보기 문구', 'area', '비워 두면 일정 제목으로 자동으로 만들어요'], ['stay', '숙소'], ['tag', '패스·표시'], ['note', '메모', 'area'], ['flag', '확인 필요', 'flag']], fixed: true },
  lodging: { t: '숙소', f: [['name', '이름'], ['room', '방'], ['checkin', '체크인'], ['checkout', '체크아웃'], ['nights', '박수'], ['city', '도시', 'city'], ['places', '지도 위치', 'places'], ['note', '메모', 'area'], ['flag', '확인 필요', 'flag']] },
  tables: { t: '표', f: [['title', '제목'], ['sub', '설명'], ['cols', '열 이름', 'cols'], ['city', '도시', 'city0'], ['sec', '묶음 이름'], ['note', '아래 메모', 'area'], ['flag', '확인 필요', 'flag']] },
  maps: { t: '사진·지도', f: [['title', '제목'], ['sub', '설명'], ['city', '도시', 'city0'], ['chk', '노란 표시 글 (선택)']] },
  rows: { t: '줄', f: [] },
  saved: { t: '저장한 장소', f: [['name', '이름'], ['folder', '폴더', 'folder'], ['category', '종류'], ['addr', '주소·지역'], ['url', '구글지도 링크', 'murl'], ['city', '도시', 'city0'], ['note', '메모', 'area']] },
  folders: { t: '폴더', f: [['name', '이름'], ['color', '색', 'color'], ['city', '도시', 'city0'], ['url', '구글지도 목록 링크', 'murl']] },
  checks: { t: '항목', f: [['text', '할 일'], ['note', '메모', 'area'], ['group', '묶음', 'group']] },
  meta: { t: '여행 이름', f: [['title', '제목'], ['dates', '기간'], ['people', '인원']], fixed: true },
};
const dirtyCount = () => Object.keys(S?.dirty || {}).length;
function fieldsOf(c, d) {
  if (c === 'tables') return FORM.tables.f.filter(f => (f[0] !== 'sec' || d.view === 'money') && (f[0] !== 'city' || d.view === 'ref'));
  if (c !== 'rows') return FORM[c].f;
  const t = one('tables/' + d.table), cols = Array.isArray(t?.cols) && t.cols.length ? t.cols : ['내용'];
  return [...cols.slice(0, 5).map((n, i) => [CELLS[i], str(n) || `칸 ${i + 1}`, i ? 'area' : 'text']), ['mark', '강조 표시', 'mark'], ['flag', '확인 필요', 'flagonly']];
}
function fieldHtml(f, d) {
  if (f[0] === 'two') return `<div class="two">${fieldHtml(f[1], d)}${fieldHtml(f[2], d)}</div>`;
  const [n, label, type = 'text', ph = ''] = f, v = d[n], id = 'f-' + n;
  if (type === 'area') return `<div class="f"><label for="${id}">${esc(label)}</label><textarea id="${id}" data-f="${n}" rows="2" maxlength="4000" placeholder="${esc(ph)}">${esc(v)}</textarea></div>`;
  if (type === 'flag') return `<div class="f"><label class="opt" for="${id}"><input type="checkbox" id="${id}" data-f="flag" ${v ? 'checked' : ''}><div>확인 필요<span>노란 표시를 붙입니다</span></div></label><div id="fn" ${v ? '' : 'hidden'} style="margin-top:8px"><label for="f-flagNote">무엇을 확인해야 하나요?</label><textarea id="f-flagNote" data-f="flagNote" maxlength="4000">${esc(d.flagNote)}</textarea></div></div>`;
  if (type === 'flagonly' || type === 'mark') return `<div class="f"><label class="opt" for="${id}"><input type="checkbox" id="${id}" data-f="${n}" ${v ? 'checked' : ''}><div>${esc(label)}</div></label></div>`;
  if (type === 'cols') return `<div class="f"><span class="lb">열 이름</span>${[...(Array.isArray(v) ? v : []).slice(0, 5), ''].slice(0, 5).map((x, i) => `<input type="text" id="f-col${i}" data-col="${i}" aria-label="열 ${i + 1}" value="${esc(x)}" maxlength="60" style="margin-bottom:6px">`).join('')}</div>`;
  const sel = (o) => `<div class="f"><label for="${id}">${esc(label)}</label><select id="${id}" data-f="${n}">${o.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  if (type === 'day') { const o = days().map(x => [x.id, `${mmdd(x.date)} ${dateOf(x.date)?.w || ''} · ${str(x.title)}`]); const w = o.some(x => x[0] === v); if (!w && v) o.unshift([str(v), '날짜 미정']); else o.push(['', '날짜 미정']); return sel(o); }
  if (type === 'city') return sel(cityKeys().filter(k => CITY[k].q).map(k => [k, CITY[k].ko]));
  if (type === 'city0') return sel([['', '정하지 않음'], ...cityKeys().filter(k => CITY[k].q).map(k => [k, CITY[k].ko])]);
  if (type === 'folder') return `<div class="f"><label for="${id}">폴더</label><select id="${id}" data-f="${n}">${folderOpts(v)}</select></div>`;
  if (type === 'color') return `<div class="f"><label for="${id}">${esc(label)}</label><input type="color" id="${id}" data-f="${n}" value="${safeColor(str(v))}" style="padding:4px"></div>`;
  if (type === 'murl') return `<div class="f"><label for="${id}">${esc(label)}</label><input type="text" id="${id}" data-f="${n}" inputmode="url" value="${esc(okMapUrl(v))}" maxlength="1500" autocomplete="off"><p class="mut" id="murl" role="status"></p></div>`;
  if (type === 'group') return sel(Object.entries(GROUPS));
  if (type === 'places') return `<div class="f"><span class="lb">${esc(label)}</span><div id="pls"></div><details><summary>구글지도 연결 방법</summary><ol><li>장소 이름만 적으면 지도 링크가 저절로 붙어요. 도시가 다르면 ‘이름, 도시’로 적어 주세요.</li><li>정확한 곳을 고르려면 구글지도에서 장소 → 공유 → 링크 복사 후 여기에 붙여 넣어요.</li><li>공유 링크는 그대로 열리지만 ‘전체 동선’에는 못 들어가요. 동선에 넣으려면 이름으로 적어 주세요. 산악열차·유람선 구간은 길찾기가 안 나올 수 있어요.</li></ol></details></div>`;
  return `<div class="f"><label for="${id}">${esc(label)}</label><input type="text" id="${id}" data-f="${n}" value="${esc(v)}" maxlength="${S?.c === 'meta' ? 80 : 500}" placeholder="${esc(type === 'time' ? '예: 13:00' : ph)}" autocomplete="off"></div>`;
}
function openSheet(path, extra) {
  const [c, id] = path.split('/'), old = one(path), d = old || { ...extra, id };
  S = { path, c, isNew: !old, extra: extra || {}, dirty: {}, timer: 0, mode: 'edit' };
  const el = $('#sheet'), ord = ['items', 'rows', 'checks', 'lodging', 'tables', 'maps', 'folders'].includes(c);
  el.className = 'sheet';
  el.innerHTML = `<div class="hd"><h2 id="sheet-t">${FORM[c].t} ${old ? '수정' : '추가'}</h2><button class="dark-btn" data-act="close">완료</button></div><form class="bdy">${fieldsOf(c, d).map(f => fieldHtml(f, d)).join('')}<div id="rsort" hidden><button type="button" data-act="bytime" style="width:100%">시각 순서에 맞춰 옮기기</button></div>
${old && ord ? `<div class="bar"><button type="button" data-act="up" data-p="${esc(path)}">${ic('up')}위로</button><button type="button" data-act="down" data-p="${esc(path)}">${ic('dn')}아래로</button></div>` : ''}${old && c === 'saved' ? `<button type="button" data-act="locate" data-s="${esc(id)}">${okLL(old) ? '위치 바꾸기' : '위치 찾기'}</button>` : ''}${old && c === 'saved' && tripList().length > 1 ? `<button type="button" data-act="mv" data-s="${esc(id)}">다른 여행으로 옮기기</button>` : ''}${old && !FORM[c].fixed ? `<button type="button" class="del" data-act="del" data-p="${esc(path)}">삭제</button>` : ''}</form>`;
  if ($('#pls')) drawPlaces(placesOf(d));
  if (!el.open) el.showModal(); el.scrollTop = 0;
  if (!old) $('input,textarea', $('.bdy', el))?.focus();
}
function curDoc() { return S && { ...(one(S.path) || S.extra), ...S.dirty }; }
function placeRow(v, ll) {
  const r = make(`<div class="pl"><input type="text" data-pl maxlength="1500" aria-label="장소 이름 또는 구글지도 링크" placeholder="장소 이름 또는 구글지도 링크" autocomplete="off"><button type="button" class="ic" data-act="plx" aria-label="장소 지우기">${ic('x')}</button><div class="st" aria-live="polite"></div></div>`);
  $('input', r).id = newId('pl'); $('input', r).value = v || ''; r._ll = ll && Object.keys(ll).length ? { t: v, ll } : null; placeState(r); return r;
}
function placeCity() { const d = curDoc() || {}; return S.c === 'lodging' ? d.city : one('days/' + d.day)?.city; }
function placeState(r) {
  const p = parsePlace($('input', r).value), st = $('.st', r); st.textContent = ''; st.className = 'st';
  if (!p) return; if (p.err) { st.textContent = p.err; st.classList.add('er'); return; }
  const a = document.createElement('a'); a.target = '_blank'; a.rel = 'noopener noreferrer'; a.href = placeLink(p, placeCity());
  a.innerHTML = ic('pin'); a.append(p.url ? (p.name ? `${placeLabel(p)} · 붙여 넣은 링크로 열기` : '붙여 넣은 링크로 열기') : `지도에서 확인: ${placeQuery(p.name, placeCity())}`); st.append(a);
}
function drawPlaces(ps) { const h = $('#pls'); h.replaceChildren(...ps.map(p => placeRow(placeText(p), llOf(p))), placeRow('')); }
const keepP = (p, ll) => ({ name: str(p.name), ...(p.url ? { url: p.url } : {}), ...ll });
const readPlaces = () => $$('#pls .pl').map(r => { const v = $('[data-pl]', r).value, p = parsePlace(v); return p && !p.err ? keepP(p, r._ll?.t === v ? r._ll.ll : llOf({ url: p.url })) : null; }).filter(Boolean);

function onInput(e) {
  if (!S) return; const t = e.target; if (t.dataset.n) return void (t.dataset.n === 'bd' && birthIn(t)); if (t.dataset.k) return;
  if (S.mode === 'trip') return t.id === 'tcopy' || t.name === 'who' ? undefined : tripInput(t);
  if (S.mode === 'xadd') { if (t.id === 'xt') xPick(); else if (t.id === 'xd') xSay(); return; }
  if (S.mode === 'wipe') { $('#wgo').disabled = t.value.trim() !== WIPE; return; }
  if (S.mode === 'tdel') { $('#dgo').disabled = t.value.trim() !== S.name; return; }
  if (S.mode === 'place') { if (t.id === 'ptext') fillPlace(parseShared('', t.value, '')); else if (t.id === 'ptrip') { S.to = t.value; pickTo(); } else placeMsg(); return; }
  if (S.mode !== 'edit') return;
  if ('pl' in t.dataset) {
    const r = t.closest('.pl'); placeState(r);
    if (t.value.trim() && r === $('#pls').lastElementChild) $('#pls').append(placeRow(''));
    S.dirty.places = readPlaces();
  } else if (t.dataset.col) { const v = $$('[data-col]').map(x => x.value.trim()); while (v.length > 1 && !v[v.length - 1]) v.pop(); S.dirty.cols = v; }
  else if (t.id === 'f-url') { const v = t.value.trim(), ok = okMapUrl(v); $('#murl').textContent = v && !ok ? '구글지도 링크만 쓸 수 있어요. 저장하지 않았어요.' : ''; if (v && !ok) { delete S.dirty.url; return; } S.dirty.url = ok; if (S.c === 'saved') Object.assign(S.dirty, llOf({ url: ok })); }
  else if (t.dataset.f) {
    const n = t.dataset.f; S.dirty[n] = t.type === 'checkbox' ? t.checked : t.type === 'color' ? safeColor(t.value) : t.value;
    if (n === 'flag' && $('#fn')) $('#fn').hidden = !t.checked;
    if (n === 'day') moveDay(t.value);
  } else return;
  clearTimeout(S.timer); S.timer = setTimeout(commit, 600);
  if (S.c === 'items') checkTime();
  status();
}
function moveDay(day) { S.dirty.order = orderAt(...((L) => [L, slotFor(L, curDoc().time)])(itemsOf(day).filter(x => 'items/' + x.id !== S.path))); }
function checkTime() {
  const d = curDoc(), el = $('#rsort'); if (S.isNew || minutes(d.time) == null) { el.hidden = true; return; }
  const L = itemsOf(d.day), i = L.findIndex(x => 'items/' + x.id === S.path), t = minutes(d.time);
  const b = L.slice(0, Math.max(i, 0)).map(x => minutes(x.time)).filter(x => x != null), a = L.slice(i + 1).map(x => minutes(x.time)).filter(x => x != null);
  el.hidden = i < 0 || !(b.some(x => x > t) || a.some(x => x < t));
}
function commit() {
  if (!S || S.mode !== 'edit') return; clearTimeout(S.timer);
  const p = S.dirty; if (!Object.keys(p).length) return;
  if (!canEdit()) return;
  const cur = one(S.path);
  if (S.isNew && !cur) {
    const d = { ...S.extra, ...p }; delete d.id;
    if (!Object.entries(p).some(([k, v]) => !['day', 'group', 'city', 'order', 'view', 'cols', 'color'].includes(k) && (Array.isArray(v) ? v.length : v))) return;
    if (S.c === 'items') { const L = itemsOf(d.day); d.order = orderAt(L, slotFor(L, d.time)); S.autoPos = true; }
    S.dirty = {}; put(S.path, 'set', d); return;
  }
  const diff = {}; for (const k in p) if (JSON.stringify(cur?.[k] ?? '') !== JSON.stringify(p[k])) diff[k] = p[k];
  if (S.autoPos && 'time' in diff) { const L = itemsOf(cur.day).filter(x => x.id !== cur.id); diff.order = orderAt(L, slotFor(L, diff.time)); }
  S.dirty = {}; if (Object.keys(diff).length) put(S.path, 'update', diff); else status();
}
function closeSheet(drop) {
  const s = S; if (s?.mode === 'place' && s.share && phase === 'in') setShare(null); if (s && !drop) commit(); if (s) clearTimeout(s.timer); s?.off?.();
  for (const x of $$('#sheet [id^=pw],#sheet #rc0,#sheet [data-n=bd]')) if (x.type !== 'checkbox') x.value = x.defaultValue = ''; if ($('#rcode')) $('#rcode').textContent = ''; // 비밀번호, 코드, 생년월일은 창과 함께 지운다
  if (locMap) { locMap.remove(); locMap = locPin = null; }
  S = null; const el = $('#sheet'); if (el.open) el.close(); document.body.append($('#toast')); render();
}
// 다른 사람이 고친 값은, 지금 입력 중이 아닌 칸에만 반영
function syncSheet() {
  if (!S || S.mode !== 'edit') return;
  const d = one(S.path);
  if (d) lastSeen.set(S.path, (({ id, ...r }) => r)(d));
  if (!d) { if (!S.isNew && isLive()) { const old = lastSeen.get(S.path), p = S.path; closeSheet(true); toast('다른 사람이 이 항목을 지웠어요.', old && '다시 살리기', () => put(p, 'set', old)); } return; }
  S.isNew = false;
  if (!canEdit()) { for (const x of $$('#sheet input,#sheet textarea,#sheet select')) x.disabled = true; return; }
  for (const x of $$('#sheet [data-f]')) {
    const n = x.dataset.f; if (x === document.activeElement || n in S.dirty) continue;
    if (x.type === 'checkbox') { x.checked = !!d[n]; if (n === 'flag' && $('#fn')) $('#fn').hidden = !d[n]; } else if (x.value !== str(d[n])) x.value = str(d[n]);
  }
  if ($('#pls') && !('places' in S.dirty) && !$('#pls').contains(document.activeElement) && !$$('#pls .er').length && JSON.stringify(readPlaces()) !== JSON.stringify(placesOf(d).map(p => keepP(p, llOf(p))))) drawPlaces(placesOf(d));
  if (S.c === 'items') checkTime();
}

// ---------- 장소 등록: 붙여 넣기 · 다른 앱에서 공유받기 ----------
let share = null, install = null; // share: 다른 앱에서 받은 글
try { share = JSON.parse(sessionStorage.getItem('share')); } catch {}
function setShare(v) { share = v; try { v ? sessionStorage.setItem('share', JSON.stringify(v)) : sessionStorage.removeItem('share'); } catch {} }
function takeShare() { // 주소로 받은 글은 칸을 채우기만 한다. 저장은 사람이 눌러야 된다
  const q = new URLSearchParams(location.search); if (!['title', 'text', 'url'].some(k => q.has(k))) return;
  setShare(['title', 'text', 'url'].map(k => str(q.get(k)).slice(0, 3000))); history.replaceState(null, '', location.pathname + location.hash);
}
function openPlace(from) {
  Store.watchRooms(); mineOf()?.ensure(); const T = tripList().filter(t => docOf(t.id) || t.id === cur), last = lastTrip(), to = cur || (T.find(t => t.id === last) || T.find(t => !t.archived && t.end >= today()) || T[0])?.id || '';
  if (from) try { sessionStorage.removeItem('share'); } catch {} // 창을 연 뒤에는 메모리에만 둔다
  dialog('장소 등록', `${from ? '<p class="warnbox">다른 앱에서 받은 장소예요. 맞는지 확인하고 저장을 눌러 주세요.</p>' : '<div class="f"><label for="ptext">구글지도에서 복사한 내용이나 장소 이름</label><textarea id="ptext" maxlength="6000" rows="3" placeholder="공유 → 복사한 글이나 링크를 통째로 붙여 넣으세요"></textarea></div>'}
${from ? `<div class="f"><label for="ptrip">어느 여행에 넣을까요?</label><select id="ptrip">${T.map(t => `<option value="${esc(t.id)}" ${t.id === to ? 'selected' : ''}>${esc(t.name)} · ${t.kind === 'mine' ? '나만 보기' : '같이 쓰기'}</option>`).join('')}</select><p class="mut" id="pwho" style="margin-top:6px"></p>${lockSt() === 'locked' ? '<button type="button" data-act="place-open">내 여행에 넣으려면 잠금 풀기</button>' : ''}</div>` : ''}<div class="f"><label for="pname">이름</label><input type="text" id="pname" maxlength="200" autocomplete="off"></div><div class="f"><label for="paddr">주소·지역 (선택)</label><input type="text" id="paddr" maxlength="300" autocomplete="off"></div>
<div class="f" id="pcf"><label for="pcity">도시</label><select id="pcity"><option value="">정하지 않음</option>${cityKeys().filter(k => CITY[k].q).map(k => `<option value="${k}">${esc(CITY[k].ko)}</option>`).join('')}</select></div><div class="two" id="pff" style="grid-template-columns:1fr 1fr"><div class="f"><label for="pfold">폴더</label><select id="pfold">${folderOpts([...F.on][0])}</select></div><div class="f"><label for="pcat">종류 (선택)</label><input type="text" id="pcat" maxlength="60" placeholder="예: 카페" autocomplete="off"></div></div><div class="f"><label for="pnote">메모 (선택)</label><textarea id="pnote" maxlength="1000" rows="2"></textarea></div>
<p id="purl" class="mut"></p><p id="pmsg" role="status"></p><button class="dark-btn" id="psave" data-act="psave">저장</button>`, 'place');
  S.url = ''; S.share = !!from; S.to = to; pickTo(); if (from) fillPlace(parseShared(...from)); else $('#ptext').focus();
}
async function pickTo() { // 지금 연 여행이 아니면 중복 확인용으로 그 여행의 장소만 한 번 읽는다
  const s = S, t = S.to; if ($('#pwho')) $('#pwho').textContent = `저장하면 ${seeWho(t)}`; $('#pcf').hidden = $('#pff').hidden = t !== cur; S.others = []; if (t === cur) return placeMsgSoon();
  try { const m = await Store.readCol('saved', t); if (S === s && S.to === t) { S.others = [...m.values()]; placeMsg(); } } catch {}
}
const placeMsgSoon = () => { if (S?.mode === 'place' && S.url != null) placeMsg(); };
function fillPlace(p) {
  $('#pname').value = p.name; $('#paddr').value = p.addr; $('#pnote').value = p.note; $('#pcity').value = guessCity(`${p.name} ${p.addr} ${nameFromUrl(p.url)}`); S.url = p.url; S.bad = p.badUrl; placeMsg();
}
const placeDraft = () => ({ name: $('#pname').value.replace(/\s+/g, ' ').trim(), addr: $('#paddr').value.replace(/\s+/g, ' ').trim(), city: S.to === cur ? $('#pcity').value : '', note: $('#pnote').value.trim(), url: S.url, folder: S.to === cur ? $('#pfold').value : '', category: S.to === cur ? $('#pcat').value.trim() : '' });
function placeMsg() {
  const p = placeDraft(), dup = savedDup(S.to === cur ? savedList() : S.others || [], p); S.dup = !!dup;
  $('#purl').textContent = p.url ? '구글지도 링크를 함께 저장해요.' : S.bad ? '구글지도 링크가 아닌 주소는 뺐어요.' : '';
  $('#pmsg').textContent = dup ? `이미 저장한 장소예요: ${str(dup.name)}${str(dup.addedBy) ? ` (${str(dup.addedBy)} 등록)` : ''}` : p.url && !p.name ? '짧은 링크만으로는 이름을 알 수 없어요. 이름을 적어 주세요.' : '';
  $('#psave').textContent = dup ? '그래도 저장' : '저장';
}
function savePlace() {
  const p = placeDraft(); if (!p.name) { $('#pmsg').textContent = '이름을 적어 주세요.'; $('#pname').focus(); return; } const to = S.to, here = to === cur; if (here ? !canEdit() : !docOf(to)) return;
  const was = S.dup; placeMsg(); if (S.dup && !was) return; // 쓰는 사이 다른 사람이 먼저 등록함
  const d = { ...p, ...llOf(p), addedAt: Date.now(), addedBy: Store.myName() }; for (const k in d) if (d[k] === '') delete d[k];
  setShare(null); here ? put('saved/' + newId('s'), 'set', d) : Store.write('saved/' + newId('s'), 'set', d, to); closeSheet(true); toast(`저장했어요. ${seeWho(to)}`, '목록 보기', () => { openTrip(to); go('maps'); $('#m-saved')?.scrollIntoView(); });
}
function openPlan(id) {
  const s = one('saved/' + id), D = days(); if (!s) return; const cur = D.some(d => d.id === U.day) ? U.day : D.find(d => d.city === s.city)?.id;
  dialog('일정에 넣기', `<p><strong>${esc(s.name)}</strong></p><div class="f"><label for="sday">날짜</label><select id="sday">${D.map(d => `<option value="${esc(d.id)}" ${d.id === cur ? 'selected' : ''}>${mmdd(d.date)} ${dateOf(d.date)?.w || ''} · ${esc(d.title)}</option>`).join('')}</select></div><div class="f"><label for="stime">시각 (선택)</label><input type="text" id="stime" maxlength="40" placeholder="예: 13:00" autocomplete="off"></div><button class="dark-btn" data-act="splan-go">넣기</button>`, 'splan'); S.sid = id;
}
function planPlace() {
  const s = one('saved/' + S.sid), day = $('#sday').value, time = $('#stime').value.trim(); if (!s || !canEdit()) return closeSheet(true);
  const L = itemsOf(day), id = newId('n'), d = itemOf(s, day, orderAt(L, slotFor(L, time))); if (time) d.time = time;
  put('items/' + id, 'set', d); closeSheet(true); toast(`${mmdd(one('days/' + day)?.date)} 일정에 넣었어요.`, '일정 보기', () => go('plan', day));
}
function openList() {
  dialog('구글지도 목록 링크', `<p>구글지도 앱의 저장됨에서 함께 쓰는 목록을 공유하고, 그 링크를 붙여 넣으세요. 이 여행에 ‘우리 구글지도 목록 열기’ 버튼이 생겨요.</p><div class="f"><label for="slurl">목록 링크</label><input type="text" id="slurl" inputmode="url" maxlength="1500" value="${esc(one('meta/trip')?.savedList)}" placeholder="https://maps.app.goo.gl/..." autocomplete="off"></div><p class="mut">비우고 저장하면 버튼이 사라져요. 목록 안의 장소가 자동으로 이 사이트에 옮겨지지는 않아요.</p><p id="slm" role="status"></p><button class="dark-btn" data-act="slist-go">저장</button>`, 'slist');
}
const standalone = () => matchMedia('(display-mode: standalone)').matches;
const howTo = () => `<div><h3>구글지도에서 바로 보내기</h3><p>${standalone() ? '구글지도에서 장소를 열고 공유 → ONYVA를 고르면 장소가 채워진 채로 열려요. 확인하고 저장을 누르면 돼요.' : '안드로이드는 이 사이트를 홈 화면에 설치하면, 구글지도의 공유 목록에 ‘ONYVA’가 나와요.'}</p>${standalone() ? '' : install ? '<button class="dark-btn" style="margin-top:8px" data-act="install">홈 화면에 설치</button>' : '<p class="mut" style="margin-top:6px">크롬 메뉴(⋮) → 홈 화면에 추가 → 설치를 누르세요. 아이폰은 공유 목록에 나오지 않으니, 구글지도에서 공유 → 복사한 뒤 ‘장소 등록’에 붙여 넣어 주세요.</p>'}</div>`;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; });
addEventListener('appinstalled', () => { install = null; });

// ---------- 둘러보기: 세계 도시 지도와 카드 (explore.js, explore.json). 처음 열 때만 불러온다 ----------
// 여행 자료를 읽고 쓰는 일은 여기서만 한다. 새 저장 경로는 없다: items와 days의 stay만 쓴다
let X = null, XP = null, XF = null, XN = null, xnBusy = false; const xDone = new Map(); // X: {city, day} 둘러보는 중 | XP: 화면 | XF: 불러오기 {err} | XN: 도시 이름표
const xJson = async f => { const x = await fetch(f); if (!x.ok) throw Error(f); return x.json(); };
async function xLoad() {
  const me = XF = { err: false }; if (!$('#xcss')) { const l = document.createElement('link'); l.id = 'xcss'; l.rel = 'stylesheet'; l.href = 'explore.css'; document.head.append(l); }
  try {
    const css = new Promise((ok, no) => { const l = $('#xcss'); if (l.sheet) return ok(); l.onload = ok; l.onerror = () => { l.remove(); no(Error('css')); }; });
    const [d, land] = await Promise.all([xJson('explore.json'), xJson('explore-land.json'), window.Explore || loadJs('explore.js'), css]); xNames();
    XP = Explore.init(d, land, { nav: xNav, add: xAsk, trip: xTrip, added: k => xDone.get(k) || '' });
  } catch (e) { console.warn('explore', e?.message); if (XF === me) me.err = true; }
  if (X && phase === 'in') render();
}
function xDraw() {
  $('#ttl').textContent = '둘러보기'; document.title = '둘러보기 · ' + APP; $('#strip').hidden = $('#pdfbtn').hidden = true; if (!/^#explore/.test(location.hash)) try { history.replaceState(null, '', '#explore' + (X.city ? '-' + X.city : '')); } catch {}
  if (!XP && !XF) xLoad();
  patch($('#main'), [XP ? { k: 'xp-on', h: '<div class="xhost" style="display:flex;flex:1;min-width:0"></div>' } : XF?.err ? { k: 'xp-err', h: '<section class="wrap"><h2>둘러보기를 열지 못했어요</h2><p class="mut">처음 열 때는 인터넷이 필요해요. 연결을 확인하고 다시 눌러 주세요.</p><div class="bar"><button class="dark-btn" data-act="xretry">다시 열기</button></div></section>' } : { k: 'xp-wait', h: '<section class="wrap"><p class="mut" role="status">지도를 불러오고 있어요.</p></section>' }]); syncPins();
  if (!XP) return; const h = $('.xhost'); document.body.classList.add('explore'); if (XP.root.parentNode !== h) { h.append(XP.root); XP.size(); }
  if (X.city && !XP.has(X.city)) { X.city = ''; try { history.replaceState(history.state, '', '#explore'); } catch {} } XP.show(X.city); if (S?.mode === 'xadd') xSync();
}
// 뒤로 가기: 들어올 때 한 칸, 카드를 열 때 한 칸. n은 나갈 때 되돌아갈 칸 수, c는 카드를 열며 더한 칸
function xOpen(city, day) { const st = { x: 1, n: 1, t: cur, d: day || '' }; X = { city: city || '', day: day || '' }; if (S) closeSheet(); $('#toast').hidden = true; try { history.pushState(st, '', '#explore' + (city ? '-' + city : '')); } catch {} if (XF?.err) XF = null; Store.watchRooms(); mineOf()?.ensure(); render(); scrollTo(0, 0); }
function xNav(city) {
  if (!X || X.city === city) return; const st = history.state || {}, was = X.city;
  if (!city) { if (st.c) { X.city = ''; XP.show(''); return history.back(); } try { history.replaceState(st, '', '#explore'); } catch {} }
  else try { was ? history.replaceState(st, '', '#explore-' + city) : history.pushState({ ...st, n: (st.n || 0) + 1, c: 1 }, '', '#explore-' + city); } catch {}
  X.city = city; XP.show(city);
}
function xLeave() { const st = history.state || {}; if (st.x && st.n) return history.go(-st.n); goHome(); }
const xTrip = c => openNewTrip('mine', { tname: '', tstart: '', tend: '', tppl: '', tcopy: '', rows: [{ name: c.name, start: '', end: '', color: PALETTE[0] }] });
// ---- 도시 이름 맞추기: 이름이 똑같거나, 그 여행의 도시에 딸린 곳이 하나로 뚜렷할 때만. 애매하면 고르지 않는다
async function xNames() { if (XN || xnBusy) return; xnBusy = true; try { XN = (await xJson('explore-names.json')).filter(n => Array.isArray(n) && /^[a-z0-9-]{1,40}$/.test(n[0])).map(n => ({ id: n[0], ko: plain(str(n[1]).split('(')[0]), en: plain(n[2]), at: plain(n[3]), name: str(n[1]) })); draw(); } catch {} finally { xnBusy = false; } }
function xMatch(c, d, items, lodging) { // c: 여행의 도시 {ko, en, q, near} → 이름표 id 또는 ''
  if (!XN || !c) return ''; const me = [c.ko, c.en, c.q].map(plain).filter(Boolean), one = L => (new Set(L).size === 1 ? L[0] : ''), same = XN.filter(n => me.includes(n.ko) || (n.en && me.includes(n.en))); if (same.length) return one(same.map(n => n.id));
  const near = (Array.isArray(c.near) ? c.near : []).map(plain), C = XN.filter(n => near.includes(n.ko) || near.includes(n.en) || (n.at && me.includes(n.at))); if (!C.length) return '';
  const t = plain(d.title), said = C.filter(n => t.includes(n.ko) || (n.en.length > 3 && t.includes(n.en))); if (said.length) return one(said.map(n => n.id));
  const tails = L => L.flatMap(x => placesOf(x)).map(p => plain(str(p.name).split(',').slice(1).pop())).flatMap(v => C.filter(n => v && (v === n.ko || v === n.en))).map(n => n.id), stay = plain(d.stay), home = stay ? tails(lodging.filter(l => plain(l.name) === stay)) : [];
  return home.length ? one(home) : one(tails(items));
}
function xLink(d, its) { if (!XN) { setTimeout(xNames, 400); return []; } const id = xMatch(CITY[d.city], d, its, list('lodging')), n = id && XN.find(x => x.id === id); return n ? [{ k: 'xl', h: `<button class="xl" data-act="xcity" data-x="${id}" data-day="${esc(d.id)}">${ic('map')}<span><b>${esc(n.name)}</b> 이 도시 둘러보기</span>${ic('rt')}</button>` }] : []; }
// ---- 내 일정에 담기 ----
const xTrips = () => tripList().filter(t => docOf(t.id) && (!t.archived || t.id === cur)), xKey = T => T.map(t => t.id + t.name).join('|') + lockSt();
function xBest(T) { return (T.find(t => t.id === cur) || T.find(t => t.start && t.end >= today()) || T.find(t => !t.start) || T[T.length - 1])?.id || ''; }
function xAsk(a, to) { // a: {city, cityKo, cityEn, kind, name, orig, note, key}
  Store.watchRooms(); mineOf()?.ensure(); const stay = a.kind === 'stay';
  dialog('내 일정에 담기', `<p><strong>${esc(a.name)}</strong> <span class="mut">${esc(a.orig !== a.name ? a.orig + ', ' + a.cityKo : a.cityKo)}</span></p><div id="xtb"></div><div class="f" id="xdf"><label for="xd">날짜</label><select id="xd" disabled></select></div><div class="f" id="xtf"${stay ? ' hidden' : ''}><label for="stime">시각 (선택)</label><input type="text" id="stime" maxlength="40" placeholder="예: 13:00" autocomplete="off"></div><p class="mut" id="xwho"></p><p id="xmsg" role="status"></p><button class="dark-btn" id="xgo" data-act="x-go" disabled>담기</button>`, 'xadd');
  Object.assign(S, { a, to: to || '' }); xSync();
}
function xSync() { // 여행 목록이 바뀌었을 때만 다시 그린다
  const s = S, T = xTrips(), k = xKey(T); if (s.k === k) { if (s.t === cur && s.wait && canEdit()) xPick(); return; } s.k = k; const v = T.some(t => t.id === s.t) ? s.t : T.some(t => t.id === s.to) ? s.to : xBest(T), lock = lockSt() === 'locked' ? `<button type="button" style="width:100%;margin-top:8px" data-act="x-open">${ic('lock')}나만 보는 여행에 담으려면 잠금 풀기</button>` : '';
  $('#xtb').innerHTML = T.length ? `<div class="f"><label for="xt">여행</label><select id="xt">${T.map(t => `<option value="${esc(t.id)}" ${t.id === v ? 'selected' : ''}>${esc(t.name)} · ${t.kind === 'mine' ? '나만 보기' : '같이 쓰기'}</option>`).join('')}</select>${lock}</div>` : `<p>${homeLive() || !online() ? '담을 수 있는 여행이 아직 없어요.' : '여행을 불러오고 있어요.'}</p><button type="button" style="width:100%;margin-top:10px" data-act="x-new">${ic('plus')}이 도시로 여행 만들기</button>${lock}`;
  $('#xdf').hidden = $('#xgo').hidden = !T.length; $('#xtf').hidden = !T.length || s.a.kind === 'stay'; if (!T.length) { s.t = ''; $('#xwho').textContent = $('#xmsg').textContent = ''; return; } if (v !== s.t || !s.D) xPick();
}
async function xRead(t) { // 지금 연 여행은 화면에 있는 것, 아니면 한 번만 읽는다. 인터넷이 없으면 이 기기의 사본
  const C = ['days', 'items', 'lodging', 'meta']; if (t === cur) { if (!canEdit()) throw Object.assign(Error('wait'), { wait: true }); return Object.fromEntries(C.map(c => [c, server[c]])); }
  const get = off => Promise.all(C.map(c => Store.readCol(c, t, off))); let m; if (navigator.onLine === false) m = await get(true); else try { m = await slowOk(get(false), 9000); } catch (e) { if (e?.code === 'permission-denied') throw e; m = await get(true); } return Object.fromEntries(C.map((c, i) => [c, m[i]]));
}
const xRows = m => [...m].map(([id, d]) => ({ ...d, id }));
async function xPick() {
  const s = S, t = s.t = $('#xt').value, sel = $('#xd'), go = $('#xgo'); s.D = null; s.wait = false; go.disabled = sel.disabled = true; sel.innerHTML = '<option>불러오는 중</option>'; $('#xmsg').textContent = ''; $('#xwho').textContent = `담으면 ${seeWho(t)}`;
  let m; try { if (!XN) await xNames(); m = await xRead(t); } catch (e) { if (S !== s || s.t !== t) return; s.wait = !!e.wait; sel.innerHTML = '<option>–</option>'; $('#xmsg').textContent = e.wait ? '이 여행을 불러오고 있어요. 아직 고칠 수 없어요.' : e?.code === 'permission-denied' ? '이 여행에는 담을 권한이 없어요.' : '이 여행을 불러오지 못했어요. 인터넷을 확인해 주세요.'; return; }
  if (S !== s || s.t !== t) return; const cf = m.meta.get('config')?.cities || {}, L = xRows(m.lodging), I = xRows(m.items).sort(byOrder), D = xRows(m.days).filter(d => !d.off).sort((a, b) => (str(a.date) < str(b.date) ? -1 : str(a.date) > str(b.date) ? 1 : byOrder(a, b)));
  if (!D.length && navigator.onLine === false && t !== cur) { sel.innerHTML = '<option>–</option>'; $('#xmsg').textContent = '이 여행은 이 기기에 없어요. 인터넷에 연결한 뒤 담아 주세요.'; return; }
  const own = D.filter(d => Object.hasOwn(cf, d.city) && xMatch(cf[d.city], d, I.filter(i => i.day === d.id), L) === s.a.city), rest = D.filter(d => !own.includes(d)), opt = d => `<option value="${esc(d.id)}">${mmdd(d.date)} ${dateOf(d.date)?.w || ''} · ${esc(d.title)}</option>`, from = t === cur && D.find(d => d.id === X?.day);
  s.D = D; s.I = I; sel.innerHTML = (own.length ? `<optgroup label="${esc(s.a.cityKo)}에 있는 날">${own.map(opt).join('')}</optgroup>${rest.length ? `<optgroup label="다른 날">${rest.map(opt).join('')}</optgroup>` : ''}` : rest.map(opt).join('')) + '<option value="">날짜 미정</option>';
  sel.value = (from && (own.includes(from) || !own.length) ? from : own.find(d => d.date === today()) || own[0])?.id || ''; sel.disabled = go.disabled = false; xSay();
}
const xBare = v => plain(str(v).replace(/^\s*\[후보\]\s*/, ''));
function xDup(s, day, I) { const N = [s.a.name, s.a.orig].map(xBare).filter(Boolean), ok = new Set(s.D.map(d => d.id)); return I.find(i => (day ? i.day === day : !ok.has(i.day)) && [xBare(i.title), ...placesOf(i).flatMap(p => [plain(placeLabel(p)), plain(p.name)])].some(v => N.some(n => v === n || (n.length > 2 && v.includes(n))))); }
function xSay() { // 고른 날에 맞춰 안내를 바꾼다
  const s = S, day = $('#xd').value, d = s.D?.find(x => x.id === day); if (!s.D) return; const dup = xDup(s, day, s.I), stay = s.a.kind === 'stay', put = stay && d && !str(d.stay).trim(), same = stay && d && xBare(d.stay) === xBare(s.a.name); s.dup = !!dup; s.put = put;
  $('#xtf').hidden = put; $('#xmsg').textContent = same ? '이미 이 날의 숙소예요.' : dup ? `이미 이 날에 있는 곳이에요: ${str(dup.title) || placeLabel(placesOf(dup)[0])}` : stay ? (put ? '이 날의 숙소 칸이 비어 있어서 거기에 넣어요.' : d ? `이 날의 숙소는 ‘${str(d.stay)}’예요. 그대로 두고 일정으로 담을게요.` : '일정으로 담을게요.') : '';
  $('#xgo').textContent = dup || same ? '그래도 담기' : put ? '숙소로 넣기' : stay ? '일정으로 담기' : '담기';
}
async function xAdd(b) {
  const s = S, a = s.a, t = s.t, day = $('#xd').value, time = $('#stime').value.trim(), stop = m => { s.busy = false; if (S === s) { $('#xmsg').textContent = m; b.disabled = false; } }; if (s.busy || !s.D) return; s.busy = true; b.disabled = true;
  if (!docOf(t)) return stop('이 여행은 지워졌거나 잠겼어요. 다른 여행을 골라 주세요.');
  let m; try { m = await xRead(t); } catch (e) { return stop(e.wait ? '지금은 고칠 수 없어요. 잠시 뒤 다시 눌러 주세요.' : '저장하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.'); } if (S !== s) return; // 그사이 바뀐 것이 있는지 한 번 더 본다
  const d = day ? m.days.get(day) : null, was = s.dup, wasPut = s.put; if (day && (!d || d.off)) return stop('그사이 이 날이 없어졌어요. 날짜를 다시 골라 주세요.');
  s.I = xRows(m.items).sort(byOrder); s.D = xRows(m.days).filter(x => !x.off); xSay(); if ((s.dup && !was) || wasPut !== s.put) return stop($('#xmsg').textContent);
  const here = t === cur, w = (p, op, x) => (here ? put(p, op, x) : Store.write(p, op, x, t)), ok = new Set(s.D.map(x => x.id)), when = day ? mmdd(d.date) : '날짜 미정'; let undo;
  if (s.put) { w('days/' + day, 'update', { stay: a.name }); undo = async () => { let now; try { now = (await xRead(t)).days.get(day); } catch {} if (now && now.stay !== a.name) return toast('그사이 숙소가 바뀌어서 그대로 뒀어요.'); w('days/' + day, 'update', { stay: str(d.stay) }); }; }
  else { const L = s.I.filter(i => (day ? i.day === day : !ok.has(i.day))), id = newId('n'), x = { ...itemOf({ name: a.orig, area: a.cityEn, note: a.note }, day, orderAt(L, slotFor(L, time))), title: `[후보] ${a.name}` }; if (time) x.time = time; w('items/' + id, 'set', x); undo = () => w('items/' + id, 'delete'); }
  const name = str(docOf(t)?.name) || '여행'; xDone.set(a.key, `${when}에 ${s.put ? '숙소로 넣음' : '담음'}`); closeSheet(true); XP?.refresh();
  toast(`‘${name}’ ${when}${s.put ? ' 숙소로 넣었어요.' : day ? ' 일정에 담았어요.' : '으로 담았어요.'}`, '되돌리기', () => { undo(); xDone.delete(a.key); XP?.refresh(); });
}
async function xReady(a) { // 잠금을 푼 뒤: 내 여행 목록이 올 때까지 잠깐 기다렸다가 창을 다시 연다
  for (let i = 0; i < 40 && !mineOf()?.ready?.(); i++) await wait(100); if (!X || S) return; const T = xTrips().filter(t => t.kind === 'mine'); xAsk(a, (T.find(t => t.end >= today()) || T[0])?.id);
}

// ---------- 순서 · 삭제 ----------
function siblings(path) {
  const [c, id] = path.split('/'), d = one(path); if (!d) return [[], -1];
  const L = c === 'items' ? itemsOf(d.day) : c === 'rows' ? rowsOf(d.table) : c === 'checks' ? list('checks', x => x.group === d.group) : c === 'tables' ? list('tables', x => x.view === d.view) : list(c);
  return [L, L.findIndex(x => x.id === id)];
}
function shift(path, by) {
  if (S) commit();
  const c = path.split('/')[0], [L, i] = siblings(path), j = i + by; if (i < 0 || j < 0 || j >= L.length) return;
  const rest = L.filter((_, k) => k !== i), o = orderAt(rest, j), a = rest[j - 1], b = rest[j];
  if ((a && !(o > num(a.order))) || (b && !(o < num(b.order)))) { rest.splice(j, 0, L[i]); rest.forEach((x, k) => { if (num(x.order) !== (k + 1) * 10) put(`${c}/${x.id}`, 'update', { order: (k + 1) * 10 }); }); }
  else put(path, 'update', { order: o });
  if (S) toast(by < 0 ? '한 칸 위로 옮겼어요.' : '한 칸 아래로 옮겼어요.');
}
function del(path) {
  if (!canEdit()) return;
  if (S) commit();
  const d = one(path); if (!d) return;
  const { id, ...data } = d, c = path.split('/')[0], sub = c === 'tables' ? rowsOf(id).map(({ id: k, ...x }) => ['rows/' + k, x]) : [], t = cur;
  if (S) closeSheet(true);
  if (c === 'maps') setTimeout(() => { if (cur === t && isLive() && !server.maps.has(id)) Store.dropImage(id).catch(() => {}); }, 12000);
  for (const [p] of sub) put(p, 'delete');
  put(path, 'delete'); toast(`‘${(str(data.title) || str(data.text) || str(data.name) || str(data.a) || '항목').slice(0, 24)}’ 삭제했어요.`, '되돌리기', () => { put(path, 'set', data); for (const [p, x] of sub) put(p, 'set', x); });
}

// ---------- 데이터 파일 불러오기 · 초기 일정으로 되돌리기 ----------
function dialog(title, html, mode) {
  if (locMap) { locMap.remove(); locMap = locPin = null; }
  S = { mode, path: '', dirty: {} }; const el = $('#sheet'); el.className = 'sheet mid';
  el.innerHTML = `<div class="hd"><h2 id="sheet-t">${title}</h2><button data-act="close" class="ic" aria-label="닫기">${ic('x')}</button></div><div class="bdy">${html}</div>`;
  if (!el.open) el.showModal();
}
function openMore() {
  const ed = canEdit(), full = ed && hasData(), kd = kindOf(cur), shut = kd === 'mine' && lockSt() !== 'open', own = kd === 'room' && rooms.get(cur)?.own;
  dialog('설정과 도움말', `<p class="mut">${esc(email)} 계정으로 보고 있어요.</p>${cur ? `${ed ? `<button data-act="tedit">여행 정보 수정${kd === 'trip' ? ' (이름·날짜·도시·항공편)' : ''}</button>` : ''}${kd === 'room' ? `<button data-act="people" data-t="${esc(cur)}">${own ? '친구 초대 · 같이 쓰는 사람' : '같이 쓰는 사람 · 나가기'}</button>` : ''}${kd === 'mine' && full ? '<button data-act="merge">같이 쓰는 여행에 합치기</button>' : ''}${full ? '<button data-act="csv">구글 내 지도 연결</button><button data-act="backup">백업 저장</button><p class="mut">백업 파일은 잠기지 않아요. 예약번호도 그대로 들어가니 잘 보관해 주세요.</p>' : ''}<button data-act="home">여행 목록으로</button>` : ''}${lastMerge ? '<button data-act="mg-undo">방금 합친 것 되돌리기</button>' : ''}${!CLOSED && Store.invite() ? '<button data-act="invite">친구 초대</button>' : ''}
<button data-act="me">내 정보 (영어 이름 · 띠)</button><button data-act="lock">${ic('lock')}내 여행 잠금</button>
${kd === 'trip' && CLOSED ? '<p class="mut">이 여행은 셋이 같이 써요. 새로 초대하지는 않아요.</p>' : ''}<div><h3>${kd === 'mine' ? '나만 보는 여행' : '같이 쓰는 법'}</h3><p>${shut ? '비밀번호로 열면 볼 수 있어요.' : kd === 'mine' ? '연필을 누르면 바로 고칠 수 있고, 고친 내용은 잠가서 저장돼요. 다른 사람은 볼 수 없어요. 지도를 볼 때는 장소 이름이 구글로 가요.' : '연필을 누르면 바로 고칠 수 있고, 고친 내용은 자동으로 저장되어 모두에게 보여요.'} 인터넷이 없을 때 고친 내용은 연결되면 저장돼요.</p></div>
${full && cur === 'main' ? '<div><h3>초기화</h3><p style="margin-bottom:8px">모두가 고친 내용을 버리고 데이터 파일의 처음 일정으로 돌아갑니다.</p><button class="del" data-act="reset">데이터 파일 다시 불러오기</button></div>' : ''}
${howTo()}
<div><h3>로그아웃</h3><p style="margin-bottom:8px">이 기기에 남은 일정 사본과 내 여행 열쇠도 함께 지웁니다.</p><button data-act="logout">로그아웃</button><p id="lo" role="status"></p></div>`, 'more');
}
function openReset() {
  const n = COLS.reduce((a, c) => a + (c === 'saved' || c === 'folders' ? 0 : all(c).size), 0);
  dialog('초기 일정으로 되돌리기', `<p>지금 있는 ${n}개 항목 중 데이터 파일과 다른 것은 모두 처음 상태로 바뀌고, 새로 추가한 항목은 지워집니다. 체크 표시도 처음으로 돌아갑니다. ‘저장한 장소’와 구글지도 링크는 그대로 둡니다. <strong>같이 쓰는 모두에게 적용돼요.</strong></p><p>먼저 받아 둔 데이터 파일(.json)을 골라 주세요.</p><label class="btn" for="rpack">파일 고르기</label><input class="vh" type="file" id="rpack" data-act="rpack" accept=".json,application/json"><p id="rs" role="status"></p><progress id="rp" hidden max="1" value="0"></progress><div class="bar"><button class="dark-btn" data-act="reset-go" disabled>모두 되돌리기</button><button data-act="close">취소</button></div>`, 'reset');
}
// 파일 확인: 형식이 맞는 것만 받는다
async function readPack(file, format = 'trip-pack') {
  if (!file || file.size > 60e6) throw Error('이 앱의 데이터 파일이 아니에요.');
  let j; try { j = JSON.parse(await file.text()); } catch { throw Error('파일을 읽지 못했어요. 받은 데이터 파일(.json)이 맞는지 확인해 주세요.'); }
  if (j?.format !== format || !Array.isArray(j.docs) || !Array.isArray(j.images)) throw Error(format === 'trip-pack' ? '이 앱의 데이터 파일이 아니에요.' : '이 앱의 백업 파일이 아니에요.');
  const docs = new Map(); for (const d of j.docs) { const [c, id, x] = str(d?.path).split('/'); if (COLS.includes(c) && /^[\w-]{1,80}$/.test(id) && !x && d.path !== 'meta/images' && d.data && typeof d.data === 'object' && !Array.isArray(d.data)) docs.set(d.path, cleanDoc(d.data)); }
  if (docs.size > 5000 || j.images.length > 300) throw Error('파일이 너무 커요.');
  for (const d of docs.values()) if (JSON.stringify(d).length > 3e5) throw Error('파일 안에 너무 큰 항목이 있어요.');
  const images = j.images.filter(i => okPic(i?.id) && /^image\/(jpeg|png|webp)$/.test(i.type) && typeof i.data === 'string' && i.data.length < 1e6 && /^[A-Za-z0-9+/]+=*$/.test(i.data));
  if (![...docs.keys()].some(k => k.startsWith('days/'))) throw Error('파일 안에 일정이 없어요.');
  return { docs, images, board: j.board && typeof j.board === 'object' ? { flights: Object.fromEntries((Array.isArray(j.board.flights) ? j.board.flights : []).slice(0, 30).map(x => [str(x?.id), x])), pax: Object.fromEntries((Array.isArray(j.board.pax) ? j.board.pax : []).slice(0, 30).map(x => [str(x?.id), x])) } : {} };
}
const canon = d => JSON.stringify(Object.keys(d).filter(k => d[k] !== '' && d[k] !== false && d[k] != null && !(Array.isArray(d[k]) && !d[k].length)).sort().map(k => [k, d[k]]));
const slowOk = (p, ms = 45000) => Promise.race([p, wait(ms).then(() => { throw Error('slow'); })]);
async function applyPack({ docs, images }, note, add) { // add: 없는 것만 넣고, 이미 있는 것은 건드리지 않는다
  if (navigator.onLine === false || !isLive()) throw Error('인터넷에 연결된 상태에서 해 주세요.');
  const ops = [], names = server.meta.get('images')?.names || {}, todo = images.filter(i => names[i.id] !== str(i.hash)), before = new Map();
  const cur0 = server.meta.get('trip'), keepL = {}; for (const k of ['mymaps', 'savedList']) if (cur0?.[k]) keepL[k] = cur0[k];
  docs = new Map(docs); if (docs.has('meta/trip')) docs.set('meta/trip', { ...docs.get('meta/trip'), ...keepL });
  for (const c of COLS) if (c !== 'saved' && c !== 'folders') for (const [id, d] of server[c]) { const p = `${c}/${id}`; if (p === 'meta/images') continue; before.set(p, d); if (!add && !docs.has(p)) ops.push([p, null]); }
  for (const [p, data] of docs) { const was = before.get(p); if (!was || (!add && canon(was) !== canon(data))) ops.push([p, data]); }
  const cfg = docs.get('meta/config'), t0 = trips.get(cur), sum = tripSummary(docs.get('meta/trip')?.title, [...docs].filter(([p]) => p.startsWith('days/')).map(x => x[1]), cfg?.cities, { createdAt: num(t0?.createdAt) || Date.now(), archived: !!t0?.archived });
  if (!t0) ops.push(['', sum]); else if (Object.keys(sum).some(k => JSON.stringify(t0[k]) !== JSON.stringify(sum[k]))) ops.push(['', sum, 'update']); // 항공편과 탑승객 칸은 그대로
  const total = ops.length + todo.length; busyReset = true; draw();
  try {
    if (ops.length) await slowOk(Store.commit(ops, n => note(n, total)));
    const done = { ...names }; let k = 0;
    for (const im of todo) { await slowOk(Store.saveImage(im), 90000); done[im.id] = str(im.hash); note(ops.length + ++k, total); if (k % 8 === 0 || k === todo.length) await slowOk(Store.commit([['meta/images', { names: { ...done } }]], () => {})); }
  } finally { busyReset = null; draw(); }
  return { total, before };
}
let packed = null;
async function runPack(pack, okText) {
  const say = t => { const e = $('#rs'); if (e) e.textContent = t; }, bar = $('#sheet .bar'); if (bar) bar.hidden = true;
  try {
    say('준비하는 중'); for (let i = 0; Store.pending() && i < 50; i++) await wait(200);
    const { total, before } = await applyPack(pack, (a, b) => { say(`${b}개 중 ${a}개 저장`); const p = $('#rp'); if (p) { p.hidden = false; p.max = b; p.value = a; } });
    if (S) closeSheet(true); fetched = false; draw();
    toast(total ? okText : '이미 처음 일정과 같아요.', total && before.size ? '되돌리기 취소' : '', () => { openReset(); runPack({ docs: before, images: [] }, '고친 일정을 복구했어요.'); });
  } catch (e) {
    say(e?.code === 'permission-denied' ? '이 계정에는 권한이 없어요.' : e?.code === 'resource-exhausted' ? '오늘 무료 사용량을 다 썼어요. 내일 다시 해 주세요.' : e?.message === 'slow' ? '저장이 오래 걸려 멈췄어요. 인터넷을 확인하고 다시 해 주세요. 이미 저장된 것은 건너뜁니다.' : /[가-힣]/.test(e?.message) ? e.message : '끝까지 저장하지 못했어요. 다시 해 주세요. 이미 저장된 것은 건너뜁니다.');
    if (bar) bar.hidden = false;
  }
}
async function pickPack(input) {
  const f = input.files?.[0]; if (!f) return; const say = t => { const e = $('#rs'); if (e) e.textContent = t; };
  try { packed = await readPack(f); if (input.id === 'pack') return void runPack(packed, '일정을 불러왔어요.'); say(`‘${f.name}’ 확인 완료. 항목 ${packed.docs.size}개, 사진 ${packed.images.length}장이에요.`); $('[data-act=reset-go]').disabled = false; }
  catch (e) { packed = null; say(e.message); const b = $('[data-act=reset-go]'); if (b) b.disabled = true; } finally { input.value = ''; }
}

// ---------- 파일 저장 ----------
let lastUrl = '';
function saveFile(name, data, type, box) { // 바로 받고, 막히면 누를 수 있는 링크도 남긴다
  URL.revokeObjectURL(lastUrl); lastUrl = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a'); a.href = lastUrl; a.download = name; a.className = 'btn'; a.textContent = `${name} 받기`; a.target = '_blank'; a.rel = 'noopener';
  box.replaceChildren(a); a.click();
}

// ---------- PDF ----------
let pdfBusy = false, pdfOpt = 'all';
const loadJs = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(Error('script')); }; document.head.append(s); });
function openPdf() {
  dialog('PDF 저장', `<p>지금 화면의 일정 그대로 A4 가로 PDF를 만듭니다.</p>
<div class="f" role="radiogroup" aria-label="넣을 내용" style="display:grid;gap:8px"><label class="opt"><input type="radio" name="po" id="po-all" value="all" ${pdfOpt === 'all' ? 'checked' : ''}><div>지도·자료 포함<span>일정, 숙소, 체크리스트, 요금·이동, 명소 표, 지도 전부</span></div></label><label class="opt"><input type="radio" name="po" id="po-plan" value="plan" ${pdfOpt === 'plan' ? 'checked' : ''}><div>일정만<span>한눈에 보기, 날짜별 일정, 숙소, 체크리스트</span></div></label></div>
<p id="ps" role="status"></p><progress id="pp" max="1" value="0" hidden></progress><div id="pf"></div><button class="dark-btn" id="pgo" data-act="pdf-go">PDF 만들기</button>`, 'pdf');
}
async function makePdf() {
  if (pdfBusy) return; pdfBusy = true; const go = $('#pgo'); go.disabled = true;
  const say = (t, v) => { const p = $('#ps'), b = $('#pp'); if (!p) return; p.textContent = t; if (b) { b.hidden = v == null; b.value = v || 0; } };
  try {
    say('준비하는 중', 0.02); $('#pf').replaceChildren();
    const lib = u => loadJs(u).catch(() => { throw Object.assign(Error('lib'), { msg: 'PDF 도구를 불러오지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.' }); });
    if (!window.jspdf) await lib('jspdf.umd.min.js');
    if (!window.TripPDF) await lib('pdf.js');
    const blob = await TripPDF.build(snapshotData(), { maps: pdfOpt === 'all', image: pdfImage }, say);
    if (!$('#pf')) return; saveFile(tripName() + '.pdf', blob, 'application/pdf', $('#pf')); say('다 만들었어요. 저장이 시작되지 않으면 아래를 눌러 주세요.'); $('#pgo').textContent = '다시 만들기';
  } catch (e) {
    if (!e?.msg) console.error(e); say(e?.msg || 'PDF를 만들지 못했어요. 다시 눌러 주세요.'); if ($('#pgo')) $('#pgo').textContent = '다시 만들기';
  } finally { pdfBusy = false; if ($('#pgo')) $('#pgo').disabled = false; }
}

// ---------- 구글 내 지도용 파일 ----------
function openCsv() {
  const { rows, skipped } = mapRows(days(), list('items'), list('lodging'), savedList(), server.folders), cur = str(one('meta/trip')?.mymaps);
  dialog('구글 내 지도', `<p>일정에 적힌 장소 <strong>${rows.length}곳</strong>을 구글 ‘내 지도’에 한 번에 올려 핀으로 볼 수 있어요. 같은 장소는 한 줄로 합치고 날짜를 모아 적어요.</p>${skipped ? `<p>공유 링크만 붙여 넣은 ${skipped}곳은 이름을 알 수 없어 뺐어요. 장소 이름을 함께 적으면 들어갑니다.</p>` : ''}
<button class="dark-btn" id="cgo" data-act="csv-go" ${rows.length ? '' : 'disabled'}>구글 내 지도용 파일 저장</button><div id="cf"></div><p id="cs" role="status"></p>
<div><h3>올리는 방법</h3><ol style="list-style:decimal;padding-left:20px"><li>PC에서 <a href="https://www.google.com/mymaps" target="_blank" rel="noopener noreferrer">google.com/mymaps</a>를 열고 새 지도를 만들어요.</li><li>‘가져오기’에서 저장한 파일을 선택해요.</li><li>위치 열은 ‘위치’, 제목 열은 ‘이름’을 골라요.</li></ol></div>
<div class="f"><label for="mym">이 페이지에서 보기 (선택)</label><input type="text" id="mym" inputmode="url" maxlength="600" value="${esc(cur)}" placeholder="https://www.google.com/maps/d/..." autocomplete="off" ${canEdit() ? '' : 'disabled'}><p class="mut" id="mys" role="status" style="margin-top:6px">내 지도의 주소를 붙여 넣으면 핀이 모두 있는 지도가 여기에 보여요. 그러려면 내 지도를 ‘공개’로 바꿔야 해서, 링크를 모르는 사람도 볼 수 있게 됩니다. 원하지 않으면 비워 두세요.</p></div>
<p class="mut">파일은 지금 일정 기준이에요. 나중에 일정을 고치면 다시 저장해 올려 주세요.</p>`, 'csv');
}
function saveMine(v) {
  v = v.trim(); const cur = str(one('meta/trip')?.mymaps), st = $('#mys');
  if (v && !myMapsEmbed(v)) { st.textContent = '내 지도 링크가 아니에요. https://www.google.com/maps/d/ 로 시작하고 mid= 가 들어 있는 주소를 붙여 넣어 주세요.'; return; }
  if (v !== cur) put('meta/trip', one('meta/trip') ? 'update' : 'set', { mymaps: v }); st.textContent = v ? '연결했어요. 일정과 지도·자료 화면에서 볼 수 있어요.' : '연결을 뺐어요.';
}
function saveCsv() {
  const { rows } = mapRows(days(), list('items'), list('lodging'), savedList(), server.folders);
  saveFile(`${tripName()} 구글 내 지도.csv`, toCsv(rows), 'text/csv;charset=utf-8', $('#cf')); $('#cs').textContent = '저장이 시작되지 않으면 위 링크를 눌러 주세요.';
}

// ---------- 지도 크게 보기 ----------
let Z = null;
async function openZoom(i) {
  const m = one('maps/' + i), el = $('#zoom'); if (!m) return;
  const r = await Store.image(i); if (!r) return toast('사진을 불러오지 못했어요. 인터넷을 확인해 주세요.');
  m.w = num(m.w) || 4; m.h = num(m.h) || 3;
  el.innerHTML = `<div class="hd"><b>${esc(m.title)} </b>${canEdit() ? `<button class="ic" data-act="z-edit" aria-label="제목 수정">${ic('edit')}</button>` : ''}<button class="ic" data-act="z-" aria-label="작게">${ic('minus')}</button><button class="ic" data-act="z+" aria-label="크게">${ic('plus')}</button><button class="ic" data-act="z-close" aria-label="닫기">${ic('x')}</button></div><div id="stage"><img src="${r.url}" alt="${esc(m.title)}" draggable="false"></div>`;
  if (!el.open) el.showModal();
  const st = $('#stage'), im = $('img', st), P = new Map(); Z = { i, k: 1, x: 0, y: 0 }; let base = 1, last = 0;
  const size = () => { base = Math.min(st.clientWidth / m.w, st.clientHeight / m.h); im.style.width = m.w * base + 'px'; im.style.height = m.h * base + 'px'; };
  const put = () => { const w = m.w * base * Z.k, h = m.h * base * Z.k, W = st.clientWidth, H = st.clientHeight; Z.x = w <= W ? (W - w) / 2 : Math.min(0, Math.max(W - w, Z.x)); Z.y = h <= H ? (H - h) / 2 : Math.min(0, Math.max(H - h, Z.y)); im.style.transform = `translate(${Z.x}px,${Z.y}px) scale(${Z.k})`; };
  Z.by = (f, cx = st.clientWidth / 2, cy = st.clientHeight / 2) => { const k = Math.min(10, Math.max(1, Z.k * f)); f = k / Z.k; Z.x = cx - (cx - Z.x) * f; Z.y = cy - (cy - Z.y) * f; Z.k = k; put(); };
  size(); put(); Z.ro = new ResizeObserver(() => { size(); put(); }); Z.ro.observe(st);
  const at = e => { const r = st.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  st.onpointerdown = e => { st.setPointerCapture(e.pointerId); P.set(e.pointerId, at(e)); if (P.size === 1) { const [x, y] = at(e); if (e.timeStamp - last < 300) { Z.by(Z.k > 1.5 ? 0.01 : 3, x, y); last = 0; } else last = e.timeStamp; } };
  st.onpointermove = e => {
    if (!P.has(e.pointerId)) return; const q = at(e), o = P.get(e.pointerId);
    if (P.size === 1) { Z.x += q[0] - o[0]; Z.y += q[1] - o[1]; P.set(e.pointerId, q); put(); }
    else if (P.size === 2) { const b = [...P.entries()].find(([k]) => k !== e.pointerId)[1], d0 = Math.hypot(o[0] - b[0], o[1] - b[1]), d1 = Math.hypot(q[0] - b[0], q[1] - b[1]); P.set(e.pointerId, q); Z.x += (q[0] - o[0]) / 2; Z.y += (q[1] - o[1]) / 2; if (d0 > 5) Z.by(d1 / d0, (q[0] + b[0]) / 2, (q[1] + b[1]) / 2); last = 0; }
  };
  st.onpointerup = st.onpointercancel = e => P.delete(e.pointerId);
  st.addEventListener('wheel', e => { e.preventDefault(); Z.by(Math.exp(-e.deltaY / 400), ...at(e)); }, { passive: false });
}

// ---------- 누르기 ----------
const ACT = {
  view: b => go(b.dataset.v), day: b => go('plan', b.dataset.d), jump: b => $('#' + b.dataset.to).scrollIntoView(),
  sort: () => { U.sort = !U.sort; render(); },
  edit: b => { if (canEdit()) openSheet(b.dataset.p); },
  add: b => {
    if (!canEdit()) return; const c = b.dataset.c, L = c === 'rows' ? rowsOf(b.dataset.table) : c === 'checks' ? list('checks', x => x.group === b.dataset.group) : c === 'lodging' ? list('lodging') : [];
    openSheet(`${c}/${newId('n')}`, { items: { day: b.dataset.day }, rows: { table: b.dataset.table, order: orderAt(L, L.length) }, checks: { group: b.dataset.group, order: orderAt(L, L.length), done: false }, lodging: { city: cityKeys()[0] || '', order: orderAt(L, L.length) } }[c]);
  },
  up: b => shift(b.dataset.p, -1), down: b => shift(b.dataset.p, 1), del: b => del(b.dataset.p),
  bytime: () => { commit(); const d = one(S.path), L = itemsOf(d.day).filter(x => x.id !== d.id); put(S.path, 'update', { order: orderAt(L, slotFor(L, d.time)) }); toast('시각 순서에 맞춰 옮겼어요.'); },
  plx: b => { const r = b.closest('.pl'), h = $('#pls'); r.remove(); if (!h.lastElementChild || $('input', h.lastElementChild).value) h.append(placeRow('')); S.dirty.places = readPlaces(); commit(); },
  close: () => closeSheet(), more: openMore, reset: () => { if (canEdit() && cur === 'main') openReset(); }, 'reset-go': () => packed && runPack(packed, '처음 일정으로 되돌렸어요.'),
  pdf: openPdf, 'pdf-go': makePdf,
  csv: openCsv, 'csv-go': saveCsv,
  home: () => (X ? xLeave() : goHome()), explore: () => xOpen(''), xcity: b => xOpen(b.dataset.x, b.dataset.day), xretry: () => { XF = null; X && xDraw(); }, 'x-go': xAdd, 'x-open': () => { const a = S.a; needOpen(() => xReady(a)); }, 'x-new': () => { const a = S.a; closeSheet(true); xTrip({ id: a.city, name: a.cityKo }); },
  trip: b => { openTrip(b.dataset.t); go('plan'); }, arc: () => { U.arc = !U.arc; render(); }, tnew: b => openNewTrip(b?.dataset.who || 'mine'), mnew: () => openNewTrip('mine'), tedit: () => { if (canEdit()) openTripForm(); }, tsave: saveTrip, tnext: () => stepNext(), tskip: () => stepNext(true), tback: () => { S.step--; paintStep(); }, bk: () => openBk(),
  fbadd: () => { if ($$('#fbs .fbox').length >= 20) return; $('#fbs').insertAdjacentHTML('beforeend', flyBox('항공편', {}, 1)); bkHint(whoNow() !== 'mine'); $('#fbs .fbox:last-child input').focus(); }, fbx: b => b.closest('.fbox').remove(), pxadd: b => { if ($$('#pxs .pxf').length >= 20) return; b.insertAdjacentHTML('beforebegin', paxBox({}, '같이 가는 사람', 1)); const x = b.previousElementSibling; paxPaint(x); $('input', x).focus(); }, pxx: b => b.closest('.pxf').remove(),
  ztog: b => { const x = b.closest('.pxf'); x.dataset.open = x.dataset.open === '1' ? '' : '1'; paxPaint(x); }, zpick: b => { const x = b.closest('.pxf'); x.dataset.animal = b.dataset.a; x.dataset.open = x.dataset.by = ''; wipeBirth(x); paxPaint(x); $('.tk-a', x).focus(); },
  me: async () => { if (navigator.onLine === false) return toast('인터넷에 연결된 상태에서 해 주세요.'); await loadMe(); if (me === undefined) return toast('내 정보를 불러오지 못했어요. 잠시 뒤 다시 해 주세요.'); openMe(); }, 'me-go': meGo, 'me-del': meDel, flys: b => openFlys(b.dataset.t), paxs: async b => { await loadMe(); openPax(b.dataset.t); }, fly: b => openFly(b.dataset.t, b.dataset.f), 'fly-edit': b => { if (canBoard(b.dataset.t)) openFlyEdit(b.dataset.t, b.dataset.f); else toast('지금은 고칠 수 없어요. 인터넷을 확인해 주세요.'); }, 'fly-go': flyGo, 'fly-del': flyDel,
  'ref-copy': async () => { try { await navigator.clipboard.writeText($('#fref').textContent); $('#fm').textContent = '예약번호를 복사했어요.'; } catch { getSelection().selectAllChildren($('#fref')); $('#fm').textContent = '자동 복사가 막혔어요. 골라 둔 번호를 길게 눌러 복사해 주세요.'; } },
  'pax-me': b => { addMe(b.dataset.t); openPax(b.dataset.t); }, 'pax-edit': b => openPaxEdit(b.dataset.t, b.dataset.p), 'pax-go': paxGo, 'pax-del': () => { putBoard(S.t, 'pax', S.pid, null); closeSheet(true); toast('탑승권에서 뺐어요.'); }, 'pax-out': b => { putBoard(b.dataset.t, 'pax', b.dataset.p, null); closeSheet(true); toast('탑승권에서 내 이름을 뺐어요.'); },
  'pw-set': () => openSetup(), 'pw-make': makePw, 'pw-ask': () => openUnlock(), 'pw-open': unlockGo, 'pw-forgot': () => openForgot(S?.then), 'pw-recover': recoverGo, 'pw-chg': openChange, 'pw-change': changeGo, 'pw-rc': openRecode, 'pw-recode': recodeGo, 'pw-wipe': openWipe, 'wipe-go': wipeGo, lock: () => { mineOf()?.ensure(); openLock(); }, 'lock-now': lockNow, 'rc-go': b => S.go(b), 'rc-copy': async () => { try { await navigator.clipboard.writeText($('#rcode').textContent); pwSay('복사했어요. 나만 보는 곳에 붙여 넣어 주세요.'); } catch { getSelection().selectAllChildren($('#rcode')); pwSay('자동 복사가 막혔어요. 코드를 직접 적어 주세요.'); } },
  invh: inviteHome, people: b => openPeople(b.dataset.t), 'rl-copy': roomCopy, 'rl-share': async () => { try { await navigator.share({ title: APP, text: roomText(roomLinkNow) }); } catch (e) { if (e?.name !== 'AbortError') roomCopy(); } }, 'rl-new': b => roomAct(b, () => Store.renewLink(S.t), '새 링크로 바꿨어요. 전에 보낸 링크로는 들어올 수 없어요.'), 'rm-out': b => askOut(b.dataset.u), 'rm-out-go': outGo, 'rm-leave': askLeave, 'rm-leave-go': leaveGo, 'room-join': roomJoin, 'room-no': () => { Store.holdRoom(null); closeSheet(true); },
  merge: openMerge, 'mg-next': mergeNext, 'mg-go': mergeGo, 'mg-back': openMerge, 'mg-undo': () => { closeSheet(true); mergeUndo(); }, 'place-open': () => { const sh = share; S.share = false; openUnlock(() => openPlace(sh)); }, tarc: archiveTrip, tdel: openDelete, 'tdel-go': deleteTrip,
  cradd: () => { const L = readRows(), z = L[L.length - 1]; $('#crs').insertAdjacentHTML('beforeend', cityRow({ name: '', start: z?.end || $('#tstart').value, end: $('#tend').value, color: PALETTE.find(c => !L.some(x => x.color === c)) || PALETTE[L.length % PALETTE.length] }, rowNo++)); $('#crs .cr:last-child .cn').focus(); },
  crx: b => { b.closest('.cr').remove(); }, backup: saveBackup, mv: b => openMove(b.dataset.s), 'mv-go': moveSaved, invite: openInvite, icopy: copyInvite,
  ishare: async () => { try { await navigator.share({ title: APP, text: inviteText() }); } catch (e) { if (e?.name !== 'AbortError') copyInvite(); } },
  addt: b => { if (!canEdit()) return; const L = list('tables'); openSheet('tables/' + newId('t'), { view: b.dataset.v, city: b.dataset.c || '', cols: ['항목', '내용'], order: orderAt(L, L.length) }); },
  'z-edit': () => { const i = Z.i; $('#zoom').close(); if (canEdit()) openSheet('maps/' + i); },
  sfold: b => { const i = b.dataset.f; if (i === '*') F.on.clear(); else F.on.has(i) ? F.on.delete(i) : F.on.add(i); F.more = 60; F.pin = ''; if (U.view === 'plan') U.map = F.on.size ? 'pins' : U.map; render(); }, smore: () => { F.more += 100; render(); }, ssel: () => { F.sel = F.sel ? null : new Set(); render(); }, sall: () => { for (const s of savedView()) F.sel.add(s.id); render(); }, sfmove: () => pickedDialog('folder'), sdplan: () => pickedDialog('day'), 'pks-go': pickedGo,
  fadd: () => { if (canEdit()) addFolder(); }, pimp: () => { if (canEdit()) openImport(); }, 'pimp-go': runPlaces, 'pimp-undo': undoPlaces,
  padd: () => { if (canEdit()) openPlace(); }, psave: savePlace, stog: () => { U.saved = !U.saved; F.sel = null; render(); }, howto: () => dialog('구글지도에서 보내기', howTo(), 'howto'),
  sshow: b => {
    const s = one('saved/' + b.dataset.s); if (!s) return;
    if (okLL(s) && navigator.onLine !== false) { F.pin = s.id; F.focus = true; U.smap = null; if (U.view === 'plan') { U.map = 'pins'; if (!F.on.size) F.on.add(folderOf(s)); } render(); $('#pinmap')?.scrollIntoView({ block: 'center' }); return; }
    const m = { q: savedQ(s), label: str(s.name) || str(s.addr) };
    if (U.view === 'plan') { U.map = m; render(); $('#daymap').scrollIntoView({ block: innerWidth < 900 ? 'start' : 'nearest' }); } else { U.smap = m; render(); $('#m-saved .m').scrollIntoView(); }
  },
  splan: b => { if (canEdit()) openPlan(b.dataset.s); }, 'splan-go': planPlace, slist: () => { if (canEdit()) openList(); },
  'slist-go': () => { const v = $('#slurl').value.trim(), u = okMapUrl(v); if (v && !u) { $('#slm').textContent = '구글지도 링크가 아니에요. maps.app.goo.gl 또는 google.com/maps 주소를 붙여 넣어 주세요.'; return; } put('meta/trip', one('meta/trip') ? 'update' : 'set', { savedList: u }); closeSheet(true); toast(u ? '목록 링크를 저장했어요.' : '목록 링크를 뺐어요.'); },
  install: async () => { const p = install; install = null; if (!p) return; await p.prompt(); closeSheet(true); },
  show: b => { const it = one('items/' + b.dataset.p), p = placesOf(it)[+b.dataset.i]; if (!p) return; U.map = { q: placeQ(p, one('days/' + it.day)?.city), label: placeLabel(p), item: it.id }; render(); const m = $('#daymap'); m.scrollIntoView({ block: innerWidth < 900 ? 'start' : 'nearest' }); $('button', m)?.focus({ preventScroll: true }); },
  geo: () => { if (canEdit() && !G) openGeo(); }, 'geo-go': () => startGeo(!!$('#gforce')?.checked), 'geo-pause': () => { if (G) { G.pause = !G.pause; draw(); } }, 'geo-stop': () => { if (G) { G.stop = 'user'; draw(); } }, 'geo-yes': b => geoAnswer(b.dataset.s, true), 'geo-no': b => geoAnswer(b.dataset.s, false),
  'pk-trip': openPrep, 'pk-go': runPrep, 'pk-places': () => { if (!PK.memo || !canEdit()) return; openImport(); showPlaces(PK.memo); },
  pins: () => { U.map = 'pins'; F.pin = ''; render(); }, pinx: () => { F.pin = ''; render(); }, noloc: () => { F.noloc = !F.noloc; F.more = 60; render(); }, locate: b => openLocate(b.dataset.s), lfind: findLoc, lpick: b => { const x = S.res?.[+b.dataset.i]; if (x) { setLoc(x.ll, true); $('#lm').textContent = `‘${x.name}’ 자리예요. 맞으면 저장해 주세요.`; } }, lsave: saveLoc,
  srow: b => { const i = savedView(U.view === 'plan' ? one('days/' + U.day)?.city : '').findIndex(s => s.id === b.dataset.s); if (U.view === 'plan') U.saved = true; if (i >= F.more) F.more = i + 20; render(); $('.sp.cur')?.scrollIntoView({ block: 'center' }); },
  gmap: b => { gmOk.add(b.dataset.src); render(); }, route: () => { U.map = null; render(); }, mine: () => { U.map = 'mine'; render(); },
  back: () => { const id = U.map?.item, l = [...$('#timeline').children].find(x => x._k === id); l?.scrollIntoView({ block: 'center' }); $('.pin', l)?.focus({ preventScroll: true }); },
  login: async () => {
    history.replaceState(null, '', location.pathname + location.search); // 로그인 창으로 주소의 코드가 넘어가지 않게
    gateMsg = ''; try { await Store.signIn(); } catch (e) {
      gateMsg = { 'auth/popup-blocked': '로그인 창이 막혔어요. 브라우저에서 팝업을 허용하고 다시 눌러 주세요.', 'auth/popup-closed-by-user': '로그인 창이 닫혔어요. 다시 눌러 주세요.', 'auth/cancelled-popup-request': '', 'auth/unauthorized-domain': '이 주소가 Firebase의 승인된 도메인에 없어요. 설정방법 문서의 1번을 봐 주세요.', 'auth/operation-not-allowed': 'Firebase에서 Google 로그인이 켜져 있지 않아요. 설정방법 문서의 1번을 봐 주세요.', 'auth/network-request-failed': '인터넷 연결을 확인하고 다시 눌러 주세요.', 'auth/internal-error': '구글 로그인 창을 불러오지 못했어요. 인터넷과 광고 차단 설정을 확인하고 다시 눌러 주세요.', 'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'config.js의 apiKey 값이 맞지 않아요. 설정방법 문서를 봐 주세요.' }[e?.code] ?? `로그인하지 못했어요. 크롬이나 사파리에서 다시 해 주세요. (${str(e?.code) || '오류'})`;
      render();
    }
  },
  switch: async () => { try { await Store.signOut(phase === 'rjoin'); } catch {} location.reload(); },
  logout: async () => { if (Store.pending()) { $('#lo').textContent = '아직 저장되지 않은 내용이 있어요. 인터넷에 연결되어 저장된 뒤 다시 눌러 주세요.'; return; } setShare(null); await ACT.switch(); },
  retry: () => Store.retry(),
  join: () => { const v = $('#jcode').value; if (Store.knock(v)) return; if (CLOSED && Store.codeOf(v)) { gateMsg = OLDLINK; return render(); } if (CLOSED || !Store.join(v)) { gateMsg = '초대 링크나 코드가 아니에요. 받은 링크를 통째로 붙여 넣어 주세요.'; render(); } }, reload: () => location.reload(),
  copy: async b => { try { await navigator.clipboard.writeText(shareUrl()); b.textContent = '복사했어요'; } catch { gateMsg = shareUrl(); render(); } },
  zoom: b => openZoom(b.dataset.i), 'z+': () => Z.by(1.6), 'z-': () => Z.by(1 / 1.6), 'z-close': () => $('#zoom').close(),
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b || b.disabled || ['tick', 'pack', 'rpack', 'bpack', 'upimg', 'ppack', 'spick', 'pwsee', 'rcok', 'mgx'].includes(b.dataset.act)) return; ACT[b.dataset.act]?.(b); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.act === 'tick') { if (canEdit()) put(t.dataset.p, 'update', { done: t.checked }); else t.checked = !t.checked; }
  if (t.dataset.act === 'pack' || t.dataset.act === 'rpack') pickPack(t);
  if (t.dataset.act === 'ppack') pickPlaces(t);
  if (t.dataset.act === 'spick' && F.sel) { t.checked ? F.sel.add(t.dataset.s) : F.sel.delete(t.dataset.s); draw(); }
  if (t.id === 'scity') { F.city = t.value; F.more = 60; render(); }
  if (t.dataset.act === 'bpack') importBackup(t);
  if (t.dataset.act === 'pwsee') for (const x of $$('[id^=pw]')) if (/^pw\d$/.test(x.id)) x.type = t.checked ? 'text' : 'password';
  if (t.dataset.act === 'rcok') $('#rcgo').disabled = !t.checked;
  if (t.name === 'who') whoPaint(); if (t.name === 'mgto') { $('#mgnf').hidden = t.value !== 'new'; }
  if (t.dataset.act === 'mgx' && S?.M) { S.M.rows[+t.dataset.i].on = t.checked; mergeCount(S.M); }
  if ('mgday' in t.dataset && S?.M) { S.M.dayTo[t.dataset.mgday] = t.value; mergeRows(S.M); $(`#${t.id}`)?.focus(); }
  if (t.dataset.act === 'upimg') addImage(t);
  if (t.id === 'mym') saveMine(t.value);
  if (t.name === 'po') { pdfOpt = t.value; if (!pdfBusy) { $('#pgo').textContent = 'PDF 만들기'; $('#ps').textContent = ''; } }
});
document.addEventListener('input', e => { if (!S && e.target.dataset.n === 'bd') birthIn(e.target); if (e.target.id === 'sq') { F.q = e.target.value; F.more = 60; draw(); } });
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-act]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Enter' && e.target.id === 'jcode' && !e.isComposing) ACT.join();
  if (e.key === 'Enter' && /^(pw\d|rc0)$/.test(e.target.id) && !e.isComposing) { e.preventDefault(); $('#sheet .dark-btn:not([disabled])')?.click(); }
  if (e.key === 'Enter' && e.target.matches('#sheet input[type=text]')) { e.preventDefault(); if (!e.isComposing) commit(); }
});
$('#sheet').addEventListener('input', onInput);
$('#sheet').addEventListener('submit', e => e.preventDefault());
$('#sheet').addEventListener('focusout', () => { if (S?.mode === 'edit') commit(); });
$('#sheet').addEventListener('cancel', e => { e.preventDefault(); if (!busyReset) closeSheet(); });
$('#sheet').addEventListener('click', e => { if (e.target === $('#sheet') && !busyReset) { const r = $('#sheet').getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) closeSheet(); } });
$('#zoom').addEventListener('close', () => { Z?.ro?.disconnect(); Z = null; document.body.append($('#toast')); $('#zoom').textContent = ''; });

const waitSlow = () => { slow = false; clearTimeout(slowT); slowT = setTimeout(() => { slow = !(cur ? isLive() : homeLive()); if (slow) ensureMain(); draw(); }, 10000); };

// ---------- 시작 ----------
takeShare(); takeCode(); readHash(); render();
Store.start({
  state(p, x = {}) {
    if (p !== 'in' || phase !== 'in') { got.clear(); live.clear(); wasLive = false; tripsLive = tripsGot = false; if (p !== 'in') { trips = new Map(); rooms = new Map(); roomsLive = roomsGot = false; me = undefined; lastMerge = null; xDone.clear(); ghost = null; probed = ''; for (const c of COLS) server[c] = new Map(); } }
    phase = p; if (p !== 'rjoin') joinHtml = ''; legacy = !!x.legacy; email = str(x.email); gateMsg = x.bad === 'old' ? OLDLINK : x.bad ? '초대 코드가 맞지 않아요. 링크를 다시 확인해 주세요.' : ''; saveErr = ''; slow = false; clearTimeout(slowT);
    if (p === 'in') waitSlow();
    render(); if (p === 'in') { if (Store.door() && !joining) openJoin(); if (cur === 'main') loadMe(); }
  },
  trips: (m, c) => { if (!c) wasList = true; gotTrips(m, c); },
  data(c, m, fromCache) {
    server[c] = m; got.add(c); fromCache ? live.delete(c) : live.add(c);
    if (isLive()) { wasLive = true; slow = false; clearTimeout(slowT); }
    draw();
  },
  fail: failed, pending: () => draw(), mine: mineChanged, rooms: gotRooms, gone: roomGone, oldLink: () => toast(OLDLINK),
});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
