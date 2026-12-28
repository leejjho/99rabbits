// 화면(app.js)과 PDF(pdf.js)가 같이 쓰는 순수 함수. DOM을 만지지 않는다.
// 도시 이름·색은 코드에 두지 않고 데이터(meta/config)에서 읽는다.
let CITY = {}, TOWN = {};
const NOCITY = { ko: '', en: '', q: '', near: [], rgb: [42, 44, 51], color: '#2a2c33', dark: '#f1f1ee', pic: '', order: 99 };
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
  if (p.url) { const n = nameFromUrl(p.url) || (str(p.name).trim() && placeQuery(p.name, city)); return n.replace(/\|/g, ' '); }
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
function mapRows(days, items, lodging, saved = [], fold = new Map()) {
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
  for (const s of saved) if (savedQ(s)) add({ name: savedQ(s) }, s.city, '', '', ['저장한 장소' + (str(fold.get(s.folder)?.name) ? ` (${str(fold.get(s.folder).name)})` : ''), str(s.note)].map(x => x.trim()).filter(Boolean).join(' - '));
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

// ---------- 저장한 장소: {name, addr, city, area, url, note, folder, category, addedAt, addedBy} ----------
const savedQ = s => { const n = str(s.name).trim(), a = str(s.addr).trim(); const g = str(s.area).trim(); return n && a ? `${n}, ${a}` : n && g ? `${n}, ${g}` : n ? placeQuery(n, s.city) : a; };
const savedLink = s => okMapUrl(s.url) || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(savedQ(s));
const plain = v => str(v).normalize('NFC').toLowerCase().replace(/[\s,.·'’()-]+/g, '');
const savedDup = (list, s) => list.find(x => (s.url && x.url === s.url) || (plain(s.name) && plain(x.name) === plain(s.name) && (!s.addr || !x.addr || plain(x.addr) === plain(s.addr))));
function guessCity(text) { const t = str(text).toLowerCase(); return cityKeys().find(k => CITY[k].q && (t.includes(CITY[k].q.toLowerCase()) || CITY[k].near.some(n => t.includes(n)))) || ''; }
const looksAddr = l => /^\d+[\s,-]|\b\d{4,5}\b|,.*\d|\d.*,|(시|군|구|동|로|길)\s*\d|(특별시|광역시|도)\s/.test(l);
// 구글지도 ‘공유’로 온 글(이름·주소·링크, 순서 무관) → {name, addr, url, note, badUrl}
function parseShared(title, text, link) {
  const out = { name: '', addr: '', url: '', note: '', badUrl: false }, raw = [title, text, link].map(v => str(v).normalize('NFC').slice(0, 3000)).join('\n');
  const rest = raw.replace(/https?:\/\/[^\s<>"]+|(?:www\.)?google\.com\/maps[^\s<>"]*|maps\.(?:google\.com|app\.goo\.gl)[^\s<>"]*|goo\.gl\/maps[^\s<>"]*/gi, m => {
    const u = m.replace(/[)\].,;'’]+$/, ''), ok = okMapUrl(/^https?:/i.test(u) ? u : 'https://' + u); if (ok) out.url = out.url || ok; else out.badUrl = true; return '\n';
  });
  if (/^\s*(javascript|data|vbscript|file|blob|intent)\s*:/im.test(rest) || rest.includes('://')) out.badUrl = true;
  const seen = new Set(), lines = rest.split(/[\r\n]+/).map(l => l.replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s*[-·–|]\s*(google (maps|지도)|구글 ?지도)\s*$/i, '').replace(/\s+/g, ' ').trim())
    .filter(l => l && !/^(google (maps|지도)|구글 ?지도)$/i.test(l) && !/:\/\/|^(javascript|data|vbscript|file|blob|intent)\s*:/i.test(l) && !/^[\d.,]+\s*(★|\(|$)/.test(l) && !/^(전화|tel)?[:\s]*\+?[\d\s()-]{7,}$/i.test(l) && !seen.has(l) && seen.add(l));
  const long = out.url ? nameFromUrl(out.url) : '';
  let i = lines.findIndex(l => !looksAddr(l)); if (i < 0) i = lines.length ? 0 : -1;
  if (i >= 0) out.name = lines.splice(i, 1)[0];
  if (long && !out.name) out.name = long;
  let addr = lines.filter(looksAddr); const other = lines.filter(l => !looksAddr(l));
  if (!addr.length) { const m = /^([^,\d][^,]*?)\s*,\s*(.+)$/.exec(out.name); if (m) { out.name = m[1]; addr = [m[2]]; } else if (other.length) addr = [other.shift()]; }
  out.name = out.name.slice(0, 200); out.addr = addr.join(', ').slice(0, 300); out.note = other.join('\n').slice(0, 1000); return out;
}

// ---------- 여행 만들기 ----------
const PALETTE = ['#1f3c88', '#a81d2a', '#8a5200', '#1b6b3a', '#6a2c91', '#0b6470', '#a3245f', '#7a3b1d', '#3b4a5a', '#5a5a12'];
const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const blend = (h, to, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - k) + parseInt(to.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
// 흰 글자가 읽히도록 어둡게, 어두운 화면용은 밝게 맞춘다
function safeColor(h) { h = /^#[0-9a-f]{6}$/i.test(h) ? h.toLowerCase() : PALETTE[0]; while (contrast(h, '#ffffff') < 5) h = blend(h, '#000000', 0.08); return h; }
function darkOf(h) { while (contrast(h, '#101114') < 7) h = blend(h, '#ffffff', 0.1); return h; }
const iso = d => `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s, n) => { const d = dateOf(s).d; return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)); };
const diffDays = (a, b) => { const u = s => { const m = str(s).split('-').map(Number); return Date.UTC(m[0], m[1] - 1, m[2]); }; return Math.round((u(b) - u(a)) / 864e5); };
const goodDate = s => { const d = dateOf(s); return !!d && iso(d.d) === s && d.d.getFullYear() >= 2000 && d.d.getFullYear() < 2100; };
const dateList = (a, b) => Array.from({ length: Math.min(diffDays(a, b) + 1, 400) }, (_, i) => addDays(a, i));
function fmtRange(a, b) { const x = dateOf(a), y = dateOf(b); if (!x || !y) return ''; const Y = d => d.d.getFullYear(), one = d => `${Y(d)}. ${d.m}. ${d.day} (${d.w})`; return a === b ? one(x) : `${one(x)} – ${Y(x) === Y(y) ? `${y.m}. ${y.day} (${y.w})` : one(y)}`; }
// 연속한 날들의 도시 → [{key, start, end}]
function cityRuns(days) { const R = []; for (const d of days) { const l = R[R.length - 1]; if (!Object.hasOwn(CITY, d.city)) { R.push(null); continue; } l && l.key === d.city && diffDays(l.end, d.date) === 1 ? (l.end = d.date) : R.push({ key: d.city, start: d.date, end: d.date }); } return R.filter(Boolean); }
// 여행 목록에 보일 요약
function tripSummary(name, days, cities, extra) {
  const D = days.filter(d => !d.off && goodDate(d.date)).map(d => d.date).sort(), used = new Set(days.map(d => d.city));
  return { name: str(name).slice(0, 80) || '여행', start: D[0] || '', end: D[D.length - 1] || '', cities: Object.entries(cities || {}).filter(([k, c]) => used.has(k) && c.q).sort((a, b) => num(a[1].order) - num(b[1].order)).slice(0, 20).map(([, c]) => ({ name: str(c.ko).slice(0, 40), color: safeColor(c.color) })), ...extra };
}
// 백업 파일의 문서: Firestore에 넣을 수 있는 모양만 통과
function cleanDoc(v, deep = 0) {
  if (v === null || typeof v === 'boolean') return v; if (typeof v === 'string') return v.slice(0, 20000); if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (Array.isArray(v)) return deep > 6 ? [] : v.slice(0, 500).filter(x => !Array.isArray(x)).map(x => cleanDoc(x, deep + 1));
  if (typeof v !== 'object' || deep > 6) return null; const o = {}; for (const [k, x] of Object.entries(v).slice(0, 500)) if (k && k.length <= 80 && !/^__|[\u0000]/.test(k)) o[k] = cleanDoc(x, deep + 1); return o;
}

// ---------- 좌표 ----------
const okLL = o => { const a = o?.lat, b = o?.lng; return typeof a === 'number' && typeof b === 'number' && Math.abs(a) <= 85 && Math.abs(b) <= 180 && (a || b) ? [a, b] : null; };
// 구글지도 긴 주소 속 좌표: 장소 자체(!3d!4d)가 먼저, 없으면 화면 중심(@)
function coordsFromUrl(u) {
  if (!okMapUrl(u)) return null; const t = str(u), m = /!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/.exec(t) || /\/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/.exec(t); return m ? okLL({ lat: +m[1], lng: +m[2] }) : null;
}
const llOf = o => { const a = okLL(o) || (o?.url && coordsFromUrl(o.url)); return a ? { lat: a[0], lng: a[1] } : {}; };

// ---------- 이름 맞추기 (핀 위치 찾기) ----------
const fold = v => str(v).normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC').toLowerCase().replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ø/g, 'o');
const words = v => fold(v).replace(/['’`]/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// 가게 종류나 관사처럼 어디에나 있는 말. 이것만 같으면 같은 곳으로 보지 않는다
const COMMON = new Set('the a an of and at le la les l de du des d et a au aux il lo i gli di del della delle dei e al alla in restaurant restaurants ristorante trattoria osteria pizzeria pizza bar cafe caffe coffee bistro bistrot brasserie boulangerie patisserie gelateria pub club hotel museum musee museo market store shop piazza place square street rue via 레스토랑 식당 카페 커피 바 광장 박물관 미술관 성당 공원 시장 다리 거리 역'.split(' '));
const simpleName = (name, city) => { const c = new Set(words(city)); return str(name).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—|/~]\s|[|/~]/)[0].split(/\s+/).filter(w => !words(w).length || !words(w).every(x => c.has(x))).join(' ').replace(/\s+/g, ' ').trim(); };
// 2 확실, 1 애매, 0 다름
function nameMatch(want, have, city) {
  const c = new Set(words(city)), key = v => words(v).filter(w => !COMMON.has(w) && !c.has(w)), A = words(want).filter(w => !c.has(w)), B = words(have).filter(w => !c.has(w)), a = [...new Set(key(want))], b = [...new Set(key(have))];
  if (!A.length || !B.length) return 0; const same = A.join('') === B.join(''); if (same) return a.length || A.join('').length >= 6 ? 2 : 1; if (!a.length || !b.length) return 0;
  const hit = a.filter(w => b.includes(w)), solid = hit.some(w => w.length >= 4 || /[^\x00-\x7f]/.test(w) && w.length >= 2); if (hit.length === a.length && hit.length === b.length && solid) return 2;
  if (hit.length === a.length && a.length >= 2 && b.length - a.length <= 1) return 2; if (solid && hit.length / Math.min(a.length, b.length) >= 0.5) return 1;
  const x = a.join(''), y = b.join(''); return Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)) ? 1 : 0;
}
function bestMatch(R, want, city, box) {
  const L = []; for (const x of R) {
    const ll = okLL({ lat: Number(x?.lat), lng: Number(x?.lon) }); if (!ll || ll[0] < box.s || ll[0] > box.n || ll[1] < box.w || ll[1] > box.e) continue;
    const names = [x.name, ...Object.entries(x.namedetails && typeof x.namedetails === 'object' ? x.namedetails : {}).filter(([k]) => /^(name|alt_name|official_name|short_name|old_name|brand)(:|$)/.test(k)).flatMap(([, v]) => str(v).split(';'))].map(str).filter(Boolean), m = Math.max(0, ...names.map(n => nameMatch(want, n, city)));
    if (m) L.push({ ll, m: ['highway', 'boundary', 'waterway', 'landuse'].includes(x.category) ? 1 : m, name: str(x.display_name || x.name).slice(0, 300) });
  }
  if (!L.length) return null; const top = L.filter(x => x.m === 2), b = top[0] || L[0], far = top.some(x => Math.hypot(x.ll[0] - b.ll[0], (x.ll[1] - b.ll[1]) * Math.cos(b.ll[0] * Math.PI / 180)) > 0.003); // 같은 이름이 300m 넘게 떨어져 또 있으면(체인점) 사람에게 묻는다
  return { ll: b.ll.map(v => +v.toFixed(6)), name: b.name, sure: b.m === 2 && !far && !box.big };
}

// ---------- 탑승권 ----------
const LATIN = /^[A-Z][A-Z '-]{0,39}$/; // 여권 철자: 영어 대문자, 빈칸, - '
const okHttps = raw => { try { const u = new URL(str(raw).trim()); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
const FLYKEYS = { no: 12, from: 3, to: 3, date: 10, dep: 5, arr: 5, leg: 4, ref: 40, air: 60, term: 60, seat: 200, bag: 100, memo: 1000, url: 1000 };
// 적은 칸 → {err} | {d: null(빈칸)} | {d: 저장할 모양}. 날짜만 있으면 빈칸으로 본다
function cleanFlight(v) {
  const d = {}; for (const [k, n] of Object.entries(FLYKEYS)) { const t = str(v?.[k]).normalize('NFC').trim().slice(0, n); if (t) d[k] = t; } for (const k of ['no', 'from', 'to']) if (d[k]) d[k] = d[k].toUpperCase().replace(/\s+/g, ' ');
  if (!Object.keys(d).some(k => k !== 'date' && k !== 'leg')) return { d: null }; for (const k of ['from', 'to']) if (d[k] && !/^[A-Z]{3}$/.test(d[k])) return { err: '공항은 영어 세 글자로 적어 주세요. 예: ICN' };
  if (d.date && !goodDate(d.date)) return { err: '날짜를 다시 확인해 주세요.' }; for (const k of ['dep', 'arr']) if (d[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d[k])) return { err: '시각을 다시 확인해 주세요. 예: 09:10' };
  if (d.url) { const u = okHttps(d.url); if (!u) return { err: '예약 페이지는 https:// 로 시작하는 주소만 넣을 수 있어요.' }; d.url = u; } return { d };
}
const boardMap = m => Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {}).filter(([k, d]) => /^[\w-]{1,60}$/.test(k) && d && typeof d === 'object' && !Array.isArray(d)).slice(0, 30);
const flightList = m => boardMap(m).map(([id, d]) => { const o = { id, o: num(d.o) }; for (const k in FLYKEYS) o[k] = str(d[k]).slice(0, FLYKEYS[k]); if (!goodDate(o.date)) o.date = ''; return o; }).sort((a, b) => ((a.date || '9') + a.dep < (b.date || '9') + b.dep ? -1 : (a.date || '9') + a.dep > (b.date || '9') + b.dep ? 1 : a.o - b.o || (a.id < b.id ? -1 : 1)));
// 둘이 동시에 들어와 같은 띠에 같은 색이 되면, 보여 줄 때 다음 색으로 민다
function paxList(m) {
  const L = boardMap(m).map(([id, d]) => ({ id, sur: str(d.sur).slice(0, 40), given: str(d.given).slice(0, 40), animal: Object.hasOwn(ANIMALS, str(d.animal)) ? d.animal : '', colour: Math.max(0, Math.round(num(d.colour))), o: num(d.o) })).filter(p => p.sur || p.given).sort((a, b) => a.o - b.o || (a.id < b.id ? -1 : 1)), used = new Set();
  for (const p of L) { while (used.has(p.animal + p.colour)) p.colour++; used.add(p.animal + p.colour); } return L;
}

// ---------- 합치기: 내 여행 → 같이 쓰는 여행. 무엇을 넣을지 정하기만 하고 쓰지는 않는다 ----------
const deepCanon = v => (Array.isArray(v) ? `[${v.map(deepCanon)}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + deepCanon(v[k]))}}` : JSON.stringify(v));
// 넣을 칸만 골라 새로 만든다. 사진, 확인 표시, 위치 찾기 기록은 옮기지 않는다
const some = (d, ks) => { const o = {}; for (const k of ks) if (str(d[k]).trim()) o[k] = str(d[k]); return o; };
const mergeItem = (i, note, near) => ({ ...some(i, ['title', 'time', 'move', ...(note ? ['note'] : [])]), places: placesOf(i).map(p => ({ name: near(str(p.name), p), ...(p.url && okMapUrl(p.url) ? { url: okMapUrl(p.url) } : {}), ...llOf(p) })) });
const mergePlace = (s, note) => ({ ...some(s, ['name', 'addr', 'area', 'category', ...(note ? ['note'] : [])]), ...(okMapUrl(s.url) ? { url: okMapUrl(s.url) } : {}), ...llOf(s) });
const mergeCheck = (c, note) => ({ ...some(c, ['text', ...(note ? ['note'] : [])]), group: GROUPS[c.group] ? c.group : 'ticket', done: false });
