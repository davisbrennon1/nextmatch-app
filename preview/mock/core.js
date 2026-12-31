// Preview backend: an in-browser stand-in for Firebase, filled with sample players,
// teams and games. The real app (public/app.js) runs on top of it unchanged, so the
// preview link shows exactly what players will see. Nothing here is saved; reload to reset.
// It also plays the server's part (points, notifications) and makes sample players
// respond: they confirm scores you report, approve your team requests and reply to messages.
import { FACES } from './faces.js';
window.__nmPreview = true; // lets the app show preview-only pictures (Apple Wallet pass)

/* ───────── Timestamps and field helpers ───────── */
export class Timestamp {
  constructor(seconds, nanoseconds = 0) { this.seconds = seconds; this.nanoseconds = nanoseconds }
  static fromMillis(ms) { const t = new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); t._ms = ms; return t }
  static fromDate(d) { return Timestamp.fromMillis(d.getTime()) }
  static now() { return Timestamp.fromMillis(Date.now()) }
  toMillis() { return this._ms ?? this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6) }
  toDate() { return new Date(this.toMillis()) }
  valueOf() { return this.toMillis() }
}
const SENT = Symbol('fieldValue');
export const serverTimestamp = () => ({ [SENT]: 'ts' });
export const arrayUnion = (...vals) => ({ [SENT]: 'union', vals });
export const arrayRemove = (...vals) => ({ [SENT]: 'remove', vals });
export const increment = n => ({ [SENT]: 'inc', n });
const isSent = v => v && typeof v === 'object' && SENT in v;
const isMap = v => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Timestamp) && !isSent(v);
const clone = v => v instanceof Timestamp ? v : Array.isArray(v) ? v.map(clone) : isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v;
function resolve(v, old) {
  if (isSent(v)) {
    const t = v[SENT];
    if (t === 'ts') return Timestamp.now();
    if (t === 'inc') return (typeof old === 'number' ? old : 0) + v.n;
    const arr = Array.isArray(old) ? [...old] : [];
    if (t === 'union') { v.vals.forEach(x => { if (!arr.includes(x)) arr.push(x) }); return arr }
    if (t === 'remove') return arr.filter(x => !v.vals.includes(x));
  }
  if (isMap(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x, undefined)]));
  if (Array.isArray(v)) return v.map(x => resolve(x));
  return v;
}
function merge(base, data) {
  const out = { ...base };
  for (const [k, v] of Object.entries(data)) out[k] = isMap(v) && isMap(base?.[k]) ? merge(base[k], v) : resolve(v, base?.[k]);
  return out;
}
const autoId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
const err = (code, message) => Object.assign(new Error(message || code), { code });

/* ───────── The database ───────── */
const docs = new Map();
const listeners = new Set();
let pending = false;
function changed() { if (pending) return; pending = true; setTimeout(() => { pending = false; listeners.forEach(fire) }, 0) }
function write(path, data, { silent = false } = {}) {
  const before = docs.get(path) ?? null;
  if (data === null) docs.delete(path); else docs.set(path, data);
  changed();
  if (!silent) setTimeout(() => trigger(path, before && clone(before), data && clone(data)), 250);
}
export const getFirestore = () => ({ type: 'firestore' });
export const initializeFirestore = () => ({ type: 'firestore' });
export const persistentLocalCache = o => o;
export const persistentMultipleTabManager = () => ({});
export const connectFirestoreEmulator = () => { };
const parentOf = path => path.split('/').slice(0, -1).join('/');
const docRef = path => ({ type: 'doc', path, id: path.split('/').pop(), get parent() { return colRef(parentOf(path)) } });
const colRef = path => ({ type: 'collection', path, id: path.split('/').pop(), get parent() { return path.includes('/') ? docRef(parentOf(path)) : null } });
export function doc(base, ...segs) {
  if (base?.type === 'collection') return docRef(base.path + '/' + (segs[0] ?? autoId()));
  return docRef(segs.join('/'));
}
export const collectionGroup = (_, id) => ({ type: 'group', id });
export function collection(base, ...segs) { return colRef((base?.type === 'doc' ? base.path + '/' : '') + segs.join('/')) }
export const where = (f, op, v) => ({ kind: 'where', f, op, v });
export const orderBy = (f, dir = 'asc') => ({ kind: 'order', f, dir });
export const limit = n => ({ kind: 'limit', n });
export const query = (col, ...cons) => ({ type: 'query', path: col.path, src: col, cons });
const val = v => v instanceof Timestamp ? v.toMillis() : v;
const field = (d, f) => f.split('.').reduce((o, k) => o?.[k], d);
function cmp(a, b) { a = val(a); b = val(b); if (a == null) return b == null ? 0 : -1; if (b == null) return 1; return a < b ? -1 : a > b ? 1 : 0 }
function run(target) {
  if (target.type === 'doc') return snapDoc(target.path);
  const src = target.type === 'group' ? target : target.src || target, prefix = (src.path || '') + '/', depth = prefix.split('/').length;
  let rows = [...docs.keys()].filter(p => src.type === 'group' ? (p.split('/').length % 2 === 0 && p.split('/').at(-2) === src.id) : (p.startsWith(prefix) && p.split('/').length === depth)).map(p => ({ path: p, data: docs.get(p) }));
  for (const c of target.cons || []) {
    if (c.kind !== 'where') continue;
    rows = rows.filter(({ data }) => {
      const x = field(data, c.f);
      switch (c.op) {
        case '==': return cmp(x, c.v) === 0 && x != null;
        case '!=': return cmp(x, c.v) !== 0;
        case '>=': return x != null && cmp(x, c.v) >= 0;
        case '<=': return x != null && cmp(x, c.v) <= 0;
        case '>': return x != null && cmp(x, c.v) > 0;
        case '<': return x != null && cmp(x, c.v) < 0;
        case 'array-contains': return Array.isArray(x) && x.includes(c.v);
        case 'in': return c.v.includes(x);
        case 'array-contains-any': return Array.isArray(x) && x.some(v => c.v.includes(v));
        default: return true;
      }
    });
  }
  const orders = (target.cons || []).filter(c => c.kind === 'order');
  if (orders.length) rows.sort((a, b) => { for (const o of orders) { const r = cmp(field(a.data, o.f), field(b.data, o.f)); if (r) return o.dir === 'desc' ? -r : r } return 0 });
  const lim = (target.cons || []).find(c => c.kind === 'limit');
  if (lim) rows = rows.slice(0, lim.n);
  const list = rows.map(r => snapDoc(r.path));
  return { docs: list, size: list.length, empty: !list.length, forEach: f => list.forEach(f) };
}
function snapDoc(path) { const d = docs.get(path); return { id: path.split('/').pop(), ref: docRef(path), exists: () => d !== undefined, data: () => d === undefined ? undefined : clone(d) } }
function fire(l) { try { l.next(run(l.target)) } catch (e) { console.error(e) } }
export function onSnapshot(target, next, error) {
  const l = { target, next: typeof next === 'function' ? next : next.next, error };
  listeners.add(l); setTimeout(() => listeners.has(l) && fire(l), 0);
  return () => listeners.delete(l);
}
export const getDoc = async ref => snapDoc(ref.path);
export const getDocs = async q => run(q.type === 'collection' || q.type === 'group' ? { ...q, cons: [] } : q);
export async function setDoc(ref, data, opts = {}) { const before = docs.get(ref.path); write(ref.path, opts.merge && before ? merge(before, data) : merge({}, data)) }
export async function updateDoc(ref, data) {
  const before = docs.get(ref.path); if (!before) throw err('not-found', 'No document to update.');
  const after = { ...before };
  for (const [k, v] of Object.entries(data)) after[k] = resolve(v, before[k]);
  write(ref.path, after);
}
export async function addDoc(col, data) { const ref = docRef(col.path + '/' + autoId()); await setDoc(ref, data); return ref }
export async function deleteDoc(ref) { if (docs.has(ref.path)) write(ref.path, null) }
export function writeBatch() {
  const ops = [];
  return { set(r, d, o) { ops.push(() => setDoc(r, d, o)); return this }, update(r, d) { ops.push(() => updateDoc(r, d)); return this }, delete(r) { ops.push(() => deleteDoc(r)); return this }, async commit() { for (const op of ops) await op() } };
}
const get = p => docs.get(p);
const put = (p, d) => write(p, d, { silent: true });

/* ───────── Sign-in ───────── */
const auth = { currentUser: null, cbs: new Set() };
const accounts = new Map(); // email -> { uid, password }
export const getAuth = () => auth;
export const initializeAuth = () => auth;
export const indexedDBLocalPersistence = {};
export const browserLocalPersistence = {};
export const connectAuthEmulator = () => { };
export function onAuthStateChanged(a, cb) { auth.cbs.add(cb); setTimeout(() => cb(auth.currentUser), 0); return () => auth.cbs.delete(cb) }
function setUser(u) { auth.currentUser = u; auth.cbs.forEach(cb => cb(u)); drawPanel() }
export async function createUserWithEmailAndPassword(a, email, password) {
  email = email.toLowerCase(); if (accounts.has(email)) throw err('auth/email-already-in-use'); if (password.length < 6) throw err('auth/weak-password');
  const uid = autoId(); accounts.set(email, { uid, password }); setUser({ uid, email, displayName: '' }); return { user: auth.currentUser };
}
export async function signInWithEmailAndPassword(a, email, password) {
  const acct = accounts.get(email.toLowerCase());
  if (!acct || (acct.password && acct.password !== password)) throw err('auth/invalid-credential');
  setUser({ uid: acct.uid, email: email.toLowerCase(), displayName: '' }); return { user: auth.currentUser };
}
export async function sendPasswordResetEmail() { }
export async function signInWithPopup() { setUser({ uid: 'you', email: 'jordan@example.com', displayName: 'Jordan Davis' }); return { user: auth.currentUser } }
export async function signOut() { setUser(null) }
export class GoogleAuthProvider { setCustomParameters() { } static credential() { return {} } }
export class OAuthProvider { constructor(id) { this.providerId = id } addScope() { } credential() { return {} } }
export const signInWithCredential = signInWithPopup;
export const initializeApp = () => ({ name: 'preview' });

/* ───────── Server behaviour (mirrors functions/lib.js) ───────── */
// Player points: 100 for a win, plus 1 bonus point for every point your side scored.
const WIN_POINTS = 100;
const earnedFor = (score, won) => (won ? WIN_POINTS : 0) + Math.max(0, score | 0);
const nameOf = uid => get('users/' + uid)?.name || 'A player';
const sideName = (g, s) => { if (g[s + 'TeamName']) return g[s + 'TeamName']; const ids = g[s] || []; if (!ids.length) return s === 'home' ? g.hostName : 'Challengers'; return nameOf(ids[0]) + (ids.length > 1 ? ` +${ids.length - 1}` : '') };
const whenText = g => g.when.toDate().toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
// Server behaviour (functions/lib.js onFollowCreated): adding a friend notifies the other player.
function mockFollow(from, to) { const back = get(`users/${to}/following/${from}`); notify([to], back ? { type: 'friend', title: `${get('users/' + from)?.name || 'A player'} accepted your friend request`, body: 'You’re friends now.', link: 'profile/' + from } : { type: 'friendreq', title: `${get('users/' + from)?.name || 'A player'} sent you a friend request`, body: 'Open your notifications to accept.', link: 'notifications' }) }
function notify(uids, n) { [...new Set(uids)].filter(Boolean).forEach(u => put(`users/${u}/notifications/${autoId()}`, { type: n.type, title: n.title, body: n.body, link: n.link || '', read: false, at: Timestamp.now() })) }
function splitResult(g) {
  const score = { home: g.report.home, away: g.report.away };
  const winner = score.home > score.away ? 'home' : score.away > score.home ? 'away' : null;
  const given = g.report.players || {}, players = {};
  for (const side of ['home', 'away']) {
    const ids = g[side] || [], vals = ids.map(u => Number.isInteger(given[u]) && given[u] >= 0 ? given[u] : 0);
    const exact = ids.length > 0 && ids.every(u => u in given) && vals.reduce((a, b) => a + b, 0) === score[side];
    ids.forEach((u, i) => { const scored = exact ? vals[i] : score[side]; players[u] = { side, scored, earned: earnedFor(scored, winner === side), counted: exact || ids.length === 1 } });
  }
  return { score, winner, players, earned: { home: earnedFor(score.home, winner === 'home'), away: earnedFor(score.away, winner === 'away') } };
}
function seasonKey(d) { const m = d.getMonth(), y = d.getFullYear(); return m === 11 ? `${y}-winter` : m < 2 ? `${y - 1}-winter` : `${y}-${m < 5 ? 'spring' : m < 8 ? 'summer' : 'fall'}` }
function weekKey(date) { const d = new Date(date); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
function weeklyStreak(d, earned, won, lost, wk) {
  const streak = won ? (d.streak || 0) + 1 : lost ? 0 : (d.streak || 0);
  const out = { games: (d.games || 0) + 1, streak, bestStreak: Math.max(d.bestStreak || 0, streak) };
  if (!d.weekKey || wk > d.weekKey) Object.assign(out, { weekKey: wk, weekRp: earned }, d.weekKey ? { lastWeekKey: d.weekKey, lastWeekRp: d.weekRp || 0 } : {});
  else if (wk === d.weekKey) out.weekRp = (d.weekRp || 0) + earned;
  else if (wk === d.lastWeekKey) out.lastWeekRp = (d.lastWeekRp || 0) + earned;
  return out;
}
const SPK = { Basketball: 'b', 'Flag football': 'f' };
function sportStats(d, sport, earned, won, lost, season) {
  const k = SPK[sport]; if (!k) return {};
  const add = x => ({ rp: (x?.rp || 0) + earned, w: (x?.w || 0) + (won ? 1 : 0), l: (x?.l || 0) + (lost ? 1 : 0) });
  const ssp = d.ssp?.key === season ? { ...d.ssp } : { key: season };
  ssp[k] = add(ssp[k]);
  return { sp: { ...(d.sp || {}), [k]: add(d.sp?.[k]) }, ssp };
}
function award(path) {
  const g = get(path); if (!g || g.status !== 'confirmed' || g.awarded) return null;
  const { winner, players, earned } = splitResult(g);
  const L0 = g.leagueId && get('leagues/' + g.leagueId), L = L0 && [g.homeTeamId, g.awayTeamId].every(t => L0.teamIds.includes(t)) ? L0 : null, youth = L?.division === 'youth';
  const record = (d, side) => winner ? (winner === side ? { wins: (d.wins || 0) + 1 } : { losses: (d.losses || 0) + 1 }) : {};
  const season = seasonKey(g.when.toDate());
  if (!youth) Object.entries(players).forEach(([u, p]) => {
    const d = get('users/' + u); if (!d) return;
    const fresh = d.seasonKey !== season, won = winner === p.side, lost = !!winner && !won;
    put('users/' + u, { ...d, rp: (d.rp || 0) + p.earned, scored: (d.scored || 0) + (p.counted ? p.scored : 0), ...record(d, p.side), seasonKey: season,
      seasonRp: (fresh ? 0 : d.seasonRp || 0) + p.earned, seasonWins: (fresh ? 0 : d.seasonWins || 0) + (won ? 1 : 0), seasonLosses: (fresh ? 0 : d.seasonLosses || 0) + (lost ? 1 : 0), ...weeklyStreak(d, p.earned, won, lost, weekKey(g.when.toDate())), ...sportStats(d, g.sport, p.earned, won, lost, season) });
  });
  ['home', 'away'].forEach(side => { const id = g[side + 'TeamId'], t = id && get('teams/' + id); if (t) put('teams/' + id, { ...t, rp: (t.rp || 0) + earned[side], ...record(t, side) }) });
  if (L) {
    const sc = { home: g.report.home, away: g.report.away }, add = (o, k, n) => (o[k] || 0) + n;
    for (const side of ['home', 'away']) {
      const other = side === 'home' ? 'away' : 'home', p = `leagues/${g.leagueId}/standings/${g[side + 'TeamId']}`, d = get(p) || {};
      put(p, { ...d, name: g[side + 'TeamName'] || 'Team', games: add(d, 'games', 1), pf: add(d, 'pf', sc[side]), pa: add(d, 'pa', sc[other]), ...(winner ? (winner === side ? { wins: add(d, 'wins', 1) } : { losses: add(d, 'losses', 1) }) : { ties: add(d, 'ties', 1) }) });
    }
    const stat = (key, name, side, scored, counted, extra) => { const p = `leagues/${g.leagueId}/stats/${key}`, d = get(p) || {}; put(p, { ...d, name, teamId: g[side + 'TeamId'], teamName: g[side + 'TeamName'] || '', rp: add(d, 'rp', earnedFor(scored, winner === side)), scored: add(d, 'scored', counted ? scored : 0), games: add(d, 'games', 1), ...(winner ? (winner === side ? { wins: add(d, 'wins', 1) } : { losses: add(d, 'losses', 1) }) : {}), ...extra }) };
    if (youth) {
      const pts = { ...(g.report.kids || {}), ...(g.confirmKids || {}) };
      for (const [kid, v] of Object.entries(pts)) for (const side of ['home', 'away']) { const k = get(`teams/${g[side + 'TeamId']}/kids/${kid}`); if (k && k.status === 'approved' && Number.isInteger(v)) { stat('kid_' + kid, k.name, side, v, true, { youth: true, parentUid: k.parentUid, jersey: k.jersey || '' }); break } }
    } else Object.entries(players).forEach(([u, p]) => stat(u, nameOf(u), p.side, p.scored, p.counted, { youth: false }));
  }
  put(path, { ...g, status: 'final', awarded: true, final: { home: g.report.home, away: g.report.away, winner, pts: winner ? WIN_POINTS : 0, earned, players: youth ? {} : Object.fromEntries(Object.entries(players).map(([u, p]) => [u, { scored: p.scored, earned: p.earned }])), ...(youth ? { youth: true } : {}) }, finalAt: Timestamp.now() });
  return { winner, earned, players: youth ? {} : players, youth, league: L?.name || '' };
}
const BOTS = new Set(['marcus', 'devin', 'chris', 'tyler', 'andre', 'riley', 'sam', 'kendra', 'jaylen', 'omar', 'lucia']);
const human = () => auth.currentUser?.uid;
const later = (ms, fn) => setTimeout(fn, ms);
// Mirrors syncLeaguePlayers: everyone in a season or tournament, for its group chat.
function syncLeaguePlayers(lid) {
  const l = get('leagues/' + lid); if (!l) return;
  const players = [...new Set([l.organizerUid, ...(l.teamIds || []).flatMap(t => get('teams/' + t)?.members || [])])].filter(Boolean).sort();
  if (JSON.stringify(players) !== JSON.stringify([...(l.players || [])].sort())) put('leagues/' + lid, { ...l, players });
}
const leaguePaths = () => [...docs.keys()].filter(k => /^leagues\/[^/]+$/.test(k));
function trigger(path, before, after) {
  const seg = path.split('/');
  if (seg[0] === 'leagues' && seg.length === 2 && after && JSON.stringify(before?.teamIds || []) !== JSON.stringify(after.teamIds || [])) syncLeaguePlayers(seg[1]);
  if (seg[0] === 'teams' && seg.length === 2 && before && after && JSON.stringify(before.members || []) !== JSON.stringify(after.members || [])) leaguePaths().forEach(k => { if ((get(k).teamIds || []).includes(seg[1])) syncLeaguePlayers(k.split('/')[1]) });
  if (seg[0] === 'games' && seg.length === 2 && !before && after) gameCreated(path, after);
  // Comment counts on posts (functions/lib.js onComment / onCommentDeleted).
  if (seg[0] === 'posts' && seg[2] === 'comments' && seg.length === 4 && !!before !== !!after) setTimeout(() => { const p = get('posts/' + seg[1]); if (p) put('posts/' + seg[1], { ...p, comments: Math.max(0, (p.comments || 0) + (after ? 1 : -1)) }) }, 200);
  if (seg[0] === 'users' && seg[2] === 'following' && seg.length === 4 && !before && after && !after.at?.seconds) setTimeout(() => mockFollow(seg[1], seg[3]), 300);
  if (seg[0] === 'games' && seg.length === 2 && before && after) gameChanged(path, before, after);
  // Rec center followers count (functions/organizer.js onCenterFan).
  if (seg[0] === 'centers' && seg[2] === 'fans' && seg.length === 4 && !!before !== !!after) { const c = get('centers/' + seg[1]); if (c) put('centers/' + seg[1], { ...c, followers: Math.max(0, (c.followers || 0) + (after ? 1 : -1)) }) }
  if (seg[0] === 'teams' && seg[2] === 'requests' && seg.length === 4 && !before && after) joinRequested(seg[1], seg[3], after);
  if (seg[0] === 'conversations' && seg[2] === 'messages' && !before && after) messageSent(seg[1], after);
  if (seg[0] === 'leagues' && seg[2] === 'entries' && seg.length === 4 && !before && after) leagueEntry(seg[1], seg[3], after);
  if (seg[0] === 'leagues' && seg.length === 2 && before && after) (after.teamIds || []).filter(t => !(before.teamIds || []).includes(t)).forEach(t => { const tm = get('teams/' + t); if (tm) notify(tm.members, { type: 'team', title: `${tm.name} is in ${after.name}`, body: 'The organizer approved your team. Check the schedule and standings.', link: 'league/' + seg[1] }) });
  if (seg[0] === 'teams' && seg[2] === 'kids' && seg.length === 4 && !before && after) kidAdded(seg[1], seg[3], after);
}
function leagueEntry(lid, tid, e) {
  const l = get('leagues/' + lid); if (!l) return;
  notify([l.organizerUid], { type: 'team', title: `${e.teamName} wants to enter ${l.name}`, body: `${e.captainName} asked. Open the ${l.type} to approve.`, link: 'league/' + lid });
  if (BOTS.has(l.organizerUid) && l.organizerUid !== human()) later(2500, () => {
    const now = get('leagues/' + lid), t = get('teams/' + tid); if (!now || !t || now.teamIds.includes(tid)) return;
    put('leagues/' + lid, { ...now, teamIds: [...now.teamIds, tid], teamNames: { ...now.teamNames, [tid]: e.teamName }, staff: [...new Set([...now.staff, t.captainUid])], lastChange: tid });
    trigger('leagues/' + lid, now, get('leagues/' + lid));
  });
}
function kidAdded(tid, kid, k) {
  const t = get('teams/' + tid); if (!t) return;
  notify([t.captainUid], { type: 'team', title: `${k.parentName} added ${k.name} to ${t.name}`, body: 'Open the team to approve the player.', link: 'team/' + tid });
  if (BOTS.has(t.captainUid) && t.captainUid !== human()) later(2500, () => { const d = get(`teams/${tid}/kids/${kid}`); if (d) put(`teams/${tid}/kids/${kid}`, { ...d, status: 'approved' }) });
}
// Mirrors onGameCreated: a challenge to a player or a team reaches them. Sample players answer after a moment.
function gameCreated(path, g) {
  if (g.leagueId) return;
  const id = path.split('/')[1], link = 'game/' + id, body = `${g.format} ${g.sport} at ${g.venue}, ${whenText(g)}. Open it to accept or decline.`;
  const t = !g.challengedUid && g.awayTeamId && get('teams/' + g.awayTeamId), to = g.challengedUid || t?.captainUid; if (!to) return;
  notify([to], { type: 'challenge', title: g.challengedUid ? `${g.hostName} challenged you` : `${g.homeTeamName || g.hostName} challenged ${t.name}`, body, link });
  if (BOTS.has(to) && to !== human()) later(3000, () => {
    const now = get(path); if (!now || now.status !== 'open' || now.away.length) return;
    const after = to === 'sam' ? { ...now, status: 'declined', responseBy: to } : { ...now, away: [to], players: [...now.players, to] };
    put(path, after); trigger(path, now, after);
  });
}
function gameChanged(path, b, g) {
  const id = path.split('/')[1], link = 'game/' + id, title = `${g.format} at ${g.venue}`;
  (g.players || []).filter(u => !(b.players || []).includes(u) && u !== g.hostUid).forEach(u => notify([g.hostUid], { type: 'join', title: `${nameOf(u)} joined your game`, body: `${title}, ${whenText(g)}. ${g.players.length} in so far.`, link }));
  if (b.status === 'open' && g.status === 'declined') notify([g.hostUid], { type: 'challenge', title: `${nameOf(g.responseBy)} declined your challenge`, body: `${title}, ${whenText(g)}. Try another time or challenge someone else.`, link });
  if (b.status !== 'reported' && g.status === 'reported') {
    const r = g.report, other = r.side === 'home' ? g.away : g.home;
    notify(other, { type: 'confirm', title: 'Confirm the final score', body: `${nameOf(r.by)} reported ${sideName(g, 'home')} ${r.home}, ${sideName(g, 'away')} ${r.away}. Confirm it or dispute it.`, link });
    const bot = other.find(u => BOTS.has(u) && u !== human());
    if (r.by === human() && bot) later(2500, () => {
      const now = get(path); if (now?.status !== 'reported') return;
      // A sample coach adds their own kids' points, split to add up to their team's score.
      const botSide = r.side === 'home' ? 'away' : 'home', tid = now[botSide + 'TeamId'], kids = tid ? [...docs.keys()].filter(p => p.startsWith(`teams/${tid}/kids/`) && docs.get(p).status === 'approved').map(p => p.split('/').pop()) : [];
      let left = now.report[botSide]; const confirmKids = {};
      kids.forEach((k, i) => { const v = i === kids.length - 1 ? left : Math.floor(left * (0.5 - i * 0.1)); confirmKids[k] = Math.max(0, v); left -= Math.max(0, v) });
      updateDoc(docRef(path), { status: 'confirmed', responseBy: bot, ...(kids.length && now.leagueId ? { confirmKids } : {}) });
    });
  }
  if (b.status === 'reported' && g.status === 'disputed') notify(g.players, { type: 'disputed', title: 'Score disputed', body: `${nameOf(g.responseBy)} disputed the score for ${title}. Talk it out, then report it again.`, link });
  if (b.status !== 'confirmed' && g.status === 'confirmed') {
    const res = award(path);
    if (res?.youth) notify(g.players, { type: 'final', title: `Final: ${g.report.home}–${g.report.away}`, body: `${res.winner ? sideName(g, res.winner) + ' won.' : 'A draw.'} ${res.league} standings and kid stats are updated.`, link });
    if (res) Object.entries(res.players).forEach(([u, p]) => { const sc = `${g.report.home}–${g.report.away}`; notify([u], { type: 'final', title: `Final: ${sc}`, body: `${res.winner ? `${sideName(g, res.winner)} won ${sc}.` : `A ${sc} draw.`} You earned ${p.earned} player points (${res.winner === p.side ? `${WIN_POINTS} for the win + ` : ''}${p.scored} you scored).`, link }) });
  }
}
function joinRequested(tid, uid, r) {
  const t = get('teams/' + tid); if (!t) return;
  notify([t.captainUid], { type: 'team', title: `${r.name} wants to join ${t.name}`, body: 'Open the team to approve or decline.', link: 'team/' + tid });
  if (BOTS.has(t.captainUid) && t.captainUid !== human()) later(2500, async () => {
    const now = get('teams/' + tid); if (!now || !get(`teams/${tid}/requests/${uid}`) || now.members.length >= 15) return;
    put('teams/' + tid, { ...now, members: [...now.members, uid], lastChange: uid }); put(`teams/${tid}/requests/${uid}`, null);
    notify([uid], { type: 'team', title: `You’re on ${now.name}`, body: `${nameOf(now.captainUid)} approved your request. Say hi in team chat.`, link: 'team/' + tid });
    put(`teams/${tid}/messages/${autoId()}`, { uid: now.captainUid, name: nameOf(now.captainUid), text: `Welcome to ${now.name}, ${nameOf(uid).split(' ')[0]}!`, at: Timestamp.now() });
  });
}
const REPLIES = ['Bet. See you there.', 'I’m down. What time works?', 'Let’s run it. Bring a ball.', 'Good game last time. Rematch soon?', 'Say less. I’ll be there.'];
let replyN = 0;
function messageSent(cid, m) {
  const [a, b] = cid.split('_'), to = m.uid === a ? b : a;
  if (!BOTS.has(to) || m.uid !== human()) return;
  later(1800, () => {
    const text = REPLIES[replyN++ % REPLIES.length];
    put(`conversations/${cid}/messages/${autoId()}`, { uid: to, text, at: Timestamp.now() });
    const c = get('conversations/' + cid) || {}; put('conversations/' + cid, { ...c, members: cid.split('_'), last: text, lastUid: to, updatedAt: Timestamp.now() });
  });
}

/* ───────── Server calls (the preview can't reach OpenStreetMap, so it uses sample places) ───────── */
const B = ['Basketball'], F = ['Flag football'], BF = ['Basketball', 'Flag football'];
const v = (name, kind, sports, lat, lng, extra = {}) => ({ name, kind, sports, park: '', lat, lng, address: '', lit: false, count: 1, ...extra });
const SAMPLE_VENUES = {
  'Austin, TX': [
    v('Pease Park courts', 'Basketball court', B, 30.2851, -97.7553, { park: 'Pease Park', count: 2, lit: true }),
    v('Rosewood Park courts', 'Basketball court', B, 30.2716, -97.7151, { park: 'Rosewood Park', lit: true }),
    v('Givens District Park courts', 'Basketball court', B, 30.2795, -97.6942, { park: 'Givens District Park', count: 2 }),
    v('Dove Springs District Park courts', 'Basketball court', B, 30.1876, -97.7377, { park: 'Dove Springs District Park' }),
    v('Mueller Lake Park courts', 'Basketball court', B, 30.2977, -97.7051, { park: 'Mueller Lake Park' }),
    v('Zilker Park fields', 'Field', F, 30.2669, -97.7729, { park: 'Zilker Metropolitan Park', count: 4 }),
    v('Roy G. Guerrero Park fields', 'Field', F, 30.2410, -97.7180, { park: 'Roy G. Guerrero Colorado River Park', count: 3 }),
    v('Walnut Creek Metropolitan Park fields', 'Field', F, 30.3990, -97.6850, { park: 'Walnut Creek Metropolitan Park', count: 2 }),
    v('Givens District Park fields', 'Field', F, 30.2791, -97.6930, { park: 'Givens District Park' }),
    v('Pan American Recreation Center', 'Rec center', BF, 30.2588, -97.7210, { address: '2100 E 3rd St' }),
    v('Austin Recreation Center', 'Rec center', B, 30.2795, -97.7543, { address: '1301 Shoal Creek Blvd' }),
    v('Montopolis Recreation Center', 'Rec center', BF, 30.2344, -97.6936, { address: '1200 Montopolis Dr' }),
    v('Northwest Recreation Center', 'Rec center', B, 30.3434, -97.7448, { address: '2913 Northland Dr' }),
    v('Zilker Metropolitan Park', 'Park', BF, 30.2669, -97.7729),
    v('Pease Park', 'Park', BF, 30.2850, -97.7550),
    v('Butler Metro Park', 'Park', BF, 30.2610, -97.7520)
  ],
  'Dallas, TX': [
    v('Reverchon Park courts', 'Basketball court', B, 32.7998, -96.8139, { park: 'Reverchon Park', lit: true }),
    v('Kiest Park courts', 'Basketball court', B, 32.7140, -96.8590, { park: 'Kiest Park' }),
    v('Tietze Park courts', 'Basketball court', B, 32.8230, -96.7650, { park: 'Tietze Park' }),
    v('Fretz Park fields', 'Field', F, 32.9530, -96.7840, { park: 'Fretz Park', count: 2 }),
    v('Fair Park fields', 'Field', F, 32.7792, -96.7600, { park: 'Fair Park', count: 2 }),
    v('White Rock Lake Park fields', 'Field', F, 32.8270, -96.7290, { park: 'White Rock Lake Park' }),
    v('MLK Jr. Recreation Center', 'Rec center', BF, 32.7650, -96.7700, { address: '2901 Pennsylvania Ave' }),
    v('Fair Park', 'Park', BF, 32.7792, -96.7600)
  ],
  'Houston, TX': [
    v('Emancipation Park courts', 'Basketball court', B, 29.7370, -95.3610, { park: 'Emancipation Park', lit: true }),
    v('MacGregor Park courts', 'Basketball court', B, 29.7130, -95.3390, { park: 'MacGregor Park' }),
    v('Memorial Park fields', 'Field', F, 29.7646, -95.4300, { park: 'Memorial Park', count: 3 }),
    v('Discovery Green', 'Park', BF, 29.7530, -95.3590),
    v('Fonde Recreation Center', 'Rec center', B, 29.7700, -95.3770, { address: '110 Sabine St' })
  ]
};
export const getFunctions = () => ({ type: 'functions' });
export const connectFunctionsEmulator = () => { };
export function httpsCallable(f, name) {
  return async data => {
    await new Promise(r => setTimeout(r, 400));
    // Mirrors deleteAccountData in functions/lib.js (profile and posts; the preview keeps the rest simple).
    if (name === 'deleteAccount') { const uid = auth.currentUser?.uid; [...docs.keys()].filter(k => k === 'users/' + uid || k.startsWith('users/' + uid + '/') || (k.startsWith('posts/') && k.split('/').length === 2 && get(k)?.uid === uid)).forEach(k => put(k, null)); return { data: { ok: true } } }
    // Mirrors compGrant / compList in functions/index.js (the owner's Free forever list).
    if (name === 'compGrant') { const e = String(data?.email || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw err('functions/invalid-argument', 'That doesn’t look like an email address.'); const l = new Set(get('comp/list')?.emails || []); data?.on === false ? l.delete(e) : l.add(e); put('comp/list', { emails: [...l] }); return { data: { email: e, signedUp: false } } }
    if (name === 'compList') return { data: { people: (get('comp/list')?.emails || []).sort().map(email => ({ email, name: '', signedUp: false })) } };
    // walletLink: the real server returns a link to the signed pass; the preview shows a picture of it instead.
    if (name === 'walletLink') return { data: { preview: true } };
    // Mirrors centerOfficial in functions/index.js (owner only).
    if (name === 'centerOfficial') { const c = get('centers/' + data?.id); if (!c) throw err('functions/not-found', 'That rec center page is gone.'); put('centers/' + data.id, { ...c, official: data?.on !== false }); return { data: { ok: true } } }
    if (name === 'venues') return { data: { city: data.city, venues: clone(SAMPLE_VENUES[data.city] || []), source: 'sample' } };
    throw err('functions/not-found', 'Unknown function');
  };
}

/* ───────── Sample data ───────── */
function seed() {
  const ts = ms => Timestamp.fromMillis(ms), H = 36e5, D = 864e5, now = Date.now();
  const at = (days, hour, min = 0) => { const d = new Date(now + days * D); d.setHours(hour, min, 0, 0); return ts(d.getTime()) };
  const soon = () => { const d = new Date(now + 3 * H); d.setMinutes(0, 0, 0); return ts(d.getTime()) };
  const users = {
    you: ['Jordan Davis', ['Basketball'], 1240, 12, 4], marcus: ['Marcus Williams', ['Basketball'], 2620, 24, 6], devin: ['Devin Carter', ['Basketball'], 1985, 18, 7],
    chris: ['Chris Evans', ['Flag football', 'Basketball'], 1180, 10, 6], tyler: ['Tyler Brooks', ['Basketball'], 960, 8, 6], andre: ['Andre Johnson', ['Flag football'], 1410, 11, 7],
    riley: ['Riley Ortiz', ['Flag football'], 1560, 13, 4], sam: ['Sam Patel', ['Basketball'], 640, 5, 5],
    kendra: ['Kendra Reed', ['Basketball'], 1720, 15, 5, 'Dallas, TX'], jaylen: ['Jaylen Brooks', ['Basketball'], 1330, 11, 6, 'Dallas, TX'],
    // Dallas, so switching your city to Dallas shows a busy launch city (rankings, games, courts).
    tremaine: ['Tremaine Jackson', ['Basketball'], 2880, 25, 6, 'Dallas, TX'], deshawn: ['DeShawn Harris', ['Basketball'], 2410, 21, 7, 'Dallas, TX'],
    imani: ['Imani Wallace', ['Basketball'], 2010, 18, 7, 'Dallas, TX'], carlos: ['Carlos Mendoza', ['Flag football'], 1960, 17, 6, 'Dallas, TX'],
    rashad: ['Rashad Coleman', ['Flag football', 'Basketball'], 1640, 14, 7, 'Dallas, TX'], bryce: ['Bryce Thompson', ['Basketball'], 1210, 10, 8, 'Dallas, TX'],
    tasha: ['Tasha Green', ['Flag football'], 1105, 9, 6, 'Dallas, TX'], mateo: ['Mateo Garcia', ['Flag football'], 940, 8, 7, 'Dallas, TX'],
    zion: ['Zion Parker', ['Basketball'], 720, 6, 7, 'Dallas, TX'],
    omar: ['Omar Haddad', ['Flag football'], 1490, 12, 5, 'Houston, TX'], lucia: ['Lucia Flores', ['Basketball', 'Flag football'], 880, 7, 6, 'Houston, TX'],
    dre: ['Dre Mitchell', ['Basketball'], 3920, 33, 8, 'Los Angeles, CA'], nia: ['Nia Thompson', ['Basketball'], 3410, 29, 9, 'Brooklyn, NY'],
    caleb: ['Caleb Wright', ['Flag football'], 2960, 24, 7, 'Chicago, IL'], sofia: ['Sofia Ramirez', ['Basketball'], 2705, 22, 10, 'Miami, FL'],
    malik: ['Malik Greene', ['Basketball'], 2350, 19, 9, 'Atlanta, GA'], hana: ['Hana Kim', ['Basketball', 'Flag football'], 1890, 15, 8, 'Seattle, WA'],
    // More Austin players, so the rankings have a full list to scroll through.
    isaiah: ['Isaiah Moore', ['Basketball'], 2540, 21, 6], brandon: ['Brandon Lee', ['Basketball'], 2515, 20, 8], xavier: ['Xavier Grant', ['Flag football'], 2120, 19, 7],
    terrell: ['Terrell Owens Jr', ['Flag football', 'Basketball'], 2040, 18, 6], miguel: ['Miguel Santos', ['Basketball'], 1930, 17, 8], darius: ['Darius King', ['Basketball'], 1870, 16, 7],
    aaliyah: ['Aaliyah Price', ['Basketball'], 1815, 16, 6], jamal: ['Jamal Carter', ['Flag football'], 1760, 15, 9], noah: ['Noah Bennett', ['Basketball'], 1690, 14, 8],
    trey: ['Trey Robinson', ['Basketball', 'Flag football'], 1625, 14, 7], kevin: ['Kevin Nguyen', ['Basketball'], 1480, 12, 8], elijah: ['Elijah Scott', ['Flag football'], 1365, 11, 7],
    marcusj: ['Marcus Jordan', ['Basketball'], 1295, 11, 9], damon: ['Damon Hayes', ['Basketball'], 1150, 10, 8], luis: ['Luis Herrera', ['Flag football'], 1020, 9, 7],
    jasmine: ['Jasmine Cole', ['Basketball'], 905, 8, 7], cam: ['Cameron Diaz', ['Basketball'], 780, 7, 8], ty: ['Ty Washington', ['Flag football'], 610, 5, 6],
    josh: ['Josh Turner', ['Basketball'], 455, 4, 7], ben: ['Ben Alvarez', ['Basketball', 'Flag football'], 290, 3, 6]
  };
  for (const [id, [name, sports, rp, wins, losses, city = 'Austin, TX']] of Object.entries(users)) {
    // This season: about a third of all-time, so the two rankings differ.
    const sp = Math.round(rp * [0.34, 0.41, 0.22, 0.47, 0.29, 0.38, 0.25, 0.44][name.length % 8]), sw = Math.max(1, Math.round(wins / 3)), sl = Math.round(losses / 3);
    put('users/' + id, { ...(FACES[id] ? { photo: FACES[id] } : {}), name, city, sports, rp, wins, losses, school: name.length % 3 ? 'Out of school' : 'In school', scored: Math.round(rp * 0.31), seasonKey: seasonKey(new Date(now)), seasonRp: sp, seasonWins: sw, seasonLosses: sl, adult: true, createdAt: ts(now - 40 * D),
      games: wins + losses, streak: [3, 5, 0, 2, 1, 0, 4, 1][name.length % 8], bestStreak: [6, 7, 3, 4, 5, 2, 6, 3][name.length % 8],
      ...(() => { const split = (n, wn, ln) => sports.length > 1 ? [{ rp: Math.round(n * 0.6), w: Math.round(wn * 0.6), l: Math.round(ln * 0.6) }, { rp: n - Math.round(n * 0.6), w: wn - Math.round(wn * 0.6), l: ln - Math.round(ln * 0.6) }] : [{ rp: n, w: wn, l: ln }];
        const mk = (n, wn, ln) => Object.fromEntries(split(n, wn, ln).map((x, i) => [SPK[sports[i]], x])); return { sp: mk(rp, wins, losses), ssp: { key: seasonKey(new Date(now)), ...mk(sp, sw, sl) } } })(),
      tournamentInterest: { marcus: ['pg-iso', 'pg-heist'], isaiah: ['pg-classic'], trey: ['pg-iso', 'pg-seven'], kevin: ['pg-iso'], elijah: ['pg-seven'], marcusj: ['pg-iso', 'pg-heist'], damon: ['pg-heist'], luis: ['pg-seven'], jasmine: ['pg-iso'], cam: ['pg-classic'], josh: ['pg-iso'] }[id] || [], weekKey: weekKey(new Date(now)), weekRp: Math.round(sp * 0.18), lastWeekKey: weekKey(new Date(now - 7 * D)), lastWeekRp: id === 'devin' ? 486 : Math.round(sp * 0.3) });
    accounts.set((id === 'you' ? 'jordan' : id) + '@example.com', { uid: id, password: '' });
  }
  // Proving Ground spots: Marcus and Isaiah have claimed spots; Iso Kings has 37 of 150 taken.
  const claim = (eid, uid, name, ago) => put(`pgEntries/${eid}/claims/${uid}`, { uid, name, city: 'Austin, TX', at: ts(now - ago) });
  claim('pg-iso', 'marcus', 'Marcus Williams', 3 * D); claim('pg-heist', 'marcus', 'Marcus Williams', 3 * D); claim('pg-classic', 'isaiah', 'Isaiah Moore', 2 * D);
  for (let i = 0; i < 36; i++) claim('pg-iso', 'tx' + i, 'Texas player ' + (i + 1), (i + 1) * H);
  const team = (id, name, sport, captainUid, members, rp, wins, losses) => put('teams/' + id, { name, sport, city: 'Austin, TX', captainUid, members, rp, wins, losses, createdAt: ts(now - 30 * D) });
  team('eastside', 'Eastside Buckets', 'Basketball', 'you', ['you', 'tyler', 'sam'], 1840, 16, 6);
  team('northloop', 'North Loop Ballers', 'Basketball', 'marcus', ['marcus', 'devin'], 2210, 20, 5);
  team('outlaws', 'ATX Outlaws', 'Flag football', 'riley', ['riley', 'andre', 'chris'], 1560, 13, 4);
  // More teams so every card color shows: Legend (silver, #1 = gold), All-City (bronze), Starter (green). Riverside Runners is the Rookie (black).
  team('barton', 'Barton Springs Legends', 'Basketball', 'trey', ['trey', 'kevin', 'marcusj', 'damon'], 11240, 88, 21);
  team('mueller', 'Mueller Mob', 'Basketball', 'jasmine', ['jasmine', 'cam'], 5620, 47, 19);
  team('socokings', 'South Congress Kings', 'Basketball', 'josh', ['josh', 'ben'], 3050, 27, 15);
  team('hydepark', 'Hyde Park Hawks', 'Flag football', 'elijah', ['elijah', 'luis', 'ty'], 820, 7, 5);
  put('teams/eastside/messages/m1', { uid: 'tyler', name: 'Tyler Brooks', text: 'Who’s got the ball Thursday?', at: ts(now - 5 * H) });
  put('teams/eastside/messages/m2', { uid: 'sam', name: 'Sam Patel', text: 'I got it. Court’s booked for 6.', at: ts(now - 4 * H) });
  put('teams/eastside/requests/chris', { name: 'Chris Evans', at: ts(now - 3 * H) });
  const game = (id, g) => put('games/' + id, { sport: 'Basketball', city: 'Austin, TX', away: [], status: 'open', createdAt: ts(now - 2 * D), ...g, players: [...g.home, ...(g.away || [])] });
  game('marcus1v1', { hostUid: 'marcus', hostName: 'Marcus Williams', format: '1v1', mode: 'b11', need: 'Open challenge', venue: 'Pease Park Courts', when: soon(), home: ['marcus'] });
  game('pickup3', { hostUid: 'tyler', hostName: 'Tyler Brooks', format: '3v3', need: 'Need players', venue: 'Pan Am Recreation Center', when: at(0, 23, 30) > Timestamp.fromMillis(now + H) ? at(0, 23, 30) : at(1, 19), home: ['tyler', 'sam'], away: ['devin'] });
  game('teamgame', { hostUid: 'you', hostName: 'Jordan Davis', format: '3v3', need: 'Team challenge', venue: 'Pan Am Recreation Center', when: at(2, 18), home: ['you', 'tyler'], away: ['marcus'], homeTeamId: 'eastside', homeTeamName: 'Eastside Buckets', awayTeamId: 'northloop', awayTeamName: 'North Loop Ballers' });
  game('outlaws', { sport: 'Flag football', hostUid: 'riley', hostName: 'Riley Ortiz', format: '5v5', need: 'Need players', venue: 'Zilker Metropolitan Park', when: at(1, 10), home: ['riley', 'andre'] });
  // Organizer tools: a rec center page (run by you), its weekly games, and a game you organize but don't play in.
  put('centers/panam', { name: 'Pan Am Recreation Center', city: 'Austin, TX', about: 'East Austin rec center. Open runs every week, plus leagues for adults. Come early on Tuesdays.', venue: '2100 E 3rd St', ownerUid: 'you', staff: ['you', 'tyler'], official: true, followers: 38, createdAt: ts(now - 20 * D) });
  put('centers/panam/fans/marcus', { at: ts(now - 5 * D) });
  const nextDay = (wd, h) => { const d = new Date(now); d.setHours(h, 0, 0, 0); while (d.getDay() !== wd || d.getTime() < now) d.setDate(d.getDate() + 1); return ts(d.getTime()) };
  put('series/panTue', { hostUid: 'you', hostName: 'Jordan Davis', sport: 'Basketball', format: '5v5', need: 'Need players', venue: 'Pan Am Recreation Center', city: 'Austin, TX', day: 2, hour: 18, minute: 0, organized: true, centerId: 'panam', centerName: 'Pan Am Recreation Center', active: true, firstWhen: ts(now - 14 * D), lastWhen: nextDay(2, 18), createdAt: ts(now - 15 * D) });
  put('series/panSat', { hostUid: 'you', hostName: 'Jordan Davis', sport: 'Basketball', format: '3v3', need: 'Casual run', venue: 'Pan Am Recreation Center', city: 'Austin, TX', day: 6, hour: 10, minute: 0, organized: true, centerId: 'panam', centerName: 'Pan Am Recreation Center', active: true, firstWhen: ts(now - 10 * D), lastWhen: nextDay(6, 10), createdAt: ts(now - 11 * D) });
  const orgGame = (id, when, home, away, g = {}) => put('games/' + id, { hostUid: 'you', hostName: 'Jordan Davis', sport: 'Basketball', format: '5v5', need: 'Need players', venue: 'Pan Am Recreation Center', city: 'Austin, TX', when, home, away, players: [...home, ...away], balls: [], status: 'open', organized: true, centerId: 'panam', centerName: 'Pan Am Recreation Center', createdAt: ts(now - D), ...g });
  orgGame('panTue_next', nextDay(2, 18), ['marcus', 'devin', 'sam'], ['tyler', 'andre'], { seriesId: 'panTue' });
  orgGame('panSat_next', nextDay(6, 10), ['riley'], [], { format: '3v3', need: 'Casual run', seriesId: 'panSat' });
  orgGame('panLast', ts(now - 3 * H), ['marcus', 'devin'], ['tyler', 'sam'], { format: '2v2', need: 'Open run' });
  for (let i = 0; i < 5; i++) orgGame('panDone' + i, ts(now - (i + 2) * D), ['marcus'], ['devin'], { format: '1v1', status: 'final', report: { by: 'you', side: 'host', home: 11, away: 7 }, final: { home: 11, away: 7, winner: 'home' }, finalAt: ts(Math.max(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime() + H, now - (i + 2) * D)) });
  // Courts and fields players added on the Map tab, with sample pictures (drawn, so no real photos are needed).
  const pic = (sky, ground, line, kind, i) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="400" height="300" fill="url(#s)"/><g fill="#9cc9a4" opacity=".8"><circle cx="${40 + i * 70}" cy="120" r="46"/><circle cx="${330 - i * 40}" cy="112" r="56"/><circle cx="210" cy="128" r="34"/></g><path d="M0 150h400v150H0z" fill="${ground}"/>${kind === 'court' ? `<g fill="none" stroke="${line}" stroke-width="4"><path d="M30 290 90 160h220l60 130z"/><path d="M200 160v130M150 290q50-40 100 0"/><ellipse cx="200" cy="215" rx="38" ry="12"/></g><g transform="translate(${170 + i * 30} 60)"><rect x="-4" y="0" width="8" height="110" fill="#5b6b78"/><rect x="-30" y="0" width="60" height="38" fill="#fff" stroke="#5b6b78" stroke-width="3"/><path d="M-14 38h28" stroke="#e2632c" stroke-width="4"/></g>` : `<g stroke="${line}" stroke-width="4" fill="none"><path d="M20 290 70 165h260l50 125z"/><path d="M200 165v125M115 290l25-125M285 290l-25-125"/></g><g fill="#f2c94c"><rect x="${150 + i * 20}" y="250" width="10" height="6"/><rect x="${240 - i * 15}" y="205" width="10" height="6"/></g>`}</svg>`);
  const place = (id, d, photos) => { put('places/' + id, { city: 'Austin, TX', notes: '', priceUnit: '', price: 0, ...d, thumb: photos[0]?.[0] || undefined, createdAt: ts(now - 9 * D) }); photos.forEach(([data, uid, name], i) => put(`places/${id}/photos/p${i}`, { uid, name, data, at: ts(now - (i + 1) * D) })) };
  place('pease', { name: 'Pease Park Courts', kind: 'Basketball court', sports: ['Basketball'], access: 'Public', cost: 'Free', address: '1100 Kingsbury St, Austin, TX 78703', notes: 'Two full courts. Lights until 10 pm. Busy on weekend mornings.', lat: 30.2851, lng: -97.7553, addedBy: 'marcus', addedByName: 'Marcus Williams' },
    [[pic('#8fd0f5', '#c9774a', '#fff', 'court', 0), 'marcus', 'Marcus Williams'], [pic('#f6c48f', '#c9774a', '#fff', 'court', 1), 'devin', 'Devin Carter'], [pic('#b9d9f0', '#4f7fae', '#fff', 'court', 2), 'you', 'Jordan Davis']]);
  place('ascentral', { name: 'Austin Sports Center Central', kind: 'Gym', sports: ['Basketball'], access: 'Private', cost: 'Paid', price: 12, priceUnit: 'per visit', address: '425 Woodward St, Austin, TX 78704', notes: 'Indoor courts. Day passes at the front desk.', lat: 30.2205, lng: -97.7590, addedBy: 'devin', addedByName: 'Devin Carter' },
    [[pic('#d9e4ec', '#d9a36a', '#fff', 'court', 1), 'devin', 'Devin Carter']]);
  place('zilker', { name: 'Zilker Park Great Lawn', kind: 'Field', sports: ['Flag football'], access: 'Public', cost: 'Free', address: '2100 Barton Springs Rd, Austin, TX 78746', notes: 'Big open grass. Bring cones. Parking fills up fast.', lat: 30.2669, lng: -97.7729, addedBy: 'riley', addedByName: 'Riley Ortiz' },
    [[pic('#9fd6f7', '#5fae5a', '#fff', 'field', 0), 'riley', 'Riley Ortiz'], [pic('#ffd59e', '#57a556', '#fff', 'field', 1), 'andre', 'Andre Johnson']]);
  game('pease-past1', { hostUid: 'devin', hostName: 'Devin Carter', format: '3v3', need: 'Need players', venue: 'Pease Park Courts', placeId: 'pease', when: ts(now - 4 * D), home: ['devin', 'tyler', 'sam'], away: ['marcus', 'chris', 'andre'], status: 'final', awarded: true, report: { by: 'devin', side: 'home', home: 21, away: 17, at: ts(now - 4 * D) }, final: { home: 21, away: 17, winner: 'home', pts: 100, earned: { home: 121, away: 17 }, players: {} } });
  game('zilker-past1', { sport: 'Flag football', hostUid: 'riley', hostName: 'Riley Ortiz', format: '5v5', need: 'Need players', venue: 'Zilker Park Great Lawn', placeId: 'zilker', when: ts(now - 6 * D), home: ['riley', 'andre'], away: ['chris', 'lucia', 'omar'], status: 'final', awarded: true, report: { by: 'riley', side: 'home', home: 28, away: 21, at: ts(now - 6 * D) }, final: { home: 28, away: 21, winner: 'home', pts: 100, earned: { home: 128, away: 21 }, players: {} } });
  // A finished-looking profile to compare with: Marcus has a picture, a cover photo and a full bio.
  const svgURL = svg => 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  const marcusPic = svgURL('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb26b"/><stop offset="1" stop-color="#e2632c"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><circle cx="100" cy="82" r="38" fill="#5b3a29"/><path d="M30 200c4-48 34-74 70-74s66 26 70 74z" fill="#1672b6"/><text x="100" y="186" font-family="Arial" font-weight="900" font-size="30" text-anchor="middle" fill="#fff">23</text></svg>');
  const marcusCover = svgURL('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 400"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6a35c"/><stop offset="1" stop-color="#fbd38d"/></linearGradient></defs><rect width="1040" height="400" fill="url(#s)"/><circle cx="820" cy="120" r="60" fill="#fff3c4"/><path d="M0 260h1040v140H0z" fill="#b45a2f"/><g fill="none" stroke="#fff" stroke-width="6"><path d="M120 400 260 270h520l140 130"/><ellipse cx="520" cy="330" rx="90" ry="26"/></g><g transform="translate(470 110)"><rect x="-8" y="0" width="16" height="160" fill="#38424a"/><rect x="-70" y="-10" width="140" height="84" fill="#fff" stroke="#38424a" stroke-width="5"/><ellipse cx="0" cy="80" rx="34" ry="8" fill="none" stroke="#e2632c" stroke-width="8"/></g></svg>');
  put('users/marcus', { ...get('users/marcus'), photo: FACES.marcus || marcusPic, bio: 'Point guard. Runs Pease every Saturday. Losers buy the Gatorade.', position: 'Point guard, Shooting guard', schoolName: 'UT Rec League', school: 'Out of school', heightIn: 74, weightLb: 185 });
  put('covers/marcus', { data: marcusCover, at: ts(now - 3 * D) });
  // Challenges waiting for you on the Today page: one to you by name, one to your team.
  game('chal-marcus', { hostUid: 'marcus', hostName: 'Marcus Williams', format: '1v1', mode: 'b11', need: 'Challenge: Jordan Davis', venue: 'Pease Park Courts', when: at(1, 18, 30), home: ['marcus'], challengedUid: 'you', createdAt: ts(now - 2 * H) });
  game('chal-flag', { sport: 'Flag football', hostUid: 'chris', hostName: 'Chris Evans', format: '1v1', mode: 'f1v1', need: 'Challenge: Jordan Davis', venue: 'Zilker Metropolitan Park', when: at(2, 17), home: ['chris'], challengedUid: 'you', createdAt: ts(now - 5 * H) });
  game('chal-team', { hostUid: 'marcus', hostName: 'Marcus Williams', format: '3v3', need: 'Team challenge', venue: 'Givens District Park', when: at(3, 19), home: ['marcus', 'devin'], homeTeamId: 'northloop', homeTeamName: 'North Loop Ballers', awayTeamId: 'eastside', awayTeamName: 'Eastside Buckets', createdAt: ts(now - 6 * H) });
  game('livenow', { hostUid: 'devin', hostName: 'Devin Carter', format: '2v2', mode: 'b21', need: 'Need players', venue: 'Pease Park Courts', placeId: 'pease', when: ts(now - 25 * 60000), home: ['devin', 'chris'], away: ['marcus', 'sam'], live: { h: 14, a: 11, by: 'devin', at: ts(now - 40000) } });
  [['marcus', 'Marcus Williams', 20], ['devin', 'Devin Carter', 35], ['sam', 'Sam Patel', 50]].forEach(([u, n, m]) => put(`places/pease/here/${u}`, { uid: u, name: n, place: 'pease', placeName: 'Pease Park Courts', city: 'Austin, TX', at: ts(now - m * 60000) }));
  put('places/zilker/here/riley', { uid: 'riley', name: 'Riley Ortiz', place: 'zilker', placeName: 'Zilker Park Great Lawn', city: 'Austin, TX', at: ts(now - 15 * 60000) });
  game('devin2v2', { hostUid: 'devin', hostName: 'Devin Carter', format: '2v2', need: 'Open challenge', venue: 'Givens District Park', when: at(3, 18), home: ['devin'] });
  // Dallas launch: the courts NextMatch adds on launch (functions/launch.js), games, check-ins, teams and posts.
  const dal = (id, d, photos) => place(id, { city: 'Dallas, TX', access: 'Public', cost: 'Free', addedBy: 'nextmatch', addedByName: 'NextMatch', launch: true, ...d }, photos);
  dal('dal-reverchon', { name: 'Reverchon Park Courts', kind: 'Basketball court', sports: ['Basketball'], address: '3505 Maple Ave, Dallas, TX 75219', notes: 'One of the most popular pickup runs in Dallas, with several full courts.', lat: 32.7998, lng: -96.8139 },
    [[pic('#8fd0f5', '#3d6fa8', '#fff', 'court', 0), 'tremaine', 'Tremaine Jackson'], [pic('#f6c48f', '#3d6fa8', '#fff', 'court', 1), 'deshawn', 'DeShawn Harris']]);
  dal('dal-kiest', { name: 'Kiest Park Courts', kind: 'Basketball court', sports: ['Basketball'], address: '3080 S Hampton Rd, Dallas, TX 75224', notes: 'Big Oak Cliff run with lit courts and a recreation center on site.', lat: 32.7140, lng: -96.8590 },
    [[pic('#b9d9f0', '#c9774a', '#fff', 'court', 2), 'kendra', 'Kendra Reed']]);
  dal('dal-tietze', { name: 'Tietze Park Courts', kind: 'Basketball court', sports: ['Basketball'], address: '6000 Velasco Ave, Dallas, TX 75214', notes: 'Neighborhood courts in East Dallas.', lat: 32.8230, lng: -96.7650 },
    [[pic('#d9e4ec', '#4f7fae', '#fff', 'court', 1), 'bryce', 'Bryce Thompson']]);
  dal('dal-fretz', { name: 'Fretz Park Fields', kind: 'Field', sports: ['Flag football'], address: '6950 Belt Line Rd, Dallas, TX 75254', notes: 'Adult flag football leagues play here on weeknights.', lat: 32.9530, lng: -96.7840 },
    [[pic('#9fd6f7', '#5fae5a', '#fff', 'field', 0), 'carlos', 'Carlos Mendoza']]);
  const dteam = (id, name, sport, captainUid, members, rp, wins, losses) => put('teams/' + id, { name, sport, city: 'Dallas, TX', captainUid, members, rp, wins, losses, createdAt: ts(now - 20 * D) });
  dteam('oakcliff', 'Oak Cliff Kings', 'Basketball', 'tremaine', ['tremaine', 'deshawn', 'zion'], 3240, 28, 9);
  dteam('uptownrun', 'Uptown Run Club', 'Basketball', 'imani', ['imani', 'bryce', 'jaylen'], 1680, 14, 8);
  dteam('fretzflag', 'Fretz Flag Club', 'Flag football', 'carlos', ['carlos', 'rashad', 'tasha', 'mateo'], 2150, 18, 5);
  const dgame = (id, g) => game(id, { city: 'Dallas, TX', ...g });
  dgame('dal-tonight', { hostUid: 'tremaine', hostName: 'Tremaine Jackson', format: '3v3', mode: 'b21', need: 'Need players', venue: 'Reverchon Park Courts', placeId: 'dal-reverchon', when: soon(), home: ['tremaine', 'deshawn'], away: ['bryce'] });
  dgame('dal-live', { hostUid: 'imani', hostName: 'Imani Wallace', format: '2v2', mode: 'b21', need: 'Need players', venue: 'Reverchon Park Courts', placeId: 'dal-reverchon', when: ts(now - 20 * 60000), home: ['imani', 'jaylen'], away: ['zion', 'rashad'], live: { h: 16, a: 13, by: 'imani', at: ts(now - 30000) } });
  dgame('dal-kiest1v1', { hostUid: 'kendra', hostName: 'Kendra Reed', format: '1v1', mode: 'b11', need: 'Open challenge', venue: 'Kiest Park Courts', placeId: 'dal-kiest', when: at(1, 18, 30), home: ['kendra'] });
  dgame('dal-fretz7', { sport: 'Flag football', hostUid: 'carlos', hostName: 'Carlos Mendoza', format: '7v7', need: 'Need players', venue: 'Fretz Park Fields', placeId: 'dal-fretz', when: at(2, 19), home: ['carlos', 'rashad', 'tasha'], away: ['mateo'] });
  dgame('dal-tietze', { hostUid: 'bryce', hostName: 'Bryce Thompson', format: '5v5', need: 'Need players', venue: 'Tietze Park Courts', placeId: 'dal-tietze', when: at(3, 10), home: ['bryce', 'zion'] });
  [['tremaine', 'Tremaine Jackson', 10], ['deshawn', 'DeShawn Harris', 25], ['imani', 'Imani Wallace', 30], ['jaylen', 'Jaylen Brooks', 40]].forEach(([u, n, m]) => put(`places/dal-reverchon/here/${u}`, { uid: u, name: n, place: 'dal-reverchon', placeName: 'Reverchon Park Courts', city: 'Dallas, TX', at: ts(now - m * 60000) }));
  put('places/dal-kiest/here/kendra', { uid: 'kendra', name: 'Kendra Reed', place: 'dal-kiest', placeName: 'Kiest Park Courts', city: 'Dallas, TX', at: ts(now - 15 * 60000) });
  game('dallas1', { city: 'Dallas, TX', hostUid: 'kendra', hostName: 'Kendra Reed', format: '2v2', need: 'Need players', venue: 'Fair Park Courts', when: at(1, 18), home: ['kendra', 'jaylen'] });
  game('houston1', { city: 'Houston, TX', sport: 'Flag football', hostUid: 'omar', hostName: 'Omar Haddad', format: '5v5', need: 'Open challenge', venue: 'Memorial Park', when: at(2, 10), home: ['omar', 'lucia'] });
  game('lastnight', { hostUid: 'you', hostName: 'Jordan Davis', format: '1v1', need: 'Open challenge', venue: 'Mueller Lake Park', when: ts(now - 2 * H), home: ['you'], away: ['chris'] });
  game('twovtwo', { hostUid: 'you', hostName: 'Jordan Davis', format: '2v2', need: 'Team challenge', venue: 'Pan Am Recreation Center', when: ts(now - 3 * H), home: ['you', 'tyler'], away: ['marcus', 'devin'], homeTeamId: 'eastside', homeTeamName: 'Eastside Buckets', awayTeamId: 'northloop', awayTeamName: 'North Loop Ballers' });
  game('needsconfirm', { hostUid: 'devin', hostName: 'Devin Carter', format: '1v1', need: 'Open challenge', venue: 'Givens District Park', when: ts(now - D), home: ['devin'], away: ['you'], status: 'reported', report: { by: 'devin', side: 'home', home: 21, away: 18, players: { devin: 21, you: 18 }, at: ts(now - 20 * H) } });
  game('lostmarcus', { hostUid: 'you', hostName: 'Jordan Davis', format: '1v1', need: 'Open challenge', venue: 'Pease Park Courts', when: ts(now - 5 * D), home: ['you'], away: ['marcus'], status: 'final', awarded: true, report: { by: 'marcus', side: 'away', home: 15, away: 21, at: ts(now - 5 * D) }, final: { home: 15, away: 21, winner: 'away', pts: 100, earned: { home: 15, away: 121 }, players: { you: { scored: 15, earned: 15 }, marcus: { scored: 21, earned: 121 } } } });
  game('beatsam', { hostUid: 'sam', hostName: 'Sam Patel', format: '1v1', need: 'Open challenge', venue: 'Mueller Lake Park', when: ts(now - 8 * D), home: ['sam'], away: ['you'], status: 'final', awarded: true, report: { by: 'you', side: 'away', home: 12, away: 21, at: ts(now - 8 * D) }, final: { home: 12, away: 21, winner: 'away', pts: 100, earned: { home: 12, away: 121 }, players: { sam: { scored: 12, earned: 12 }, you: { scored: 21, earned: 121 } } } });
  const post = (id, uid, kind, caption, art, likedBy, ago, tags) => put('posts/' + id, { ...(tags ? { tags } : {}), uid, name: users[uid][0], city: 'Austin, TX', kind, caption, sport: art === 'football' ? 'Flag football' : 'Basketball', art, mediaUrl: null, mediaType: null, likedBy, createdAt: ts(now - ago) });
  post('p1', 'marcus', 'Highlight', 'Late night runs at Pease. No shortcuts. #HoopLife', 'court', ['devin', 'tyler'], 2 * H);
  post('p2', 'riley', 'Highlight', 'Sunday is our kind of day. One team, one more rep. #ATXOutlaws', 'football', ['andre', 'you'], 5 * H);
  post('p3', 'you', 'Training', 'Leg day. Game-day foundation. Three rounds, controlled reps.', 'train', ['tyler'], D);
  post('p4', 'devin', 'Training', 'Ball handling, footwork and finishing. The details that show up late in games.', 'ball', ['marcus'], 26 * H);
  post('d1', 'tremaine', 'Highlight', 'Reverchon was packed tonight. Dallas has a leaderboard now. Come take my spot. #DallasHoops', 'court', ['deshawn', 'imani', 'kendra'], 3 * H);
  post('d2', 'carlos', 'Highlight', 'Fretz Flag Club stays undefeated on Mondays. 7v7 Thursday, who wants it? #DFWFlag', 'football', ['rashad', 'tasha'], 9 * H);
  ['d1', 'd2'].forEach(id => put('posts/' + id, { ...get('posts/' + id), city: 'Dallas, TX' }));
  post('p5', 'chris', 'Highlight', 'Flag pull of the year at Zilker. Still thinking about it.', 'football', [], 2 * D);
  post('p6', 'devin', 'Highlight', 'Ran it back with @Tyler Brooks at Pan Am. He hit three straight from the logo.', 'court', ['you'], 3 * H, ['tyler']);
  put('posts/p1/comments/c1', { uid: 'devin', name: 'Devin Carter', text: 'Saturday. You and me.', at: ts(now - H) });
  // Comment and share counts (kept by the server), and a few more posts so the For you mix has something to sort:
  // Lifestyle posts, popular older posts, and posts from people you don't follow.
  [['p1', 1, 3], ['p2', 0, 1], ['p5', 0, 6], ['p6', 0, 2]].forEach(([id, c, sh]) => put('posts/' + id, { ...get('posts/' + id), comments: c, shares: sh }));
  const life = (id, uid, caption, likedBy, ago, extra = {}) => put('posts/' + id, { uid, name: users[uid][0], city: 'Austin, TX', kind: 'Highlight', caption, sport: 'Lifestyle', art: 'court', mediaUrl: null, mediaType: null, likedBy, createdAt: ts(now - ago), ...extra });
  life('p7', 'tyler', 'Sunday reset: meal prep, stretch, and a long walk on the trail. Recovery is part of the game.', ['marcus', 'devin', 'sam'], 7 * H, { comments: 2, shares: 1 });
  life('p8', 'kevin', 'New kicks came in. Breaking them in at the park tonight.', ['trey', 'jasmine', 'cam', 'josh', 'ben', 'devin', 'marcus', 'riley'], 30 * H, { comments: 5, shares: 4 });
  life('p9', 'jasmine', 'Coffee, film study, then the gym. That’s the morning.', ['kevin'], 4 * H);
  put('posts/p10', { uid: 'trey', name: users.trey[0], city: 'Austin, TX', kind: 'Highlight', caption: 'Game winner at Givens. Whole court went quiet.', sport: 'Basketball', art: 'ball', mediaUrl: null, mediaType: null, likedBy: ['kevin', 'jasmine', 'cam', 'josh', 'ben', 'devin', 'marcus', 'riley', 'andre', 'chris', 'sam', 'tyler'], createdAt: ts(now - 40 * H), comments: 9, shares: 7 });
  // A share: Sam put Trey's game winner on his own profile.
  put('posts/p11', { uid: 'sam', name: users.sam[0], city: 'Austin, TX', kind: 'Highlight', caption: 'Still can’t believe this one 😤', sport: 'Basketball', art: 'ball', mediaUrl: null, mediaType: null, shareOf: 'p10', sharedUid: 'trey', likedBy: ['you', 'tyler'], createdAt: ts(now - 3 * H) });
  const convo = (other, msgs) => {
    const cid = ['you', other].sort().join('_');
    msgs.forEach(([uid, text, ago], i) => put(`conversations/${cid}/messages/m${i}`, { uid, text, at: ts(now - ago) }));
    const last = msgs[msgs.length - 1];
    put('conversations/' + cid, { members: cid.split('_'), names: { you: 'Jordan Davis', [other]: users[other][0] }, last: last[1], lastUid: last[0], updatedAt: ts(now - last[2]) });
  };
  convo('marcus', [['marcus', 'Run it back Saturday? Pease Park, 7pm.', D], ['you', 'I’m in. 1v1 to 21?', D - 600e3], ['marcus', 'Bet. Bring your jumper this time.', 2 * H]]);
  convo('devin', [['devin', 'Confirm our game from yesterday when you get a sec.', 20 * H]]);
  convo('tyler', [['tyler', 'Practice still on for Thursday?', 5 * H], ['you', 'Yep, 6 at Pan Am.', 4 * H]]);
  convo('kendra', [['kendra', 'Saw you’re in Austin. Down for a 1v1 next time I’m in town?', 7 * H]]);
  // Who's on the app right now (green dots).
  ['marcus', 'tyler', 'riley'].forEach(u => put('users/' + u, { ...get('users/' + u), lastActive: ts(now - 30e3) }));
  put('users/devin', { ...get('users/devin'), lastActive: ts(now - 25 * 60e3) });
  put('users/you', { ...get('users/you'), pinnedChats: ['marcus_you'], role: 'player', paidUntil: ts(now + 120 * D), invites: 3 });
  // The paywall switch is on in the preview so the locks show (switch to Viewer in Settings to see them).
  put('config/app', { paywall: true, admins: ['jordan@example.com'] });
  put('inviteCodes/JORD24', { uid: 'you', at: ts(now - 20 * D) });
  put('users/scout1', { name: 'Coach Reyes', city: 'Austin, TX', sports: [], role: 'scout', rp: 0, wins: 0, losses: 0, adult: true, createdAt: ts(now - 30 * D) });
  // A player messaged your team (Eastside Buckets, you're captain) and you messaged another team.
  const tin = (teamId, teamName, uid, name, msgs) => { const cid = teamId + '_' + uid; msgs.forEach(([from, fromName, text, ago], i) => put(`teamInbox/${cid}/messages/m${i}`, { uid: from, name: fromName, text, at: ts(now - ago) })); const last = msgs[msgs.length - 1]; put('teamInbox/' + cid, { teamId, uid, teamName, name, last: last[2], lastUid: last[0], updatedAt: ts(now - last[3]) }) };
  tin('eastside', 'Eastside Buckets', 'sam', 'Sam Patel', [['sam', 'Sam Patel', 'Is Eastside looking for a 4th for the Shootout?', 3 * H]]);
  tin('outlaws', 'ATX Outlaws', 'you', 'Jordan Davis', [['you', 'Jordan Davis', 'Want a 7v7 scrimmage before the Winter Classic?', 9 * H], ['riley', 'ATX Outlaws', 'Yes! Saturday morning at Zilker?', 8 * H]]);
  // Tournament group chat.
  ['shootout3', 'winter7v7'].forEach(syncLeaguePlayers);
  [['marcus', 'Marcus Williams', 'North Loop is ready. What time is check-in?', 6 * H], ['you', 'Jordan Davis', 'Check-in 9:30, first game 10. Bring $20 if you haven’t paid.', 5 * H], ['devin', 'Devin Carter', 'Mueller Mob will be there 🔥', 2 * H]].forEach(([uid, name, text, ago], i) => put(`leagues/shootout3/messages/m${i}`, { uid, name, text, at: ts(now - ago) }));
  const n = (id, type, title, body, link, read, ago) => put(`users/you/notifications/${id}`, { type, title, body, link, read, at: ts(now - ago) });
  n('nf-like', 'like', 'Marcus Williams liked your post', 'Run it back Saturday.', 'notifications', false, 20 * 60000);
  n('nf-cm', 'comment', 'Devin Carter commented on your post', 'Saturday. You and me.', 'notifications', false, 45 * 60000);
  n('nf-open', 'open', '🏀 New 3v3 game in Austin', 'Givens Rec Center, Sat 10:00 AM. 4 spots open. Tap to join.', 'notifications', false, 8 * 60000);
  n('nf-fg', 'friendgame', 'Marcus Williams is playing 2v2 Fri', 'Zilker Park courts, Fri 6:00 PM. 1 spot left. Join them.', 'notifications', false, 2 * 3600000);
  n('nf-rank', 'rank', 'You’re #4 in Austin now', 'Up 2 from #6. Keep it going.', 'notifications', true, 20 * 3600000);
  n('nf-tour', 'tournament', 'New tournament near you: ATX Hoops Classic', 'Basketball · 3v3 · $20 entry. Tap to see it.', 'notifications', false, 3 * 3600000);
  n('n1', 'confirm', 'Confirm the final score', 'Devin Carter reported Devin Carter 21, Jordan Davis 18. Confirm it or dispute it.', 'game/needsconfirm', false, 20 * H);
  n('n2', 'team', 'Chris Evans wants to join Eastside Buckets', 'Open the team to approve or decline.', 'team/eastside', false, 3 * H);
  n('n3', 'final', 'Final: 15–21', 'Marcus Williams won 15–21. You earned 15 player points (15 you scored).', 'game/lostmarcus', true, 5 * D);
  ['marcus', 'riley'].forEach(u => put(`users/you/following/${u}`, { at: ts(now - 10 * D), to: u, from: 'you' }));
  // Marcus added you back (a friend); Tyler and Sam sent you friend requests.
  ['marcus', 'tyler', 'sam', 'kevin', 'jasmine', 'trey'].forEach(u => put(`users/${u}/following/you`, { at: ts(now - 9 * D), to: 'you', from: u }));
  // Older notifications, so the page shows Yesterday / Last 7 days / Last 30 days groups.
  n('n4', 'share', 'Sam Patel shared your post', 'Still can’t believe this one', 'notifications', true, 26 * H);
  n('n5', 'challenge', 'Trey Robinson challenged you', '1v1 Basketball · Saturday at Givens', 'notifications', true, 30 * H);
  n('n6', 'tag', 'Devin Carter tagged you in a post', 'Ran it back at Pan Am', 'notifications', true, 3 * D);
  n('n7', 'reminder', 'Game in 1 hour', 'Eastside Buckets vs North Loop Ballers · Pan Am', 'notifications', true, 12 * D);
  // ── Seasons and tournaments ──
  team('swish', 'South Austin Swish', 'Basketball', 'chris', ['chris'], 620, 4, 7);
  const yteam = (id, name, sport, age, coach, members) => put('teams/' + id, { name, sport, city: 'Austin, TX', captainUid: coach, members, rp: 0, wins: 0, losses: 0, youth: true, ageGroup: age, createdAt: ts(now - 25 * D) });
  yteam('eagles12', 'Eastside Eagles 12U', 'Football', '12U', 'you', ['you', 'tyler']);
  yteam('panthers12', 'North Austin Panthers 12U', 'Football', '12U', 'marcus', ['marcus']);
  yteam('hawks10', 'Austin Hawks 10U', 'Basketball', '10U', 'devin', ['devin']);
  const kid = (tid, id, name, jersey, parent, parentName, status = 'approved') => put(`teams/${tid}/kids/${id}`, { name, jersey, parentUid: parent, parentName, status, at: ts(now - 20 * D) });
  kid('eagles12', 'k1', 'Jayden R.', '12', 'you', 'Jordan Davis'); kid('eagles12', 'k2', 'Mia T.', '7', 'tyler', 'Tyler Brooks'); kid('eagles12', 'k3', 'Noah P.', '22', 'sam', 'Sam Patel');
  kid('eagles12', 'k4', 'Leo M.', '5', 'chris', 'Chris Evans', 'pending');
  kid('panthers12', 'k5', 'Ava S.', '3', 'marcus', 'Marcus Williams'); kid('panthers12', 'k6', 'Eli W.', '18', 'devin', 'Devin Carter'); kid('panthers12', 'k7', 'Zoe K.', '9', 'riley', 'Riley Ortiz');
  kid('hawks10', 'k8', 'Max D.', '4', 'you', 'Jordan Davis');
  const lg = (id, l) => put('leagues/' + id, { description: '', city: 'Austin, TX', createdAt: ts(now - 30 * D), ...l });
  lg('fallhoops', { type: 'season', division: 'adult', sport: 'Basketball', format: '5v5', name: 'ATX Fall Hoops League', description: 'Tuesday and Thursday nights at Pan Am. 8-game regular season, top 2 play for the title.', start: ts(now - 40 * D), end: ts(now + 25 * D), organizerUid: 'marcus', organizerName: 'Marcus Williams', teamIds: ['eastside', 'northloop', 'swish'], teamNames: { eastside: 'Eastside Buckets', northloop: 'North Loop Ballers', swish: 'South Austin Swish' }, staff: ['marcus', 'you', 'chris'] });
  team('southflag', 'South Side Flag', 'Flag football', 'andre', ['andre'], 1120, 9, 6); team('riverside', 'Riverside Runners', 'Flag football', 'omar', ['omar'], 980, 7, 7);
  team('muellermob', 'Mueller Mob', 'Basketball', 'devin', ['devin'], 900, 6, 5);
  lg('winter7v7', { type: 'tournament', division: 'adult', sport: 'Flag football', format: '7v7', name: 'Austin 7v7 Winter Classic', description: 'One-day tournament at Zilker. Single elimination, games to 28.', start: ts(now + 9 * D), end: ts(now + 10 * D), organizerUid: 'riley', organizerName: 'Riley Ortiz', teamIds: ['outlaws', 'southflag', 'riverside'], teamNames: { outlaws: 'ATX Outlaws', southflag: 'South Side Flag', riverside: 'Riverside Runners' }, staff: ['riley', 'andre', 'omar'], entryFee: 25, prize: '$300 to the winning team', maxTeams: 8, paid: { outlaws: true, southflag: true } });
  // A tournament you organize, so the preview shows the organizer's tools: who paid, the bracket, the prize.
  lg('shootout3', { info: { ages: '18+', days: [6], from: '09:30', to: '17:00', venue: 'Pan American Recreation Center', address: '2100 E 3rd St, Austin, TX 78702', roster: 4, agents: true, agentFee: 0, contact: 'DM Jordan on NextMatch', pay: { how: 'cashapp', to: '$JordanDavisATX' }, rules: { score: '1s2s', to: 21, refs: 'self', timeouts: 1, ot: 'sudden' } }, type: 'tournament', division: 'adult', sport: 'Basketball', format: '3v3', name: 'Eastside 3v3 Shootout', description: 'Saturday at Pan Am. Games to 21, win by 2. Winner takes the pot.', start: ts(now + 4 * D), end: ts(now + 4 * D + 10 * H), organizerUid: 'you', organizerName: 'Jordan Davis', teamIds: ['eastside', 'northloop', 'swish', 'muellermob'], teamNames: { eastside: 'Eastside Buckets', northloop: 'North Loop Ballers', swish: 'South Austin Swish', muellermob: 'Mueller Mob' }, staff: ['you', 'marcus', 'chris', 'devin'], entryFee: 20, prize: '$80 + trophy', maxTeams: 8, paid: { eastside: true, northloop: true, swish: true },
    bracket: [{ r: 0, i: 0, a: 'northloop', b: 'swish', w: 'northloop' }, { r: 0, i: 1, a: 'eastside', b: 'muellermob', w: '' }, { r: 1, i: 0, a: '', b: '', w: '' }] });
  // A league with the full flyer details (cost, where to pay, days and times, rules, free agents).
  lg('overtime4', { type: 'season', division: 'adult', sport: 'Basketball', format: '4v4', name: 'Overtime Adult 4v4 League', description: 'Clock out and hit the court for fast-paced 4-on-4 basketball where every possession counts.', start: at(46, 0), end: at(95, 23), organizerUid: 'riley', organizerName: 'Riley Ortiz', teamIds: ['swish', 'muellermob'], teamNames: { swish: 'Swish City', muellermob: 'Mueller Mob' }, staff: ['riley', 'devin'], entryFee: 300, prize: 'Championship trophy & prizes', maxTeams: 8,
    info: { ages: '18+', days: [2], from: '18:00', to: '21:00', venue: 'Pan American Recreation Center', address: '2100 E 3rd St, Austin, TX 78702', venueLat: 30.2588, venueLng: -97.7210, games: 6, playoffs: true, roster: 8, agents: true, agentFee: 40, contact: '(512) 555-0142', pay: { how: 'cashapp', to: '$OvertimeATX' },
      rules: { score: '2s3s', halves: 'halves', min: 20, refs: 'refs', timeouts: 2, fouls: 7, ot: '2', subs: 'dead', text: 'Running clock except the last 2 minutes of the second half. Jerseys provided. Be there 15 minutes early.' } } });
  // Open runs and open gyms (time, address, cost and where to pay).
  const run = (id, r) => put('runs/' + id, { city: 'Austin, TX', going: [], cap: 0, note: '', title: '', address: '', createdAt: ts(now - D), ...r, endsAt: ts(r.when.toMillis() + (r.hours || 3) * H) });
  run('panam-gym', { hostUid: 'marcus', hostName: 'Marcus Williams', kind: 'gym', sport: 'Basketball', title: 'Thursday Night Open Gym', when: at(0, 18), venue: 'Pan American Recreation Center', address: '2100 E 3rd St, Austin, TX 78702', venueLat: 30.2588, venueLng: -97.7210, fee: 5, pay: { how: 'cashapp', to: '$MarcusRuns' }, cap: 30, going: ['tyler', 'devin', 'chris', 'sam', 'andre'], note: 'Games to 15, winners stay. Bring a white and a dark shirt.' });
  run('pease-run', { hostUid: 'devin', hostName: 'Devin Carter', kind: 'run', sport: 'Basketball', title: 'Saturday Morning Run', when: at(2, 9), hours: 3, venue: 'Pease Park Courts', placeId: 'pease', address: '1100 Kingsbury St, Austin, TX 78703', venueLat: 30.2851, venueLng: -97.7553, fee: 0, going: ['marcus', 'tyler'] });
  run('my-run', { hostUid: 'you', hostName: 'Jordan Davis', kind: 'run', sport: 'Basketball', title: 'Eastside Sunday Run', when: at(3, 17), venue: 'Pan American Recreation Center', address: '2100 E 3rd St, Austin, TX 78702', venueLat: 30.2588, venueLng: -97.7210, fee: 10, pay: { how: 'venmo', to: '@JordanDavisATX' }, going: ['marcus', 'sam'], note: 'Indoor, full court. Refs for the last game.' });
  run('zilker-flag', { hostUid: 'riley', hostName: 'Riley Ortiz', kind: 'run', sport: 'Flag football', title: 'Zilker 7v7 Open Run', when: at(1, 19), hours: 2, venue: 'Zilker Park Great Lawn', address: '2100 Barton Springs Rd, Austin, TX 78704', fee: 0, going: ['andre', 'omar'] });
  put('leagues/shootout3/agents/sam', { name: 'Sam Lee', note: 'Guard, 6 ft, played in college', at: ts(now - 2 * H) });
  lg('youthfb12', { type: 'season', division: 'youth', ageGroup: '12U', sport: 'Football', format: '11v11', name: 'Austin Youth Football 12U', description: 'Saturday mornings at House Park. Coaches confirm every score.', start: ts(now - 30 * D), end: ts(now + 30 * D), organizerUid: 'riley', organizerName: 'Riley Ortiz', teamIds: ['eagles12', 'panthers12'], teamNames: { eagles12: 'Eastside Eagles 12U', panthers12: 'North Austin Panthers 12U' }, staff: ['riley', 'you', 'marcus'] });
  lg('youthhoops10', { type: 'season', division: 'youth', ageGroup: '10U', sport: 'Basketball', format: '5v5', name: 'Austin Youth Hoops 10U', description: 'Sunday afternoons at Austin Rec Center.', start: ts(now + 14 * D), end: ts(now + 75 * D), organizerUid: 'devin', organizerName: 'Devin Carter', teamIds: ['hawks10'], teamNames: { hawks10: 'Austin Hawks 10U' }, staff: ['devin'] });
  const st = (lid, tid, name, w, l, pf, pa) => put(`leagues/${lid}/standings/${tid}`, { name, wins: w, losses: l, games: w + l, pf, pa });
  st('fallhoops', 'eastside', 'Eastside Buckets', 3, 1, 268, 241); st('fallhoops', 'northloop', 'North Loop Ballers', 3, 1, 275, 250); st('fallhoops', 'swish', 'South Austin Swish', 0, 4, 214, 266);
  st('youthfb12', 'eagles12', 'Eastside Eagles 12U', 2, 1, 62, 48); st('youthfb12', 'panthers12', 'North Austin Panthers 12U', 1, 2, 48, 62);
  const ls = (lid, key, name, teamId, teamName, scored, w, l, extra = {}) => put(`leagues/${lid}/stats/${key}`, { name, teamId, teamName, scored, rp: scored + w * WIN_POINTS, wins: w, losses: l, games: w + l, youth: false, ...extra });
  ls('fallhoops', 'marcus', 'Marcus Williams', 'northloop', 'North Loop Ballers', 92, 3, 1); ls('fallhoops', 'you', 'Jordan Davis', 'eastside', 'Eastside Buckets', 71, 3, 1);
  ls('fallhoops', 'devin', 'Devin Carter', 'northloop', 'North Loop Ballers', 66, 3, 1); ls('fallhoops', 'tyler', 'Tyler Brooks', 'eastside', 'Eastside Buckets', 58, 3, 1);
  ls('fallhoops', 'sam', 'Sam Patel', 'eastside', 'Eastside Buckets', 40, 2, 1); ls('fallhoops', 'chris', 'Chris Evans', 'swish', 'South Austin Swish', 77, 0, 4);
  const ks = (key, name, jersey, teamId, teamName, parent, scored, w, l) => ls('youthfb12', key, name, teamId, teamName, scored, w, l, { youth: true, parentUid: parent, jersey });
  ks('kid_k1', 'Jayden R.', '12', 'eagles12', 'Eastside Eagles 12U', 'you', 30, 2, 1); ks('kid_k2', 'Mia T.', '7', 'eagles12', 'Eastside Eagles 12U', 'tyler', 18, 2, 1); ks('kid_k3', 'Noah P.', '22', 'eagles12', 'Eastside Eagles 12U', 'sam', 14, 2, 1);
  ks('kid_k5', 'Ava S.', '3', 'panthers12', 'North Austin Panthers 12U', 'marcus', 26, 1, 2); ks('kid_k6', 'Eli W.', '18', 'panthers12', 'North Austin Panthers 12U', 'devin', 14, 1, 2); ks('kid_k7', 'Zoe K.', '9', 'panthers12', 'North Austin Panthers 12U', 'riley', 8, 1, 2);
  game('fh-next', { hostUid: 'you', hostName: 'Jordan Davis', format: '5v5', need: 'Season game', venue: 'Pan American Recreation Center', when: at(4, 19), home: ['you', 'tyler', 'sam'], away: ['marcus', 'devin'], homeTeamId: 'eastside', homeTeamName: 'Eastside Buckets', awayTeamId: 'northloop', awayTeamName: 'North Loop Ballers', leagueId: 'fallhoops', leagueName: 'ATX Fall Hoops League' });
  game('yfb-now', { sport: 'Football', hostUid: 'you', hostName: 'Jordan Davis', format: '11v11', need: 'Season game', venue: 'House Park', when: ts(now - 4 * H), home: ['you'], away: ['marcus'], homeTeamId: 'eagles12', homeTeamName: 'Eastside Eagles 12U', awayTeamId: 'panthers12', awayTeamName: 'North Austin Panthers 12U', leagueId: 'youthfb12', leagueName: 'Austin Youth Football 12U' });
  game('yfb-last', { sport: 'Football', hostUid: 'marcus', hostName: 'Marcus Williams', format: '11v11', need: 'Season game', venue: 'House Park', when: ts(now - 7 * D), home: ['marcus'], away: ['you'], homeTeamId: 'panthers12', homeTeamName: 'North Austin Panthers 12U', awayTeamId: 'eagles12', awayTeamName: 'Eastside Eagles 12U', leagueId: 'youthfb12', leagueName: 'Austin Youth Football 12U', status: 'final', awarded: true, report: { by: 'marcus', side: 'home', home: 14, away: 21, at: ts(now - 7 * D) }, final: { home: 14, away: 21, winner: 'away', pts: 100, earned: { home: 14, away: 121 }, players: {}, youth: true } });
  n('n5', 'challenge', 'Marcus Williams challenged you', '1v1 Basketball at Pease Park Courts. Open it to accept or decline.', 'game/chal-marcus', false, 2 * H);
  n('n4', 'team', 'Chris Evans added Leo M. to Eastside Eagles 12U', 'Open the team to approve the player.', 'team/eagles12', false, H);
  const wk = (() => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10) })();
  put(`users/you/workouts/${wk}_handles`, { challenge: 'handles', week: wk, fp: 75, at: ts(now - 2 * H) });
}
seed();
// Sample recent searches for the search page (only if this browser has none yet).
try { if (localStorage.getItem('nm_recentSearch_you') == null) localStorage.setItem('nm_recentSearch_you', JSON.stringify([
  { t: 'player', id: 'marcus', name: 'Marcus Williams', sub: 'Austin, TX', at: Date.now() - 36e5 },
  { t: 'q', name: 'zilker', at: Date.now() - 72e5 },
  { t: 'team', id: 'northloop', name: 'North Loop Ballers', sub: 'Basketball', at: Date.now() - 864e5 },
  { t: 'place', name: 'Pease Park courts', sub: 'Basketball court', v: SAMPLE_VENUES['Austin, TX'][0], at: Date.now() - 2 * 864e5 }
])) } catch { }
auth.currentUser = { uid: 'you', email: 'jordan@example.com', displayName: 'Jordan Davis' };

/* ───────── Preview panel ───────── */
let panel;
function drawPanel() {
  if (!document.body) return;
  if (!panel) {
    const css = document.createElement('style');
    css.textContent = `.pv-btn{position:fixed;z-index:65;right:max(16px,env(safe-area-inset-right,0px));bottom:calc(96px + env(safe-area-inset-bottom,0px));background:var(--ink);color:var(--bg);border:0;border-radius:999px;padding:9px 14px;font:700 12px var(--body);box-shadow:0 6px 20px #0004;cursor:pointer}
@media(min-width:960px){.pv-btn{bottom:20px}}
.pv-card{position:fixed;z-index:66;right:max(16px,env(safe-area-inset-right,0px));bottom:calc(140px + env(safe-area-inset-bottom,0px));width:min(320px,calc(100vw - 32px));background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:14px;padding:16px;box-shadow:0 16px 50px #0005;font:14px/1.5 var(--body)}
@media(min-width:960px){.pv-card{bottom:64px}}
.pv-card h4{margin:0 0 6px;font:800 18px var(--display);text-transform:uppercase}.pv-card p{margin:0 0 12px;color:var(--muted);font-size:13px}
.pv-card label{display:grid;gap:6px;font-size:12px;font-weight:700;margin-bottom:12px}.pv-card select{width:100%}
.pv-card .row{display:flex;gap:8px;flex-wrap:wrap}`;
    document.head.appendChild(css);
    panel = document.createElement('div'); document.body.appendChild(panel);
  }
  const open = panel.dataset.open === '1', me = human();
  const people = [...docs.keys()].filter(p => /^users\/[^/]+$/.test(p)).map(p => [p.slice(6), docs.get(p).name]);
  panel.innerHTML = `<button class="pv-btn" aria-expanded="${open}" id="pv-toggle">Preview ${open ? '▾' : '▴'}</button>${open ? `<div class="pv-card" role="dialog" aria-label="Preview options"><h4>Preview mode</h4><p>Sample players, teams and games. Sample players respond to you. Nothing is saved; reloading starts over.</p><label for="pv-who">View the app as<select id="pv-who">${me ? '' : '<option value="">Signed out</option>'}${people.map(([id, n]) => `<option value="${id}" ${id === me ? 'selected' : ''}>${n}${id === 'you' ? ' (main demo player)' : ''}</option>`).join('')}</select></label><div class="row"><button class="btn btn-ghost btn-sm" id="pv-out">Show sign-in screen</button><button class="btn btn-ghost btn-sm" id="pv-reset">Reset sample data</button></div></div>` : ''}`;
  panel.querySelector('#pv-toggle').onclick = () => { panel.dataset.open = open ? '' : '1'; drawPanel() };
  if (open) {
    panel.querySelector('#pv-who').onchange = e => { const id = e.target.value; panel.dataset.open = ''; if (id) setUser({ uid: id, email: (id === 'you' ? 'jordan' : id) + '@example.com', displayName: '' }) };
    panel.querySelector('#pv-out').onclick = () => { panel.dataset.open = ''; setUser(null) };
    panel.querySelector('#pv-reset').onclick = () => location.reload();
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', drawPanel); else drawPanel();
