// 데이터 계층: Firebase 로그인 + Firestore. 화면 코드는 Firebase를 직접 부르지 않는다.
// 여행 하나 = 문서 하나(이름·날짜·도시 요약) + 그 아래 {모음}/{문서}. 여행 이름표(id)의 모양이 저장되는 곳을 정한다.
//   trip/{영문·숫자}  처음부터 셋이 쓰던 여행. 더 만들지 않는다
//   room/{r-…}        초대 링크로 들어온 사람끼리 쓰는 여행. members, secret(링크), joins가 함께 있다
//   {p-…}             내 여행. priv.js가 이 기기에서 잠가 priv/{uid} 아래에만 둔다
// 구독은 여행 목록과 지금 연 여행만 한다
const COLS = ['meta', 'days', 'items', 'lodging', 'tables', 'rows', 'checks', 'maps', 'saved', 'folders'];
window.Store = (() => {
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/', MAIN = 'main', CLOSED = !!window.TRIP_CONFIG?.closed; // closed: 처음 셋의 여행에는 새로 못 들어온다
let A, U, F, auth, fs, H, P = null, subs = [], listSub = null, sent = 0, tid = '', code = '', inn = false, legacy = false, guest = false; const local = new Set(), pics = new Map();
const kind = t => (typeof t !== 'string' ? '' : /^[a-z0-9]{1,20}$/i.test(t) ? 'trip' : /^r-[a-z0-9]{16}$/.test(t) ? 'room' : /^p-[a-z0-9]{16}$/.test(t) ? 'mine' : '');
const isMine = t => kind(t) === 'mine', fail = (code, m = code) => Object.assign(Error(m), { code });
const root = t => { const k = kind(t); if (k !== 'trip' && k !== 'room') throw Error('trip id'); return `${k}/${t}`; }; // 내 여행의 이름표는 여기서 막힌다
const at = (p, t = tid) => F.doc(fs, p ? `${root(t)}/${p}` : root(t)), colOf = (c, t) => F.collection(fs, `${root(t)}/${c}`);
const need = () => { if (!P) throw fail('locked'); return P; };
// ---------- 초대 코드: 이 탭에만 잠깐 두고, 멤버가 되면 지운다. 화면이나 기록에 남기지 않는다 ----------
const KEY = 'join'; let held = '', seq = 0, retries = 0;
try { held = sessionStorage.getItem(KEY) || ''; } catch {}
function hold(c) { held = c; try { c ? sessionStorage.setItem(KEY, c) : sessionStorage.removeItem(KEY); } catch {} }
// 초대 링크나 코드에서 코드만 꺼낸다. 아니면 ''
function codeOf(text) { const t = String(text || '').trim(), m = /[#&]join=([\w-]+)/.exec(t); const c = m ? m[1] : t; return /^[\w-]{16,100}$/.test(c) ? c : ''; }
// 같이 쓰는 여행 초대: #room=이름표.코드. 들어가면 지운다
const RKEY = 'room'; let door = null;
const roomOf = text => { const m = /(?:^|[#&]room=)(r-[a-z0-9]{16})\.([\w-]{22,64})$/.exec(String(text || '').trim()); return m ? { id: m[1], code: m[2] } : null; };
function holdRoom(r) { door = r; try { r ? sessionStorage.setItem(RKEY, `${r.id}.${r.code}`) : sessionStorage.removeItem(RKEY); } catch {} }
try { door = roomOf(sessionStorage.getItem(RKEY)); } catch {}
const pending = () => sent > 0 || local.size > 0 || !!P?.busy();

async function start(handlers) {
  H = handlers; const c = window.TRIP_CONFIG?.firebase;
  if (!c || !c.apiKey || !c.projectId || !c.authDomain) return H.state('noconfig');
  try { [A, U, F] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(`${SDK}firebase-${n}.js`))); }
  catch (e) { console.warn(e); return H.state('sdkfail'); }
  try {
    const app = A.initializeApp(c); auth = U.getAuth(app); auth.languageCode = 'ko';
    // 이 기기에 사본을 남겨 인터넷이 없어도 보고 고칠 수 있게 한다 (여러 탭 동시 사용 포함)
    fs = F.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager(), cacheSizeBytes: F.CACHE_SIZE_UNLIMITED }) });
  } catch (e) { console.error(e); return H.state('sdkfail'); }
  let last = '';
  U.onAuthStateChanged(auth, u => { retries = 0; code = ''; if (last && last !== u?.uid) { seq++; stopAll(); clearPics(); H.state('out'); } last = u?.uid || ''; // 계정이 바뀌면 앞 사람 것을 먼저 비운다
    if (P && P.uid !== u?.uid) { P.end(); P = null; H.mine?.(); } window.Priv?.forgetOthers(u?.uid); legacy = guest = false; if (u) return enter(); seq++; stopAll(); H.state('out'); });
}
const who = () => ({ email: auth.currentUser?.email || '', legacy });
const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no({ code: 'unavailable' }), ms))]);
// 멤버인지 확인하고, 아니면 초대 코드로 멤버가 된 다음에 구독한다
async function enter(fresh) {
  const u = auth.currentUser, me = ++seq; stopAll(); if (!u) return H.state('out');
  const ref = F.doc(fs, 'members/' + u.uid), gref = F.doc(fs, 'guests/' + u.uid), gone = () => me !== seq, cached = async r => { try { const c = await F.getDocFromCache(r); return c.exists() && !c.metadata?.hasPendingWrites; } catch { return false; } };
  // old: 처음부터 쓰던 셋. 아니면 초대 링크로 들어온 사람이고, trip/**에는 아예 묻지 않는다
  const go = old => { const late = !old && !!held; legacy = old; guest = !old; hold(''); inn = true; mine(u); H.state('in', who()); if (legacy) { watch(); myCode(); } if (tid) listen(); if (kind(tid) !== 'trip') { watchRooms(); P?.ensure(); } if (late) H.oldLink?.(); };
  // 전에 확인한 사람은 인터넷이 없어도 바로 연다. 그사이 빠졌다면 서버가 구독을 거절해 여기로 다시 온다
  if (!fresh) {
    const m = await cached(ref); if (gone()) return; if (m) return go(true); const g = await cached(gref); if (gone()) return;
    if (g) { go(false); F.getDocFromServer(ref).then(s => { if (!gone() && s.exists()) enter(true); }, () => {}); return; }
  }
  H.state('checking', who());
  try {
    let s = await limit(F.getDocFromServer(ref), 15000), bad = ''; if (gone()) return;
    if (!s.exists() && held && CLOSED) { hold(''); bad = 'old'; }
    if (!s.exists() && held) {
      const code = held;
      try {
        // 서버가 받아들여야 끝난다. 거절되거나 끊긴 가입이 이 기기에 남지 않는다
        await limit(F.runTransaction(fs, async t => { const d = await t.get(ref); if (!d.exists()) t.set(ref, { code, joinedAt: F.serverTimestamp() }); }), 20000); s = null;
      } catch (e) { if (gone()) return; if (e?.code !== 'permission-denied') throw e; hold(''); bad = 'code'; }
      if (gone()) return;
      if (!bad) try { await limit(F.getDocFromServer(ref), 8000); } catch {} // 다음에 오프라인으로 열 때 쓸 사본
      if (gone()) return;
    }
    if (!s || s.exists()) return go(true);
    const g = await limit(F.getDocFromServer(gref), 15000); if (gone()) return;
    if (g.exists()) { if (bad) H.oldLink?.(); return go(false); }
    H.state(door ? 'rjoin' : 'join', { ...who(), bad });
  } catch (e) { if (!gone()) H.state(e?.code === 'permission-denied' ? 'norules' : 'nocheck', who()); }
}
function join(text) { const c = codeOf(text); if (!c) return false; hold(c); retries = 0; enter(true); return true; }
// 붙여 넣은 초대 링크로 문 앞에 선다
function knock(text) { const r = roomOf(text); if (!r) return false; holdRoom(r); if (!inn && auth?.currentUser) { ++seq; H.state('rjoin', who()); } return true; }
function retry() { retries = 0; return enter(true); }
// 방금 가입한 뒤 서버에 반영되기 전일 수 있으니 몇 번 다시 확인하고, 그래도 막히면 알린다
function refused(code) {
  stopAll(); if (code !== 'permission-denied') return H.state('broken', who());
  if (retries >= 3) return H.state('denied', who());
  const me = seq; H.state('checking', who()); setTimeout(() => { if (me === seq) enter(true); }, 700 * 2 ** retries++);
}
function stop() { subs.forEach(f => f()); subs = []; local.clear(); }
function stopAll() { stop(); listSub?.(); listSub = null; inn = false; stopRooms(); }
// ---------- 내 여행: 잠그고 푸는 일은 priv.js가 한다 ----------
function mine(u) {
  if (P || !window.Priv) return;
  P = Priv.session({ F, fs, uid: u.uid, email: u.email || '', name: u.displayName || '', on: { fail: (path, op, data, code) => { const [t, ...r] = path.split('/'); H.fail(r.join('/'), op, data, code, t); }, state: () => H.mine?.(), pending: () => H.pending(), docs: () => { if (isMine(tid)) feed(); H.mine?.(); } } });
}
let fed = false; function feed() { if (fed) return; fed = true; queueMicrotask(() => { fed = false; if (!isMine(tid) || !P?.ready()) return; for (const c of COLS) H.data(c, P.colOf(tid, c), P.fromCache()); }); }
// ---------- 초대 링크로 같이 쓰는 여행 ----------
let roomIdx = null, roomsOn = false, idxLive = false; const roomSubs = new Map(), roomDocs = new Map(), roomNew = new Set(), tries = new Map();
const meRef = id => F.doc(fs, `room/${id}/members/${auth.currentUser.uid}`), idxRef = id => F.doc(fs, `people/${auth.currentUser.uid}/rooms/${id}`), token = n => { const s = String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n))); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
function stopRooms() { roomIdx?.(); roomIdx = null; for (const s of roomSubs.values()) s.off(); roomSubs.clear(); roomDocs.clear(); tries.clear(); roomsOn = idxLive = false; }
const tellRooms = () => H.rooms?.(new Map(roomDocs), roomsOn && idxLive && [...roomSubs.values()].every(s => s.live), roomsOn);
function watchRooms() { // 내가 들어간 여행의 이름표만 따로 적어 두고, 여행마다 요약 문서 하나씩만 본다
  if (roomIdx || !inn || !auth.currentUser) return;
  roomIdx = F.onSnapshot(F.collection(fs, `people/${auth.currentUser.uid}/rooms`), { includeMetadataChanges: true }, s => {
    roomsOn = true; idxLive = !s.metadata.fromCache; const now = new Set(s.docs.map(d => d.id).filter(i => kind(i) === 'room')); for (const i of now) watchRoom(i); for (const i of [...roomSubs.keys()]) if (!now.has(i) && !roomNew.has(i)) dropRoom(i); tellRooms();
  }, e => { roomIdx = null; roomsOn = true; idxLive = e?.code === 'permission-denied'; tellRooms(); }); // 여기서 막혀도 다른 화면은 그대로 쓴다
}
function watchRoom(id) {
  if (roomSubs.has(id)) return; const me = { live: false, off() {} }; roomSubs.set(id, me);
  me.off = F.onSnapshot(at('', id), { includeMetadataChanges: true }, s => {
    if (roomSubs.get(id) !== me) return; if (s.exists()) { roomDocs.set(id, { ...s.data(), own: s.data().owner === auth.currentUser?.uid }); me.live = !s.metadata.fromCache; if (me.live) tries.delete(id); tellRooms(); } else if (!s.metadata.fromCache) lost(id); else tellRooms();
  }, () => { if (roomSubs.get(id) === me) lost(id); });
}
function dropRoom(id) { roomSubs.get(id)?.off(); roomSubs.delete(id); roomDocs.delete(id); tries.delete(id); }
// 막혔을 때: 방금 들어와 아직 반영 전일 수 있으니 서버에 내 자리가 있는지 확인하고, 정말 빠졌을 때만 목록에서 뺀다
async function lost(id) {
  const me = seq, n = tries.get(id) || 0; tries.set(id, n + 1); roomSubs.get(id)?.off(); let there = null; try { there = (await limit(F.getDocFromServer(meRef(id)), 10000)).exists(); } catch {}
  if (me !== seq || !roomSubs.has(id)) return; if (there === false) { dropRoom(id); roomNew.delete(id); F.deleteDoc(idxRef(id)).catch(() => {}); if (tid === id) stop(); tellRooms(); return H.gone?.(id); }
  if (n >= 4) { roomSubs.get(id).live = true; return tellRooms(); } // 확인이 안 되면 그대로 두고, 다음에 열 때 다시 본다
  setTimeout(() => { if (me !== seq || !roomSubs.has(id)) return; const had = roomDocs.get(id); roomSubs.delete(id); watchRoom(id); if (had) roomDocs.set(id, had); if (tid === id) listen(); }, 700 * 2 ** n);
}
const myRole = nick => ({ name: String(nick || myName() || '이름 없음').replace(/\s+/g, ' ').trim().slice(0, 40) || '이름 없음', joinedAt: F.serverTimestamp() });
async function createRoom(id, sum) { // 여행, 내 자리, 초대 코드, 내 목록이 한꺼번에 생긴다
  if (kind(id) !== 'room') throw Error('trip id'); const uid = auth.currentUser.uid, b = F.writeBatch(fs); roomNew.add(id);
  b.set(at('', id), { ...sum, owner: uid }); b.set(meRef(id), { ...myRole(), role: 'owner' }); b.set(at('secret/invite', id), { code: token(18), at: F.serverTimestamp() }); b.set(idxRef(id), { at: F.serverTimestamp() });
  try { await b.commit(); } catch (e) { roomNew.delete(id); throw e; } roomDocs.set(id, { ...sum, owner: uid, own: true }); watchRooms(); watchRoom(id); setTimeout(() => roomNew.delete(id), 5000); tellRooms();
}
async function joinRoom(nick) { // → 여행 이름표. 코드가 맞아야 서버가 받아 준다
  const d = door, u = auth.currentUser; if (!d || !u) throw fail('no-door'); const { id, code: c } = d, first = !legacy && !guest;
  await limit(F.runTransaction(fs, async t => {
    const s = await t.get(meRef(id)); if (s.exists()) { t.set(idxRef(id), { at: F.serverTimestamp() }); return; }
    t.set(at('joins/' + u.uid, id), { code: c, at: F.serverTimestamp() }); t.set(meRef(id), { ...myRole(nick), role: 'member' }); t.set(idxRef(id), { at: F.serverTimestamp() });
    if (first) t.set(F.doc(fs, 'guests/' + u.uid), { room: id, at: F.serverTimestamp() });
  }), 20000);
  holdRoom(null); if (first) await enter(true); roomNew.add(id); watchRooms(); watchRoom(id); setTimeout(() => roomNew.delete(id), 5000); return id;
}
const roomIn = async id => { try { return (await limit(F.getDocFromServer(meRef(id)), 10000)).exists(); } catch { return false; } };
const members = async id => (await F.getDocsFromServer(colOf('members', id))).docs.map(d => ({ uid: d.id, name: String(d.data().name || ''), role: d.data().role, me: d.id === auth.currentUser?.uid }));
const linkOf = (id, c) => `${location.origin}${location.pathname.replace(/index\.html$/, '')}#room=${id}.${c}`;
async function roomLink(id) { const s = await limit(F.getDocFromServer(at('secret/invite', id)), 10000); return s.exists() ? linkOf(id, s.data().code) : renewLink(id); }
async function renewLink(id) { const c = token(18); await F.runTransaction(fs, async t => { await t.get(at('secret/invite', id)); t.set(at('secret/invite', id), { code: c, at: F.serverTimestamp() }); }); return linkOf(id, c); }
// 내보내면 링크도 함께 바뀐다. 규칙도 둘이 같이일 때만 받아 준다
async function removeMember(id, uid) { const c = token(18), b = F.writeBatch(fs); b.delete(at('members/' + uid, id)); b.delete(at('joins/' + uid, id)); b.update(at('', id), { ['pax.' + uid]: F.deleteField() }); b.set(at('secret/invite', id), { code: c, at: F.serverTimestamp() }); await b.commit(); return linkOf(id, c); }
async function leaveRoom(id) { const b = F.writeBatch(fs), u = auth.currentUser.uid; roomNew.delete(id); dropRoom(id); b.update(at('', id), { ['pax.' + u]: F.deleteField() }); b.delete(meRef(id)); b.delete(at('joins/' + u, id)); b.delete(idxRef(id)); try { await b.commit(); } catch (e) { watchRoom(id); throw e; } tellRooms(); }
// 여행 목록: 여행마다 문서 하나라 가볍다
function watch() {
  listSub?.(); listSub = F.onSnapshot(F.collection(fs, 'trip'), { includeMetadataChanges: true }, s => {
    const m = new Map(); s.docs.forEach(d => m.set(d.id, d.data())); if (!s.metadata.fromCache) retries = 0; H.trips(m, s.metadata.fromCache);
  }, e => refused(e.code));
}
function clearPics() { for (const p of pics.values()) p.then(x => x && URL.revokeObjectURL(x.url)); pics.clear(); }
function open(t) { if (t !== tid) { stop(); clearPics(); } tid = t; if (isMine(t)) { stop(); if (inn) P?.ensure(); feed(); return; } if (inn && kind(t) !== 'trip') { watchRooms(); P?.ensure(); } if (t && inn) listen(); else stop(); }
function listen() {
  stop(); const t = tid; if (isMine(t)) { P?.ensure(); return feed(); } if (!kind(t) || (kind(t) === 'trip' && !legacy)) return;
  let out = false; const no = e => { if (kind(t) === 'trip') return refused(e.code); if (!out && t === tid) { out = true; stop(); if (!roomSubs.has(t)) watchRoom(t); lost(t); } };
  for (const c of COLS) subs.push(F.onSnapshot(colOf(c, t), { includeMetadataChanges: true }, s => {
    const m = new Map(); s.docs.forEach(d => m.set(d.id, d.data()));
    s.metadata.hasPendingWrites ? local.add(c) : local.delete(c);
    if (!s.metadata.fromCache) retries = 0;
    H.data(c, m, s.metadata.fromCache);
  }, no));
}
const signIn = () => { const p = new U.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return U.signInWithPopup(auth, p); };
async function signOut(keepDoor) { // 이 기기에 남은 일정 사본과 기억해 둔 열쇠까지 지운다. keepDoor: 초대 화면에서 계정만 바꿀 때
  seq++; stopAll(); hold(''); if (!keepDoor) holdRoom(null); code = ''; if (P) { const u = P.uid; await P.drain().catch(() => {}); P.end(); P = null; await window.Priv.forget(u); } await window.Priv?.forgetOthers(); await U.signOut(auth);
  try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch (e) { console.warn(e); }
}
const own = (t, d) => (kind(t) === 'room' && d ? { ...d, owner: roomDocs.get(t)?.owner || auth.currentUser?.uid } : d); // 만든 사람은 바뀌지 않는다
// 쓰기는 이 기기에 바로 반영되고, 인터넷이 없으면 보관했다가 연결될 때 보낸다
function write(path, op, data, t = tid) {
  if (isMine(t)) { (P ? P.write(t, path, op, data) : Promise.reject(fail('locked'))).catch(e => H.fail(path, op, data, e?.code || 'unknown', t)); return; }
  sent++; const ref = at(path, t); if (!path && op === 'set') data = own(t, data);
  const p = op === 'set' ? F.setDoc(ref, data) : op === 'update' ? F.updateDoc(ref, data) : F.deleteDoc(ref);
  p.catch(e => H.fail(path, op, data, e.code || 'unknown', t)).finally(() => { sent--; H.pending(); });
}
// ops: [경로, 내용 | null, 'update'?]. 여러 문서를 묶어 저장 (불러오기·초기화). 서버 확인까지 기다린다.
// 보안 규칙이 문서마다 멤버인지 조회하고, 묶음 하나의 조회 한도가 20번이라 20개씩 보낸다
// 같이 쓰는 여행의 규칙은 칸까지 살펴 계산이 많으니 6개씩 보낸다
const perOf = t => (kind(t) === 'trip' ? 20 : 6);
async function commit(ops, note = () => {}, t = tid) {
  if (isMine(t)) return need().commit(ops, note, t);
  const n = perOf(t); for (let i = 0; i < ops.length; i += n) {
    const b = F.writeBatch(fs); for (const [p, data, op] of ops.slice(i, i + n)) !data ? b.delete(at(p, t)) : op === 'update' ? b.update(at(p, t), data) : b.set(at(p, t), p ? data : own(t, data));
    await b.commit(); note(Math.min(i + n, ops.length), ops.length);
  }
}
// 핀 한꺼번에 찾기는 한 사람만: 10분 동안 진행이 없으면 다른 사람이 이어받는다
const lockRef = t => at('geo/lock', t);
const lockAsk = (d, me) => { const now = Date.now(); if (d && num(d.block) > now) return { block: true }; return d && d.holder !== me && now - num(d.at) < 6e5 ? { busy: str(d.name) || '다른 친구' } : { set: { holder: me, name: myName(), at: now, block: 0 } }; };
const geoLock = async (t, me) => { if (isMine(t)) { const r = lockAsk(need().one(t, 'geo/lock'), me); if (r.set) await P.write(t, 'geo/lock', 'set', r.set); return r.set ? {} : r; } return F.runTransaction(fs, async x => { const r = lockAsk((await x.get(lockRef(t))).data?.(), me); if (r.set) x.set(lockRef(t), r.set); return r.set ? {} : r; }); };
const geoUnlock = (t, me, block) => isMine(t) ? (need().one(t, 'geo/lock')?.holder === me ? P.write(t, 'geo/lock', 'set', { holder: '', name: '', at: 0, block }) : null) : F.runTransaction(fs, async x => { const d = (await x.get(lockRef(t))).data?.(); if (d?.holder === me) x.set(lockRef(t), { holder: '', name: '', at: 0, block }); });
// 몇 칸만 고치기. 그사이 지워진 문서는 건너뛴다
async function patchDocs(list, t) {
  if (isMine(t)) return need().patchDocs(list, t);
  const n = perOf(t); for (let i = 0; i < list.length; i += n) {
    const part = list.slice(i, i + n), b = F.writeBatch(fs); for (const [p, d] of part) b.update(at(p, t), d);
    try { await b.commit(); } catch (e) { if (e?.code !== 'not-found') throw e; for (const [p, d] of part) try { await F.updateDoc(at(p, t), d); } catch (e2) { if (e2?.code !== 'not-found') throw e2; } }
  }
}
const saveImage = (im, t = tid) => (isMine(t) ? need().saveImage(im, t) : F.setDoc(at('images/' + im.id, t), { type: im.type, data: im.data })).then(() => { if (t === tid) pics.delete(im.id); });
// 사진과 그 이름을 한 묶음으로: 하나만 남는 일이 없다
async function addImage(im, hash, t = tid) {
  if (isMine(t)) await need().saveImage(im, t, hash); else { const b = F.writeBatch(fs); b.set(at('images/' + im.id, t), { type: im.type, data: im.data }); b.set(at('meta/images', t), { names: { [im.id]: hash } }, { merge: true }); await b.commit(); } if (t === tid) pics.delete(im.id);
}
const dropImage = id => { pics.delete(id); if (isMine(tid)) return need().dropImage(id, tid); return Promise.all([F.deleteDoc(at('images/' + id)), F.setDoc(at('meta/images'), { names: { [id]: F.deleteField() } }, { merge: true })]); };
// 한 여행의 모음 하나를 한 번만 읽는다 (구독하지 않음)
async function readCol(c, t, cache) { if (isMine(t)) return need().colOf(t, c); const s = await (cache ? F.getDocsFromCache : F.getDocsFromServer)(colOf(c, t)); return new Map(s.docs.map(d => [d.id, d.data()])); }
// 장소를 다른 여행으로: 두 쪽이 함께 바뀐다
async function move(path, data, from, to) {
  if (isMine(from) !== isMine(to)) throw fail('path', '내 여행과 같이 쓰는 여행 사이로는 옮길 수 없어요.'); if (isMine(to)) return need().move(path, data, from, to); const b = F.writeBatch(fs); b.set(at(path, to), data); b.delete(at(path, from)); await b.commit(); }
// 여행 하나를 통째로 지운다. 목록 문서는 맨 마지막이라, 중간에 끊겨도 다시 지울 수 있다
async function removeTrip(t, note = () => {}) {
  if (isMine(t)) return need().removeTrip(t, note); root(t); let n = 0; const wipe = async paths => { if (paths.length) await commit(paths.map(p => [p, null]), () => {}, t); note(n += paths.length); };
  const names = (await readCol('meta', t)).get('images')?.names || {}; await wipe(Object.keys(names).filter(k => /^[\w-]{1,60}$/.test(k)).map(k => 'images/' + k));
  for (const c of ['images', 'geo', ...COLS.filter(c => c !== 'meta'), 'meta']) await wipe([...(await readCol(c, t)).keys()].map(k => `${c}/${k}`));
  if (kind(t) === 'trip') return void await F.deleteDoc(at('', t));
  // 초대 링크와 다른 사람 자리부터 지우고, 여행 문서는 내 자리와 함께 맨 마지막에
  const me = auth.currentUser.uid; await F.deleteDoc(at('secret/invite', t)); const L = [...(await F.getDocsFromServer(colOf('members', t))).docs].map(d => d.id).filter(u => u !== me);
  for (let i = 0; i < L.length; i += 3) { const b = F.writeBatch(fs); for (const u of L.slice(i, i + 3)) { b.delete(at('members/' + u, t)); b.delete(at('joins/' + u, t)); } await b.commit(); }
  roomNew.delete(t); dropRoom(t); const b = F.writeBatch(fs); b.delete(at('', t)); b.delete(meRef(t)); b.delete(idxRef(t)); await b.commit(); tellRooms();
}
// 합치기 되돌리기: 넣은 그대로인 것만 지운다. 확인과 지우기를 한 번에 해서 그사이 고친 것을 잃지 않는다
async function undoDocs(list, t, same) { // → 남긴 수
  const n = Math.min(8, perOf(t)); let kept = 0; for (let i = 0; i < list.length; i += n) kept += await F.runTransaction(fs, async x => { let k = 0; const R = []; for (const [p, d] of list.slice(i, i + n)) { const s = await x.get(at(p, t)); if (s.exists()) same(s.data(), d) ? R.push(p) : k++; } for (const p of R) x.delete(at(p, t)); return k; }); return kept;
}
// 없는 것만 넣기 → 넣은 수. 이어서 하기를 눌러도 두 번 들어가지 않고, 그사이 고친 것도 덮지 않는다
async function addDocs(list, t, note = () => {}) {
  root(t); const n = Math.min(8, perOf(t)); for (let i = 0; i < list.length; i += n) { await F.runTransaction(fs, async x => { const A = []; for (const [p, d] of list.slice(i, i + n)) if (!(await x.get(at(p, t))).exists()) A.push([p, d]); for (const [p, d] of A) x.set(at(p, t), d); }); note(Math.min(i + n, list.length), list.length); }
}
// 없을 때만 만든다 (두 사람이 동시에 열어도 한 번)
const ensureTrip = (t, data) => F.runTransaction(fs, async x => { const d = await x.get(at('', t)); if (!d.exists()) x.set(at('', t), data); });
// 초대 링크: 내 멤버 문서에 있는 코드로 만든다. 코드는 이 안에만 둔다
async function myCode() {
  const u = auth.currentUser; if (!u || code) return; const ref = F.doc(fs, 'members/' + u.uid); let s = null;
  try { s = await F.getDocFromCache(ref); } catch {} if (!s?.data?.()?.code && navigator.onLine !== false) try { s = await limit(F.getDocFromServer(ref), 10000); } catch {}
  if (auth.currentUser === u) { code = codeOf(s?.data?.()?.code); if (code) H.pending(); }
}
// 준비된 묶음(암호화 파일) 열기. 열쇠는 내 멤버 문서의 코드에서 그때그때 만들고, 저장하거나 남기지 않는다
async function openPack(name, kind) { // → 글 | null(파일 없음). 못 열면 오류
  if (!code || !globalThis.crypto?.subtle || !globalThis.DecompressionStream) return null; const r = await fetch(name, { cache: 'no-store' }); if (!r.ok) return null;
  const u = new Uint8Array(await r.arrayBuffer()), T = new TextEncoder(), head = u.slice(0, 5); if (u.length < 34 || String.fromCharCode(...head.slice(0, 4)) !== '99R1' || head[4] !== kind) return null;
  const base = await crypto.subtle.importKey('raw', T.encode(code), 'HKDF', false, ['deriveKey']), key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: T.encode('99rabbits/pack/salt/v1'), info: T.encode('99rabbits/pack/aes-gcm/v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const zip = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(5, 17), additionalData: head }, key, u.slice(17)); return new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
const hasPack = async name => { try { return !!code && (await fetch(name, { method: 'HEAD', cache: 'no-store' })).ok; } catch { return null; } };
const invite = () => (code ? location.origin + location.pathname.replace(/index\.html$/, '') + '#join=' + code : '');
// 사진 한 장: 기기에 있으면 그대로, 없으면 한 번만 내려받는다 → {url, bytes} 또는 null
function image(id) {
  if (!pics.has(id)) pics.set(id, (async () => {
    if (isMine(tid)) { const t = tid, r = await need().image(t, id); if (!/^image\/(jpeg|png|webp)$/.test(r.type) || t !== tid || !P) throw Error('type'); return { bytes: r.bytes, type: r.type, get data() { return window.Priv.b64(r.bytes); }, url: URL.createObjectURL(new Blob([r.bytes], { type: r.type })) }; }
    const ref = at('images/' + id); let s = null; try { s = await F.getDocFromCache(ref); } catch {}
    if (!s?.exists()) s = await F.getDoc(ref);
    if (!s.exists()) throw Error('no image'); const d = s.data();
    if (!/^image\/(jpeg|png|webp)$/.test(d.type)) throw Error('type');
    const raw = atob(d.data), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { bytes, type: d.type, data: d.data, url: URL.createObjectURL(new Blob([bytes], { type: d.type })) };
  })().catch(() => { pics.delete(id); return null; }));
  return pics.get(id);
}
// 내 정보: 영어 이름과 띠. 한 번 적으면 다음 여행에도 쓴다. 본인만 읽을 수 있는 자리
const profRef = () => F.doc(fs, 'people/' + auth.currentUser.uid);
async function loadProfile() { const s = await limit(F.getDocFromServer(profRef()), 15000); return s.exists() ? s.data() : null; } // 못 읽으면 오류. 없다고 여기지 않는다
const saveProfile = p => F.setDoc(profRef(), { sur: p.sur, given: p.given, animal: p.animal, colour: p.colour, seen: p.seen, at: F.serverTimestamp() });
const myName = () => String(auth?.currentUser?.displayName || '').trim().slice(0, 40);
return { start, myName, join, codeOf, hold, held: () => held, retry, signIn, signOut, write, commit, geoLock, geoUnlock, patchDocs, saveImage, addImage, dropImage, image, pending, open, readCol, move, removeTrip, ensureTrip, invite, myCode, openPack, hasPack, MAIN,
  V: 3, CLOSED, uid: () => auth?.currentUser?.uid || '', DEL: () => F.deleteField(), loadProfile, saveProfile, knock, kind, isMine, mine: () => P, clearPics, sealing: () => !!P?.sealing(), addDocs, undoDocs, watchRooms, createRoom, joinRoom, roomIn, roomOf, holdRoom, door: () => door, doorUrl: () => (door ? linkOf(door.id, door.code) : ''), members, roomLink, renewLink, removeMember, leaveRoom, newMineId: () => window.Priv.newId(), newRoomId: () => 'r-' + window.Priv.newId().slice(2) };
})();
