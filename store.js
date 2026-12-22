// 데이터 계층: Firebase 로그인 + Firestore. 화면 코드는 Firebase를 직접 부르지 않는다.
// 모든 문서는 trip/main/{모음}/{문서} 아래에 있고, 보안 규칙이 trip/** 전체를 지킨다.
const COLS = ['meta', 'days', 'items', 'lodging', 'tables', 'rows', 'checks', 'maps'];
window.Store = (() => {
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/', ROOT = 'trip/main';
let A, U, F, auth, fs, H, subs = [], sent = 0; const local = new Set(), pics = new Map();
const at = p => F.doc(fs, `${ROOT}/${p}`);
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
  U.onAuthStateChanged(auth, u => { stop(); if (!u) return H.state('out'); H.state('in', { email: u.email || '' }); listen(); });
}
function stop() { subs.forEach(f => f()); subs = []; local.clear(); }
function listen() {
  stop();
  for (const c of COLS) subs.push(F.onSnapshot(F.collection(fs, `${ROOT}/${c}`), { includeMetadataChanges: true }, s => {
    const m = new Map(); s.docs.forEach(d => m.set(d.id, d.data()));
    s.metadata.hasPendingWrites ? local.add(c) : local.delete(c);
    H.data(c, m, s.metadata.fromCache);
  }, e => { stop(); H.state(e.code === 'permission-denied' ? 'denied' : 'broken', { email: auth.currentUser?.email || '', code: e.code }); }));
}
const signIn = () => { const p = new U.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return U.signInWithPopup(auth, p); };
async function signOut() { // 이 기기에 남은 일정 사본까지 지운다
  stop(); await U.signOut(auth);
  try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch (e) { console.warn(e); }
}
// 쓰기는 이 기기에 바로 반영되고, 인터넷이 없으면 보관했다가 연결될 때 보낸다
function write(path, op, data) {
  sent++;
  const p = op === 'set' ? F.setDoc(at(path), data) : op === 'update' ? F.updateDoc(at(path), data) : F.deleteDoc(at(path));
  p.catch(e => H.fail(path, op, data, e.code || 'unknown')).finally(() => { sent--; H.pending(); });
}
// 여러 문서를 묶어 저장 (불러오기·초기화). 서버 확인까지 기다린다
async function commit(ops, note) {
  for (let i = 0; i < ops.length; i += 200) {
    const b = F.writeBatch(fs); for (const [p, data] of ops.slice(i, i + 200)) data ? b.set(at(p), data) : b.delete(at(p));
    await b.commit(); note(Math.min(i + 200, ops.length), ops.length);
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
return { start, listen, signIn, signOut, write, commit, saveImage, image, pending };
})();
