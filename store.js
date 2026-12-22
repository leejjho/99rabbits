// 데이터 계층: Firebase 로그인 + Firestore. 화면 코드는 Firebase를 직접 부르지 않는다.
// 모든 문서는 trip/main/{모음}/{문서} 아래에 있고, 보안 규칙이 trip/** 전체를 지킨다.
const COLS = ['meta', 'days', 'items', 'lodging', 'tables', 'rows', 'checks', 'maps', 'saved'];
window.Store = (() => {
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/', ROOT = 'trip/main';
let A, U, F, auth, fs, H, subs = [], sent = 0; const local = new Set(), pics = new Map();
const at = p => F.doc(fs, `${ROOT}/${p}`);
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
  U.onAuthStateChanged(auth, u => { retries = 0; if (u) return enter(); seq++; stop(); H.state('out'); });
}
const who = () => ({ email: auth.currentUser?.email || '' });
const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no({ code: 'unavailable' }), ms))]);
// 멤버인지 확인하고, 아니면 초대 코드로 멤버가 된 다음에 구독한다
async function enter(fresh) {
  const u = auth.currentUser, me = ++seq; stop(); if (!u) return H.state('out');
  const ref = F.doc(fs, 'members/' + u.uid), gone = () => me !== seq;
  const go = () => { hold(''); H.state('in', who()); listen(); };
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
  stop(); if (code !== 'permission-denied') return H.state('broken', who());
  if (retries >= 3) return H.state('denied', who());
  const me = seq; H.state('checking', who()); setTimeout(() => { if (me === seq) enter(true); }, 700 * 2 ** retries++);
}
function stop() { subs.forEach(f => f()); subs = []; local.clear(); }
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
  seq++; stop(); hold(''); await U.signOut(auth);
  try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch (e) { console.warn(e); }
}
// 쓰기는 이 기기에 바로 반영되고, 인터넷이 없으면 보관했다가 연결될 때 보낸다
function write(path, op, data) {
  sent++;
  const p = op === 'set' ? F.setDoc(at(path), data) : op === 'update' ? F.updateDoc(at(path), data) : F.deleteDoc(at(path));
  p.catch(e => H.fail(path, op, data, e.code || 'unknown')).finally(() => { sent--; H.pending(); });
}
// 여러 문서를 묶어 저장 (불러오기·초기화). 서버 확인까지 기다린다.
// 보안 규칙이 문서마다 멤버인지 조회하고, 묶음 하나의 조회 한도가 20번이라 20개씩 보낸다
async function commit(ops, note) {
  for (let i = 0; i < ops.length; i += 20) {
    const b = F.writeBatch(fs); for (const [p, data] of ops.slice(i, i + 20)) data ? b.set(at(p), data) : b.delete(at(p));
    await b.commit(); note(Math.min(i + 20, ops.length), ops.length);
  }
}
const saveImage = im => F.setDoc(at('images/' + im.id), { type: im.type, data: im.data }).then(() => pics.delete(im.id));
// 사진 한 장: 기기에 있으면 그대로, 없으면 한 번만 내려받는다 → {url, bytes} 또는 null
function image(id) {
  if (!pics.has(id)) pics.set(id, (async () => {
    let s = null; try { s = await F.getDocFromCache(at('images/' + id)); } catch {}
    if (!s?.exists()) s = await F.getDoc(at('images/' + id));
    if (!s.exists()) throw Error('no image'); const d = s.data();
    if (!/^image\/(jpeg|png|webp)$/.test(d.type)) throw Error('type');
    const raw = atob(d.data), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { bytes, url: URL.createObjectURL(new Blob([bytes], { type: d.type })) };
  })().catch(() => { pics.delete(id); return null; }));
  return pics.get(id);
}
const myName = () => String(auth?.currentUser?.displayName || '').trim().slice(0, 40);
return { start, myName, join, codeOf, hold, held: () => held, retry, signIn, signOut, write, commit, saveImage, image, pending };
})();
