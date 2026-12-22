// 화면(app.js)과 PDF(pdf.js)가 같이 쓰는 순수 함수. DOM을 만지지 않는다.
// 도시 이름·색은 코드에 두지 않고 데이터(meta/config)에서 읽는다.
let CITY = {}, TOWN = {};
const NOCITY = { ko: '기타', en: '', q: '', near: [], rgb: [42, 44, 51], color: '#2a2c33', dark: '#f1f1ee', pic: '', order: 99 };
const cityOf = c => (Object.hasOwn(CITY, c) ? CITY[c] : NOCITY);
const cityKeys = () => Object.keys(CITY).sort((a, b) => CITY[a].order - CITY[b].order);
function setCities(cfg) {
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d); CITY = {}; TOWN = {};
  for (const [k, c] of Object.entries(cfg?.cities || {})) if (/^[a-z0-9]{1,20}$/.test(k) && c && typeof c === 'object') {
    const color = hex(c.color, NOCITY.color);
    CITY[k] = { ko: str(c.ko), en: str(c.en), q: str(c.q), near: (Array.isArray(c.near) ? c.near : []).map(x => str(x).toLowerCase()).filter(Boolean), color, dark: hex(c.dark, NOCITY.dark), rgb: [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)), pic: str(c.pic), order: num(c.order) };
  }
  for (const [k, v] of Object.entries(cfg?.towns || {})) TOWN[k.toLowerCase()] = str(v);
}
const GROUPS = { confirm: '출발 전 확인 필요', ticket: '티켓 · 패스 · 투어', train: '열차 · 앱', food: '식당 · 예약 여부 확인' };
const CELLS = ['a', 'b', 'c', 'd', 'e'];

const okPic = n => /^[\w-]{1,60}$/.test(str(n));

const str = v => (v == null ? '' : typeof v === 'object' ? '' : String(v));
const esc = v => str(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => (Number.isFinite(+v) ? +v : 0);
const byOrder = (a, b) => num(a.order) - num(b.order) || (a.id < b.id ? -1 : 1);

// 'YYYY-MM-DD' → 현지 날짜 (UTC로 읽지 않음)
function dateOf(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(str(s));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return { d, m: +m[2], day: +m[3], w: '일월화수목금토'[d.getDay()] };
}
const mmdd = s => { const d = dateOf(s); return d ? `${d.m}/${d.day}` : '날짜 없음'; };

// ---------- 구글지도 ----------
function okMapUrl(raw) {
  let u;
  try { u = new URL(str(raw)); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
  const h = u.hostname, p = u.pathname;
  const under = b => p === b || p.startsWith(b + '/');
  const ok = ((h === 'google.com' || h === 'www.google.com' || h === 'goo.gl') && under('/maps')) || h === 'maps.google.com' || h === 'maps.app.goo.gl';
  return ok ? u.href : '';
}
function nameFromUrl(url) {
  try {
    const u = new URL(url), m = /\/maps\/(?:place|search)\/([^/@]+)/.exec(u.pathname);
    const s = m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : u.searchParams.get('query') || u.searchParams.get('q') || '';
    return s.trim().slice(0, 200);
  } catch { return ''; }
}
// 입력칸의 글자 → null(빈칸) | {err} | {name, url?}
function parsePlace(text) {
  const t = str(text).normalize('NFC').trim().slice(0, 1500);
  if (!t) return null;
  const m = /https?:\/\/\S+/i.exec(t) || /(?:^|\s)((?:www\.)?google\.com\/maps\S*|maps\.google\.com\S*|maps\.app\.goo\.gl\S*|goo\.gl\/maps\S*)/i.exec(t);
  if (m) {
    const raw = (m[1] || m[0]).trim(), url = okMapUrl(/^https?:/i.test(raw) ? raw : 'https://' + raw);
    if (!url) return { err: '구글지도 링크만 쓸 수 있어요 (google.com/maps, maps.app.goo.gl). 장소 이름만 적어도 연결됩니다.' };
    const name = t.replace(raw, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    return { name: name || nameFromUrl(url), url };
  }
  if (/^\s*(javascript|data|vbscript|file|blob|intent)\s*:/i.test(t) || t.includes('://')) return { err: '구글지도 링크가 아니라서 저장하지 않았어요. 장소 이름을 적어 주세요.' };
  return { name: t.replace(/\s+/g, ' ').slice(0, 200) };
}
const placesOf = d => (Array.isArray(d?.places) ? d.places : []).filter(p => p && typeof p === 'object' && (str(p.name).trim() || okMapUrl(p.url)));
function placeQuery(name, city) {
  const n = str(name).trim(), c = cityOf(city);
  return !n || n.includes(',') || !c.q || c.near.some(x => n.toLowerCase().includes(x)) ? n : `${n}, ${c.q}`;
}
function placeLink(p, city) {
  const u = p.url && okMapUrl(p.url);
  return u || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(placeQuery(p.name, city));
}
const placeLabel = p => str(p.name).split(',')[0].trim() || str(p.name).trim() || '구글지도 링크';
const placeText = p => (p.url ? [str(p.name).trim(), p.url].filter(Boolean).join(' ') : str(p.name));
// 길찾기에 넣을 이름. 짧은 공유 링크는 이름을 알 수 없어 ''.
function placeStop(p, city) {
  if (p.url) { const n = nameFromUrl(p.url); return n.replace(/\|/g, ' '); }
  return placeQuery(p.name, city).replace(/\|/g, ' ');
}
// 하루 동선 → { segs:[{url, stops}], skipped, stops }
function routeOf(items, city) {
  const stops = []; let skipped = 0;
  for (const it of items) for (const p of placesOf(it)) {
    const s = placeStop(p, city);
    if (!s) { skipped++; continue; }
    if (stops[stops.length - 1] !== s) stops.push(s);
  }
  const segs = [], E = encodeURIComponent;
  for (let i = 0; i < stops.length - 1; i += 4) {
    const g = stops.slice(i, i + 5), way = g.slice(1, -1);
    segs.push({ stops: g, url: `https://www.google.com/maps/dir/?api=1&origin=${E(g[0])}&destination=${E(g[g.length - 1])}` + (way.length ? `&waypoints=${way.map(E).join('%7C')}` : '') });
  }
  return { segs, skipped, stops };
}

// ---------- 순서 ----------
const minutes = t => { const m = /^\s*(\d{1,2}):(\d{2})/.exec(str(t)); return m && +m[1] < 30 ? +m[1] * 60 + +m[2] : null; };
// list(자기 자신 제외, 순서대로)에서 time에 맞는 위치. 시각이 없으면 맨 끝.
function slotFor(list, time) {
  const t = minutes(time);
  if (t == null) return list.length;
  for (let i = 0; i < list.length; i++) { const m = minutes(list[i].time); if (m != null && m > t) return i; }
  return list.length;
}
function orderAt(list, i) {
  const a = list[i - 1], b = list[i];
  if (!a && !b) return 10;
  if (!b) return num(a.order) + 10;
  if (!a) return num(b.order) - 10;
  return (num(a.order) + num(b.order)) / 2;
}
const daySummary = (day, items) => str(day.summary).trim() || items.map(i => str(i.title).trim()).filter(Boolean).slice(0, 4).join(' · ');

// ---------- 구글 내 지도(My Maps)용 CSV: 장소 하나에 한 줄 ----------
function mapRows(days, items, lodging) {
  const M = new Map(); let skipped = 0;
  const add = (p, city, date, time, memo) => {
    const name = str(p.name).trim() || (p.url ? nameFromUrl(p.url) : '');
    if (!name) { skipped++; return; }
    const at = placeQuery(name, city), key = at.toLowerCase(), tail = at.includes(',') ? at.split(',').pop().trim() : '';
    const r = M.get(key) || { name: name.split(',')[0].trim() || name, at, date: [], time: [], town: TOWN[tail.toLowerCase()] || tail || cityOf(city).ko, memo: [] };
    for (const [k, v] of [['date', date], ['time', time], ['memo', memo]]) if (v && !r[k].includes(v)) r[k].push(v);
    M.set(key, r);
  };
  for (const d of days) for (const it of items.filter(x => x.day === d.id)) for (const p of placesOf(it)) add(p, d.city, mmdd(d.date), str(it.time).trim(), [str(it.title), str(it.note)].map(x => x.trim()).filter(Boolean).join(' - '));
  for (const l of lodging) for (const p of placesOf(l)) add(p, l.city, str(l.checkin).split('(')[0].trim(), '', ['숙소', str(l.name), str(l.nights)].map(x => x.trim()).filter(Boolean).join(' '));
  return { rows: [...M.values()].map(r => [r.name, r.at, r.date.join(', '), r.time.join(', '), r.town, r.memo.join(' / ')]), skipped };
}
// 엑셀이 수식으로 읽을 수 있는 첫 글자는 작은따옴표로 막는다
const csvCell = v => { let t = str(v).replace(/[\r\n\t]+/g, ' ').trim(); if (/^[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
const toCsv = rows => '\ufeff' + [['이름', '위치', '날짜', '시간', '도시', '메모'], ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

// 요금·이동 표를 구역(sec)별로, 표 순서대로 묶는다
function sections(tables) {
  const G = []; for (const t of tables.filter(t => t.view === 'money')) { const name = str(t.sec) || '요금·이동', g = G.find(x => x.name === name); g ? g.t.push(t) : G.push({ name, city: t.secCity, t: [t] }); }
  return G;
}
