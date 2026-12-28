// A4 가로 PDF 전용 렌더러. 화면 레이아웃과 무관하게 데이터만 받아 직접 배치한다.
// 모든 글은 먼저 줄로 나눠 높이를 잰 뒤 그린다. 자리가 모자라면 다음 단·다음 쪽으로 흐른다.
window.TripPDF = (() => {
const PW = 297, PH = 210, MX = 11, TOP = 27, BOT = 197, PT = 25.4 / 72, GAP = 8, FULL = BOT - TOP;
const INK = [17, 17, 17], MUT = [77, 77, 77], RULE = [200, 200, 200], YEL = [255, 210, 31];
let doc, fonts, adv, ras, segm, cvs;

// ---------- 글자 ----------
function clean(v) {
  return str(v).normalize('NFC').replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n').replace(/[\t\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
}
const clusters = s => (segm ? Array.from(segm.segment(s), x => x.segment) : Array.from(s));
// 글꼴에 있는 글자는 벡터로, 없는 글자(이모지·한자 등)는 기기 글꼴로 그린 그림으로
function glyph(cl, b) {
  const key = (b ? 'b' : 'r') + cl; let g = adv.get(key); if (g) return g;
  const m = fonts[b ? 1 : 0], code = cl.length === 1 ? cl.charCodeAt(0) : 0, id = code && !/\p{M}/u.test(cl) ? m.characterToGlyph(code) : 0;
  g = id ? { v: true, w: m.hmtx.forGlyph(id).advance / m.head.unitsPerEm } : { v: false, w: 0 };
  adv.set(key, g); return g;
}
function raster(t, b, c) {
  const key = (b ? 'b' : 'r') + c.join() + t; let r = ras.get(key); if (r) return r;
  const E = 96, font = `${b ? 700 : 400} ${E}px "Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif`;
  let x = cvs.getContext('2d'); x.font = font; const w = x.measureText(t).width;
  if (!(w > 0.5)) { r = { w: 0 }; ras.set(key, r); return r; }
  cvs.width = Math.ceil(w) + 12; cvs.height = Math.ceil(E * 1.5); x = cvs.getContext('2d'); x.font = font; x.textBaseline = 'alphabetic'; x.fillStyle = `rgb(${c})`; x.fillText(t, 6, E * 1.08);
  r = { w: w / E, pad: 6 / E, iw: cvs.width / E, ih: cvs.height / E, up: 1.08, url: cvs.toDataURL('image/png'), id: 'g' + ras.size };
  ras.set(key, r); return r;
}
// 글 조각들 [{t,s,b,c,bg,url}] → 폭 width(mm)에 맞춘 줄들
function lay(runs, width) {
  const lines = []; let cur = [], x = 0, lastSize = 10;
  const push = () => { const s = cur.length ? Math.max(...cur.map(a => a.r.s)) : lastSize; lines.push({ h: s * PT * 1.42, s, segs: cur }); cur = []; x = 0; };
  let word = [], ww = 0;
  const add = a => { const l = cur[cur.length - 1]; if (l && l.r === a.r && l.v === a.v && a.v) { l.t += a.t; l.w += a.w; } else cur.push({ ...a, x }); x += a.w; };
  const flush = () => {
    if (!word.length) return;
    if (x > 0 && x + ww > width + 0.01) { trim(); push(); }
    for (const a of word) { if (x > 0 && x + a.w > width + 0.01) push(); add(a); }
    word = []; ww = 0;
  };
  const trim = () => { const l = cur[cur.length - 1]; if (l && l.v && / $/.test(l.t)) { const n = l.t.replace(/ +$/, ''); l.w -= (l.t.length - n.length) * l.sp; l.t = n; if (!n) cur.pop(); } };
  for (const r of runs) {
    const mm = r.s * PT, sp = glyph(' ', r.b).w * mm; lastSize = r.s;
    let bad = '';
    const endBad = () => { if (!bad) return; const g = raster(bad, r.b, r.c || INK); if (g.w) { let w = g.w * mm; const k = w > width ? width / w : 1; word.push({ t: bad, v: false, g, k, w: w * k, r, sp }); ww += w * k; } bad = ''; };
    for (const cl of clusters(clean(r.t))) {
      if (cl === '\n') { endBad(); flush(); push(); continue; }
      if (cl === ' ' && !r.nb) { endBad(); flush(); if (x > 0 && x + sp <= width) add({ t: ' ', v: true, w: sp, r, sp }); continue; }
      const g = glyph(cl, r.b);
      if (!g.v) { bad += cl; if (bad.length > 12) endBad(); continue; }
      endBad(); word.push({ t: cl, v: true, w: g.w * mm, r, sp }); ww += g.w * mm;
      if (/[→/·–—,]/.test(cl)) flush();
    }
    endBad();
  }
  flush(); trim(); if (cur.length || !lines.length) push();
  return lines;
}
const linesH = L => L.reduce((a, l) => a + l.h, 0);
const natW = runs => Math.max(0, ...lay(runs, 1e6).map(l => l.segs.reduce((a, s) => a + s.w, 0)));
function drawLine(l, x, y, align, w) {
  const base = y + l.h * 0.5 + l.s * PT * 0.355, tw = l.segs.reduce((a, s) => a + s.w, 0), dx = align === 'c' ? (w - tw) / 2 : align === 'r' ? w - tw : 0;
  for (const s of l.segs) {
    const X = x + dx + s.x, mm = s.r.s * PT;
    if (s.r.bg) { doc.setFillColor(...s.r.bg); doc.rect(X - 0.7, base - mm * 0.98, s.w + 1.4, mm * 1.3, 'F'); }
    if (s.v) { doc.setFont('KR', s.r.b ? 'bold' : 'normal'); doc.setFontSize(s.r.s); doc.setTextColor(...(s.r.c || INK)); doc.text(s.t, X, base); }
    else { const g = s.g, m2 = mm * s.k; doc.addImage(g.url, 'PNG', X - g.pad * m2, base - g.up * m2, g.iw * m2, g.ih * m2, g.id, 'FAST'); }
    if (s.r.url) { doc.link(X, y, s.w, l.h, { url: s.r.url }); doc.setDrawColor(...(s.r.c || INK)); doc.setLineWidth(0.15); doc.line(X, base + 0.8, X + s.w, base + 0.8); }
  }
}

// ---------- 행: 칸마다 줄 목록을 갖고, 필요하면 줄 단위로 잘린다 ----------
const row = (cells, o = {}) => ({ pt: 1, pb: 1, ...o, cells });
const rowH = r => Math.max(r.min || 0, ...r.cells.map(c => linesH(c.L))) + r.pt + r.pb;
function drawRow(r, x, y) { const h = rowH(r); r.deco?.(x, y, h, r); for (const c of r.cells) { let cy = y + r.pt; for (const l of c.L) { drawLine(l, x + c.x, cy, c.al, c.w); cy += l.h; } } return h; }
function splitRow(r, avail) {
  const room = avail - r.pt - r.pb; let any = false;
  const A = [], B = [];
  for (const c of r.cells) { let h = 0, k = 0; while (k < c.L.length && h + c.L[k].h <= room) h += c.L[k++].h; if (k) any = true; A.push({ ...c, L: c.L.slice(0, k) }); B.push({ ...c, L: c.L.slice(k) }); }
  return any ? [{ ...r, cells: A, min: 0 }, { ...r, cells: B, min: 0, cont: true }] : null;
}
const blockH = b => (b.head ? rowH(b.head) : 0) + b.rows.reduce((a, r) => a + rowH(r), 0);

// ---------- 흐름: 단 목록에 블록을 채운다. dry면 쪽수만 센다 ----------
function flow(blocks, frame, cols, dry) {
  let pages = 0, ci = cols.length, y = 0, top = true;
  const next = () => { ci++; if (ci >= cols.length) { ci = 0; pages++; if (!dry) frame(pages > 1); } y = TOP; top = true; };
  const put = (r) => { const h = rowH(r); if (!dry) drawRow(r, cols[ci].x, y); y += h; top = false; };
  next();
  for (const b of blocks) {
    const H = blockH(b), left = () => BOT - y;
    if (H <= left()) { if (b.head) put(b.head); b.rows.forEach(put); y += b.gap ?? 6; continue; }
    if (H <= FULL) { next(); if (b.head) put(b.head); b.rows.forEach(put); y += b.gap ?? 6; continue; }
    // 한 단보다 긴 블록: 머리글을 반복하며 행 → 줄 단위로 나눈다
    const h0 = b.head ? rowH(b.head) : 0;
    if (!top && left() < FULL * 0.45) next();
    if (b.head) put(b.head);
    const rows = b.rows.slice();
    while (rows.length) {
      const r = rows[0], h = rowH(r);
      if (h <= left()) { put(r); rows.shift(); continue; }
      const again = () => { next(); const c = b.contHead || b.head; if (c) put(c); };
      if (h <= FULL - h0 && !(top)) { again(); if (rowH(r) <= left()) { put(r); rows.shift(); continue; } }
      const sp = splitRow(r, left());
      if (sp) { put(sp[0]); rows[0] = sp[1]; again(); } else if (y > TOP + h0 + 1) again(); else { put(r); rows.shift(); }
    }
    y += b.gap ?? 6;
  }
  return pages;
}
// 쪽수가 늘지 않는 한 가장 큰 글씨를 고른다
function best(makeBlocks, cols, scales = [1.5, 1.4, 1.3, 1.22, 1.14, 1.07, 1]) {
  const cost = b => [flow(b, null, cols, true), b.filter(x => blockH(x) > FULL).length], [n, m] = cost(makeBlocks(1));
  for (const s of scales) { const b = makeBlocks(s), [p, q] = s === 1 ? [0, 0] : cost(b); if (p <= n && q <= m) return b; } // 쪽수도, 나뉘는 블록도 늘지 않게
}
const COL2 = () => { const w = (PW - MX * 2 - GAP) / 2; return [{ x: MX, w }, { x: MX + w + GAP, w }]; };

// ---------- 쪽 틀 ----------
let secs;
function frame(title, sub, rgb, sec) {
  return cont => {
    if (secs.length) doc.addPage('a4', 'landscape'); secs.push({ sec, rgb });
    doc.setFillColor(...rgb); doc.rect(0, 0, PW, 4, 'F');
    let z = 20, T; do { T = lay([{ t: title + (cont ? ' (계속)' : ''), s: z, b: true, c: rgb }], 190); } while (T.length > 1 && (z -= 1) >= 10); // 긴 제목은 줄여서 한 줄로
    const L = T[0]; let ty = 13.2 - L.h / 2; if (T.length > 1) ty = 5; for (const l of T.slice(0, 3)) { drawLine(l, MX, ty); ty += l.h; }
    if (sub) { const w = L.segs.reduce((a, s) => a + s.w, 0); const S = lay([{ t: sub, s: 11, c: MUT }], PW - MX * 2 - w - 6)[0]; drawLine(S, MX, 11.4, 'r', PW - MX * 2); }
    doc.setDrawColor(...rgb); doc.setLineWidth(0.7); doc.line(MX, 21, PW - MX, 21);
  };
}
function footers(name) {
  const n = secs.length;
  secs.forEach((s, i) => { doc.setPage(i + 1); doc.setDrawColor(...RULE); doc.setLineWidth(0.2); doc.line(MX, 200, PW - MX, 200);
    drawLine(lay([{ t: s.sec, s: 10, b: true, c: s.rgb }, { t: '   ' + name, s: 10, c: MUT }], 205)[0], MX, 201.5); drawLine(lay([{ t: `ONYVA  ·  ${i + 1} / ${n}`, s: 10, c: MUT }], 60)[0], PW - MX - 60, 201.5, 'r', 60); });
}
const rule = (rgb = RULE, lw = 0.15) => (w => (x, y, h) => { doc.setDrawColor(...rgb); doc.setLineWidth(lw); doc.line(x, y + h, x + w, y + h); });
const tag = s => ({ t: '확인 필요', s, b: true, c: INK, bg: YEL, nb: true });

// ---------- 일정 블록 ----------
function dayBlock(d, its, i, w, k) {
  const c = cityOf(d.city), dt = dateOf(d.date), B = 10.6 * k, N = Math.max(10, 10 * k), bar = c.rgb, dl = dt ? `${dt.m}/${dt.day} ${dt.w}` : '날짜 없음';
  const lead = natW([{ t: dl, s: 14 * k, b: true }]) + 7, no = i == null ? '' : `DAY ${i + 1}`, nw = natW([{ t: no, s: 10, b: true }]) + 4;
  const head = cont => row([{ x: 3, w: lead, L: lay([{ t: dl, s: 14 * k, b: true, c: [255, 255, 255] }], lead) }, { x: lead + 2, w: w - lead - nw - 4, L: lay([{ t: clean(d.title) + (cont ? ' (계속)' : ''), s: 13 * k, b: true, c: [255, 255, 255] }], w - lead - nw - 4) }, { x: w - nw - 2, w: nw, al: 'r', L: lay([{ t: no, s: 10, b: true, c: [255, 255, 255] }], nw + 1) }],
    { pt: 1.5, pb: 1.5, deco: (x, y, h) => { doc.setFillColor(...bar); doc.rect(x, y, w, h, 'F'); } });
  const rows = [], tw = 21 * k, bx = tw + 5, bw = w - bx - 1;
  const meta = [str(d.stay) && `숙소 ${clean(d.stay)}`, clean(d.tag)].filter(Boolean).join('  ·  ');
  const top = []; if (meta) top.push({ t: meta, s: N, c: MUT }); if (str(d.note)) top.push({ t: (top.length ? '\n' : '') + clean(d.note), s: N }); if (d.flag) { top.push({ t: top.length ? '\n' : '', s: N }, tag(N), { t: '  ' + clean(d.flagNote), s: N }); }
  if (top.length) rows.push(row([{ x: 1, w: w - 2, L: lay(top, w - 2) }], { deco: rule()(w) }));
  const list = its.length ? its : [{ title: '일정 없음', dim: true }];
  list.forEach((it, j) => {
    const body = []; if (str(it.move).trim()) body.push({ t: '↓ ' + clean(it.move) + '\n', s: N, b: true, c: bar });
    const ps = placesOf(it), title = clean(it.title).trim() || '(제목 없음)', hit = ps.length === 1 && ps[0].name && title.includes(clean(placeLabel(ps[0]))) ? ps[0] : null;
    body.push({ t: title, s: B, b: !it.dim, c: it.dim ? MUT : INK, url: hit ? placeLink(hit, d.city) : '' });
    if (!hit) ps.forEach(p => body.push({ t: '   ', s: N }, { t: clean(p.name && !p.url ? placeLabel(p) : p.name || '구글지도 링크'), s: N, c: bar, url: placeLink(p, d.city) }));
    if (str(it.note).trim()) body.push({ t: '\n' + clean(it.note).trim(), s: N, c: MUT });
    if (it.flag) body.push({ t: '\n', s: N }, tag(N), { t: '  ' + clean(it.flagNote), s: N });
    const last = j === list.length - 1;
    rows.push(row([{ x: 0, w: tw, al: 'r', L: str(it.time).trim() ? lay([{ t: clean(it.time).trim(), s: 12.5 * k, b: true, c: bar }], tw) : [] }, { x: bx, w: bw, L: lay(body, bw) }], { pt: 0.9 * k, pb: 1.1 * k,
      deco: (x, y, h, r) => { doc.setDrawColor(...bar); doc.setLineWidth(0.5); doc.line(x + tw + 2.5, y, x + tw + 2.5, y + h); if (!r.cont) { doc.setFillColor(...bar); doc.circle(x + tw + 2.5, y + 0.9 * k + B * PT * 0.71, str(it.time).trim() ? 1.25 : 0.8, 'F'); } if (!last) { doc.setDrawColor(...RULE); doc.setLineWidth(0.12); doc.line(x + bx, y + h, x + w, y + h); } } }));
  });
  return { head: head(false), contHead: head(true), rows, gap: 6 };
}

// ---------- 표 ----------
function widths(cells, w, s) { // 칸 폭: 짧은 칸은 필요한 만큼, 나머지는 긴 칸이 나눠 갖는다
  const n = cells[0].length, nat = Array.from({ length: n }, (_, i) => Math.max(8, ...cells.map(r => natW([{ t: r[i], s, b: true }]) + 4)));
  const sum = nat.reduce((a, b) => a + b, 0);
  if (sum <= w) { const e = (w - sum) / n; return n === 2 ? [Math.min(nat[0] + 6, w / 2), w - Math.min(nat[0] + 6, w / 2)] : nat.map(x => x + e); }
  const fair = w / n, small = nat.map(x => x <= fair), used = nat.reduce((a, x, i) => a + (small[i] ? x : 0), 0), big = nat.reduce((a, x, i) => a + (small[i] ? 0 : Math.min(x, w)), 0);
  return nat.map((x, i) => (small[i] ? x : ((w - used) * Math.min(x, w)) / big));
}
function tableBlock(t, rs, w, k) {
  const c = cityOf(t.city).rgb, S = 10.2 * k, N = Math.max(10, 10 * k), cols = (Array.isArray(t.cols) && t.cols.length ? t.cols : ['내용']).slice(0, 5).map(clean);
  const data = rs.map(r => cols.map((_, i) => clean(r[CELLS[i]]) + (i === cols.length - 1 && r.flag ? '   확인 필요' : ''))), W = widths([cols, ...(data.length ? data : [cols])], w, S);
  const X = W.map((_, i) => W.slice(0, i).reduce((a, b) => a + b, 0)), one = cols.length === 1;
  const mk = cont => { const h = [{ t: clean(t.title) + (cont ? ' (계속)' : ''), s: 13 * k, b: true, c }]; if (!cont && str(t.sub)) h.push({ t: '\n' + clean(t.sub), s: N, c: MUT }); return row([{ x: 0, w, L: lay(h, w) }], { pt: 0, pb: 1.2, deco: rule(c, 0.6)(w) }); };
  const rows = [];
  if (!one) rows.push(row(cols.map((h, i) => ({ x: X[i] + 1.5, w: W[i] - 3, L: lay([{ t: h, s: 10, b: true, c: MUT }], W[i] - 3) })), { deco: rule()(w) }));
  const half = (w - 3) / 2 - 2, pair = one && rs.length > 1 && !rs.some(r => r.flag || r.mark) && rs.every(r => natW([{ t: '·  ' + clean(r.a), s: S }]) <= half);
  if (pair) for (let j = 0; j < rs.length; j += 2) rows.push(row(rs.slice(j, j + 2).map((r, i) => ({ x: 1.5 + i * (half + 3), w: half, L: lay([{ t: '·  ' + clean(r.a), s: S }], half) })), { deco: rule()(w) }));
  else rs.forEach((r, j) => rows.push(row(cols.map((_, i) => ({ x: X[i] + 1.5, w: W[i] - 3, L: lay([{ t: (one ? '·  ' : '') + clean(r[CELLS[i]]), s: S, b: !!r.mark || (!i && !one) }, ...(i === cols.length - 1 && r.flag ? [{ t: '  ', s: S }, tag(N)] : [])], W[i] - 3) })), { deco: (x, y, h) => { if (r.mark) { doc.setFillColor(...c.map(v => Math.round(255 - (255 - v) * 0.14))); doc.rect(x, y, w, h, 'F'); } rule()(w)(x, y, h); } })));
  if (!rs.length) rows.push(row([{ x: 1.5, w: w - 3, L: lay([{ t: '내용 없음', s: S, c: MUT }], w - 3) }], { deco: rule()(w) }));
  const foot = []; if (str(t.note)) foot.push({ t: clean(t.note), s: N, c: MUT }); if (t.flag) foot.push({ t: foot.length ? '\n' : '', s: N }, tag(N), { t: '  ' + clean(t.flagNote), s: N });
  if (foot.length) rows.push(row([{ x: 0, w, L: lay(foot, w) }]));
  return { head: mk(false), contHead: mk(true), rows, gap: 7 };
}
function checkBlock(title, L, w, k, rgb, alert) {
  const S = 10.4 * k, N = Math.max(10, 10 * k), head = cont => row([{ x: alert ? 2.5 : 0, w: w - 4, L: lay([{ t: title + (cont ? ' (계속)' : ''), s: 13 * k, b: true, c: alert ? INK : rgb }], w - 4) }], alert ? { pt: 1.2, pb: 1.2, deco: (x, y, h) => { doc.setFillColor(...YEL); doc.rect(x, y, w, h, 'F'); } } : { pt: 0, pb: 1.2, deco: rule(rgb, 0.6)(w) });
  const rows = (L.length ? L : [{ text: '항목 없음', none: 1 }]).map(x => row([{ x: 8, w: w - 8, L: lay([{ t: clean(x.text) || '(내용 없음)', s: S, b: !!str(x.note) }, ...(x.done ? [{ t: '  완료', s: N, b: true, c: MUT }] : []), ...(str(x.note) ? [{ t: '\n' + clean(x.note), s: N, c: MUT }] : [])], w - 8) }], { pt: 1.1, pb: 1.1, deco: (X, y, h, r) => { rule()(w)(X, y, h); if (r.cont || x.none) return; doc.setDrawColor(...INK); doc.setLineWidth(0.35); const q = y + 1.1 + S * PT * 0.71 - 1.9; doc.rect(X + 1.5, q, 3.8, 3.8); if (x.done) { doc.setLineWidth(0.6); doc.line(X + 2.2, q + 2, X + 3.1, q + 2.9); doc.line(X + 3.1, q + 2.9, X + 4.7, q + 0.8); } } }));
  return { head: head(false), contHead: head(true), rows, gap: 7 };
}
function lodgeBlock(L, w, k) {
  const S = 10.4 * k, N = Math.max(10, 10 * k), head = c => row([{ x: 0, w, L: lay([{ t: '숙소' + (c ? ' (계속)' : ''), s: 13 * k, b: true }], w) }], { pt: 0, pb: 1.2, deco: rule(INK, 0.6)(w) });
  return { head: head(false), contHead: head(true), gap: 7, rows: L.map(l => { const c = cityOf(l.city), p = placesOf(l)[0]; return row([{ x: 1, w: 20, L: lay([{ t: c.ko, s: S, b: true, c: c.rgb }], 20) }, { x: 22, w: w - 22, L: lay([{ t: clean(l.name) || '(이름 없음)', s: S * 1.12, b: true, url: p ? placeLink(p, l.city) : '' }, { t: (str(l.room) ? '\n' + clean(l.room) : '') + `\n체크인 ${clean(l.checkin) || '–'}  ·  체크아웃 ${clean(l.checkout) || '–'}  ·  ${clean(l.nights) || '–'}`, s: S }, ...(str(l.note) ? [{ t: '\n' + clean(l.note), s: N, c: MUT }] : []), ...(l.flag ? [{ t: '\n', s: N }, tag(N), { t: '  ' + clean(l.flagNote), s: N }] : [])], w - 22) }], { pt: 1.3, pb: 1.3, deco: rule()(w) }); }) };
}

// ---------- 전체 ----------
async function get(url, on) {
  const r = await fetch(url); if (!r.ok) throw Object.assign(Error(url), { msg: '글꼴이나 지도 파일을 받지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.' });
  if (!r.body?.getReader || !on) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), P = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; P.push(value); n += value.length; on(n); }
  const o = new Uint8Array(n); let k = 0; for (const p of P) { o.set(p, k); k += p.length; } return o;
}
const bin = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return s; };
const tick = () => new Promise(r => setTimeout(r));
let fontBin = null;

async function build(D, opt, say) {
  if (!fontBin) { const F = 2731000, a = []; for (const [i, f] of ['Regular', 'Bold'].entries()) a.push(bin(await get(`NotoSansKR-${f}.ttf`, n => say(`한글 글꼴 받는 중 ${((i * F + n) / 1e6).toFixed(1)}MB`, 0.05 + 0.35 * Math.min(1, (i * F + n) / F / 2))))); fontBin = a; }
  say('쪽을 만드는 중', 0.42); await tick();
  doc = new jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
  fonts = [['Regular', 'normal'], ['Bold', 'bold']].map(([f, st], i) => { doc.addFileToVFS(f + '.ttf', fontBin[i]); doc.addFont(f + '.ttf', 'KR', st, undefined, 'Identity-H'); doc.setFont('KR', st); return doc.getFont().metadata; });
  adv = new Map(); ras = new Map(); secs = []; cvs = document.createElement('canvas'); segm = window.Intl?.Segmenter ? new Intl.Segmenter('ko', { granularity: 'grapheme' }) : null;
  const name = clean(D.meta.title) || '여행 일정표', by = d => D.items.filter(x => x.day === d.id), rowsOf = t => D.rows.filter(r => r.table === t.id);
  doc.setProperties({ title: name.replace(/[\ud800-\udfff]/g, '').replace(/ +/g, ' ').trim() });
  const C2 = COL2(), W2 = C2[0].w;

  // 1. 한눈에 보기
  // 항공편과 탑승객 표: 적은 것이 있을 때만. 예약번호는 넣지 않는다
  const bd = []; if (D.board?.flights.length) bd.push([{ title: '항공편', cols: ['편명', '구간', '날짜와 시각'], city: '' }, D.board.flights.map(f => { const x = dateOf(f.date); return { a: f.no || '–', b: [f.from, f.to].filter(Boolean).join(' → ') || '–', c: [x ? `${x.m}/${x.day} ${x.w}` : '', [f.dep, f.arr].filter(Boolean).join('–')].filter(Boolean).join(' ') || '–' }; })]);
  if (D.board?.pax.length) bd.push([{ title: '탑승객', cols: ['이름', '띠'], city: '' }, D.board.pax.map(p => ({ a: [p.sur, p.given].filter(Boolean).join(' / '), b: p.animal ? ANIMALS[p.animal].ko : '–' }))]);
  { const keys = D.tables.filter(t => t.view === 'plan'), side = 78, tw = PW - MX * 2 - side - GAP;
    const mk = k => { const S = 10.6 * k, H = ['날짜', '도시', '주요 일정', '숙소'], X = [0, 21 * k, 41 * k, tw - 38 * k], W = X.map((x, i) => (X[i + 1] ?? tw) - x);
      const hd = row(H.map((t, i) => ({ x: X[i] + 1.5, w: W[i] - 3, L: lay([{ t, s: 10, b: true, c: MUT }], W[i] - 3) })), { deco: rule(INK, 0.6)(tw) });
      return [{ head: hd, gap: 6, rows: (D.days.length ? D.days : []).map(d => { const c = cityOf(d.city), dt = dateOf(d.date); return row([[{ t: dt ? `${dt.m}/${dt.day} ${dt.w}` : '–', s: S * 1.1, b: true, c: c.rgb }], [{ t: clean(c.ko) || '–', s: S, b: true, c: c.rgb }], [{ t: daySummary(d, by(d)) || '일정 없음', s: S }, ...(d.flag ? [{ t: '  ', s: S }, tag(10)] : [])], [{ t: str(d.stay) || '–', s: S }]].map((r, i) => ({ x: X[i] + (i ? 1.5 : 3.5), w: W[i] - (i ? 3 : 4), L: lay(r, W[i] - (i ? 3 : 4)) })), { pt: 1.55 * k, pb: 1.55 * k, deco: (x, y, h) => { doc.setFillColor(...c.rgb); doc.rect(x, y, 1.6, h, 'F'); rule()(tw)(x, y, h); } }); }) }]; };
    const fr = frame(name, [D.meta.dates, D.meta.people].map(clean).filter(Boolean).join('  ·  '), INK, '한눈에 보기'), col = [{ x: MX, w: tw }];
    const sb = [...bd.map(([t, R]) => tableBlock(t, R, side, 1)), ...keys.map(t => tableBlock({ ...t, city: '' }, rowsOf(t), side, 1.05))], fits = sb.reduce((a, b) => a + blockH(b) + 7, 0) <= FULL;
    let first = true; flow(best(mk, col), c => { fr(c); if (first && fits) { let y = TOP; for (const b of sb) { for (const r of [b.head, ...b.rows]) y += drawRow(r, PW - MX - side, y); y += 7; } } first = false; }, col);
    if (!fits) flow([...bd.map(([t, R]) => tableBlock(t, R, W2, 1)), ...keys.map(t => tableBlock({ ...t, city: '' }, rowsOf(t), W2, 1))], frame(bd.length ? '항공편과 꼭 지킬 시각' : '꼭 지킬 시각', '', INK, '한눈에 보기'), C2);
  }
  // 2. 날짜별 일정: 도시마다 새 쪽, 한 쪽에 두 단
  const groups = []; for (const [i, d] of D.days.entries()) { const c = !cityOf(d.city).q && groups.length ? groups[groups.length - 1].c : d.city, l = groups[groups.length - 1]; l && l.c === c ? l.d.push([d, i]) : groups.push({ c, d: [[d, i]] }); }
  for (const g of groups) { const c = cityOf(g.c), a = mmdd(g.d[0][0].date), z = mmdd(g.d[g.d.length - 1][0].date);
    flow(best(k => g.d.map(([d, i]) => dayBlock(d, by(d), i, W2, k)), C2), frame(`${clean(c.ko)} 일정`.trim(), g.d.length > 1 || a !== z ? `${a} – ${z}` : a, c.rgb, `${clean(c.ko)} 일정`.trim()), C2); await tick(); }
  const known = new Set(D.days.map(d => d.id)), lost = D.items.filter(x => !known.has(x.day));
  if (lost.length) flow([dayBlock({ title: '날짜 미정', city: '' }, lost, null, W2, 1)], frame('날짜 미정', '', INK, '날짜 미정'), C2);
  // 3. 숙소와 체크리스트
  { const g = k => D.checks.filter(x => (GROUPS[x.group] ? x.group : 'ticket') === k), one = k => [checkBlock(GROUPS.confirm, g('confirm'), W2, k, INK, true), ...(D.lodging.length ? [lodgeBlock(D.lodging, W2, k)] : []), ...['ticket', 'train', 'food'].map(x => checkBlock(GROUPS[x], g(x), W2, k, INK))];
    flow(best(one, C2), frame('숙소와 체크리스트', '', INK, '숙소와 체크리스트'), C2); }
  await tick();
  if (opt.maps) {
    // 4. 요금·이동
    for (const g of sections(D.tables)) flow(best(k => g.t.map(t => tableBlock(t, rowsOf(t), W2, k)), C2), frame(g.name, '', cityOf(g.city).q ? cityOf(g.city).rgb : INK, '요금·이동'), C2);
    // 5. 도시별 자료 + 지도
    let k = 0;
    const MAPS = D.maps; const key = x => (Object.hasOwn(CITY, x.city) ? x.city : ''); for (const c of [...cityKeys(), '']) {
      const R = D.tables.filter(t => t.view === 'ref' && key(t) === c), C = cityOf(c), nm = clean(C.ko) || '그 밖의';
      if (R.length) flow(best(s => R.map(t => tableBlock(t, rowsOf(t), W2, s)), C2), frame(`${nm} 자료`, '', C.rgb, `${nm} 자료`), C2);
      const maps = MAPS.filter(m => key(m) === c && !m.part), sub = MAPS.filter(m => key(m) === c && m.part);
      for (const m of maps) { say(`지도 넣는 중 ${++k}/${MAPS.filter(x => !x.part).length}`, 0.5 + 0.42 * k / MAPS.length); await mapPage(m, C, sub, opt.image); await tick(); }
    }
  }
  footers(name);
  say('파일로 묶는 중', 0.95); await tick();
  return doc.output('blob');
}
async function mapPage(m, C, sub, image) {
  const pic = await image(m.id), w0 = num(m.w), h0 = num(m.h); m = { ...m, w: w0, h: h0, split: num(m.split) };
  frame(clean(m.title), clean(m.sub), C.rgb, `${clean(C.ko)} 지도`.trim())(false);
  if (!pic || !(w0 > 0) || !(h0 > 0)) { drawLine(lay([{ t: '사진을 불러오지 못했어요. 인터넷에 연결한 뒤 다시 저장해 주세요.', s: 12, c: MUT }], 200)[0], MX, 40); return; }
  const u = pic.bytes;
  const top = 24, H = BOT + 1 - top, W = PW - MX * 2, whole = Math.min(W / m.w, H / m.h);
  if (m.split) { // 세로로 긴 지도: 경계에서 잘라 나란히 놓는 쪽이 더 크면 그렇게
    const g = 4, cut = m.h * m.split, half = Math.min((W - g) / 2 / m.w, H / cut, H / (m.h - cut));
    if (half > whole) {
      const w = m.w * half, x0 = MX + (W - w * 2 - g) / 2, hs = [cut * half, (m.h - cut) * half], y0 = top + Math.max(0, (H - Math.max(...hs)) / 2 - 6);
      [[x0, 0, hs[0]], [x0 + w + g, cut * half, hs[1]]].forEach(([x, off, h]) => { doc.saveGraphicsState(); doc.rect(x, y0, w, h, null); doc.clip(); doc.discardPath(); doc.addImage(u, 'JPEG', x, y0 - off, w, m.h * half, m.id, 'NONE'); doc.restoreGraphicsState(); });
      return;
    }
  }
  const w = m.w * whole, h = m.h * whole;
  if (m.side && sub.length) { // 시간표: 왼쪽에 크게, 남는 오른쪽에 범례와 안내
    doc.addImage(u, 'JPEG', MX, top, w, h, m.id, 'NONE'); let y = top, x = MX + w + 6, rw = PW - MX - x;
    const T = lay([...(m.chk ? [tag(11)] : []), { t: '  ' + clean(m.chk) + (str(m.note) ? '\n' + clean(m.note) : ''), s: 11 }], rw); for (const l of T) { drawLine(l, x, y); y += l.h; } y += 5;
    for (const s of sub) { const q = await image(s.id), hh = (num(s.h) * rw) / num(s.w); if (!q || !(hh > 0) || y + 6.5 + hh > BOT) continue; drawLine(lay([{ t: clean(s.title), s: 11, b: true, c: C.rgb }], rw)[0], x, y); y += 6.5; doc.addImage(q.bytes, 'JPEG', x, y, rw, hh, s.id, 'NONE'); y += hh + 6; }
  } else {
    const x = MX + (W - w) / 2; doc.addImage(u, 'JPEG', x, top, w, h, m.id, 'NONE');
    if (m.chk && x - MX > 24) { let y = top; for (const l of lay([tag(10), { t: '\n' + clean(m.chk), s: 10 }], x - MX - 3)) { drawLine(l, MX + 0.7, y); y += l.h; } }
  }
}
return { build, _lay: lay };
})();
