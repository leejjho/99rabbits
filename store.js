// 데이터 계층: Firebase 로그인 + Firestore. 화면 코드는 Firebase를 직접 부르지 않는다.
// 여행 하나 = trip/{여행} 문서(이름·날짜·도시 요약) + 그 아래 {모음}/{문서}. 보안 규칙이 trip/** 전체를 지킨다.
// 구독은 여행 목록과 지금 연 여행만 한다
const COLS = ['meta', 'days', 'items', 'lodging', 'tables', 'rows', 'checks', 'maps', 'saved', 'folders'];
window.Store = (() => {
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/', MAIN = 'main';
let A, U, F, auth, fs, H, subs = [], listSub = null, sent = 0, tid = '', ROOT = '', code = ''; const local = new Set(), pics = new Map();
const at = (p, t = tid) => F.doc(fs, p ? `trip/${t}/${p}` : `trip/${t}`), colOf = (c, t) => F.collection(fs, `trip/${t}/${c}`);
// ---------- 초대 코드: 이 탭에만 잠깐 두고, 멤버가 되면 지운다. 화면이나 기록에 남기지 않는다 ----------
const KEY = 'join'; let held = '', seq = 0, retries = 0;
try { held = sessionStorage.getItem(KEY) || ''; } catch {}
function hold(c) { held = c; try { c ? sessionStorage.setItem(KEY, c) : sessionStorage.removeItem(KEY); } catch {} }
// 초대 링크나 코드에서 코드만 꺼낸다. 아니면 ''
function codeOf(text) { const t = String(text || '').trim(), m = /[#&]join=([\w-]+)/.exec(t); const c = m ? m[1] : t; return /^[\w-]{16,100}$/.test(c) ? c : ''; }
const pending = () => sent > 0 || local.size > 0;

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
  U.onAuthStateChanged(auth, u => { retries = 0; code = ''; if (u) return enter(); seq++; stopAll(); H.state('out'); });
}
const who = () => ({ email: auth.currentUser?.email || '' });
const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no({ code: 'unavailable' }), ms))]);
// 멤버인지 확인하고, 아니면 초대 코드로 멤버가 된 다음에 구독한다
async function enter(fresh) {
  const u = auth.currentUser, me = ++seq; stopAll(); if (!u) return H.state('out');
  const ref = F.doc(fs, 'members/' + u.uid), gone = () => me !== seq;
  const go = () => { hold(''); H.state('in', who()); watch(); if (tid) listen(); myCode(); };
  // 전에 확인한 멤버는 인터넷이 없어도 바로 연다. 그사이 빠졌다면 서버가 구독을 거절해 여기로 다시 온다
  if (!fresh) { let c = null; try { c = await F.getDocFromCache(ref); } catch {} if (gone()) return; if (c?.exists() && !c.metadata?.hasPendingWrites) return go(); }
  H.state('checking', who());
  try {
    let s = await limit(F.getDocFromServer(ref), 15000); if (gone()) return;
    if (!s.exists()) {
      if (!held) return H.state('join', who());
      const code = held;
      try {
        // 서버가 받아들여야 끝난다. 거절되거나 끊긴 가입이 이 기기에 남지 않는다
        await limit(F.runTransaction(fs, async t => { const d = await t.get(ref); if (!d.exists()) t.set(ref, { code, joinedAt: F.serverTimestamp() }); }), 20000);
      } catch (e) { if (gone()) return; if (e?.code !== 'permission-denied') throw e; hold(''); return H.state('join', { ...who(), bad: true }); }
      if (gone()) return;
      try { await limit(F.getDocFromServer(ref), 8000); } catch {} // 다음에 오프라인으로 열 때 쓸 사본
      if (gone()) return;
    }
    go();
  } catch (e) { if (!gone()) H.state(e?.code === 'permission-denied' ? 'norules' : 'nocheck', who()); }
}
function join(text) { const c = codeOf(text); if (!c) return false; hold(c); retries = 0; enter(true); return true; }
function retry() { retries = 0; return enter(true); }
// 방금 가입한 뒤 서버에 반영되기 전일 수 있으니 몇 번 다시 확인하고, 그래도 막히면 알린다
function refused(code) {
  stopAll(); if (code !== 'permission-denied') return H.state('broken', who());
  if (retries >= 3) return H.state('denied', who());
  const me = seq; H.state('checking', who()); setTimeout(() => { if (me === seq) enter(true); }, 700 * 2 ** retries++);
}
function stop() { subs.forEach(f => f()); subs = []; local.clear(); }
function stopAll() { stop(); listSub?.(); listSub = null; }
// 여행 목록: 여행마다 문서 하나라 가볍다
function watch() {
  listSub?.(); listSub = F.onSnapshot(F.collection(fs, 'trip'), { includeMetadataChanges: true }, s => {
    const m = new Map(); s.docs.forEach(d => m.set(d.id, d.data())); if (!s.metadata.fromCache) retries = 0; H.trips(m, s.metadata.fromCache);
  }, e => refused(e.code));
}
function open(t) { if (t !== tid) { stop(); for (const p of pics.values()) p.then(x => x && URL.revokeObjectURL(x.url)); pics.clear(); } tid = t; ROOT = `trip/${t}`; if (t && listSub) listen(); else stop(); }
function listen() {
  stop();
  for (const c of COLS) subs.push(F.onSnapshot(F.collection(fs, `${ROOT}/${c}`), { includeMetadataChanges: true }, s => {
    const m = new Map(); s.docs.forEach(d => m.set(d.id, d.data()));
    s.metadata.hasPendingWrites ? local.add(c) : local.delete(c);
    if (!s.metadata.fromCache) retries = 0;
    H.data(c, m, s.metadata.fromCache);
  }, e => refused(e.code)));
}
const signIn = () => { const p = new U.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return U.signInWithPopup(auth, p); };
async function signOut() { // 이 기기에 남은 일정 사본까지 지운다
  seq++; stopAll(); hold(''); code = ''; await U.signOut(auth);
  try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch (e) { console.warn(e); }
}
// 쓰기는 이 기기에 바로 반영되고, 인터넷이 없으면 보관했다가 연결될 때 보낸다
function write(path, op, data, t = tid) {
  sent++; const ref = at(path, t);
  const p = op === 'set' ? F.setDoc(ref, data) : op === 'update' ? F.updateDoc(ref, data) : F.deleteDoc(ref);
  p.catch(e => H.fail(path, op, data, e.code || 'unknown', t)).finally(() => { sent--; H.pending(); });
}
// 여러 문서를 묶어 저장 (불러오기·초기화). 서버 확인까지 기다린다.
// 보안 규칙이 문서마다 멤버인지 조회하고, 묶음 하나의 조회 한도가 20번이라 20개씩 보낸다
async function commit(ops, note = () => {}, t = tid) {
  for (let i = 0; i < ops.length; i += 20) {
    const b = F.writeBatch(fs); for (const [p, data] of ops.slice(i, i + 20)) data ? b.set(at(p, t), data) : b.delete(at(p, t));
    await b.commit(); note(Math.min(i + 20, ops.length), ops.length);
  }
}
// 핀 한꺼번에 찾기는 한 사람만: 10분 동안 진행이 없으면 다른 사람이 이어받는다
const lockRef = t => at('geo/lock', t);
const geoLock = (t, me) => F.runTransaction(fs, async x => {
  const d = (await x.get(lockRef(t))).data?.(), now = Date.now(); if (d && num(d.block) > now) return { block: true };
  if (d && d.holder !== me && now - num(d.at) < 6e5) return { busy: str(d.name) || '다른 친구' }; x.set(lockRef(t), { holder: me, name: myName(), at: now, block: 0 }); return {};
});
const geoUnlock = (t, me, block) => F.runTransaction(fs, async x => { const d = (await x.get(lockRef(t))).data?.(); if (d?.holder === me) x.set(lockRef(t), { holder: '', name: '', at: 0, block }); });
// 몇 칸만 고치기. 그사이 지워진 문서는 건너뛴다
async function patchDocs(list, t) {
  for (let i = 0; i < list.length; i += 20) {
    const part = list.slice(i, i + 20), b = F.writeBatch(fs); for (const [p, d] of part) b.update(at(p, t), d);
    try { await b.commit(); } catch (e) { if (e?.code !== 'not-found') throw e; for (const [p, d] of part) try { await F.updateDoc(at(p, t), d); } catch (e2) { if (e2?.code !== 'not-found') throw e2; } }
  }
}
const saveImage = (im, t = tid) => F.setDoc(at('images/' + im.id, t), { type: im.type, data: im.data }).then(() => { if (t === tid) pics.delete(im.id); });
const nameImage = (id, hash) => F.setDoc(at('meta/images'), { names: { [id]: hash } }, { merge: true });
const dropImage = id => { pics.delete(id); return Promise.all([F.deleteDoc(at('images/' + id)), F.setDoc(at('meta/images'), { names: { [id]: F.deleteField() } }, { merge: true })]); };
// 한 여행의 모음 하나를 한 번만 읽는다 (구독하지 않음)
async function readCol(c, t, cache) { const s = await (cache ? F.getDocsFromCache : F.getDocsFromServer)(colOf(c, t)); return new Map(s.docs.map(d => [d.id, d.data()])); }
// 장소를 다른 여행으로: 두 쪽이 함께 바뀐다
async function move(path, data, from, to) { const b = F.writeBatch(fs); b.set(at(path, to), data); b.delete(at(path, from)); await b.commit(); }
// 여행 하나를 통째로 지운다. 목록 문서는 맨 마지막이라, 중간에 끊겨도 다시 지울 수 있다
async function removeTrip(t, note = () => {}) {
  if (!/^[a-z0-9]{1,20}$/i.test(t)) throw Error('trip id'); let n = 0; const wipe = async paths => { if (paths.length) await commit(paths.map(p => [p, null]), () => {}, t); note(n += paths.length); };
  const names = (await readCol('meta', t)).get('images')?.names || {}; await wipe(Object.keys(names).filter(k => /^[\w-]{1,60}$/.test(k)).map(k => 'images/' + k));
  for (const c of ['images', 'geo', ...COLS.filter(c => c !== 'meta'), 'meta']) await wipe([...(await readCol(c, t)).keys()].map(k => `${c}/${k}`));
  await F.deleteDoc(at('', t));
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
    const ref = at('images/' + id); let s = null; try { s = await F.getDocFromCache(ref); } catch {}
    if (!s?.exists()) s = await F.getDoc(ref);
    if (!s.exists()) throw Error('no image'); const d = s.data();
    if (!/^image\/(jpeg|png|webp)$/.test(d.type)) throw Error('type');
    const raw = atob(d.data), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { bytes, type: d.type, data: d.data, url: URL.createObjectURL(new Blob([bytes], { type: d.type })) };
  })().catch(() => { pics.delete(id); return null; }));
  return pics.get(id);
}
const myName = () => String(auth?.currentUser?.displayName || '').trim().slice(0, 40);
return { start, myName, join, codeOf, hold, held: () => held, retry, signIn, signOut, write, commit, geoLock, geoUnlock, patchDocs, saveImage, nameImage, dropImage, image, pending, open, readCol, move, removeTrip, ensureTrip, invite, myCode, openPack, hasPack, MAIN };
})();
