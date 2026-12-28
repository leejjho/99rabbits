// 내 여행: 이 기기에서 잠그고 푸는 층. 서버에는 알아볼 수 없는 글자만 간다.
// priv/{uid}            = {v, kid, kdf:{n, salt, iter}, pw:{iv, ct}, rc:{salt, iv, ct}, at}
// priv/{uid}/d|f/{이름} = {v, iv, ct, at}   (d: 글, f: 사진. 이름도 원래 경로에서 만든 뜻 없는 글자)
// 비밀번호, 복구 코드, 열쇠, 푼 내용은 메모리에만 둔다. 콘솔·주소·저장소에 남기지 않는다.
// 예외: ‘이 기기에서 기억하기’를 켜면 꺼내 볼 수 없는(non-extractable) 열쇠만 IndexedDB에 둔다
window.Priv = (() => {
const V = 1, ITER = 600000, TE = new TextEncoder(), TD = new TextDecoder('utf-8', { fatal: true }), MAX = 1040000, DBN = '99r-keys';
const S = () => globalThis.crypto?.subtle, rnd = n => crypto.getRandomValues(new Uint8Array(n)), err = (code, m = code) => Object.assign(Error(m), { code });
const isMine = t => typeof t === 'string' && /^p-[a-z0-9]{16}$/.test(t);
const AZ = '0123456789abcdefghijklmnopqrstuvwxyz', CODE = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // 복구 코드에는 헷갈리는 0 O 1 I L이 없다
function pick(abc, n) { let o = ''; const top = 256 - 256 % abc.length; while (o.length < n) for (const b of rnd(n)) if (b < top && o.length < n) o += abc[b % abc.length]; return o; }
const newId = () => 'p-' + pick(AZ, 16);
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
const un64 = t => { const r = atob(t), u = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; };
const url64 = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// ---------- 비밀번호 · 복구 코드 ----------
const norm = pw => String(pw ?? '').normalize('NFC');
const RUNS = ['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz', 'zyxwvutsrqponmlkjihgfedcba', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'poiuytrewq', 'lkjhgfdsa', 'mnbvcxz', '가나다라마바사아자차카타파하', '1q2w3e4r5t6y7u8i9o0p', '1qaz2wsx3edc4rfv5tgb6yhn7ujm'];
const EASY = 'password passwd passcode pass word samsung galaxy apple iphone google naver kakao kakaotalk daum hyundai welcome hello admin administrator master login letmein iloveyou loveyou love you qwerty qwer asdf zxcv dragon monkey football baseball soccer princess sunshine superman batman shadow secret test temp guest user abc korea seoul busan travel trip europe onyva rabbit rabbits dkssud dkssudgktpdy tkfkdgo tkfkd qlalfqjsgh gksrnr 비밀번호 비번 암호 사랑해 사랑 안녕하세요 안녕 대한민국 한국 서울 삼성 삼성전자 여행 유럽여행 토끼 우리'.split(' ').sort((a, b) => b.length - a.length);
const HINT = '단어 서너 개를 이어 쓰면 좋아요';
const strip = (s, L) => { let n = 0; for (; n < 40; n++) { const w = L.find(x => s.startsWith(x)); if (!w) break; s = s.slice(w.length); } return [s.length, n]; }; // 앞에서부터 흔한 말을 걷어 낸다
function weak(pw, email = '', name = '') { // 너무 쉬우면 까닭, 괜찮으면 ''
  const p = norm(pw), a = [...p], l = p.toLowerCase(), say = `너무 쉬운 비밀번호예요. ${HINT}.`, letters = s => s.replace(/[^\p{L}]/gu, '');
  if (a.length < 10) return `10자 이상으로 정해 주세요. ${HINT}.`; if (a.length > 200) return '200자까지 쓸 수 있어요.';
  if (!letters(l)) return `숫자나 날짜만으로는 안 돼요. ${HINT}.`; if (!letters(l).replace(/[년월일]/g, '') || new Set(l).size < 5) return say;
  const c = [...l]; for (let k = 1; k <= c.length / 2; k++) if (c.every((x, i) => x === c[i % k])) return `같은 것만 되풀이하면 안 돼요. ${HINT}.`;
  const parts = [...new Set([String(email).split('@')[0], ...String(email).split('@')[0].split(/[^\p{L}]+/u), String(name).replace(/\s+/g, ''), ...String(name).split(/\s+/)].map(x => norm(x).toLowerCase()).filter(x => ([...x].length >= 3 && letters(x)) || /^[가-힣]{2,}$/.test(x)))];
  if (parts.some(x => l.includes(x))) return '이름이나 이메일은 빼고 정해 주세요.';
  const plain = l.replace(/[@4]/g, 'a').replace(/[$5]/g, 's').replace(/0/g, 'o').replace(/3/g, 'e').replace(/[1!]/g, 'i').replace(/7/g, 't'), tail = l.replace(/[^\p{L}]+$/u, '');
  for (const s of new Set([letters(l), letters(plain), letters(plain.slice(0, tail.length)), letters(tail)])) { if (RUNS.some(r => r.includes(s))) return say; const [rest, n] = strip(s, EASY); if (rest < 3 && n < 4) return say; } // 흔한 말에 숫자만 붙인 것
  let run = 0; for (let i = 0; i < l.length;) { let n = 0; for (const r of RUNS) for (let k = l.length - i; k > Math.max(n, 3); k--) if (r.includes(l.slice(i, i + k))) { n = k; break; } if (n) { run += n; i += n; } else i++; } if (l.length - run < 4) return say; // 이어진 글자뿐
  return '';
}
const newCode = () => pick(CODE, 28).match(/.{4}/g).join('-'); // 31^28 ≈ 138비트
const codeText = c => String(c ?? '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
async function pwKey(pw, salt, iter) {
  if (!(Number.isInteger(iter) && iter >= ITER && iter <= 5e6)) throw err('header');
  const base = await S().importKey('raw', TE.encode(norm(pw)), 'PBKDF2', false, ['deriveKey']);
  return S().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const hk = (salt, info) => ({ name: 'HKDF', hash: 'SHA-256', salt, info: TE.encode(info) }), SALT = TE.encode('99rabbits/priv/v1');
async function rcKey(code, salt) {
  const base = await S().importKey('raw', TE.encode(codeText(code)), 'HKDF', false, ['deriveKey']);
  return S().deriveKey(hk(salt, '99rabbits/priv/recovery'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// 원래 열쇠(256비트) 하나에서 쓰임마다 다른 열쇠를 만든다. 모두 꺼낼 수 없게
async function keysOf(master) {
  const base = await S().importKey('raw', master, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const [enc, mac, kid] = await Promise.all([
    S().deriveKey(hk(SALT, 'content'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    S().deriveKey(hk(SALT, 'names'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
    S().deriveBits(hk(SALT, 'key id'), base, 128)]);
  return { enc, mac, kid: url64(new Uint8Array(kid)) };
}
const gcm = (iv, aad) => ({ name: 'AES-GCM', iv, additionalData: TE.encode(aad) });
async function wrap(key, master, aad) { const iv = rnd(12); return { iv, ct: new Uint8Array(await S().encrypt(gcm(iv, aad), key, master)) }; }
async function unwrap(key, box, aad) { try { return new Uint8Array(await S().decrypt(gcm(box.iv, aad), key, box.ct)); } catch { return null; } }

// ---------- 내용 싸기: 길이로 짐작하지 못하게 정해진 크기로 채운다 ----------
function bucket(n) { if (n <= 512) return 512; if (n <= 65536) return 2 ** Math.ceil(Math.log2(n)); return Math.max(n, Math.min(Math.ceil(n / 65536) * 65536, MAX - 16)); }
function pack(head, bin) {
  const j = TE.encode(JSON.stringify(head)), n = 4 + j.length + (bin?.length || 0); if (n > MAX - 16) throw err('too-big', '한 항목이 너무 커서 저장하지 못했어요.');
  const u = new Uint8Array(bucket(n)); new DataView(u.buffer).setUint32(0, j.length); u.set(j, 4); if (bin) u.set(bin, 4 + j.length); return u;
}
function unpack(u) { const n = new DataView(u.buffer, u.byteOffset).getUint32(0); if (n > u.length - 4) throw err('shape'); const h = JSON.parse(TD.decode(u.subarray(4, 4 + n))); return { ...h, bin: h.n ? u.slice(4 + n, 4 + n + h.n) : null }; }

// ---------- 고치기 규칙: Firestore의 set, update(점 경로·칸 지우기), 합쳐 넣기와 같게 ----------
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const plainOf = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// 지우기 표시는 기기에 보관할 수 있게 우리 표시로 바꿔 둔다
const GONE = '$del', isDel = v => isMap(v) && v[GONE] === 1 && Object.keys(v).length === 1, goneOf = (v, was) => (was(v) ? { [GONE]: 1 } : isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, goneOf(x, was)])) : v);
const sameV = (a, b) => (a === b ? true : Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => sameV(x, b[i])) : isMap(a) && isMap(b) ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b, k) && sameV(a[k], b[k])) : false);
// set이 실제로 바꾼 칸: 다른 기기가 고친 나머지 칸은 건드리지 않으려고 적어 둔다
const chgOf = (base, data) => [...new Set([...Object.keys(base || {}), ...Object.keys(data)])].filter(k => !base || !sameV(base[k], data[k]));
function apply(base, op, data, chg) { // → 새 문서 | null(없음). base는 언제나 지금 가장 새것
  if (op === 'delete') return null;
  if (op === 'set') { if (!base) return plainOf(data); const o = { ...base }; for (const k of chg || Object.keys(data)) if (Object.hasOwn(data, k)) o[k] = plainOf(data[k]); else delete o[k]; return o; }
  if (op === 'merge') {
    const mix = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) if (isDel(v)) delete o[k]; else if (v !== undefined) o[k] = isMap(v) ? mix(isMap(o[k]) ? o[k] : {}, v) : plainOf(v); return o; };
    return mix(base || {}, data);
  }
  if (!base) throw err('not-found'); const o = { ...base };
  for (const [path, v] of Object.entries(data)) {
    if (v === undefined) continue; const ks = path.split('.'), last = ks.pop(); let at = o;
    for (const k of ks) { at[k] = isMap(at[k]) ? { ...at[k] } : {}; at = at[k]; }
    if (isDel(v)) delete at[last]; else at[last] = plainOf(v);
  }
  return o;
}

// ---------- 이 기기에서 기억하기 ----------
const idb = (mode, f) => new Promise((ok, no) => {
  let r; try { r = indexedDB.open(DBN, 1); } catch (e) { return no(e); } r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error);
  r.onsuccess = () => { const db = r.result, t = db.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { db.close(); ok(q?.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; };
});
const recall = uid => idb('readonly', s => s.get(uid)).catch(() => null);
const keep = (uid, K) => idb('readwrite', s => s.put({ enc: K.enc, mac: K.mac, kid: K.kid }, uid)).then(() => true, () => false);
const forget = uid => idb('readwrite', s => s.delete(uid)).catch(() => {});
const forgetOthers = uid => idb('readwrite', s => { const q = s.openKeyCursor(); q.onsuccess = () => { const c = q.result; if (!c) return; if (c.key !== uid) s.delete(c.key); c.continue(); }; }).catch(() => {}); // uid가 없으면 모두

// ---------- 보낼 것 보관함: 아직 서버에 못 보낸 고침을 이 기기에 둔다. 내용은 내 여행 열쇠로 잠근 글자뿐 ----------
const obox = (mode, f) => new Promise((ok, no) => {
  let r; try { r = indexedDB.open('onyva-out', 1); } catch (e) { return no(e); } r.onupgradeneeded = () => r.result.createObjectStore('o', { autoIncrement: true }).createIndex('u', 'uid'); r.onerror = () => no(r.error);
  r.onsuccess = () => { const db = r.result, t = db.transaction('o', mode); let q; try { q = f(t.objectStore('o')); } catch (e) { db.close(); return no(e); } t.oncomplete = () => { db.close(); ok(q?.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; };
});
const oList = uid => new Promise((ok, no) => { const L = []; obox('readonly', s => { s.index('u').openCursor(IDBKeyRange.only(uid)).onsuccess = e => { const c = e.target.result; if (c) { L.push([c.primaryKey, c.value]); c.continue(); } }; }).then(() => ok(L), no); });
const oAdd = (uid, v) => obox('readwrite', s => s.add({ uid, ...v })), oDel = keys => obox('readwrite', s => { for (const k of keys) s.delete(k); }), oCount = uid => obox('readonly', s => s.index('u').count(uid)).catch(() => 0);

// ---------- 계정 하나의 내 여행 ----------
// state: idle(아직 안 봄) load none(비밀번호 없음) locked open | nocrypto norules wait(인터넷 필요) err
const PER = 6; // 한 번에 보내는 문서 수. 보안 규칙의 계산 한도에 넉넉히 들게 한다
function session({ F, fs, uid, email, name = '', on }) {
  const rootRef = F.doc(fs, 'priv/' + uid), colRef = k => F.collection(fs, `priv/${uid}/${k}`), ref = (k, id) => F.doc(fs, `priv/${uid}/${k}/${id}`);
  const aad = (k, id) => `99r/doc/v${V}|${uid}|${k}|${id}`, wad = (kind, kid, iter = 0) => `99r/wrap/v${V}|${uid}|${kind}|${iter}|${kid}`, DEL = F.deleteField(), fsDel = v => v === DEL || (!!v && typeof v === 'object' && typeof v.isEqual === 'function' && v.isEqual(DEL)), oad = kid => `99r/out/v${V}|${uid}|${kid}`;
  let st = 'idle', K = null, head = null, headLive = false, asked = false, asking = false, busy = 0, dead = false, offH = null, offD = null, run_ = 0;
  let known = new Map(), seen = new Map(), past = new Map(), fresh_ = new Set(), queue = [], bad = new Set(), latest = null, got = false, live = false, chain = Promise.resolve(), storing = 0, kicked = false; // past: 이미 지난 판의 iv, fresh_: 방금 만들어 목록에 아직 안 온 문서
  let ochain = Promise.resolve(), sending = false, retryT = 0, tries = 0, left = 0, first = -1, loading = false; // queue: [{list, key, ok, no, note}] 보낸 순서대로
  const bytes = u => F.Bytes.fromUint8Array(u), raw = b => (b && typeof b.toUint8Array === 'function' ? b.toUint8Array() : new Uint8Array());
  const lane = f => { const p = chain.then(f); chain = p.catch(() => {}); return p; }; // 한 줄로 세워 순서를 지킨다
  const say = s => { if (st !== s) { st = s; on.state(s); } };
  // 머리 문서
  function readHead(d) {
    if (d?.v !== V || !d.kdf || !d.pw || !d.rc) return null;
    return { kid: url64(raw(d.kid)), iter: d.kdf.iter, salt: raw(d.kdf.salt), pw: { iv: raw(d.pw.iv), ct: raw(d.pw.ct) }, rc: { salt: raw(d.rc.salt), iv: raw(d.rc.iv), ct: raw(d.rc.ct) } };
  }
  function ensure() {
    if (dead || (st !== 'idle' && st !== 'err' && st !== 'norules')) return; if (!S() || !globalThis.indexedDB || !F.Bytes) return say('nocrypto'); say('load'); offH?.();
    offH = F.onSnapshot(rootRef, { includeMetadataChanges: true }, s => {
      if (dead) return; headLive = !s.metadata.fromCache; const d = s.exists() ? readHead(s.data()) : null; head = s.exists() ? d || { broken: true } : null; settle();
    }, e => { if (dead) return; offH = null; close(); K = null; head = null; say(e?.code === 'permission-denied' ? 'norules' : 'err'); });
  }
  async function settle() { // 머리 문서와 가진 열쇠로 상태를 정한다
    if (busy || dead) return;
    if (!head) { if (!headLive) return say(navigator.onLine === false ? 'wait' : 'load'); if (K || asked) { K = null; close(); await forget(uid); } asked = true; return say('none'); }
    if (head.broken) return say('err');
    if (K && K.kid !== head.kid) { K = null; close(); await forget(uid); } // 다른 기기에서 모두 지우고 새로 시작함
    if (asking) return; if (!K && !asked) { asked = asking = true; const k = await recall(uid); asking = false; if (dead || busy) return; if (k?.enc && k.mac && k.kid === head?.kid) K = k; else if (k) await forget(uid); if (dead || busy) return; }
    if (K) { if (first !== run_) { first = run_; loading = true; } say('open'); listen(); pull().finally(() => { loading = false; on.pending(); }); } else { say('locked'); left = await oCount(uid); on.pending(); }
  }
  function listen() {
    if (offD || !K) return;
    offD = F.onSnapshot(colRef('d'), { includeMetadataChanges: true }, s => { latest = s; kick(); }, () => { offD = null; if (!dead && st === 'open') { live = false; on.docs(); } });
  }
  function close() { offD?.(); offD = null; known = new Map(); seen = new Map(); past = new Map(); fresh_ = new Set(); queue = []; bad = new Set(); latest = null; got = live = false; clearTimeout(retryT); tries = 0; run_++; }
  // 받은 것 풀기. 내 저장이 아직 반영되기 전의 옛 목록은 내 것을 덮지 못한다
  const kick = () => { if (!kicked) { kicked = true; lane(async () => { kicked = false; await digest(); }); } };
  const oid = async p => url64(new Uint8Array(await S().sign('HMAC', K.mac, TE.encode(p))));
  async function open_(k, id, d) {
    if (d?.v !== V) throw err('version'); const h = unpack(new Uint8Array(await S().decrypt(gcm(raw(d.iv), aad(k, id)), K.enc, raw(d.ct)))); if (h.v !== V || typeof h.p !== 'string' || await oid(h.p) !== id) throw err('name'); return h;
  }
  const outdate = (id, iv) => { if (iv) (past.get(id) || past.set(id, new Set()).get(id)).add(iv); };
  async function digest() {
    const s = latest, me = run_; if (!s || !K) return; const now = new Set(), todo = [];
    for (const d of s.docs) {
      now.add(d.id); const x = d.data(), iv = url64(raw(x.iv)); if (past.get(d.id)?.has(iv)) continue; fresh_.delete(d.id); // 내 저장보다 늦게 온 옛 목록
      if (seen.get(d.id)?.iv !== iv) todo.push([d.id, iv, x]);
    }
    const out = await Promise.all(todo.map(async ([id, , x]) => { try { return await open_('d', id, x); } catch { return null; } })); if (me !== run_ || dead) return;
    out.forEach((h, i) => { const [id, iv] = todo[i], was = seen.get(id); if (past.get(id)?.has(iv)) return; if (h && isMap(h.d)) { known.set(h.p, h.d); seen.set(id, { iv, p: h.p }); bad.delete(id); } else { if (was?.p) known.delete(was.p); seen.set(id, { iv, p: '' }); bad.add(id); } });
    if (s === latest) for (const [id, x] of [...seen]) if (!now.has(id) && !fresh_.has(id)) { if (x.p) known.delete(x.p); seen.delete(id); bad.delete(id); }
    got = true; live = !s.metadata.fromCache; on.docs(); if (live && queue.length) flush();
  }
  // 지금 보여 줄 모습 = 서버에서 아는 것 + 아직 못 보낸 고침
  function view() {
    if (!queue.length) return known; const m = new Map(known);
    for (const e of queue) for (const o of e.list) if (o.k === 'd') { try { const n = apply(m.get(o.path), o.op, o.data, o.chg); n ? m.set(o.path, n) : m.delete(o.path); } catch {} } return m;
  }
  async function seal(k, id, path, data, bin) { const iv = rnd(12), ct = new Uint8Array(await S().encrypt(gcm(iv, aad(k, id)), K.enc, pack({ v: V, p: path, d: data, ...(bin ? { n: bin.length } : {}) }, bin))); return { iv: url64(iv), doc: { v: V, iv: bytes(iv), ct: bytes(ct), at: F.serverTimestamp() } }; }
  // ---------- 저장: 화면에 바로 → 기기 보관함(잠근 글자) → 서버의 가장 새것 위에 바꾼 칸만 다시 얹어 저장 ----------
  // 인터넷이 없으면 보관함에 남고, 연결되거나 다음에 열 때 같은 방법으로 보낸다
  let chan2 = null; try { chan2 = new BroadcastChannel('onyva-out'); chan2.onmessage = e => { if (e.data?.uid === uid && K) pull(); }; } catch {} // 다른 탭의 보관함과 맞춘다
  const tell = () => { try { chan2?.postMessage({ uid }); } catch {} }, solo = f => (navigator.locks ? navigator.locks.request('onyva-out-' + uid, f) : f());
  async function outSeal(e) { const iv = rnd(12), bins = e.list.filter(o => o.bin).map(o => o.bin), j = TE.encode(JSON.stringify({ L: e.list.map(({ bin, ...o }) => (bin ? { ...o, n: bin.length } : o)) })), u = new Uint8Array(4 + j.length + bins.reduce((a, b) => a + b.length, 0)); new DataView(u.buffer).setUint32(0, j.length); u.set(j, 4); let at = 4 + j.length; for (const b of bins) { u.set(b, at); at += b.length; } return { kid: K.kid, iv, ct: new Uint8Array(await S().encrypt(gcm(iv, oad(K.kid)), K.enc, u)) }; }
  async function outOpen(v) { const u = new Uint8Array(await S().decrypt(gcm(v.iv, oad(v.kid)), K.enc, v.ct)), n = new DataView(u.buffer).getUint32(0); let at = 4 + n; return JSON.parse(TD.decode(u.subarray(4, at))).L.map(o => { if (!o.n) return o; const bin = u.slice(at, at + o.n); at += o.n; return { ...o, bin }; }); }
  const olane = f => { const p = ochain.then(f); ochain = p.catch(() => {}); return p; };
  const pull = () => olane(async () => { // 보관함 → queue. 다른 탭이 보낸 것은 빼고, 남긴 것은 넣는다
    const me = run_; if (!K) return; let L; try { L = await oList(uid); } catch { return; } if (me !== run_ || !K) return; const have = new Set(L.map(x => x[0])), mine = new Set(queue.map(e => e.key)), add = [], junk = [];
    for (const [key, v] of L) if (!mine.has(key)) { if (v.kid !== K.kid) { junk.push(key); continue; } try { add.push({ key, list: await outOpen(v) }); } catch { junk.push(key); } }
    if (me !== run_ || !K) return; if (junk.length) oDel(junk).catch(() => {}); // 지운 열쇠로 잠근 것은 아무도 못 연다
    const out = queue.filter(e => e.key && !have.has(e.key)); if (out.length || add.length) { queue = [...queue.filter(e => !out.includes(e)), ...add].sort((a, b) => (a.key || 1e15) - (b.key || 1e15)); for (const e of out) e.ok?.(); on.docs(); } on.pending(); if (queue.length) flush();
  });
  // 순서대로 앞에서부터, 문서 PER개까지 한 번에. 서버의 지금 내용을 읽어 그 위에 바꾼 칸만 얹는다
  async function send() {
    const me = run_, take = [], ids = new Set(); let pics = 0; for (const e of queue) { if (!e.ids) break; /* 방금 고친 것은 이름표가 아직 없다. 다음 차례에 보낸다 */ const more = e.ids.filter(x => !ids.has(x)), pic = e.list.filter(o => o.k === 'f' && o.op !== 'delete').length; if (take.length && (ids.size + more.length > PER || pics + pic > 1)) break; for (const x of more) ids.add(x); pics += pic; take.push(e); }
    if (!take.length) return null; let res = null; await F.runTransaction(fs, async t => {
      const cur = new Map(), srv = new Map(), bad_ = new Map(), was = new Map([...ids].map(x => [x, seen.get(x)?.iv || ''])), need = [...new Set(take.flatMap(e => e.list.flatMap((o, i) => (o.k === 'd' ? [e.oid[i]] : []))))], [h, ...docs] = await Promise.all([t.get(rootRef), ...need.map(id => t.get(ref('d', id)))]), hd = h.exists() ? readHead(h.data()) : null; if (!hd || hd.kid !== K?.kid) throw err('changed');
      for (const e of take) for (const [i, o] of e.list.entries()) { const id = e.oid[i]; if (o.k !== 'd' || srv.has(id)) continue; const s = docs[need.indexOf(id)]; if (!s.exists()) { srv.set(id, ''); cur.set(id, null); continue; } const x = s.data(), iv = url64(raw(x.iv)); srv.set(id, iv); if (seen.get(id)?.iv === iv && seen.get(id).p === o.path) cur.set(id, known.get(o.path)); else try { cur.set(id, (await open_('d', id, x)).d); } catch { bad_.set(id, 1); } }
      const fail = new Map(), put = new Map(); // 묶음 하나는 통째로 되거나 통째로 안 된다
      for (const e of take) { const tmp = new Map(); try { for (const [i, o] of e.list.entries()) { const id = e.oid[i]; if (o.k === 'f') { tmp.set('f' + id, { k: 'f', id, o, v: o.op === 'delete' ? null : o }); continue; } if (bad_.has(id)) throw err('unreadable', '읽지 못한 항목이라 덮어쓰지 않았어요.'); const base = tmp.has('d' + id) ? tmp.get('d' + id).v : put.has('d' + id) ? put.get('d' + id).v : cur.get(id); tmp.set('d' + id, { k: 'd', id, o, v: apply(base, o.op, o.data, o.chg) }); } for (const [k, v] of tmp) put.set(k, v); } catch (x) { fail.set(e, x); } }
      const W = []; for (const w of put.values()) { if (w.k === 'd' && !w.v && !srv.get(w.id)) continue; try { W.push([w, w.v ? await seal(w.k, w.id, w.o.path, w.k === 'f' ? w.o.data : w.v, w.o.bin) : null]); } catch (x) { for (const e of take) if (e.oid.includes(w.id)) fail.set(e, x); throw Object.assign(err('split'), { fail }); } }
      if (me !== run_ || !K || dead) throw err('locked'); for (const [w, s] of W) { const r = ref(w.k, w.id); s ? t.set(r, s.doc) : t.delete(r); } res = { W, srv, was, fail };
    });
    return { take, me, ...res };
  }
  const later = e => ['unavailable', 'deadline-exceeded', 'aborted', 'cancelled', 'failed-precondition', 'internal', 'unknown', 'changed'].includes(e?.code);
  async function drop(L, e) { queue = queue.filter(x => !L.includes(x)); const keys = L.map(x => x.key).filter(Boolean); if (keys.length) { try { await oDel(keys); } catch {} tell(); } for (const x of L) if (e) { if (x.no) x.no(e); else for (const o of x.list) if (o.k === 'd') { on.fail?.(o.path, o.op, o.data, e.code || 'unknown'); break; } } else x.ok?.(); }
  async function flush() {
    if (sending || !K || dead) return; if (navigator.onLine === false) return; sending = true; clearTimeout(retryT); const me = run_;
    try {
      while (queue.length && K && me === run_ && !dead && navigator.onLine !== false) {
        await ochain; for (const e of queue) if (!e.ids) await names(e); if (!queue.length || me !== run_) break; let r;
        try { r = await solo(async () => { if (!(await still())) return null; return send(); }); } catch (e) {
          if (me !== run_) break; if (e?.code === 'locked') break; if (later(e)) { retryT = setTimeout(flush, Math.min(60000, 1500 * 2 ** tries++)); break; }
          const L = e?.fail ? [...e.fail.keys()] : [queue[0]]; await drop(L, e?.fail ? [...e.fail.values()][0] : e); if (me === run_) { kick(); on.docs(); } continue;
        }
        if (!r) continue; tries = 0; if (me !== run_) break;
        await lane(async () => { if (me !== run_) return; for (const [w, s] of r.W) if (w.k === 'd') { const id = w.id, p = w.o.path, now = seen.get(id)?.iv || '', old = r.srv.get(id); for (const x of [old, r.was.get(id)]) if (x !== s?.iv) outdate(id, x); if (now !== old && now !== r.was.get(id)) continue; /* 목록이 먼저 와서 이미 내 것이거나 더 새것이다 */ if (s) { known.set(p, w.v); seen.set(id, { iv: s.iv, p }); if (!latest?.docs.some(d => d.id === id)) { fresh_.add(id); setTimeout(() => { if (fresh_.has(id) && live && me === run_) { fresh_.delete(id); kick(); } }, 15000); } } else { known.delete(p); seen.delete(id); fresh_.delete(id); } } });
        for (const [e, x] of r.fail) await drop([e], x); await drop(r.take.filter(e => !r.fail.has(e))); if (me === run_) on.docs(); on.pending();
      }
    } finally { sending = false; on.pending(); }
    if (queue.length && K && !dead && me !== run_) flush();
  }
  async function still() { // 다른 탭이 먼저 보냈으면 건너뛴다
    let L; try { L = await oList(uid); } catch { return true; } const have = new Set(L.map(x => x[0])), out = queue.filter(e => e.key && !have.has(e.key)); if (!out.length) return queue.length > 0; queue = queue.filter(e => !out.includes(e)); for (const e of out) e.ok?.(); on.docs(); return false;
  }
  async function names(e) { const L = []; for (const o of e.list) L.push(await oid(o.path)); e.oid = L; e.ids = [...new Set(L)]; } // 두 곳에서 함께 불러도 섞이지 않게 다 만든 뒤 한 번에 넣는다
  // list: [{k, path, op, data, bin}], 최대 PER개. 돌려주는 약속은 서버가 받으면 끝난다
  function save(list) {
    if (!K || dead) return Promise.reject(err('locked')); const me = run_; for (const o of list) if (!isMine(o.path.split('/')[0])) return Promise.reject(err('path')); // 같이 쓰는 여행의 이름은 여기 올 수 없다
    const V0 = view(), at = new Map(), L = list.map(o => { if (o.k !== 'd') return { ...o }; const data = o.data === undefined ? undefined : plainOf(goneOf(o.data, fsDel)), base = at.has(o.path) ? at.get(o.path) : V0.get(o.path), n = { k: 'd', path: o.path, op: o.op, data, ...(o.op === 'set' ? { chg: chgOf(base, data) } : {}) }; try { at.set(o.path, apply(base, n.op, n.data, n.chg)); } catch {} return n; });
    const e = { list: L, key: 0 }, done = new Promise((ok, no) => { e.ok = ok; e.no = no; }); queue.push(e); storing++; on.docs();
    olane(async () => { try { await names(e); if (me === run_ && K) { e.key = await oAdd(uid, await outSeal(e)); if (!queue.includes(e) && me === run_) await oDel([e.key]); tell(); } } catch {} finally { storing--; } }).then(() => { on.pending(); flush(); });
    return done.finally(() => on.pending());
  }
  const D = (t, p, op, data) => ({ k: 'd', path: p ? `${t}/${p}` : t, op, data });
  addEventListener('online', flush);
  const drain = async () => { for (let i = 0; i < 3; i++) { await ochain; await chain; } }; // 고친 것이 기기 보관함에 다 들어갈 때까지

  // ---------- 비밀번호 ----------
  async function fresh() { const s = await F.getDocFromServer(rootRef); return s.exists() ? readHead(s.data()) || { broken: true } : null; } // 꼭 서버에서
  const boxOut = b => ({ iv: bytes(b.iv), ct: bytes(b.ct) });
  async function mkPw(master, pw, kid) { const salt = rnd(16); return { kdf: { n: 'PBKDF2-SHA-256', salt: bytes(salt), iter: ITER }, pw: boxOut(await wrap(await pwKey(pw, salt, ITER), master, wad('pw', kid, ITER))) }; }
  async function mkRc(master, code, kid) { const salt = rnd(16); return { salt: bytes(salt), ...boxOut(await wrap(await rcKey(code, salt), master, wad('rc', kid))) }; }
  async function byPw(h, pw) { const m = await unwrap(await pwKey(pw, h.salt, h.iter), h.pw, wad('pw', h.kid, h.iter)); if (!m) throw err('wrong-password'); return m; }
  async function byCode(h, code) { const m = await unwrap(await rcKey(code, h.rc.salt), h.rc, wad('rc', h.kid)); if (!m) throw err('wrong-code'); return m; }
  const guard = async f => { busy++; try { return await f(); } finally { busy--; settle(); } };
  async function take(master, remember) { // 열쇠를 만들고 원래 값은 바로 지운다
    const k = await keysOf(master); master.fill(0); if (dead) throw err('locked'); K = k; asked = true; let kept = false; if (remember) kept = await keep(uid, k); else await forget(uid); if (dead) await forget(uid); return kept;
  }
  async function live_() { if (!S()) throw err('nocrypto'); const h = await fresh(); if (h?.broken) throw err('header'); return h; }
  // 처음 만들기: 코드를 보여 주고, 적었다고 하면 그때 서버에 만든다. 이미 있으면 절대 덮지 않는다
  async function setup(pw, remember) {
    const w = weak(pw, email, name); if (w) throw err('weak', w); if (await live_()) throw err('exists'); const master = rnd(32), code = newCode(), { kid } = await keysOf(master), kidB = un64(kid.replace(/-/g, '+').replace(/_/g, '/')), doc = { v: V, kid: bytes(kidB), ...(await mkPw(master, pw, kid)), rc: await mkRc(master, code, kid) };
    return { code, save: () => guard(async () => { await sweep(); await F.runTransaction(fs, async t => { if ((await t.get(rootRef)).exists()) throw err('exists'); t.set(rootRef, { ...doc, at: F.serverTimestamp() }); }); const kept = await take(master, remember); head = await fresh().catch(() => null) || head || { kid }; headLive = true; return kept; }), drop: () => master.fill(0) };
  }
  // 모두 지우다 끊겨 남은 글과 사진: 이제 아무도 못 여는 것이라, 새로 만들기 전에 치운다. 머리 문서가 없는 것을 매번 다시 확인한다
  async function sweep() {
    for (const [k, size] of [['d', PER], ['f', 2]]) for (;;) { const s = await F.getDocsFromServer(F.query(colRef(k), F.limit(size))); if (!s.docs.length) break; await F.runTransaction(fs, async t => { if ((await t.get(rootRef)).exists()) throw err('exists'); for (const d of s.docs) t.delete(ref(k, d.id)); }); }
    try { const L = await oList(uid); if (L.length) await oDel(L.map(x => x[0])); } catch {}
  }
  const same = (a, b) => url64(a.iv) === url64(b.iv) && url64(a.ct) === url64(b.ct);
  // 열쇠를 다시 싸서 바꾼다. 방금 확인한 것이 그대로일 때만
  const swap = (h, part, box, data) => F.runTransaction(fs, async t => { const s = await t.get(rootRef), n = s.exists() ? readHead(s.data()) : null; if (!n || n.kid !== h.kid || !same(n[box], h[box])) throw err('changed'); t.update(rootRef, { ...data, at: F.serverTimestamp() }); });
  async function unlock(pw, remember) {
    if (!S()) throw err('nocrypto'); if (!head || head.broken) throw err('header'); return guard(async () => { const h = head, m = await byPw(h, pw), k = await keysOf(m); if (k.kid !== h.kid) { m.fill(0); throw err('header'); } return take(m, remember); });
  }
  async function change(old, pw) {
    const w = weak(pw, email, name); if (w) throw err('weak', w); const h = await live_(); if (!h) throw err('header'); const m = await byPw(h, old); try { await swap(h, 'pw', 'pw', await mkPw(m, pw, h.kid)); } finally { m.fill(0); }
  }
  async function recode(pw) { // 새 복구 코드. 적었다고 해야 바뀐다
    const h = await live_(); if (!h) throw err('header'); const m = await byPw(h, pw), code = newCode(), rc = await mkRc(m, code, h.kid); m.fill(0); return { code, save: () => swap(h, 'rc', 'rc', { rc }), drop: () => {} };
  }
  async function recover(code, pw, remember) {
    const w = weak(pw, email, name); if (w) throw err('weak', w); const h = await live_(); if (!h) throw err('header'); const m = await byCode(h, code);
    return guard(async () => { const k = await keysOf(m.slice()); if (k.kid !== h.kid) throw err('header'); await swap(h, 'pw', 'rc', await mkPw(m, pw, h.kid)); head = await fresh() || h; return take(m, remember); });
  }
  async function lock(quiet) { await drain(); K = null; close(); await forget(uid); if (!quiet) try { chan?.postMessage({ uid }); } catch {} if (!dead) { say(head ? 'locked' : 'none'); on.docs(); } }
  async function wipe(note = () => {}) { // 모두 지우기. 머리 문서는 맨 마지막이라 끊겨도 다시 지울 수 있다
    busy++; queue = []; run_++; try {
      await drain(); let n = 0; const refs = []; if (K) for (const [p, d] of known) { const m = /^(p-[a-z0-9]{16})\/meta\/images$/.exec(p); if (m) for (const i of Object.keys(isMap(d.names) ? d.names : {})) refs.push(ref('f', await oid(`${m[1]}/images/${i}`))); }
      offD?.(); offD = null; const zap = async L => { for (let i = 0; i < L.length; i += PER) { const b = F.writeBatch(fs); for (const r of L.slice(i, i + PER)) b.delete(r); await b.commit(); note(n += Math.min(PER, L.length - i)); } };
      await zap(refs); for (const [k, size] of [['f', 5], ['d', 60]]) for (;;) { const s = await F.getDocsFromServer(F.query(colRef(k), F.limit(size))); if (!s.docs.length) break; await zap(s.docs.map(d => ref(k, d.id))); }
      await F.deleteDoc(rootRef); K = null; close(); await forget(uid); try { const L = await oList(uid); if (L.length) await oDel(L.map(x => x[0])); } catch {} left = 0; head = null; headLive = true; asked = true;
    } finally { busy--; if (K) listen(); settle(); on.docs(); }
  }
  let chan = null; try { chan = new BroadcastChannel('99r-lock'); chan.onmessage = e => { if (e.data?.uid === uid && K) lock(true); }; } catch {} // 한 탭에서 잠그면 다른 탭도

  // ---------- 화면 쪽에서 쓰는 것 (같이 쓰는 여행과 같은 모양) ----------
  const colOf = (t, c) => { const m = new Map(), p = `${t}/${c}/`; for (const [k, d] of view()) if (k.startsWith(p)) m.set(k.slice(p.length), d); return m; };
  const one = (t, p) => view().get(p ? `${t}/${p}` : t);
  const write = (t, p, op, data) => save([D(t, p, op, data)]);
  async function commit(ops, note = () => {}, t) { for (let i = 0; i < ops.length; i += PER) { await save(ops.slice(i, i + PER).map(([p, d, op]) => D(t, p, d ? op || 'set' : 'delete', d))); note(Math.min(i + PER, ops.length), ops.length); } }
  async function patchDocs(list, t) { for (let i = 0; i < list.length; i += PER) { const part = list.slice(i, i + PER).filter(([p]) => one(t, p)); await Promise.all(part.map(([p, d]) => write(t, p, 'update', d).catch(e => { if (e?.code !== 'not-found') throw e; }))); } }
  const picOp = (im, t) => ({ k: 'f', path: `${t}/images/${im.id}`, op: 'set', data: { type: im.type }, bin: un64(im.data) });
  const saveImage = (im, t, hash) => save([picOp(im, t), ...(hash ? [D(t, 'meta/images', 'merge', { names: { [im.id]: hash } })] : [])]); // 사진과 이름은 한 묶음으로
  const dropImage = (id, t) => save([{ k: 'f', path: `${t}/images/${id}`, op: 'delete' }, D(t, 'meta/images', 'merge', { names: { [id]: DEL } })]);
  async function image(t, id) {
    if (!K) throw err('locked'); const w = queue.flatMap(e => e.list).findLast(x => x.k === 'f' && x.path === `${t}/images/${id}`); if (w) { if (w.op === 'delete') throw err('no image'); return { type: w.data?.type, bytes: w.bin }; } const o = await oid(`${t}/images/${id}`), r = ref('f', o); let s = null; try { s = await F.getDocFromCache(r); } catch {} if (!s?.exists()) s = await F.getDoc(r); if (!s.exists() || !K) throw err('no image');
    const h = await open_('f', o, s.data()); return { type: h.d?.type, bytes: h.bin || new Uint8Array() };
  }
  async function removeTrip(t, note = () => {}) {
    if (!isMine(t)) throw err('path'); const V0 = view(), pics = new Set([...Object.keys(V0.get(`${t}/meta/images`)?.names || {}), ...colOf(t, 'maps').keys()]), L = [...pics].filter(k => /^[\w-]{1,60}$/.test(k)).map(k => ({ k: 'f', path: `${t}/images/${k}`, op: 'delete' })), docs = [...V0.keys()].filter(k => k.startsWith(t + '/')).sort((a, b) => a.startsWith(t + '/meta/') - b.startsWith(t + '/meta/'));
    L.push(...docs.map(p => ({ k: 'd', path: p, op: 'delete' })), { k: 'd', path: t, op: 'delete' }); for (let i = 0; i < L.length; i += PER) { await save(L.slice(i, i + PER)); note(Math.min(i + PER, L.length)); }
  }
  async function move(p, data, from, to) { await save([D(to, p, 'set', data), D(from, p, 'delete')]); }
  function trips() { const m = new Map(); for (const [k, d] of view()) if (!k.includes('/')) m.set(k, d); return m; }
  function end() { dead = true; offH?.(); offH = null; removeEventListener('online', flush); clearTimeout(retryT); try { chan?.close(); chan2?.close(); } catch {} K = null; head = null; close(); }
  return { ensure, state: () => st, live: () => st === 'open' && live && navigator.onLine !== false, ready: () => st === 'open' && got, fromCache: () => !live, bad: () => bad.size, busy: () => queue.length > 0 || storing > 0 || (!!K && loading), sealing: () => storing > 0, waiting: () => (K ? queue.length : left), trips, colOf, one, write, commit, patchDocs, saveImage, dropImage, image, removeTrip, move, drain,
    setup, unlock, change, recode, recover, lock, wipe, end, uid };
}
return { session, isMine, newId, weak, HINT, norm, codeText, b64, forget, forgetOthers, ITER, V };
})();
