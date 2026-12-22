// 화면 + 공동 편집. 일정 내용은 전부 Firestore에 있고, 문서 하나 = 항목 하나.
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ic = (n, c = '') => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const U = { view: 'plan', day: '', sort: false, map: null, smap: null, saved: false };  // 화면 상태. map: null(기본) | {q,label,item} | 'mine'
const server = Object.fromEntries(COLS.map(c => [c, new Map()]));
const live = new Set(), got = new Set();                      // 서버 확인을 마친 / 한 번이라도 받은 모음
let phase = 'boot', email = '', gateMsg = '', wasLive = false, slow = false, saveErr = '', busyReset = null, slowT = 0;

// ---------- 데이터 ----------
const isLive = () => live.size === COLS.length;
const hasData = () => server.days.size > 0;
const isOff = () => navigator.onLine === false || (wasLive && !isLive());
const canEdit = () => phase === 'in' && !busyReset && got.size === COLS.length && (isLive() || hasData());
function put(path, op, data) {
  if (!canEdit()) return;
  const [c, id] = path.split('/'), m = server[c] = new Map(server[c]);   // 화면에 먼저 반영하고 보낸다
  if (op === 'delete') m.delete(id); else m.set(id, op === 'set' ? data : { ...m.get(id), ...data });
  saveErr = ''; Store.write(path, op, data); draw();
}
const lastSeen = new Map();
function failed(path, op, data, code) {
  const [c, id] = path.split('/');
  if (code === 'not-found' && op === 'update') {
    const full = { ...lastSeen.get(path), ...data };
    if (S?.path === path) closeSheet(true);
    toast('다른 사람이 지운 항목이라 저장하지 못했어요.', '다시 살리기', () => put(path, 'set', full));
  } else if (code === 'permission-denied') { saveErr = '이 계정에는 권한이 없어 저장하지 못했어요.'; toast(saveErr); }
  else { saveErr = code === 'resource-exhausted' ? '오늘 무료 사용량을 다 써서 저장하지 못했어요. 내일 다시 해 주세요.' : '저장하지 못했어요. 다시 고쳐 주세요.'; toast(saveErr); }
  console.warn('write', c, id, code); draw();
}
const all = c => server[c];
const list = (c, f) => { const o = []; for (const [id, d] of all(c)) { const x = { ...d, id }; if (!f || f(x)) o.push(x); } return o.sort(byOrder); };
const one = path => { const [c, id] = path.split('/'); const d = all(c).get(id); return d ? { ...d, id } : null; };
const days = () => list('days').sort((a, b) => (str(a.date) < str(b.date) ? -1 : str(a.date) > str(b.date) ? 1 : byOrder(a, b)));
const itemsOf = d => list('items', x => x.day === d);
const rowsOf = t => list('rows', x => x.table === t);
const mapDocs = () => list('maps', x => okPic(x.id));
const savedList = () => list('saved').sort((a, b) => num(b.addedAt) - num(a.addedAt) || (a.id < b.id ? -1 : 1));
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const snapshotData = () => ({
  meta: one('meta/trip') || {}, days: days(), items: list('items'), lodging: list('lodging'), tables: list('tables'), rows: list('rows'), checks: list('checks'), maps: mapDocs(),
});
const tripName = () => { const y = str(days()[0]?.date).slice(0, 4), t = str(one('meta/trip')?.title).replace(/[\\/:*?"<>|\u0000-\u001f\ud800-\udfff]/g, ' ').replace(/ +/g, ' ').trim().slice(0, 60).trim() || '여행 일정표'; return /^\d{4}$/.test(y) && !t.includes(y) ? `${t} ${y}` : t; };

// ---------- 상태 표시 ----------
function status() {
  const el = $('#state'), pend = phase === 'in' && Store.pending(); let s, t;
  document.body.classList.toggle('gate', phase !== 'in');
  if (saveErr) [s, t] = ['err', '저장 못 함'];
  else if (isOff()) [s, t] = ['off', pend ? '오프라인 · 저장 대기' : '오프라인'];
  else if (!isLive()) [s, t] = slow ? ['off', '연결 지연'] : ['load', '불러오는 중'];
  else if (pend || busyReset || (S && dirtyCount())) [s, t] = ['busy', '저장 중'];
  else [s, t] = ['ok', '저장됨'];
  if (el.textContent !== t) el.textContent = t; el.dataset.s = s;
  const b = $('#banner'); let m = '';
  if (phase !== 'in') m = '';
  else if (isOff()) m = pend ? '인터넷이 끊겼어요. 고친 내용은 이 기기에 보관했다가 연결되면 저장됩니다.' : '인터넷이 끊겼어요. 이 기기에 저장된 일정을 보여 주고 있고, 고칠 수도 있어요.';
  else if (slow && !isLive()) m = hasData() ? '서버 확인이 늦어지고 있어요. 이 기기에 저장된 일정을 먼저 보여 드려요.' : '일정을 아직 불러오지 못했어요. 인터넷 연결을 확인해 주세요. 연결되면 자동으로 나타납니다.';
  if (b.textContent !== m) b.textContent = m; b.hidden = !m;
}
addEventListener('online', () => { if (phase === 'nocheck') Store.retry(); draw(); }); addEventListener('offline', () => draw());
let toastT;
function toast(msg, label, fn) {
  const t = $('#toast'); clearTimeout(toastT); t.textContent = '';
  const s = document.createElement('span'); s.textContent = msg; t.append(s);
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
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
  if (fetched || !isLive() || navigator.connection?.saveData) return; fetched = true;
  for (const id of Object.keys(server.meta.get('images')?.names || {})) { if (okPic(id)) await Store.image(id); await wait(60); }
}
const editBtn = (path, label, cls = '') => (canEdit() ? `<button class="ic ghost ${cls}" data-act="edit" data-p="${esc(path)}" aria-label="${esc(label)} 수정">${ic('edit')}</button>` : '');

function vPlan() {
  const ds = days();
  if (!ds.length) return [emptyPart()];
  if (U.day === 'all') return vAll(ds);
  const i = Math.max(0, ds.findIndex(d => d.id === U.day)), d = ds[i], city = CITY[d.city] ? d.city : '', dt = dateOf(d.date);
  const its = itemsOf(d.id), rt = routeOf(its, city), pv = ds[i - 1], nx = ds[i + 1];
  const way = rt.segs.length ? `<div class="way">${rt.segs.map((s, k) => `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(s.url)}">${ic('route')}${rt.segs.length > 1 ? `구글지도 앱 ${k + 1}/${rt.segs.length}` : '구글지도 앱으로 열기'}</a>`).join('')}</div>` : '';
  const hint = [rt.segs.length > 1 ? `휴대폰 구글지도는 한 번에 5곳까지라 앱에서는 ${rt.segs.length}구간으로 나눠 열어요.` : '', rt.skipped ? `공유 링크로 넣은 ${rt.skipped}곳은 동선에서 빠져요. 장소 이름으로 적으면 들어갑니다.` : ''].filter(Boolean).join(' ');
  const hero = `<section class="hero">${pic(d.pic, 'pic')}<div class="in"><div class="big"><b>${dt ? dt.day : '–'}</b><span><strong>${esc(cityOf(city).ko)}</strong>${dt ? `${dt.m}월 ${dt.w}요일` : '날짜 없음'} · DAY ${i + 1}</span>${editBtn('days/' + d.id, '이 날의 제목·메모')}</div>
<h2>${esc(d.title) || '제목 없음'}</h2>${str(d.stay) ? `<p>숙소 · <strong>${esc(d.stay)}</strong></p>` : ''}${str(d.tag) ? `<p>${esc(d.tag)}</p>` : ''}${str(d.note) ? `<p>${esc(d.note)}</p>` : ''}${d.flag ? `<p><span class="chk">확인 필요</span> ${esc(d.flagNote)}</p>` : ''}</div></section>`;
  const mp = mapPart(d, its, rt, way + (hint ? `<small>${hint}</small>` : ''));
  const tools = canEdit() ? `<div class="bar"><button class="dark-btn" data-act="add" data-c="items" data-day="${esc(d.id)}">${ic('plus')}일정 추가</button>${its.length > 1 ? `<button data-act="sort" aria-pressed="${U.sort}">${U.sort ? '순서 바꾸기 끝' : '순서 바꾸기'}</button>` : ''}</div>` : '<div></div>';
  const lost = i === 0 ? orphans(ds) : [];
  const nav = `<div class="nx">${[pv && [pv, '이전 날'], nx && [nx, '다음 날']].filter(Boolean).map(([x, t]) => `<button data-c="${esc(x.city)}" data-act="day" data-d="${esc(x.id)}">${t}<b>${mmdd(x.date)} ${dateOf(x.date)?.w || ''}</b>${esc(x.title)}</button>`).join('')}</div>`;
  return [{ k: 'day-' + d.id, h: `<section class="day" data-c="${city}"><div class="lc"><div class="hh"></div><div class="mm" id="daymap"></div><div class="qs"></div></div><div class="plan"><ol id="timeline"></ol><div class="t2"></div></div></section>`, kids: {
    '.hh': [{ k: 'hero', h: hero }], '.mm': mp, '.qs': quickSaved(),
    '#timeline': its.length ? its.map((x, k) => itemPart(x, city, k, its.length)) : [{ k: 'none', h: '<li class="empty">이 날은 아직 일정이 없어요.</li>' }],
    '.t2': [{ k: 'tools', h: tools }, ...(lost.length ? [{ k: 'lost', h: `<div style="margin-top:28px"><h3>날짜가 없어진 일정</h3><ol class="lo"></ol></div>`, kids: { '.lo': lost.map((x, k) => itemPart(x, '', k, lost.length)) } }] : []), { k: 'nav', h: nav }],
  } }];
}
// 그날의 구글지도. 고른 것이 바뀔 때만 iframe이 새로 만들어진다
function mapPart(d, its, rt, links) {
  const mine = myMapsEmbed(one('meta/trip')?.mymaps), sel = U.map === 'mine' ? (mine ? 'mine' : null) : U.map, stops = rt.stops.slice(0, MAP_STOPS());
  let src = '', cap = '';
  if (sel === 'mine') { src = mine; cap = '우리 지도'; }
  else if (sel) { src = embedUrl({ q: sel.q }); cap = sel.label; }
  else if (stops.length > 1) { src = embedUrl({ stops }); cap = `전체 동선 · ${stops.length}곳${rt.stops.length > stops.length ? ` (앞 ${stops.length}곳만)` : ''}`; }
  else if (stops.length) { src = embedUrl({ q: stops[0] }); cap = stops[0].split(',')[0]; }
  if (!src && !mine) return [];
  const off = navigator.onLine === false, b = (on, act, t) => `<button data-act="${act}" aria-pressed="${on}">${t}</button>`;
  return [{ k: 'bar', h: `<div class="mbar"><p>${ic('map')}<b>${esc(cap) || '지도'}</b></p><div>${stops.length > 1 && (sel || mine) ? b(!sel, 'route', '전체 동선') : ''}${mine ? b(sel === 'mine', 'mine', '우리 지도') : ''}${sel && sel.item ? '<button data-act="back">일정으로</button>' : ''}</div></div>` },
    { k: 'map-' + (off ? 'off' : src), h: off || !src ? `<div class="gm off"><p>${off ? '인터넷이 연결되면 구글지도가 보여요.' : '위에서 볼 지도를 골라 주세요.'}</p></div>` : `<div class="gm"><iframe title="구글지도: ${esc(cap)}" src="${esc(src)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>` },
    ...(links ? [{ k: 'links', h: `<div class="mlinks">${links}</div>` }] : [])];
}
const orphans = ds => { const ok = new Set(ds.map(d => d.id)); return list('items', x => !ok.has(x.day)); };
function itemPart(x, city, k, n) {
  const t = str(x.time).trim(), wide = t && !/^[\d:.~\-– ]{1,7}$/.test(t);
  const side = !canEdit() ? '' : U.sort ? `<div style="display:flex"><button class="ic" data-act="up" data-p="items/${esc(x.id)}" aria-label="위로" ${k ? '' : 'disabled'}>${ic('up')}</button><button class="ic" style="margin-left:4px" data-act="down" data-p="items/${esc(x.id)}" aria-label="아래로" ${k < n - 1 ? '' : 'disabled'}>${ic('dn')}</button></div>` : editBtn('items/' + x.id, str(x.title));
  return { k: x.id, h: `<li class="it${t ? '' : ' sub'}">${str(x.move) ? `<div class="mv"><span></span><i></i><p>${ic('route')}${esc(x.move)}</p></div>` : ''}<div class="row"><time class="${wide ? 'w' : t.length > 5 ? 'l' : ''}">${esc(t)}</time><span class="rail"></span><div class="bd"><h3>${esc(x.title) || '<span class="mut">제목 없음</span>'}</h3>${str(x.note) ? `<p class="nt">${esc(x.note)}</p>` : ''}${chk(x)}${pins(x, city)}${pic(x.pic, 'ph', str(x.title))}</div>${side}</div></li>` };
}
function vAll(ds) {
  const out = [], seq = [];
  for (const d of ds) { const c = CITY[d.city] ? d.city : '', l = seq[seq.length - 1]; l && l.c === c ? l.d.push(d) : seq.push({ c, d: [d] }); }
  for (const g of seq) {
    const a = mmdd(g.d[0].date), b = mmdd(g.d[g.d.length - 1].date);
    out.push({ k: 'city-' + g.c + g.d[0].id, h: `<section class="city" data-c="${g.c}">${pic(cityOf(g.c).pic)}<div class="in"><h2>${esc(cityOf(g.c).en || cityOf(g.c).ko)}<small>${esc(cityOf(g.c).ko)} · ${a === b ? a : a + ' – ' + b}</small></h2><div class="ovr"></div></div></section>`, kids: {
      '.ovr': g.d.map(d => ({ k: d.id, h: `<button data-act="day" data-d="${esc(d.id)}"><b>${mmdd(d.date)}<small>${dateOf(d.date)?.w || ''}요일</small></b><span>${esc(daySummary(d, itemsOf(d.id))) || '일정 없음'}${d.flag ? ' <span class="chk">확인 필요</span>' : ''}${str(d.stay) ? `<em>숙소 · ${esc(d.stay)}</em>` : ''}</span>${ic('rt')}</button>` })) } });
  }
  out.push({ k: 'ovt', h: '<section class="wrap"><div class="cards"></div></section>', kids: { '.cards': tablesFor(t => t.view === 'plan') } });
  return out;
}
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
// ---------- 저장한 장소 ----------
function savedCard(s) {
  const q = savedQ(s), d = new Date(num(s.addedAt)), ds = new Set(days().map(x => x.id)), on = [...new Set(list('items', i => ds.has(i.day) && placesOf(i).some(p => (s.url && p.url === s.url) || (q && placeQ(p, one('days/' + i.day)?.city) === q))).map(i => mmdd(one('days/' + i.day)?.date)))];
  const by = [str(s.addedBy).trim() && `${esc(str(s.addedBy).trim().slice(0, 40))} 등록`, num(s.addedAt) > 0 && `${d.getMonth() + 1}/${d.getDate()}`, on.length && `${on.join(', ')} 일정에 있음`].filter(Boolean).join(' · ');
  return { k: s.id, h: `<article class="sp" data-c="${esc(s.city)}"><h3>${esc(s.name) || '이름 없음'}</h3>${str(s.addr) ? `<p>${esc(s.addr)}</p>` : ''}${str(s.note) ? `<p class="nt">${esc(s.note)}</p>` : ''}${by ? `<p>${by}</p>` : ''}<div class="ac">${q ? `<button data-act="sshow" data-s="${esc(s.id)}">${ic('pin')}지도에서 보기</button>` : ''}${canEdit() && days().length ? `<button data-act="splan" data-s="${esc(s.id)}">${ic('plus')}일정에 넣기</button>` : ''}<a class="btn ic" target="_blank" rel="noopener noreferrer" href="${esc(savedLink(s))}" aria-label="${esc(s.name)} 구글지도 앱으로 열기">${ic('out')}</a>${editBtn('saved/' + s.id, str(s.name))}</div></article>` };
}
const savedCards = () => { const L = savedList(); return L.length ? L.map(savedCard) : [{ k: 'none', h: '<p class="mut">아직 저장한 장소가 없어요. 구글지도에서 찾은 곳을 등록하면 셋이 함께 봐요.</p>' }]; };
const addBtn = () => (canEdit() ? `<button class="main" data-act="padd">${ic('plus')}장소 등록</button>` : '');
function quickSaved() { // 날짜 화면의 지도 아래
  return [{ k: 'b', h: `<div class="svbar">${addBtn()}<button data-act="stog" aria-expanded="${U.saved}">${ic('pin')}저장한 장소 ${server.saved.size}</button></div>` }, ...(U.saved ? [{ k: 'l', h: '<div><div class="svl"></div></div>', kids: { '.svl': savedCards() } }] : [])];
}
function savedSec() {
  const m = U.smap, url = okMapUrl(one('meta/trip')?.savedList), src = m && navigator.onLine !== false ? embedUrl({ q: m.q }) : '';
  return { k: 'saved', h: '<section class="sec svsec" id="m-saved" data-c=""><div class="hd"><h2>저장한 장소</h2></div><div class="wrap"><div class="a"></div><div class="m" style="scroll-margin-top:12px"></div><div class="svl"></div></div></section>', kids: {
    '.a': [{ k: 'b', h: `<div class="svbar">${addBtn()}${url ? `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${ic('out')}우리 구글지도 목록 열기</a>` : ''}${canEdit() ? `<button data-act="slist">목록 링크 ${url ? '바꾸기' : '등록'}</button>` : ''}<button data-act="howto">구글지도에서 바로 보내기</button></div>` }],
    '.m': src ? [{ k: 'map-' + src, h: `<div style="margin-bottom:14px"><p style="padding:0 0 6px;font-weight:700">${esc(m.label)}</p><div class="gm"><iframe title="구글지도: ${esc(m.label)}" src="${esc(src)}" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div></div>` }] : [],
    '.svl': savedCards() } };
}
function vMaps() {
  const M = mapDocs(), cs = cityKeys().filter(c => M.some(m => m.city === c) || list('tables', t => t.view === 'ref' && t.city === c).length), mine = myMapsEmbed(one('meta/trip')?.mymaps), names = server.meta.get('images')?.names || {}, miss = M.filter(m => !Object.hasOwn(names, m.id)).length;
  const out = [{ k: 'jump', h: `<div class="jump">${cs.map(c => `<button data-c="${c}" data-act="jump" data-to="m-${c}">${esc(CITY[c].ko)}</button>`).join('')}</div>` }];
  out.push(savedSec());
  if (mine && navigator.onLine !== false) out.push({ k: 'mine-' + mine, h: `<div class="wrap" style="padding-top:0;padding-bottom:12px"><div class="gm big"><iframe title="우리 지도" src="${esc(mine)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div></div>` });
  out.push({ k: 'csv', h: `<div class="jump" style="padding-top:0"><button class="sv" data-act="csv">${ic('pin')}구글 내 지도 ${mine ? '설정' : '만들기'}</button></div>` });
  if (miss && isLive()) out.push({ k: 'miss', h: `<p class="wrap mut">사진 ${miss}장이 아직 없어요. 오른쪽 위 메뉴의 ‘데이터 파일 다시 불러오기’로 채울 수 있어요.</p>` });
  for (const c of cs) out.push({ k: c, h: `<section class="sec" id="m-${c}" data-c="${c}"><div class="hd"><h2>${esc(CITY[c].ko)} 지도</h2></div><div class="wrap"><div class="maps"></div><div class="cards"></div></div></section>`, kids: {
    '.maps': M.filter(m => m.city === c).map(m => ({ k: m.id, h: `<button class="${num(m.w) > num(m.h) * 1.1 ? 'wide' : ''}" data-act="zoom" data-i="${esc(m.id)}"><img data-img="${esc(m.id)}" width="${num(m.w) || 4}" height="${num(m.h) || 3}" alt="${esc(m.title)}"><span>${esc(m.title)}${str(m.chk) ? ` <span class="chk" style="display:inline-block">${esc(m.chk)}</span>` : ''}<em>${esc(m.sub)}</em></span></button>` })),
    '.cards': tablesFor(t => t.view === 'ref' && t.city === c) } });
  return out;
}
function vMoney() {
  if (!list('tables').length) return [emptyPart()];
  return sections(list('tables')).map(g => ({ k: g.name, h: `<section class="sec" data-c="${esc(g.city)}"><div class="hd"><h2>${esc(g.name)}</h2></div><div class="wrap"><div class="cards"></div></div></section>`, kids: { '.cards': g.t.map(t => tablesFor(x => x.id === t.id)[0]) } }));
}
function vCheck() {
  if (!list('checks').length && !list('lodging').length) return [emptyPart()];
  const grp = g => {
    const L = list('checks', x => (GROUPS[x.group] ? x.group : 'ticket') === g), dn = L.filter(x => x.done).length;
    return { k: g, h: `<section class="${g === 'confirm' ? 'alert' : 'gp'}"><div class="${g === 'confirm' ? 'wrap' : ''}"><h2 style="font-size:${g === 'confirm' ? 26 : 21}px;font-weight:900">${GROUPS[g]} <span class="mut">${dn}/${L.length}</span></h2><div class="ls"></div>${canEdit() ? `<button style="margin-top:12px" data-act="add" data-c="checks" data-group="${g}">${ic('plus')}항목 추가</button>` : ''}</div></section>`, kids: { '.ls': L.map(x => ({ k: x.id, h: `<div class="ck${x.done ? ' ok' : ''}"><input type="checkbox" id="c-${esc(x.id)}" data-act="tick" data-p="checks/${esc(x.id)}" ${x.done ? 'checked' : ''} ${canEdit() ? '' : 'disabled'}><label for="c-${esc(x.id)}"><b>${esc(x.text)}</b>${str(x.note) ? `<span class="mut">${esc(x.note)}</span>` : ''}</label>${editBtn('checks/' + x.id, str(x.text)) || '<span></span>'}</div>` })) } };
  };
  const lod = list('lodging').map(l => ({ k: l.id, h: `<article data-c="${esc(l.city)}"><div class="r"><div><h3>${esc(l.name) || '이름 없음'}</h3><p>${esc(l.room)}</p></div>${editBtn('lodging/' + l.id, str(l.name))}</div><dl><div><dt>체크인</dt><dd>${esc(l.checkin) || '–'}</dd></div><div><dt>체크아웃</dt><dd>${esc(l.checkout) || '–'}</dd></div><div><dt>박수</dt><dd>${esc(l.nights) || '–'}</dd></div></dl>${str(l.note) ? `<p>${esc(l.note)}</p>` : ''}${chk(l)}${pins(l, l.city, false)}</article>` }));
  return [grp('confirm'), { k: 'rest', h: `<section class="wrap"><h2>숙소</h2><div class="lod"></div><div class="ad"></div><div class="cols" style="margin-top:32px"></div></section>`, kids: { '.lod': lod, '.ad': [{ k: 'a', h: canEdit() ? `<button data-act="add" data-c="lodging">${ic('plus')}숙소 추가</button>` : '<span></span>' }], '.cols': ['ticket', 'train', 'food'].map(grp) } }];
}
function emptyPart() {
  const ready = isLive();
  return { k: 'empty', h: `<section class="wrap"><h2>${ready ? '아직 일정이 없어요' : '일정을 불러오고 있어요'}</h2><p class="mut">${ready ? '받아 둔 데이터 파일(.json)을 한 번만 불러오면 세 명 모두에게 보여요.' : '잠시만 기다려 주세요.'}</p>${ready ? `<div class="bar" style="margin-top:14px"><label class="btn dark-btn" for="pack">일정 데이터 불러오기</label><input class="vh" type="file" id="pack" data-act="pack" accept=".json,application/json"></div><p id="rs" role="status" style="margin-top:12px"></p><progress id="rp" hidden max="1" value="0"></progress>` : ''}</section>` };
}
// 로그인 전·설정 전·권한 없음 화면
const INAPP = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|; wv\)/i.test(navigator.userAgent);
function gatePart() {
  const who = email ? `<b>${esc(email)}</b>` : '이 계정';
  const G = {
    boot: ['여는 중이에요', '<p>잠시만 기다려 주세요.</p>'],
    noconfig: ['아직 연결 설정이 안 됐어요', '<p>config.js 파일에 Firebase 설정값을 넣어 올리면 로그인 화면이 나옵니다. 설정방법 문서를 봐 주세요.</p>'],
    sdkfail: ['연결 도구를 불러오지 못했어요', '<p>인터넷 연결을 확인해 주세요. 광고 차단 앱을 쓰고 있다면 이 페이지에서는 꺼 주세요.</p><button data-act="reload">다시 열기</button>'],
    broken: ['데이터에 연결하지 못했어요', '<p>Firestore 데이터베이스를 만들었는지, 설정값이 맞는지 확인해 주세요.</p><button data-act="retry">다시 연결</button>'],
    checking: ['초대받았는지 확인하고 있어요', '<p>잠시만 기다려 주세요.</p>'],
    nocheck: ['아직 확인하지 못했어요', '<p>인터넷에 연결한 뒤 다시 눌러 주세요. 이 기기에서 처음 열 때는 인터넷이 필요해요.</p><button class="acc" data-act="retry">다시 확인</button><button data-act="switch">로그아웃</button>'],
    norules: ['보안 규칙을 확인해 주세요', '<p>데이터베이스가 확인을 거절했어요. 만든 사람이 Firebase에 보안 규칙을 게시했는지 확인해 주세요. 방금 게시했다면 몇 분 걸릴 수 있어요.</p><button class="acc" data-act="retry">다시 확인</button><button data-act="switch">로그아웃</button>'],
    denied: ['일정을 열지 못했어요', '<p>초대는 확인됐지만 데이터베이스가 아직 막고 있어요. 몇 분 뒤 다시 눌러 주세요.</p><button class="acc" data-act="retry">다시 확인</button><button data-act="switch">로그아웃</button>'],
    join: ['초대 링크로 들어와야 볼 수 있어요', `<p>${who} 계정은 아직 초대받지 않았어요. 받은 초대 링크를 다시 열거나, 아래에 붙여 넣어 주세요.</p><label for="jcode">초대 링크 또는 코드</label><input type="text" id="jcode" maxlength="400" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="acc" data-act="join">들어가기</button><button data-act="switch">다른 계정으로 로그인</button>`],
    out: ['함께 쓰는 여행 일정표', `<p>${Store.held() ? '초대 링크를 확인할게요. 본인 구글 계정으로 로그인해 주세요.' : '본인 구글 계정으로 로그인하면 일정을 보고 함께 고칠 수 있어요. 처음이라면 받은 초대 링크로 열어 주세요.'}</p>${INAPP ? '<div class="warn"><b>지금은 앱 안의 브라우저예요.</b> 구글이 이런 화면에서는 로그인을 막아요. 메뉴에서 ‘다른 브라우저로 열기’를 누르거나, 주소를 복사해 크롬 또는 사파리에 붙여 넣어 주세요.</div><button class="acc" data-act="copy">주소 복사</button><button data-act="login">그래도 로그인</button>' : '<button class="acc" data-act="login">구글로 로그인</button>'}`],
  }[phase] || ['잠시 문제가 생겼어요', '<button data-act="reload">다시 열기</button>'];
  return { k: 'gate-' + phase + (phase === 'out' && Store.held() ? '-j' : ''), h: `<section class="gatebox"><div class="art" aria-hidden="true"><svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice"><rect width="400" height="300" fill="#7fb4dc"/><circle cx="305" cy="70" r="30" fill="#fff3c9"/><path d="M0 210L70 120l34 40 62-96 70 104 44-52 120 150v60H0z" fill="#5e86ad"/><path d="M166 64l28 42-18 14-10-12-14 16-14-12z" fill="#fff"/><path d="M280 116l24 29-14 9-10-8-12 6-8-14z" fill="#fff"/><path d="M0 232q90-40 190-14t210-10v92H0z" fill="#2f5d50"/><path d="M0 262q120-36 230-8t170-14v60H0z" fill="#1f4239"/><path d="M150 300q40-50 96-34t154-26v12q-90 22-140 12t-66 36z" fill="#ffd21f"/></svg></div><div class="tx"><h2>${G[0]}</h2>${G[1]}<p id="gm" role="alert"></p></div></section>` };
}
function renderStrip(ds) {
  const el = $('#strip'); el.hidden = U.view !== 'plan' || !ds.length; if (el.hidden) return;
  const seq = []; for (const d of ds) { const c = CITY[d.city] ? d.city : '', l = seq[seq.length - 1]; l && l.c === c ? l.d.push(d) : seq.push({ c, d: [d] }); }
  patch(el, [{ k: 'all', h: `<div class="g all"><span>13일</span><button data-act="day" data-d="all" aria-current="${U.day === 'all'}">한눈에<br>보기</button></div>`.replace('13일', ds.length + '일') },
    ...seq.map(g => ({ k: g.c + g.d[0].id, h: `<div class="g" data-c="${g.c}"><span>${esc(cityOf(g.c).ko)}</span>${g.d.map(d => `<button data-act="day" data-d="${esc(d.id)}" aria-current="${U.day === d.id}" aria-label="${mmdd(d.date)} ${esc(d.title)}">${dateOf(d.date)?.day ?? '–'}<small>${dateOf(d.date)?.w || ''}</small></button>`).join('')}</div>` }))]);
}
function pickDay(ds) {
  if (U.day === 'all' || ds.some(d => d.id === U.day)) return;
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
  if (phase !== 'in') { $('#strip').hidden = true; if ($('#sheet').open) closeSheet(true); patch($('#main'), [gatePart()]); if ($('#gm') && $('#gm').textContent !== gateMsg) $('#gm').textContent = gateMsg; return status(); }
  const ds = days(); if (ds.length) pickDay(ds);
  const m = one('meta/trip');
  if (m) { $('#ttl').textContent = str(m.title) || '여행 일정표'; document.title = tripName(); $('#ttlsub').textContent = [m.dates, m.people].map(str).filter(Boolean).join(' · '); }
  for (const b of $$('.tabs button')) b.dataset.v === U.view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  renderStrip(ds);
  patch($('#main'), { plan: vPlan, maps: vMaps, money: vMoney, check: vCheck }[U.view]());
  $('#pdfbtn').hidden = !ds.length;
  hydrate(); syncSheet(); if (S?.mode === 'place') placeMsg();
  if (share && !S && canEdit()) openPlace(share);
  status(); keepPics();
}
function go(view, day) {
  if (view) U.view = view; if (day) { U.day = day; U.sort = false; U.map = null; }
  const h = '#' + (U.view === 'plan' ? (U.day === 'all' ? 'all' : U.day ? 'day-' + U.day.slice(1) : 'plan') : U.view);
  if (location.hash !== h) try { history.replaceState(null, '', h); } catch {}
  render(); scrollTo(0, 0); centerStrip();
}
// 초대 링크(#join=코드): 코드를 챙기고 주소창에서 지운다.
// 카카오톡 같은 앱 안에서는 로그인이 안 되니, ‘다른 브라우저로 열기’로 코드가 따라가도록 그대로 둔다
function takeCode() {
  if (!location.hash.startsWith('#join=')) return ''; const c = Store.codeOf(location.hash);
  if (c) Store.hold(c); if (!INAPP) history.replaceState(null, '', location.pathname + location.search);
  return c;
}
const shareUrl = () => location.origin + location.pathname + (Store.held() ? '#join=' + Store.held() : '');
function readHash() {
  const h = location.hash.slice(1);
  if (['maps', 'money', 'check'].includes(h)) U.view = h;
  else if (h === 'all') { U.view = 'plan'; U.day = 'all'; }
  else if (/^day-\w+$/.test(h)) { U.view = 'plan'; if (U.day !== 'd' + h.slice(4)) U.map = null; U.day = 'd' + h.slice(4); }
}
addEventListener('hashchange', () => { const c = takeCode(); if (c && phase === 'join') Store.join(c); readHash(); render(); centerStrip(); });

// ---------- 편집 창 ----------
let S = null; // {path, c, isNew, extra, dirty, timer, touched}
const FORM = {
  items: { t: '일정', f: [['two', ['time', '시각', 'time'], ['title', '제목']], ['move', '여기까지 이동', 'text', '예: 도보 5분, 기차 40분'], ['places', '장소', 'places'], ['note', '메모', 'area'], ['flag', '확인 필요', 'flag'], ['day', '날짜 옮기기', 'day']] },
  days: { t: '이 날 정보', f: [['title', '제목'], ['summary', '한눈에 보기 문구', 'area', '비워 두면 일정 제목으로 자동으로 만들어요'], ['stay', '숙소'], ['tag', '패스·표시'], ['note', '메모', 'area'], ['flag', '확인 필요', 'flag']], fixed: true },
  lodging: { t: '숙소', f: [['name', '이름'], ['room', '방'], ['checkin', '체크인'], ['checkout', '체크아웃'], ['nights', '박수'], ['city', '도시', 'city'], ['places', '지도 위치', 'places'], ['note', '메모', 'area'], ['flag', '확인 필요', 'flag']] },
  tables: { t: '표', f: [['title', '제목'], ['sub', '설명'], ['cols', '열 이름', 'cols'], ['note', '아래 메모', 'area'], ['flag', '확인 필요', 'flag']], fixed: true },
  rows: { t: '줄', f: [] },
  saved: { t: '저장한 장소', f: [['name', '이름'], ['addr', '주소·지역'], ['url', '구글지도 링크', 'murl'], ['city', '도시', 'city0'], ['note', '메모', 'area']] },
  checks: { t: '항목', f: [['text', '할 일'], ['note', '메모', 'area'], ['group', '묶음', 'group']] },
  meta: { t: '여행 이름', f: [['title', '제목'], ['dates', '기간'], ['people', '인원']], fixed: true },
};
const dirtyCount = () => Object.keys(S?.dirty || {}).length;
function fieldsOf(c, d) {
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
  if (type === 'cols') return `<div class="f"><span class="lb">열 이름</span>${(Array.isArray(v) ? v : []).slice(0, 5).map((x, i) => `<input type="text" id="f-col${i}" data-col="${i}" aria-label="열 ${i + 1}" value="${esc(x)}" maxlength="60" style="margin-bottom:6px">`).join('')}</div>`;
  const sel = (o) => `<div class="f"><label for="${id}">${esc(label)}</label><select id="${id}" data-f="${n}">${o.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  if (type === 'day') { const o = days().map(x => [x.id, `${mmdd(x.date)} ${dateOf(x.date)?.w || ''} · ${str(x.title)}`]); if (!o.some(x => x[0] === v)) o.unshift([str(v), '날짜 없음']); return sel(o); }
  if (type === 'city') return sel(cityKeys().filter(k => CITY[k].q).map(k => [k, CITY[k].ko]));
  if (type === 'city0') return sel([['', '정하지 않음'], ...cityKeys().filter(k => CITY[k].q).map(k => [k, CITY[k].ko])]);
  if (type === 'murl') return `<div class="f"><label for="${id}">${esc(label)}</label><input type="text" id="${id}" data-f="${n}" inputmode="url" value="${esc(okMapUrl(v))}" maxlength="1500" autocomplete="off"><p class="mut" id="murl" role="status"></p></div>`;
  if (type === 'group') return sel(Object.entries(GROUPS));
  if (type === 'places') return `<div class="f"><span class="lb">${esc(label)}</span><div id="pls"></div><details><summary>구글지도 연결 방법</summary><ol><li>장소 이름만 적으면 지도 링크가 저절로 붙어요. 도시가 다르면 ‘이름, 도시’로 적어 주세요.</li><li>정확한 곳을 고르려면 구글지도에서 장소 → 공유 → 링크 복사 후 여기에 붙여 넣어요.</li><li>공유 링크는 그대로 열리지만 ‘전체 동선’에는 못 들어가요. 동선에 넣으려면 이름으로 적어 주세요. 산악열차·유람선 구간은 길찾기가 안 나올 수 있어요.</li></ol></details></div>`;
  return `<div class="f"><label for="${id}">${esc(label)}</label><input type="text" id="${id}" data-f="${n}" value="${esc(v)}" maxlength="${S?.c === 'meta' ? 80 : 500}" placeholder="${esc(type === 'time' ? '예: 13:00' : ph)}" autocomplete="off"></div>`;
}
function openSheet(path, extra) {
  const [c, id] = path.split('/'), cur = one(path), d = cur || { ...extra, id };
  S = { path, c, isNew: !cur, extra: extra || {}, dirty: {}, timer: 0, mode: 'edit' };
  const el = $('#sheet'), ord = c === 'items' || c === 'rows' || c === 'checks' || c === 'lodging';
  el.className = 'sheet';
  el.innerHTML = `<div class="hd"><h2 id="sheet-t">${FORM[c].t} ${cur ? '수정' : '추가'}</h2><button class="dark-btn" data-act="close">완료</button></div><form class="bdy">${fieldsOf(c, d).map(f => fieldHtml(f, d)).join('')}<div id="rsort" hidden><button type="button" data-act="bytime" style="width:100%">시각 순서에 맞춰 옮기기</button></div>
${cur && ord ? `<div class="bar"><button type="button" data-act="up" data-p="${esc(path)}">${ic('up')}위로</button><button type="button" data-act="down" data-p="${esc(path)}">${ic('dn')}아래로</button></div>` : ''}${cur && !FORM[c].fixed ? `<button type="button" class="del" data-act="del" data-p="${esc(path)}">삭제</button>` : ''}</form>`;
  if ($('#pls')) drawPlaces(placesOf(d));
  if (!el.open) el.showModal(); el.scrollTop = 0;
  if (!cur) $('input,textarea', $('.bdy', el))?.focus();
}
function curDoc() { return S && { ...(one(S.path) || S.extra), ...S.dirty }; }
function placeRow(v) {
  const r = make(`<div class="pl"><input type="text" data-pl maxlength="1500" aria-label="장소 이름 또는 구글지도 링크" placeholder="장소 이름 또는 구글지도 링크" autocomplete="off"><button type="button" class="ic" data-act="plx" aria-label="장소 지우기">${ic('x')}</button><div class="st" aria-live="polite"></div></div>`);
  $('input', r).id = newId('pl'); $('input', r).value = v || ''; placeState(r); return r;
}
function placeCity() { const d = curDoc() || {}; return S.c === 'lodging' ? d.city : one('days/' + d.day)?.city; }
function placeState(r) {
  const p = parsePlace($('input', r).value), st = $('.st', r); st.textContent = ''; st.className = 'st';
  if (!p) return; if (p.err) { st.textContent = p.err; st.classList.add('er'); return; }
  const a = document.createElement('a'); a.target = '_blank'; a.rel = 'noopener noreferrer'; a.href = placeLink(p, placeCity());
  a.innerHTML = ic('pin'); a.append(p.url ? (p.name ? `${placeLabel(p)} · 붙여 넣은 링크로 열기` : '붙여 넣은 링크로 열기') : `지도에서 확인: ${placeQuery(p.name, placeCity())}`); st.append(a);
}
function drawPlaces(ps) { const h = $('#pls'); h.replaceChildren(...ps.map(p => placeRow(placeText(p))), placeRow('')); }
const readPlaces = () => $$('#pls [data-pl]').map(i => parsePlace(i.value)).filter(p => p && !p.err).map(p => (p.url ? { name: p.name, url: p.url } : { name: p.name }));

function onInput(e) {
  if (!S) return; const t = e.target;
  if (S.mode === 'place') { if (t.id === 'ptext') fillPlace(parseShared('', t.value, '')); else placeMsg(); return; }
  if (S.mode !== 'edit') return;
  if ('pl' in t.dataset) {
    const r = t.closest('.pl'); placeState(r);
    if (t.value.trim() && r === $('#pls').lastElementChild) $('#pls').append(placeRow(''));
    S.dirty.places = readPlaces();
  } else if (t.dataset.col) { S.dirty.cols = $$('[data-col]').map(x => x.value.trim()); }
  else if (t.id === 'f-url') { const v = t.value.trim(), ok = okMapUrl(v); $('#murl').textContent = v && !ok ? '구글지도 링크만 쓸 수 있어요. 저장하지 않았어요.' : ''; if (v && !ok) { delete S.dirty.url; return; } S.dirty.url = ok; }
  else if (t.dataset.f) {
    const n = t.dataset.f; S.dirty[n] = t.type === 'checkbox' ? t.checked : t.value;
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
    if (!Object.entries(p).some(([k, v]) => !['day', 'group', 'city', 'order'].includes(k) && (Array.isArray(v) ? v.length : v))) return;
    if (S.c === 'items') { const L = itemsOf(d.day); d.order = orderAt(L, slotFor(L, d.time)); S.autoPos = true; }
    S.dirty = {}; put(S.path, 'set', d); return;
  }
  const diff = {}; for (const k in p) if (JSON.stringify(cur?.[k] ?? '') !== JSON.stringify(p[k])) diff[k] = p[k];
  if (S.autoPos && 'time' in diff) { const L = itemsOf(cur.day).filter(x => x.id !== cur.id); diff.order = orderAt(L, slotFor(L, diff.time)); }
  S.dirty = {}; if (Object.keys(diff).length) put(S.path, 'update', diff); else status();
}
function closeSheet(drop) {
  const s = S; if (s?.mode === 'place' && s.share && phase === 'in') setShare(null); if (s && !drop) commit(); if (s) clearTimeout(s.timer);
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
  if ($('#pls') && !('places' in S.dirty) && !$('#pls').contains(document.activeElement) && !$$('#pls .er').length && JSON.stringify(readPlaces()) !== JSON.stringify(placesOf(d).map(p => (p.url ? { name: str(p.name), url: p.url } : { name: str(p.name) })))) drawPlaces(placesOf(d));
  if (S.c === 'items') checkTime();
}

// ---------- 장소 등록: 붙여 넣기 · 다른 앱에서 공유받기 ----------
let share = null, install = null;
try { share = JSON.parse(sessionStorage.getItem('share')); } catch {}
function setShare(v) { share = v; try { v ? sessionStorage.setItem('share', JSON.stringify(v)) : sessionStorage.removeItem('share'); } catch {} }
function takeShare() { // 주소로 받은 글은 칸을 채우기만 한다. 저장은 사람이 눌러야 된다
  const q = new URLSearchParams(location.search); if (!['title', 'text', 'url'].some(k => q.has(k))) return;
  setShare(['title', 'text', 'url'].map(k => str(q.get(k)).slice(0, 3000))); history.replaceState(null, '', location.pathname + location.hash);
}
function openPlace(from) {
  dialog('장소 등록', `${from ? '<p class="warnbox">다른 앱에서 받은 장소예요. 맞는지 확인하고 저장을 눌러 주세요.</p>' : '<div class="f"><label for="ptext">구글지도에서 복사한 내용이나 장소 이름</label><textarea id="ptext" maxlength="6000" rows="3" placeholder="공유 → 복사한 글이나 링크를 통째로 붙여 넣으세요"></textarea></div>'}
<div class="f"><label for="pname">이름</label><input type="text" id="pname" maxlength="200" autocomplete="off"></div><div class="f"><label for="paddr">주소·지역 (선택)</label><input type="text" id="paddr" maxlength="300" autocomplete="off"></div>
<div class="f"><label for="pcity">도시</label><select id="pcity"><option value="">정하지 않음</option>${cityKeys().filter(k => CITY[k].q).map(k => `<option value="${k}">${esc(CITY[k].ko)}</option>`).join('')}</select></div><div class="f"><label for="pnote">메모 (선택)</label><textarea id="pnote" maxlength="1000" rows="2"></textarea></div>
<p id="purl" class="mut"></p><p id="pmsg" role="status"></p><button class="dark-btn" id="psave" data-act="psave">저장</button>`, 'place');
  S.url = ''; S.share = !!from; if (from) fillPlace(parseShared(...from)); else $('#ptext').focus();
}
function fillPlace(p) {
  $('#pname').value = p.name; $('#paddr').value = p.addr; $('#pnote').value = p.note; $('#pcity').value = guessCity(`${p.name} ${p.addr} ${nameFromUrl(p.url)}`); S.url = p.url; S.bad = p.badUrl; placeMsg();
}
const placeDraft = () => ({ name: $('#pname').value.replace(/\s+/g, ' ').trim(), addr: $('#paddr').value.replace(/\s+/g, ' ').trim(), city: $('#pcity').value, note: $('#pnote').value.trim(), url: S.url });
function placeMsg() {
  const p = placeDraft(), dup = savedDup(savedList(), p); S.dup = !!dup;
  $('#purl').textContent = p.url ? '구글지도 링크를 함께 저장해요.' : S.bad ? '구글지도 링크가 아닌 주소는 뺐어요.' : '';
  $('#pmsg').textContent = dup ? `이미 저장한 장소예요: ${str(dup.name)}${str(dup.addedBy) ? ` (${str(dup.addedBy)} 등록)` : ''}` : p.url && !p.name ? '짧은 링크만으로는 이름을 알 수 없어요. 이름을 적어 주세요.' : '';
  $('#psave').textContent = dup ? '그래도 저장' : '저장';
}
function savePlace() {
  const p = placeDraft(); if (!p.name) { $('#pmsg').textContent = '이름을 적어 주세요.'; $('#pname').focus(); return; } if (!canEdit()) return;
  const was = S.dup; placeMsg(); if (S.dup && !was) return; // 쓰는 사이 다른 사람이 먼저 등록함
  const d = { ...p, addedAt: Date.now(), addedBy: Store.myName() }; for (const k in d) if (d[k] === '') delete d[k];
  setShare(null); put('saved/' + newId('s'), 'set', d); closeSheet(true); toast('저장했어요. 모두에게 보여요.', '목록 보기', () => { go('maps'); $('#m-saved')?.scrollIntoView(); });
}
function openPlan(id) {
  const s = one('saved/' + id), D = days(); if (!s) return; const cur = D.some(d => d.id === U.day) ? U.day : D.find(d => d.city === s.city)?.id;
  dialog('일정에 넣기', `<p><strong>${esc(s.name)}</strong></p><div class="f"><label for="sday">날짜</label><select id="sday">${D.map(d => `<option value="${esc(d.id)}" ${d.id === cur ? 'selected' : ''}>${mmdd(d.date)} ${dateOf(d.date)?.w || ''} · ${esc(d.title)}</option>`).join('')}</select></div><div class="f"><label for="stime">시각 (선택)</label><input type="text" id="stime" maxlength="40" placeholder="예: 13:00" autocomplete="off"></div><button class="dark-btn" data-act="splan-go">넣기</button>`, 'splan'); S.sid = id;
}
function planPlace() {
  const s = one('saved/' + S.sid), day = $('#sday').value, time = $('#stime').value.trim(); if (!s || !canEdit()) return closeSheet(true);
  const L = itemsOf(day), url = okMapUrl(s.url), id = newId('n'), d = { day, title: str(s.name), places: [{ name: savedQ(s), ...(url ? { url } : {}) }], order: orderAt(L, slotFor(L, time)) }; if (time) d.time = time; if (str(s.note)) d.note = str(s.note);
  put('items/' + id, 'set', d); closeSheet(true); toast(`${mmdd(one('days/' + day)?.date)} 일정에 넣었어요.`, '일정 보기', () => go('plan', day));
}
function openList() {
  dialog('구글지도 목록 링크', `<p>구글지도 앱의 저장됨에서 함께 쓰는 목록을 공유하고, 그 링크를 붙여 넣으세요. 모두에게 ‘우리 구글지도 목록 열기’ 버튼이 보여요.</p><div class="f"><label for="slurl">목록 링크</label><input type="text" id="slurl" inputmode="url" maxlength="1500" value="${esc(one('meta/trip')?.savedList)}" placeholder="https://maps.app.goo.gl/..." autocomplete="off"></div><p class="mut">비우고 저장하면 버튼이 사라져요. 목록 안의 장소가 자동으로 이 사이트에 옮겨지지는 않아요.</p><p id="slm" role="status"></p><button class="dark-btn" data-act="slist-go">저장</button>`, 'slist');
}
const standalone = () => matchMedia('(display-mode: standalone)').matches;
const howTo = () => `<div><h3>구글지도에서 바로 보내기</h3><p>${standalone() ? '구글지도에서 장소를 열고 공유 → 여행 일정표를 고르면 장소가 채워진 채로 열려요. 확인하고 저장을 누르면 돼요.' : '안드로이드는 이 사이트를 홈 화면에 설치하면, 구글지도의 공유 목록에 ‘여행 일정표’가 나와요.'}</p>${standalone() ? '' : install ? '<button class="dark-btn" style="margin-top:8px" data-act="install">홈 화면에 설치</button>' : '<p class="mut" style="margin-top:6px">크롬 메뉴(⋮) → 홈 화면에 추가 → 설치를 누르세요. 아이폰은 공유 목록에 나오지 않으니, 구글지도에서 공유 → 복사한 뒤 ‘장소 등록’에 붙여 넣어 주세요.</p>'}</div>`;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; });
addEventListener('appinstalled', () => { install = null; });

// ---------- 순서 · 삭제 ----------
function siblings(path) {
  const [c, id] = path.split('/'), d = one(path); if (!d) return [[], -1];
  const L = c === 'items' ? itemsOf(d.day) : c === 'rows' ? rowsOf(d.table) : c === 'checks' ? list('checks', x => x.group === d.group) : list(c);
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
  const { id, ...data } = d;
  if (S) closeSheet(true);
  put(path, 'delete'); toast(`‘${(str(data.title) || str(data.text) || str(data.name) || str(data.a) || '항목').slice(0, 24)}’ 삭제했어요.`, '되돌리기', () => put(path, 'set', data));
}

// ---------- 데이터 파일 불러오기 · 초기 일정으로 되돌리기 ----------
function dialog(title, html, mode) {
  S = { mode, path: '', dirty: {} }; const el = $('#sheet'); el.className = 'sheet mid';
  el.innerHTML = `<div class="hd"><h2 id="sheet-t">${title}</h2><button data-act="close" class="ic" aria-label="닫기">${ic('x')}</button></div><div class="bdy">${html}</div>`;
  if (!el.open) el.showModal();
}
function openMore() {
  dialog('설정과 도움말', `<p class="mut">${esc(email)} 계정으로 보고 있어요.</p>${canEdit() && hasData() ? `<button data-act="edit" data-p="meta/trip">여행 이름·기간 수정</button><button data-act="csv">구글 내 지도 연결</button>` : ''}
<div><h3>같이 쓰는 법</h3><p>연필을 누르면 바로 고칠 수 있고, 고친 내용은 자동으로 저장되어 모두에게 보여요. 인터넷이 없을 때 고친 내용은 연결되면 저장돼요.</p></div>
${canEdit() && hasData() ? '<div><h3>초기화</h3><p style="margin-bottom:8px">모두가 고친 내용을 버리고 데이터 파일의 처음 일정으로 돌아갑니다.</p><button class="del" data-act="reset">데이터 파일 다시 불러오기</button></div>' : ''}
${howTo()}
<div><h3>로그아웃</h3><p style="margin-bottom:8px">이 기기에 남은 일정 사본도 함께 지웁니다.</p><button data-act="logout">로그아웃</button><p id="lo" role="status"></p></div>`, 'more');
}
function openReset() {
  const n = COLS.reduce((a, c) => a + (c === 'saved' ? 0 : all(c).size), 0);
  dialog('초기 일정으로 되돌리기', `<p>지금 있는 ${n}개 항목 중 데이터 파일과 다른 것은 모두 처음 상태로 바뀌고, 새로 추가한 항목은 지워집니다. 체크 표시도 처음으로 돌아갑니다. ‘저장한 장소’와 구글지도 링크는 그대로 둡니다. <strong>같이 쓰는 모두에게 적용돼요.</strong></p><p>먼저 받아 둔 데이터 파일(.json)을 골라 주세요.</p><label class="btn" for="rpack">파일 고르기</label><input class="vh" type="file" id="rpack" data-act="rpack" accept=".json,application/json"><p id="rs" role="status"></p><progress id="rp" hidden max="1" value="0"></progress><div class="bar"><button class="dark-btn" data-act="reset-go" disabled>모두 되돌리기</button><button data-act="close">취소</button></div>`, 'reset');
}
// 파일 확인: 형식이 맞는 것만 받는다
async function readPack(file) {
  if (!file || file.size > 30e6) throw Error('이 앱의 데이터 파일이 아니에요.');
  let j; try { j = JSON.parse(await file.text()); } catch { throw Error('파일을 읽지 못했어요. 받은 데이터 파일(.json)이 맞는지 확인해 주세요.'); }
  if (j?.format !== 'trip-pack' || !Array.isArray(j.docs) || !Array.isArray(j.images)) throw Error('이 앱의 데이터 파일이 아니에요.');
  const docs = new Map(); for (const d of j.docs) { const [c, id, x] = str(d?.path).split('/'); if (COLS.includes(c) && /^[\w-]{1,80}$/.test(id) && !x && d.path !== 'meta/images' && d.data && typeof d.data === 'object' && !Array.isArray(d.data)) docs.set(d.path, d.data); }
  const images = j.images.filter(i => okPic(i?.id) && /^image\/(jpeg|png|webp)$/.test(i.type) && typeof i.data === 'string' && i.data.length < 1e6 && /^[A-Za-z0-9+/]+=*$/.test(i.data));
  if (![...docs.keys()].some(k => k.startsWith('days/'))) throw Error('파일 안에 일정이 없어요.');
  return { docs, images };
}
const canon = d => JSON.stringify(Object.keys(d).filter(k => d[k] !== '' && d[k] !== false && d[k] != null && !(Array.isArray(d[k]) && !d[k].length)).sort().map(k => [k, d[k]]));
const slowOk = (p, ms = 45000) => Promise.race([p, wait(ms).then(() => { throw Error('slow'); })]);
async function applyPack({ docs, images }, note) {
  if (navigator.onLine === false || !isLive()) throw Error('인터넷에 연결된 상태에서 해 주세요.');
  const ops = [], names = server.meta.get('images')?.names || {}, todo = images.filter(i => names[i.id] !== str(i.hash)), before = new Map();
  const cur0 = server.meta.get('trip'), keepL = {}; for (const k of ['mymaps', 'savedList']) if (cur0?.[k]) keepL[k] = cur0[k];
  docs = new Map(docs); if (docs.has('meta/trip')) docs.set('meta/trip', { ...docs.get('meta/trip'), ...keepL });
  for (const c of COLS) if (c !== 'saved') for (const [id, d] of server[c]) { const p = `${c}/${id}`; if (p === 'meta/images') continue; before.set(p, d); if (!docs.has(p)) ops.push([p, null]); }
  for (const [p, data] of docs) { const cur = before.get(p); if (!cur || canon(cur) !== canon(data)) ops.push([p, data]); }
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
    const blob = await TripPDF.build(snapshotData(), { maps: pdfOpt === 'all', image: Store.image }, say);
    if (!$('#pf')) return; saveFile(tripName() + '.pdf', blob, 'application/pdf', $('#pf')); say('다 만들었어요. 저장이 시작되지 않으면 아래를 눌러 주세요.'); $('#pgo').textContent = '다시 만들기';
  } catch (e) {
    if (!e?.msg) console.error(e); say(e?.msg || 'PDF를 만들지 못했어요. 다시 눌러 주세요.'); if ($('#pgo')) $('#pgo').textContent = '다시 만들기';
  } finally { pdfBusy = false; if ($('#pgo')) $('#pgo').disabled = false; }
}

// ---------- 구글 내 지도용 파일 ----------
function openCsv() {
  const { rows, skipped } = mapRows(days(), list('items'), list('lodging'), savedList()), cur = str(one('meta/trip')?.mymaps);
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
  const { rows } = mapRows(days(), list('items'), list('lodging'), savedList());
  saveFile(`${tripName()} 구글 내 지도.csv`, toCsv(rows), 'text/csv;charset=utf-8', $('#cf')); $('#cs').textContent = '저장이 시작되지 않으면 위 링크를 눌러 주세요.';
}

// ---------- 지도 크게 보기 ----------
let Z = null;
async function openZoom(i) {
  const m = one('maps/' + i), el = $('#zoom'); if (!m) return;
  const r = await Store.image(i); if (!r) return toast('사진을 불러오지 못했어요. 인터넷을 확인해 주세요.');
  m.w = num(m.w) || 4; m.h = num(m.h) || 3;
  el.innerHTML = `<div class="hd"><b>${esc(m.title)}</b><button class="ic" data-act="z-" aria-label="작게">${ic('minus')}</button><button class="ic" data-act="z+" aria-label="크게">${ic('plus')}</button><button class="ic" data-act="z-close" aria-label="닫기">${ic('x')}</button></div><div id="stage"><img src="${r.url}" alt="${esc(m.title)}" draggable="false"></div>`;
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
  close: () => closeSheet(), more: openMore, reset: () => { if (canEdit()) openReset(); }, 'reset-go': () => packed && runPack(packed, '처음 일정으로 되돌렸어요.'),
  pdf: openPdf, 'pdf-go': makePdf,
  csv: openCsv, 'csv-go': saveCsv,
  padd: () => { if (canEdit()) openPlace(); }, psave: savePlace, stog: () => { U.saved = !U.saved; render(); }, howto: () => dialog('구글지도에서 보내기', howTo(), 'howto'),
  sshow: b => {
    const s = one('saved/' + b.dataset.s); if (!s) return; const m = { q: savedQ(s), label: str(s.name) || str(s.addr) };
    if (U.view === 'plan') { U.map = m; render(); $('#daymap').scrollIntoView({ block: innerWidth < 900 ? 'start' : 'nearest' }); } else { U.smap = m; render(); $('#m-saved .m').scrollIntoView(); }
  },
  splan: b => { if (canEdit()) openPlan(b.dataset.s); }, 'splan-go': planPlace, slist: () => { if (canEdit()) openList(); },
  'slist-go': () => { const v = $('#slurl').value.trim(), u = okMapUrl(v); if (v && !u) { $('#slm').textContent = '구글지도 링크가 아니에요. maps.app.goo.gl 또는 google.com/maps 주소를 붙여 넣어 주세요.'; return; } put('meta/trip', one('meta/trip') ? 'update' : 'set', { savedList: u }); closeSheet(true); toast(u ? '목록 링크를 저장했어요.' : '목록 링크를 뺐어요.'); },
  install: async () => { const p = install; install = null; if (!p) return; await p.prompt(); closeSheet(true); },
  show: b => { const it = one('items/' + b.dataset.p), p = placesOf(it)[+b.dataset.i]; if (!p) return; U.map = { q: placeQ(p, one('days/' + it.day)?.city), label: placeLabel(p), item: it.id }; render(); const m = $('#daymap'); m.scrollIntoView({ block: innerWidth < 900 ? 'start' : 'nearest' }); $('button', m)?.focus({ preventScroll: true }); },
  route: () => { U.map = null; render(); }, mine: () => { U.map = 'mine'; render(); },
  back: () => { const id = U.map?.item, l = [...$('#timeline').children].find(x => x._k === id); l?.scrollIntoView({ block: 'center' }); $('.pin', l)?.focus({ preventScroll: true }); },
  login: async () => {
    history.replaceState(null, '', location.pathname + location.search); // 로그인 창으로 주소의 코드가 넘어가지 않게
    gateMsg = ''; try { await Store.signIn(); } catch (e) {
      gateMsg = { 'auth/popup-blocked': '로그인 창이 막혔어요. 브라우저에서 팝업을 허용하고 다시 눌러 주세요.', 'auth/popup-closed-by-user': '로그인 창이 닫혔어요. 다시 눌러 주세요.', 'auth/cancelled-popup-request': '', 'auth/unauthorized-domain': '이 주소가 Firebase의 승인된 도메인에 없어요. 설정방법 문서의 1번을 봐 주세요.', 'auth/operation-not-allowed': 'Firebase에서 Google 로그인이 켜져 있지 않아요. 설정방법 문서의 1번을 봐 주세요.', 'auth/network-request-failed': '인터넷 연결을 확인하고 다시 눌러 주세요.', 'auth/internal-error': '구글 로그인 창을 불러오지 못했어요. 인터넷과 광고 차단 설정을 확인하고 다시 눌러 주세요.', 'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'config.js의 apiKey 값이 맞지 않아요. 설정방법 문서를 봐 주세요.' }[e?.code] ?? `로그인하지 못했어요. 크롬이나 사파리에서 다시 해 주세요. (${str(e?.code) || '오류'})`;
      render();
    }
  },
  switch: async () => { try { await Store.signOut(); } catch {} location.reload(); },
  logout: async () => { if (Store.pending()) { $('#lo').textContent = '아직 저장되지 않은 내용이 있어요. 인터넷에 연결되어 저장된 뒤 다시 눌러 주세요.'; return; } setShare(null); await ACT.switch(); },
  retry: () => Store.retry(),
  join: () => { if (!Store.join($('#jcode').value)) { gateMsg = '초대 링크나 코드가 아니에요. 받은 링크를 통째로 붙여 넣어 주세요.'; render(); } }, reload: () => location.reload(),
  copy: async b => { try { await navigator.clipboard.writeText(shareUrl()); b.textContent = '복사했어요'; } catch { gateMsg = shareUrl(); render(); } },
  zoom: b => openZoom(b.dataset.i), 'z+': () => Z.by(1.6), 'z-': () => Z.by(1 / 1.6), 'z-close': () => $('#zoom').close(),
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b || b.disabled || ['tick', 'pack', 'rpack'].includes(b.dataset.act)) return; ACT[b.dataset.act]?.(b); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.act === 'tick') { if (canEdit()) put(t.dataset.p, 'update', { done: t.checked }); else t.checked = !t.checked; }
  if (t.dataset.act === 'pack' || t.dataset.act === 'rpack') pickPack(t);
  if (t.id === 'mym') saveMine(t.value);
  if (t.name === 'po') { pdfOpt = t.value; if (!pdfBusy) { $('#pgo').textContent = 'PDF 만들기'; $('#ps').textContent = ''; } }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-act]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Enter' && e.target.id === 'jcode' && !e.isComposing) ACT.join();
  if (e.key === 'Enter' && e.target.matches('#sheet input[type=text]')) { e.preventDefault(); if (!e.isComposing) commit(); }
});
$('#sheet').addEventListener('input', onInput);
$('#sheet').addEventListener('submit', e => e.preventDefault());
$('#sheet').addEventListener('focusout', () => { if (S?.mode === 'edit') commit(); });
$('#sheet').addEventListener('cancel', e => { e.preventDefault(); if (!busyReset) closeSheet(); });
$('#sheet').addEventListener('click', e => { if (e.target === $('#sheet') && !busyReset) { const r = $('#sheet').getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) closeSheet(); } });
$('#zoom').addEventListener('close', () => { Z?.ro?.disconnect(); Z = null; document.body.append($('#toast')); $('#zoom').textContent = ''; });

// ---------- 시작 ----------
takeShare(); takeCode(); readHash(); render();
Store.start({
  state(p, x = {}) {
    if (p !== 'in' || phase !== 'in') { got.clear(); live.clear(); wasLive = false; if (p !== 'in') for (const c of COLS) server[c] = new Map(); }
    phase = p; email = str(x.email); gateMsg = x.bad ? '초대 코드가 맞지 않아요. 링크를 다시 확인해 주세요.' : ''; saveErr = ''; slow = false; clearTimeout(slowT);
    if (p === 'in') slowT = setTimeout(() => { slow = !isLive(); draw(); }, 10000);
    render();
  },
  data(c, m, fromCache) {
    server[c] = m; got.add(c); fromCache ? live.delete(c) : live.add(c);
    if (isLive()) { wasLive = true; slow = false; clearTimeout(slowT); }
    draw();
  },
  fail: failed, pending: () => draw(),
});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
