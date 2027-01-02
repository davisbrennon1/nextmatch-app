import { firebaseConfig, FEATURES, CITIES, USE_EMULATORS, MAP_TILES, WEATHER, ADDRESS_SEARCH } from './config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendPasswordResetEmail, GoogleAuthProvider, OAuthProvider, signInWithPopup, signInWithCredential, signOut, connectAuthEmulator
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, collection, query, where,
  orderBy, limit, onSnapshot, collectionGroup, serverTimestamp, Timestamp, arrayUnion, arrayRemove, writeBatch, increment, connectFirestoreEmulator
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js';

/* ================= Basics ================= */
const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The app's web address. In the iPhone app the page itself runs from the phone (capacitor://localhost), so links
// people share and pages like the privacy policy must point at the live site instead.
const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const SITE = NATIVE ? 'https://nextmatch-9a6eb.web.app' : location.origin;
/* ───────── iPhone app (Capacitor, mobile/) ─────────
   Inside the App Store app the phone's own features take over: location and vibration go through native plugins
   (one permission prompt that names NextMatch), sign-in uses the iPhone's Google and Apple sheets, and push uses
   Apple notifications through Firebase Messaging. On the website none of this runs. */
const cap = (plugin, method, opts = {}) => window.Capacitor.nativePromise(plugin, method, opts);
if (NATIVE) {
  const geo = {
    getCurrentPosition(ok, no, o = {}) {
      cap('Geolocation', 'getCurrentPosition', { enableHighAccuracy: !!o.enableHighAccuracy, timeout: o.timeout || 15000, maximumAge: o.maximumAge || 0 })
        .then(p => ok(p), e => no && no({ code: /denied|permission/i.test(e?.message || '') ? 1 : 2, message: e?.message || String(e) }));
    },
    watchPosition() { return 0 }, clearWatch() { }
  };
  try { Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true }) } catch { }
  navigator.vibrate = p => { const ms = Array.isArray(p) ? p.reduce((a, b) => a + b, 0) : +p || 0; cap('Haptics', 'impact', { style: ms > 60 ? 'MEDIUM' : 'LIGHT' }).catch(() => { }); return true };
  document.documentElement.classList.add('native');
}
const ls = { get(k, d) { try { const v = localStorage.getItem('nm_' + k); return v == null ? d : JSON.parse(v) } catch { return d } }, set(k, v) { try { localStorage.setItem('nm_' + k, JSON.stringify(v)) } catch { } } };
const toDate = t => t?.toDate ? t.toDate() : t instanceof Date ? t : new Date();
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(window._t); window._t = setTimeout(() => e.hidden = true, 3200) }

if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('PASTE')) {
  $('#gate').hidden = true;
  document.body.insertAdjacentHTML('beforeend', `<div class="setup-box"><h2>Almost there</h2><p style="margin-top:12px">NextMatch isn’t connected to Firebase yet. Open <code>public/config.js</code> and paste your Firebase web app settings, as described in step 2 of <code>README.md</code>.</p></div>`);
  throw new Error('NextMatch: firebaseConfig is not filled in.');
}

const fb = initializeApp(firebaseConfig);
// In the iPhone app, the normal web sign-in setup waits forever for a Google sign-in frame the app can't load,
// so the app would never get past its loading screen. Native sign-in (sso) doesn't need that frame.
const auth = NATIVE ? initializeAuth(fb, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] }) : getAuth(fb);
// Keeps a copy of your data on the phone: the app opens with your games, feed and chats right away,
// works with no signal at the court, and sends scores and messages once you're back online.
const db = (() => { try { return initializeFirestore(fb, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }) } catch (e) { console.warn(e); return initializeFirestore(fb, {}) } })();
const fns = getFunctions(fb, 'us-central1');
if (USE_EMULATORS) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); connectFunctionsEmulator(fns, '127.0.0.1', 5001) }

/* ================= Icons and artwork ================= */
const I = {
  today: '<path d="M4 7h16v13H4z"/><path d="M4 11h16M9 3v4M15 3v4"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.5 3.5 3.5 14.5 0 18M12 3c-3.5 3.5-3.5 14.5 0 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  feed: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="m10 8.5 5 3.5-5 3.5z"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  msg: '<path d="M4 5h16v11H9l-5 4z"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4.5-4.5"/>',
  swords: '<path d="m5 3 14 18M19 3 5 21"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8M9 18h6"/>',
  whistle: '<circle cx="9" cy="14" r="5"/><path d="M13 11h8v4h-6M9 9V5"/>',
  camera: '<path d="M4 7h4l2-3h4l2 3h4v12H4z"/><circle cx="12" cy="13" r="4"/>',
  dumbbell: '<path d="M3 9v6M6 6v12M6 12h12M18 6v12M21 9v6"/>',
  heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  chat: '<path d="M5 5h14v10H10l-5 4z"/>',
  share: '<path d="M12 4v11M7 9l5-5 5 5M5 14v6h14v-6"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/>',
  mute: '<path d="M6 16v-5a6 6 0 0 1 9.7-4.7M18 11v5l2 2H8"/><path d="M3 3l18 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>'
};
const ic = (n, f = false, s = '') => `<svg ${s} viewBox="0 0 24 24" fill="${f ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';
const APPLE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z"/></svg>';
function art(kind) {
  const A = {
    ball: `<svg class="art" viewBox="0 0 300 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="300" height="300" fill="#7a3d17"/><g fill="none" stroke="#f6dcc0" stroke-opacity=".4" stroke-width="4"><circle cx="40" cy="150" r="80"/><rect x="-20" y="95" width="110" height="110"/></g><circle cx="200" cy="160" r="80" fill="#ee7a22"/><circle cx="175" cy="135" r="60" fill="#ff9a44" opacity=".5"/><g fill="none" stroke="#3a1605" stroke-width="5"><path d="M120 160h160M200 80v160M145 105q35 55 0 110M255 105q-35 55 0 110"/></g></svg>`,
    football: `<svg class="art" viewBox="0 0 300 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="300" height="300" fill="#1f5c2e"/>${Array.from({ length: 7 }, (_, i) => `<line x1="${i * 50}" y1="0" x2="${i * 50}" y2="300" stroke="#fff" stroke-opacity=".35" stroke-width="3"/>`).join('')}<g transform="rotate(-28 165 140)"><ellipse cx="165" cy="140" rx="100" ry="58" fill="#7b3f1c"/><path d="M90 118q75-22 150 0M90 162q75 22 150 0" stroke="#fff" stroke-width="5" fill="none" opacity=".75"/><path d="M128 140h74" stroke="#fff" stroke-width="6"/>${[138, 154, 170, 186].map(x => `<line x1="${x}" y1="129" x2="${x}" y2="151" stroke="#fff" stroke-width="5"/>`).join('')}</g></svg>`,
    court: `<svg class="art" viewBox="0 0 300 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="300" height="300" fill="#10233a"/><rect y="215" width="300" height="85" fill="#244e3a"/><rect x="128" y="55" width="9" height="170" fill="#cdd5d1"/><rect x="160" y="50" width="110" height="74" rx="4" fill="#fff" opacity=".9"/><rect x="195" y="76" width="40" height="32" fill="none" stroke="#d9480f" stroke-width="4"/><path d="M137 92h23" stroke="#cdd5d1" stroke-width="7"/><ellipse cx="215" cy="130" rx="26" ry="7" fill="none" stroke="#e8590c" stroke-width="5"/></svg>`,
    train: `<svg class="art" viewBox="0 0 300 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="300" height="300" fill="#1b1f24"/><g fill="#ff6a2b" fill-opacity=".1">${[0, 1, 2, 3].map(i => `<rect x="${i * 95 - 30}" width="40" height="300" transform="skewX(-14)"/>`).join('')}</g><g transform="translate(150 175) rotate(-10)"><rect x="-120" y="-7" width="240" height="14" rx="5" fill="#b9c1bc"/>${[-100, -82, 82, 100].map((x, i) => `<rect x="${x - 8}" y="${i % 3 === 0 ? -48 : -38}" width="16" height="${i % 3 === 0 ? 96 : 76}" rx="4" fill="#2e353b" stroke="#59646c" stroke-width="2"/>`).join('')}</g></svg>`
  };
  return A[kind] || A.train;
}

/* ================= Game rules and sample content ================= */
const SPORTS = ['Basketball', 'Flag football'];
const FORMATS = { Basketball: ['1v1', '2v2', '3v3', '4v4', '5v5'], 'Flag football': ['1v1', '2v2', '3v3', '4v4', '5v5', '6v6', '7v7'], Football: ['8v8', '9v9', '11v11'] };
// Game modes: picked when posting a game or sending a challenge, so both sides agree on the rules up front.
// sizes: which game sizes it fits (null = all). inc: score buttons on the scoreboard. to/by: first to that score,
// winning by that much (the scoreboard ends the game there). clock: periods and their length in seconds.
// letters: shot games like H-O-R-S-E, where the score is letters put on the other side.
// Saved on the game as "mode" (the id). Old games without one show the old default rules.
const GAME_MODES = [
  { id: 'b11', sport: 'Basketball', name: 'First to 11 · 1s & 2s', sizes: ['1v1', '2v2', '3v3'], inc: [1, 2], to: 11, by: 2,
    rules: ['Inside the 3-point line = 1 point. Behind the 3-point line = 2 points.', 'First to 11 wins. You must win by 2.', 'Make it, take it: whoever scores keeps the ball.', 'Check the ball at the top before every possession.', 'Take it back past the 3-point line after a miss, a steal or a defensive rebound.', 'Call your own fouls. The player fouled keeps the ball (no free throws).'] },
  { id: 'b15', sport: 'Basketball', name: 'First to 15 · 1s & 2s', sizes: ['2v2', '3v3', '4v4', '5v5'], inc: [1, 2], to: 15, by: 2,
    rules: ['Inside the 3-point line = 1 point. Behind the 3-point line = 2 points.', 'First to 15 wins. You must win by 2.', 'Loser’s ball: after a score, the other team gets the ball.', 'Half court: take it back past the 3-point line after a miss or a steal.', 'Call your own fouls. The team fouled keeps the ball.'] },
  { id: 'b21', sport: 'Basketball', name: 'First to 21 · 2s & 3s', sizes: null, inc: [1, 2, 3], to: 21, by: 2,
    rules: ['Regular scoring: 2 points inside the arc, 3 points behind it.', 'First to 21 wins. You must win by 2.', 'Loser’s ball after every score.', 'Take it back past the 3-point line after a miss or a steal (half court).', 'Call your own fouls. Fouled side keeps the ball.'] },
  { id: 'b3x3', sport: 'Basketball', name: '3x3 rules · to 21 or 10 min', sizes: ['3v3'], inc: [1, 2], to: 21, by: 1, clock: { n: 1, len: 600, unit: 'Game' },
    rules: ['Official-style 3x3, half court.', 'Inside the arc = 1 point. Behind the arc = 2 points.', 'First to 21 wins right away. If no one gets there, the team ahead after 10 minutes wins.', 'Tied after 10 minutes: next basket wins.', 'Loser’s ball. Take it back behind the arc after every change of possession.', '12 seconds to shoot once you have it back.'] },
  { id: 'bq', sport: 'Basketball', name: '4 × 10-min quarters', sizes: ['3v3', '4v4', '5v5'], inc: [1, 2, 3], clock: { n: 4, len: 600, unit: 'Quarter' },
    rules: ['Full court, regular scoring: 2s, 3s, and 1 point for each free throw.', 'Four 10-minute quarters. Highest score at the end wins.', 'Tied at the end: a 3-minute overtime.', 'Clock stops on fouls and timeouts; otherwise it keeps running.', 'Shooting fouls are 2 free throws (3 for a 3-point shot).'] },
  { id: 'bh', sport: 'Basketball', name: '2 × 20-min halves', sizes: ['3v3', '4v4', '5v5'], inc: [1, 2, 3], clock: { n: 2, len: 1200, unit: 'Half' },
    rules: ['Full court, regular scoring: 2s, 3s, and 1 point for each free throw.', 'Two 20-minute halves, running clock.', 'Tied at the end: next basket wins.', 'Call your own fouls; shooting fouls are 1 free throw worth 2 (or 3 behind the arc).'] },
  { id: 'bown', sport: 'Basketball', name: 'Set your own rules', sizes: null, inc: [1, 2, 3], to: 21, by: 2, rules: [] },
  { id: 'horse', sport: 'Basketball', name: 'H-O-R-S-E', sizes: ['1v1', '2v2'], letters: 'HORSE', inc: [1],
    rules: ['Take turns. Call your shot (spot and style), then make it.', 'If you make it, the other side has to make the same shot.', 'Miss a copied shot and you get a letter.', 'Spell H-O-R-S-E and you lose.', 'On the scoreboard, tap “+ Letter” on the side that missed. The score is the letters you put on the other side.'] },
  { id: 'pig', sport: 'Basketball', name: 'P-I-G (quick)', sizes: ['1v1', '2v2'], letters: 'PIG', inc: [1],
    rules: ['Same as H-O-R-S-E, but only 3 letters: P-I-G.', 'Call your shot and make it; the other side has to copy it.', 'Miss a copied shot and you get a letter. Spell P-I-G and you lose.'] },
  { id: 'fh', sport: 'Flag football', name: '2 × 20-min halves', sizes: ['4v4', '5v5', '6v6', '7v7'], inc: [1, 2, 6], clock: { n: 2, len: 1200, unit: 'Half' },
    rules: ['Two 20-minute halves, running clock. Highest score wins.', 'Touchdown = 6. Then try for 1 point from 5 yards or 2 points from 12 yards. Safety = 2.', 'Start at your own 5-yard line. 4 downs to cross midfield, then 4 more to score.', 'Rushers start 7 yards back, or count “7 Mississippi” before rushing.', 'Flag pulled = play over. No tackling, blocking or guarding your flags.'] },
  { id: 'fnfl', sport: 'Flag football', name: 'NFL FLAG-style 5v5', sizes: ['5v5'], inc: [1, 2, 6], clock: { n: 2, len: 1200, unit: 'Half' },
    rules: ['Field about 70 × 25 yards with 10-yard end zones.', '3 downs to cross midfield, then 3 downs to score.', 'Quarterback has 7 seconds to throw and can’t run. Rushers start 7 yards back.', 'Touchdown = 6. Extra point: 1 from 5 yards or 2 from 12 yards. Safety = 2.', 'Two 20-minute halves. Flag pulled = play over. No contact.'] },
  { id: 'f7', sport: 'Flag football', name: '7v7 passing (no rush)', sizes: ['6v6', '7v7'], inc: [1, 2, 6], clock: { n: 2, len: 1200, unit: 'Half' },
    rules: ['Passing only: no rushing the quarterback and no handoffs.', 'Quarterback has 4 seconds to throw.', 'Start at the 40. 3 downs to get a first down at the 25 and the 10, then 3 downs to score.', 'Touchdown = 6. Extra point: 1 from the 3-yard line or 2 from the 10.', 'An interception returned for a score = 3. Two 20-minute halves, running clock.'] },
  { id: 'f28', sport: 'Flag football', name: 'First to 28', sizes: null, inc: [1, 2, 6], to: 28, by: 1,
    rules: ['No clock: first team to 28 points wins.', 'Touchdown = 6, then 1 point from 5 yards or 2 points from 12 yards.', '4 downs to score from midfield (or cross midfield, then 4 more if the field is long).', 'Rushers start 7 yards back or count “7 Mississippi”.', 'Flag pulled = play over. No contact.'] },
  { id: 'ftouch', sport: 'Flag football', name: 'Two-hand touch', sizes: null, inc: [1, 2, 6], to: 28, by: 1,
    rules: ['No flags needed: two hands on the ball carrier at the same time = down.', 'First to 28 wins. Touchdown = 6, then 1 or 2 points like flag.', '4 downs to score from midfield.', 'Count “5 Mississippi” before rushing the quarterback.', 'No tackling, pushing or shoving.'] },
  { id: 'f1v1', sport: 'Flag football', name: '1-on-1 flag pull', sizes: ['1v1'], inc: [1], to: 5, by: 1,
    rules: ['The runner starts with the ball 15 yards from the end zone; the defender starts 5 yards away facing them.', 'The runner tries to score without losing a flag. The defender tries to pull it.', 'Score = 1 point. Then switch: runner becomes defender.', 'Stay inside a 10-yard-wide lane. Stepping out = stopped.', 'First to 5 wins.'] },
  { id: 'fcatch', sport: 'Flag football', name: '1-on-1 routes (with a QB)', sizes: ['1v1'], inc: [1], to: 5, by: 1,
    rules: ['Bring a friend (or take turns) as the quarterback for both sides.', 'Receiver vs. defender from 20 yards out. 4 plays to score.', 'Touchdown = 1 point. Then switch sides.', 'Defender can’t touch the receiver before the ball is thrown.', 'First to 5 touchdowns wins.'] },
];
const OLD_RULES = { Basketball: 'Games to 21, win by 2 unless captains agree otherwise.', 'Flag football': 'Flag pulls end the play. No tackling. Captains confirm field size and scoring before kickoff.' };
const modesFor = (sport, fmt) => GAME_MODES.filter(m => m.sport === sport && (!m.sizes || m.sizes.includes(fmt)));
const modeById = id => GAME_MODES.find(m => m.id === id);
// "Set your own rules" (basketball, any size): scoring 1s & 2s or 2s & 3s, a score to play to and/or a time limit,
// saved on the game as custom { inc: 2|3, to: points or 0, min: minutes or 0 }.
const OWN_TO = [11, 15, 21, 0], OWN_MIN = [0, 5, 10, 15, 20, 30];
const ownRules = c => ({ inc: c?.inc === 2 ? 2 : 3, to: OWN_TO.includes(+c?.to) ? +c.to : c?.to === 0 ? 0 : 21, min: Math.max(0, Math.min(90, Math.round(+c?.min || 0))) });
function customMode(c) {
  c = ownRules(c); if (!c.to && !c.min) c.to = 21;
  const sc = c.inc === 2 ? '1s & 2s' : '2s & 3s', name = [sc, c.to ? 'to ' + c.to : '', c.min ? c.min + ' min' : ''].filter(Boolean).join(' · ');
  return { id: 'bown', sport: 'Basketball', name, inc: c.inc === 2 ? [1, 2] : [1, 2, 3], ...(c.to ? { to: c.to, by: c.min ? 1 : 2 } : {}), ...(c.min ? { clock: { n: 1, len: c.min * 60, unit: 'Game' } } : {}),
    rules: [c.inc === 2 ? 'Inside the 3-point line = 1 point. Behind the 3-point line = 2 points.' : 'Regular scoring: 2 points inside the arc, 3 points behind it (free throws are 1).',
      c.to && c.min ? `First to ${c.to} wins right away. If no one gets there, whoever is ahead after ${c.min} minutes wins.` : c.to ? `First to ${c.to} wins. You must win by 2.` : `${c.min}-minute game, running clock. Highest score at the end wins.`,
      ...(c.min ? ['Tied when time runs out: next basket wins.'] : []), 'Call your own fouls. The side fouled keeps the ball.'] };
}
// The full mode of a game, custom rules included (null if it has none).
const modeFull = g => g?.mode === 'bown' ? customMode(g.custom) : modeById(g?.mode);
function defaultMode(sport, fmt) {
  const pref = { Basketball: { '1v1': 'b11', '2v2': 'b21', '3v3': 'b21', '4v4': 'b15', '5v5': 'bq' }, 'Flag football': { '1v1': 'f1v1', '5v5': 'fnfl', '7v7': 'f7', '6v6': 'f7' } }[sport]?.[fmt];
  const list = modesFor(sport, fmt); return list.find(m => m.id === pref) || list[0] || null;
}
// The mode a game is played with, or a fill-in for older games (timed, like before).
const modeOf = g => modeFull(g) || (g.sport === 'Flag football' ? modeById('fh') : g.format === '1v1' ? null : modeById('bq')) || { id: '', sport: g.sport, name: '', inc: [1, 2, 3], clock: { n: 4, len: 600, unit: 'Quarter' }, rules: [] };
const rulesHTML = m => `<ul class="rules">${m.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`;
// Seasons and tournaments: what someone can organize.
const DIVISIONS = [
  { id: 'adult-hoops', label: 'Adult basketball', division: 'adult', sport: 'Basketball', format: '5v5' },
  { id: 'adult-flag', label: 'Adult flag football (7v7 and more)', division: 'adult', sport: 'Flag football', format: '7v7' },
  { id: 'youth-football', label: 'Youth tackle football (little league)', division: 'youth', sport: 'Football', format: '11v11' },
  { id: 'youth-hoops', label: 'Youth basketball (little league)', division: 'youth', sport: 'Basketball', format: '5v5' },
  { id: 'youth-flag', label: 'Youth flag football', division: 'youth', sport: 'Flag football', format: '7v7' }
];
const SCHOOL = ['In school', 'Out of school'];
const AGE_GROUPS = ['6U', '8U', '10U', '12U', '14U', 'High school'];
const divisionLabel = l => (l.division === 'youth' ? 'Youth ' + (l.sport === 'Football' ? 'tackle football' : l.sport.toLowerCase()) + (l.ageGroup ? ' · ' + l.ageGroup : '') : 'Adult ' + l.sport.toLowerCase()) + ' · ' + l.format;
// Player points: 100 for a win, plus 1 bonus point for every point your side scored.
const WIN_POINTS = 100;
const earnedFor = (score, won) => (won ? WIN_POINTS : 0) + Math.max(0, score | 0);
const earnedOf = (g, side) => g.final?.earned?.[side] ?? earnedFor(g.final?.[side], g.final?.winner === side);
// What one player scored and earned in a finished game (older results only have team totals).
const scoredBy = (g, uid, side) => g.final?.players?.[uid]?.scored ?? g.report?.players?.[uid] ?? g.final?.[side];
const earnedBy = (g, uid, side) => g.final?.players?.[uid]?.earned ?? earnedFor(scoredBy(g, uid, side), g.final?.winner === side);
const breakdown = (g, side, pts) => pts ? (g[side] || []).map(u => `${esc(nameOf(u))} ${pts[u] || 0}`).join(' · ') : '';
// Titles by player points: under 1,000 Rookie, 1,000–2,499 Contender, 2,500–4,999 Starter, 5,000–9,999 All-City,
// 10,000 and up Legend. The player in 1st place in their city (with points) is "Best in the City" instead.
// To change the levels later, edit the numbers here.
const TIERS = [['Rookie', 0], ['Contender', 1000], ['Starter', 2500], ['All-City', 5000], ['Legend', 10000]];
const photoOf = uid => uid === S.uid ? (S.mePhotoPreview || S.me?.photo || '') : (S.users[uid]?.photo || S.players?.find(p => p.id === uid)?.photo || '');
// Scratched-metal look for the player card: a fixed pattern of thin light and dark scratches, made once.
(() => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; let lines = '';
  for (let i = 0; i < 70; i++) { const x = rnd() * 400, y = rnd() * 220, a = (rnd() * 50 - 25 + (rnd() < .5 ? 0 : 180)) * Math.PI / 180, l = 10 + rnd() * 80, w = (rnd() * .9 + .3).toFixed(2), o = (rnd() * .35 + .08).toFixed(2), c = rnd() < .6 ? '255,255,255' : '0,0,0'; lines += `<line x1='${x.toFixed(0)}' y1='${y.toFixed(0)}' x2='${(x + Math.cos(a) * l).toFixed(0)}' y2='${(y + Math.sin(a) * l * .35).toFixed(0)}' stroke='rgba(${c},${o})' stroke-width='${w}' stroke-linecap='round'/>` }
  // Diamonds for the "Best in the World" card: two sets of sparkles and small gems that twinkle in turn.
  const sparks = () => { let d = "<defs><radialGradient id='w'><stop offset='0' stop-color='#fff'/><stop offset='1' stop-color='#fff' stop-opacity='0'/></radialGradient><linearGradient id='gm' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#fff'/><stop offset='.5' stop-color='#cfefff'/><stop offset='1' stop-color='#8fd2ff'/></linearGradient></defs>";
    for (let i = 0; i < 16; i++) { const x = rnd() * 400, y = rnd() * 220, k = 4 + rnd() * 11; d += `<circle cx='${x | 0}' cy='${y | 0}' r='${(k * 1.4) | 0}' fill='url(#w)' opacity='.55'/><path d='M${x} ${y - k} L${x + k * .18} ${y - k * .18} L${x + k} ${y} L${x + k * .18} ${y + k * .18} L${x} ${y + k} L${x - k * .18} ${y + k * .18} L${x - k} ${y} L${x - k * .18} ${y - k * .18}Z' fill='#fff'/>` }
    for (let i = 0; i < 20; i++) { const x = rnd() * 400, y = rnd() * 220, k = 2.5 + rnd() * 4; d += `<path d='M${x} ${y - k} L${x + k} ${y} L${x} ${y + k * 1.3} L${x - k} ${y}Z' fill='url(#gm)' stroke='#fff' stroke-width='.6'/>` }
    return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='400' height='220'>${d}</svg>`)}")` };
  document.documentElement.style.setProperty('--sparks-a', sparks()); document.documentElement.style.setProperty('--sparks-b', sparks());
  document.documentElement.style.setProperty('--scratch', `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='400' height='220'>${lines}</svg>`)}")`);
})();
const cityBest = () => { let top = null; (S.players || []).forEach(p => { if (ok(p.id) && (p.rp || 0) > 0 && (!top || (p.rp || 0) > (top.rp || 0))) top = p }); return top?.id || '' };
// Best in the World (#1 on all of NextMatch) beats Best in the City, which beats the points titles.
const tierOf = (rp, uid = '') => { let i = 0; TIERS.forEach((t, j) => { if (rp >= t[1]) i = j }); const t = { name: TIERS[i][0], min: TIERS[i][1], next: TIERS[i + 1] }; return !uid ? t : uid === S.worldBest ? { ...t, name: 'Best in the World', best: true, world: true } : uid === cityBest() ? { ...t, name: 'Best in the City', best: true } : t };
const WEEKLY = [{ id: 'footwork', t: 'Quick feet', d: '3 × 30s lateral line steps', fp: 50 }, { id: 'handles', t: 'Handle your game', d: '3 min of dribble drills', fp: 75 }, { id: 'mobility', t: 'Recovery reset', d: '5-minute mobility flow', fp: 40 }];
const TOURNAMENTS = [{ name: 'ATX Hoops Classic', sport: 'Basketball', format: '3v3', when: 'Nov 28', where: 'Austin', size: 16, art: 'ball' }, { name: 'Lone Star Flag Cup', sport: 'Flag football', format: '5v5', when: 'Dec 5', where: 'Austin', size: 12, art: 'football' }];
const AV = ['#c2410c', '#15803d', '#1d4ed8', '#7e22ce', '#b45309', '#0f766e', '#be123c', '#334155'];
// A player's round picture: their photo if they added one, otherwise their first initial.
const avatar = (n, cls = '', photo = '') => photo ? `<span class="avatar has-photo ${cls}"><img src="${esc(photo)}" alt="" loading="lazy" decoding="async"></span>` : `<span class="avatar ${cls}" style="--av:${AV[[...String(n || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length]}">${esc((String(n || '?').trim()[0] || '?').toUpperCase())}</span>`;
const sportTag = s => s === 'Basketball' ? 'HOOPS' : s === 'Football' ? 'TACKLE' : 'FLAG';
const sportCls = s => s === 'Basketball' ? 'sport-hoops' : 'sport-flag';
// What a post can be about: the two sports, or Lifestyle (anything off the court).
const POST_TOPICS = ['Basketball', 'Flag football', 'Lifestyle'];
const topicCls = s => s === 'Lifestyle' ? 'topic-life' : sportCls(s);
function startOfDay(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
function weekKey(d = new Date()) { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10) }
function dayLabel(d) { const diff = Math.round((startOfDay(d) - startOfDay()) / 864e5); return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: diff < 7 ? 'long' : 'short', month: 'short', day: 'numeric' }) }
const timeOf = d => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
function ago(d) { const s = (Date.now() - d) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : s < 604800 ? Math.floor(s / 86400) + 'd' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }
// Next-game countdown: days, hours, minutes and seconds, ticking every second.
function cdParts(when) {
  let s = Math.max(0, Math.floor((when - Date.now()) / 1000));
  const d = Math.floor(s / 86400); s %= 86400; const h = Math.floor(s / 3600); s %= 3600;
  return [[d, 'Days'], [h, 'Hrs'], [Math.floor(s / 60), 'Min'], [s % 60, 'Sec']];
}
const pad2 = n => String(n).padStart(2, '0');
function cdHTML(when) {
  if (when <= Date.now()) return '<b class="cd-now">Game time</b>';
  return `<div class="cd-units">${cdParts(when).map(([n, l]) => `<div><b>${pad2(n)}</b><small>${l}</small></div>`).join('')}</div><small class="cd-cap">to tip-off</small>`;
}
setInterval(() => document.querySelectorAll('.cd[data-when]').forEach(el => {
  const when = +el.dataset.when, live = when > Date.now();
  if (!live || !el.querySelector('.cd-units')) { el.innerHTML = cdHTML(when); if (!live) el.removeAttribute('data-when'); return }
  el.querySelectorAll('.cd-units b').forEach((b, i) => { const v = pad2(cdParts(when)[i][0]); if (b.textContent !== v) b.textContent = v });
}), 1000);

/* ================= App themes ("App theme" in Settings) ================= */
// Each player picks a look for the app on their phone (saved on this device). Winter Ice is the built-in look
// (the "Winter theme" block in styles.css). Every other look is a small set of colors, fonts and card styles
// put into one <style> tag at the end of the page. To add a look, add an entry here.
// sw: three colors for the swatch in the picker. font: Google Fonts families. top/topInk: the top bar.
const LOOKS = [
  { id: 'winter', name: 'Winter Ice', group: 'Colors', sw: ['#f2f8fc', '#1672b6', '#5ab8ec'], top: '#fbfdff' },
  { id: 'night', name: 'Night Court', group: 'Colors', sw: ['#0b0f14', '#ff7a1a', '#151b23'], dark: 1,
    v: '--bg:#0b0f14;--surface:#151b23;--surface-2:#1f2731;--line:#2b3542;--ink:#eef3f7;--muted:#8d9aa8;--brand:#ff7a1a;--brand-ink:#1a0d05;--hoops:#ff7a1a;--flag:#34d399;--gold:#f5b93a',
    bg: 'radial-gradient(900px 420px at 50% -80px,#ff7a1a33,transparent 70%),radial-gradient(600px 400px at 100% 100%,#1d4ed822,transparent 70%),#0b0f14', top: '#0f141b', ticket: 'linear-gradient(135deg,#c2410c,#ff7a1a 60%,#ffb35c)', tab: '#151b23' },
  { id: 'hardwood', name: 'Hardwood', group: 'Colors', sw: ['#f3dcba', '#c2410c', '#7c2d12'],
    v: '--bg:#f5e6cf;--surface:#fffaf3;--surface-2:#f2e1c8;--line:#e5cfae;--ink:#2b1a0c;--muted:#7a5c3e;--brand:#c2410c;--brand-ink:#fff;--hoops:#c2410c;--flag:#15803d;--gold:#a16207',
    bg: 'repeating-linear-gradient(90deg,#0000 0 118px,#8a5a2b22 118px 120px),repeating-linear-gradient(0deg,#fff0 0 22px,#ffffff33 22px 23px),linear-gradient(180deg,#f3dcba,#e9c99b)', top: '#fff7ec', ticket: 'linear-gradient(135deg,#7c2d12,#c2410c 55%,#f59e0b)', tab: '#fffaf3' },
  { id: 'turf', name: 'Turf Field', group: 'Colors', sw: ['#e7f3e8', '#15803d', '#4ade80'],
    v: '--bg:#e7f3e8;--surface:#ffffff;--surface-2:#dcefdf;--line:#c4e2c9;--ink:#0f2a17;--muted:#4b6b54;--brand:#15803d;--brand-ink:#fff;--hoops:#15803d;--flag:#15803d;--gold:#a16207',
    bg: 'repeating-linear-gradient(180deg,#d6ecd9 0 70px,#e6f4e8 70px 140px)', top: '#f6fbf6', ticket: 'linear-gradient(135deg,#14532d,#16a34a 60%,#4ade80)', tab: '#ffffff' },
  { id: 'gold', name: 'Black & Gold', group: 'Colors', sw: ['#0a0a0a', '#d4a017', '#f0c94a'], dark: 1,
    v: '--bg:#0a0a0a;--surface:#151412;--surface-2:#201e1a;--line:#353026;--ink:#f6f1e4;--muted:#a89f8c;--brand:#d4a017;--brand-ink:#1a1200;--hoops:#d4a017;--flag:#d4a017;--gold:#f0c94a',
    bg: 'radial-gradient(900px 420px at 50% -100px,#d4a01726,transparent 70%),#0a0a0a', top: '#0f0e0c', ticket: 'linear-gradient(135deg,#1a1405,#7a5a0b 45%,#f0c94a)', tab: '#151412' },
  { id: 'streetball', name: 'Streetball Retro', group: 'Colors', sw: ['#f5f1ff', '#7c3aed', '#db2777'],
    v: '--bg:#f5f1ff;--surface:#ffffff;--surface-2:#ede6ff;--line:#ddd2ff;--ink:#1d1238;--muted:#6a5f8a;--brand:#7c3aed;--brand-ink:#fff;--hoops:#7c3aed;--flag:#0891b2;--gold:#c2410c',
    bg: 'radial-gradient(500px 360px at 0% 10%,#c4b5fd66,transparent 70%),radial-gradient(500px 400px at 100% 40%,#67e8f966,transparent 70%),radial-gradient(500px 400px at 20% 100%,#f9a8d455,transparent 70%),#f5f1ff', top: '#ffffff', ticket: 'linear-gradient(135deg,#7c3aed,#db2777 55%,#f59e0b)', tab: '#ffffff' },
  { id: 'sunset', name: 'Sunset Court', group: 'Colors', sw: ['#ffb38a', '#ea580c', '#7e22ce'], font: 'family=Anton&family=DM+Sans:wght@400;500;600;700',
    v: "--bg:#fff3ea;--surface:#ffffff;--surface-2:#ffe7d6;--line:#ffd3b5;--ink:#3b0d0c;--muted:#8a4b3c;--brand:#ea580c;--brand-ink:#fff;--hoops:#ea580c;--flag:#db2777;--gold:#b45309;--display:Anton,sans-serif;--body:'DM Sans',sans-serif;--r:20px",
    bg: 'linear-gradient(180deg,#ffb38a 0,#ffd9c2 220px,#fff3ea 520px)', top: '#ffb38a', ticket: 'linear-gradient(160deg,#f97316,#db2777 60%,#7e22ce)', tab: '#ffffff',
    css: '.card:not(.metal),.post,.game{border:0!important;box-shadow:0 10px 30px #ea580c22!important}' },
  { id: 'neon', name: 'Neon Arcade', group: 'Styles', sw: ['#07060f', '#22d3ee', '#a21caf'], dark: 1, font: 'family=Russo+One&family=Chakra+Petch:wght@400;500;600;700',
    v: "--bg:#07060f;--surface:#0f0d1f;--surface-2:#191630;--line:#2b2550;--ink:#eef0ff;--muted:#9a96c8;--brand:#22d3ee;--brand-ink:#05121a;--hoops:#22d3ee;--flag:#f0abfc;--gold:#facc15;--display:'Russo One',sans-serif;--body:'Chakra Petch',sans-serif;--r:6px",
    bg: 'radial-gradient(700px 400px at 0 0,#a21caf40,transparent 70%),radial-gradient(700px 500px at 100% 30%,#0891b240,transparent 70%),#07060f', top: '#07060f', ticket: 'linear-gradient(135deg,#1e1b4b,#581c87)', tab: '#0f0d1f',
    css: '.ticket{box-shadow:0 0 0 1px #22d3ee88,0 0 24px #22d3ee55!important}.card:not(.metal),.post,.game{border-color:#22d3ee44!important;box-shadow:0 0 18px #a21caf33!important}.tabbar{border-color:#22d3ee66!important;box-shadow:0 0 22px #22d3ee44!important}.greet h1{text-shadow:0 0 12px #22d3ee88}' },
  { id: 'poster', name: 'Bold Poster', group: 'Styles', sw: ['#fffbea', '#111111', '#ff5a36'], font: 'family=Archivo+Black&family=Space+Grotesk:wght@400;500;600;700',
    v: "--bg:#fffbea;--surface:#ffffff;--surface-2:#fff3c4;--line:#111;--ink:#111;--muted:#444;--brand:#111;--brand-ink:#ffe14d;--hoops:#111;--flag:#111;--gold:#111;--display:'Archivo Black',sans-serif;--body:'Space Grotesk',sans-serif;--r:0px",
    bg: '#fffbea', top: '#ffe14d', ticket: '#ff5a36', tab: '#ffffff',
    css: '.topbar{border-bottom:3px solid #111!important}.ticket{border:3px solid #111!important;box-shadow:8px 8px 0 #111!important}.card:not(.metal),.post,.game{border:3px solid #111!important;box-shadow:6px 6px 0 #111!important}.card.metal{border:3px solid #111!important;box-shadow:6px 6px 0 #111!important}.tabbar{border:3px solid #111!important;box-shadow:5px 5px 0 #111!important;border-radius:0!important}.tab{border-radius:0!important}.btn,.city{border-radius:0!important}' },
  { id: 'glass', name: 'Frosted Glass', group: 'Styles', sw: ['#4f46e5', '#db2777', '#ffffff'], dark: 1, font: 'family=Poppins:wght@400;500;600;700;800',
    v: '--bg:#3b2a8f;--surface:rgba(255,255,255,.12);--surface-2:rgba(255,255,255,.1);--line:rgba(255,255,255,.22);--ink:#fff;--muted:rgba(255,255,255,.75);--brand:#c7d2fe;--brand-ink:#1e1b4b;--hoops:#c7d2fe;--flag:#5eead4;--gold:#fde68a;--display:Poppins,sans-serif;--body:Poppins,sans-serif;--r:24px',
    bg: 'linear-gradient(160deg,#4f46e5,#7c3aed 45%,#db2777)', top: 'rgba(30,20,90,.55)', ticket: 'rgba(255,255,255,.16)', tab: 'rgba(40,25,110,.7)',
    css: '.ticket{border:1px solid rgba(255,255,255,.35)}.card:not(.metal),.post,.game{background:rgba(255,255,255,.14)!important;border:1px solid rgba(255,255,255,.3)!important}.sheet,.spage,.chat-page,.rc-sheet{background:#2e2370!important}.greet h1{font-weight:800;letter-spacing:-1px;text-transform:none}' },
  { id: 'varsity', name: 'Varsity Jersey', group: 'Styles', sw: ['#0b1f3a', '#b91c1c', '#f4f1ea'], font: 'family=Graduate&family=Barlow:wght@400;500;600;700',
    v: '--bg:#f4f1ea;--surface:#ffffff;--surface-2:#ece6da;--line:#d8cfbf;--ink:#0b1f3a;--muted:#5b6475;--brand:#b91c1c;--brand-ink:#fff;--hoops:#b91c1c;--flag:#0b1f3a;--gold:#b45309;--display:Graduate,serif;--body:Barlow,sans-serif;--r:8px',
    bg: 'repeating-linear-gradient(135deg,#f4f1ea 0 26px,#efe9dd 26px 52px)', top: '#0b1f3a', topInk: 1, ticket: 'repeating-linear-gradient(90deg,#0b1f3a 0 70%,#b91c1c 70% 74%,#0b1f3a 74% 78%,#b91c1c 78% 82%,#0b1f3a 82%)', tab: '#0b1f3a', tabInk: 1,
    css: '.card:not(.metal),.post,.game{border:2px solid #0b1f3a!important}.tabbar{border-color:#b91c1c!important}' },
  { id: 'gymprint', name: 'Gym Print', group: 'Styles', sw: ['#f6f5f1', '#0d0d0d', '#ec6a2c'], font: 'family=Anton&family=Inter:wght@400;500;600;700;800&family=Space+Mono:wght@400;700',
    v: "--bg:#f6f5f1;--surface:#ffffff;--surface-2:#eceae4;--line:#e0ddd5;--ink:#0d0d0d;--muted:#6b6a66;--brand:#ec6a2c;--brand-ink:#0d0d0d;--hoops:#ec6a2c;--flag:#0d0d0d;--gold:#b8860b;--display:Anton,sans-serif;--body:Inter,sans-serif;--r:22px",
    bg: '#f6f5f1', top: '#f6f5f1', ticket: 'linear-gradient(180deg,#1a1a1a,#0d0d0d)', tab: '#0d0d0d', tabInk: 1,
    css: ".topbar{border:0!important}.greet h1,.ticket h2{text-transform:uppercase;letter-spacing:-.5px;line-height:.92;font-size:clamp(34px,10vw,52px)}.card:not(.metal),.post,.game{border:0!important;box-shadow:none!important}.btn{text-transform:uppercase;letter-spacing:2.5px;font-family:'Space Mono',monospace;font-size:13px}.btn-primary{background:#ec6a2c;color:#0d0d0d}.label,.eyebrow,.chip,.seg button{font-family:'Space Mono',monospace;letter-spacing:1.5px;text-transform:uppercase}.ticket{border-radius:28px!important;color:#fff}.ticket .btn[style*=background],.ticket .btn-light{color:#0d0d0d!important}" },
  { id: 'minimal', name: 'Clean Minimal', group: 'Styles', sw: ['#ffffff', '#0a0a0a', '#f4f4f5'], font: 'family=Manrope:wght@400;500;600;700;800',
    v: '--bg:#ffffff;--surface:#f6f6f7;--surface-2:#efeff1;--line:#e6e6e9;--ink:#0a0a0a;--muted:#71717a;--brand:#0a0a0a;--brand-ink:#fff;--hoops:#0a0a0a;--flag:#0a0a0a;--gold:#0a0a0a;--display:Manrope,sans-serif;--body:Manrope,sans-serif;--r:20px',
    bg: '#ffffff', top: '#ffffff', ticket: '#0a0a0a', tab: '#0a0a0a', tabInk: 1,
    css: '.topbar{border:0!important}.card:not(.metal),.post,.game{border:0!important;box-shadow:none!important}.greet h1,.ticket h2{text-transform:none;letter-spacing:-1.5px;font-weight:800}' },
  { id: 'consoleblue', name: 'Console Blue', group: 'Gaming', sw: ['#00174d', '#0070d1', '#ffffff'], dark: 1, font: 'family=Exo+2:ital,wght@0,400;0,600;0,800;1,800',
    v: "--bg:#00174d;--surface:#06265e;--surface-2:#0b3274;--line:#1b4a95;--ink:#ffffff;--muted:#a9c3ee;--brand:#2f9bff;--brand-ink:#00174d;--hoops:#2f9bff;--flag:#4fd1c5;--gold:#ffd166;--display:'Exo 2',sans-serif;--body:'Exo 2',sans-serif;--r:12px",
    bg: 'radial-gradient(900px 500px at 80% -100px,#0070d155,transparent 70%),radial-gradient(800px 500px at 0 110%,#2f9bff33,transparent 70%),linear-gradient(180deg,#00174d,#002a7a)', top: '#001440', ticket: 'linear-gradient(135deg,#003791,#0070d1 60%,#36a3ff)', tab: '#06265e',
    css: '.greet h1{font-style:italic;font-weight:800}.tabbar{box-shadow:0 0 24px #2f9bff44!important}' },
  { id: 'consolegreen', name: 'Console Green', group: 'Gaming', sw: ['#0b0b0b', '#107c10', '#3dd63d'], dark: 1, font: 'family=Titillium+Web:wght@400;600;700;900',
    v: "--bg:#0b0b0b;--surface:#161616;--surface-2:#202020;--line:#2c2c2c;--ink:#f2f2f2;--muted:#9a9a9a;--brand:#3dd63d;--brand-ink:#041a04;--hoops:#3dd63d;--flag:#3dd63d;--gold:#e5c84a;--display:'Titillium Web',sans-serif;--body:'Titillium Web',sans-serif;--r:4px",
    bg: 'radial-gradient(800px 420px at 50% -120px,#107c1044,transparent 70%),#0b0b0b', top: '#101010', ticket: 'linear-gradient(135deg,#0a3d0a,#107c10 55%,#3dd63d)', tab: '#161616',
    css: '.greet h1{font-weight:900;letter-spacing:.5px}.tabbar{border-color:#107c10!important;box-shadow:0 0 22px #3dd63d33!important}.card:not(.metal),.post,.game{border-left:3px solid #107c10!important}' },
  { id: 'miami', name: 'Miami Nights', group: 'Gaming', sw: ['#1a0b2e', '#ff4fa3', '#ffb347'], dark: 1, font: 'family=Bungee&family=Rubik:wght@400;500;700;800',
    v: "--bg:#1a0b2e;--surface:rgba(32,14,58,.88);--surface-2:rgba(60,24,96,.7);--line:rgba(255,79,163,.28);--ink:#fff5fb;--muted:#e3b6d4;--brand:#ff4fa3;--brand-ink:#22051a;--hoops:#ff4fa3;--flag:#22d3ee;--gold:#ffb347;--display:Bungee,sans-serif;--body:Rubik,sans-serif;--r:16px",
    bg: 'linear-gradient(180deg,#1a0b2e 0,#3a0f5c 35%,#8a1d6b 62%,#ff4f8b 82%,#ffb347 100%)', top: '#1a0b2e', ticket: 'linear-gradient(120deg,#ff4fa3,#a855f7 45%,#22d3ee)', tab: 'rgba(26,11,46,.92)',
    css: '.greet h1{background:linear-gradient(90deg,#ff4fa3,#ffb347);-webkit-background-clip:text;background-clip:text;color:transparent}.greet h1 *{color:transparent}.tabbar{border-color:#ff4fa366!important;box-shadow:0 0 26px #ff4fa355!important}.sheet,.spage,.chat-page,.rc-sheet{background:#1f0d36!important}' },
];
const lookCSS = t => `html:root:not(#nm){${t.v};${t.dark ? 'color-scheme:dark' : 'color-scheme:light'}}
body{background:${t.bg}!important;background-attachment:fixed!important}
.topbar,body::before{background:${t.top}!important}
${t.topInk ? '.topbar{--ink:#fff;--muted:#cbd5e1;--surface:rgba(255,255,255,.12);--surface-2:rgba(255,255,255,.14);--line:rgba(255,255,255,.25)}.topbar .wordmark,.topbar .city,.topbar .icon-btn{color:#fff!important}.topbar .wordmark small{color:#cbd5e1!important}' : ''}
.ticket,.onb{background:${t.ticket}!important}
.tabbar{background:${t.tab}!important}
${t.tabInk ? '.tabbar{--ink:#fff;--muted:#a1a1aa;--surface-2:rgba(255,255,255,.14)}' : ''}
.snow{display:none!important}
${t.css || ''}`;
function applyLook(id) {
  const t = LOOKS.find(x => x.id === id) || LOOKS[0];
  let st = document.getElementById('look-css'); if (!st) { st = document.createElement('style'); st.id = 'look-css'; document.head.appendChild(st) }
  st.textContent = t.id === 'winter' ? '' : lookCSS(t);
  if (t.font && !document.querySelector(`link[data-look="${t.id}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.look = t.id; l.href = `https://fonts.googleapis.com/css2?${t.font}&display=swap`; document.head.appendChild(l) }
  document.documentElement.dataset.look = t.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.top || '#f2f8fc');
  if (NATIVE) { const h = (t.top || '#f2f8fc').replace('#', ''), v = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16), lum = ((v >> 16) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 1000; cap('StatusBar', 'setStyle', { style: lum > 140 ? 'LIGHT' : 'DARK' }).catch(() => { }) }
  // Also keep the finished look on the phone, so index.html can paint it before the app loads (no flash of
  // the default winter look at start-up).
  try { localStorage.setItem('nm-look', t.id); localStorage.setItem('nm-look-cache', JSON.stringify({ id: t.id, css: st.textContent, font: t.font ? `https://fonts.googleapis.com/css2?${t.font}&display=swap` : '', top: t.top || '#f2f8fc' })) } catch { }
}
// A saved look that's no longer offered (Retro Handheld was removed) falls back to the default.
// Black & Gold was everyone's look for a while; bring those phones back to winter once (a later pick of Black & Gold sticks).
try { if (localStorage.getItem('nm-look-v') !== '2') { if (localStorage.getItem('nm-look') === 'gold') { localStorage.removeItem('nm-look'); localStorage.removeItem('nm-look-cache') } localStorage.setItem('nm-look-v', '2') } } catch { }
const currentLook = () => { try { const id = localStorage.getItem('nm-look'); return LOOKS.some(x => x.id === id) ? id : 'winter' } catch { return 'winter' } };
applyLook(currentLook());
// Picker: every look as a little preview card, grouped. Tapping one switches the app right away.
const lookMini = t => { const tk = t.ticket || 'linear-gradient(135deg,#0d5a92,#2b8fd2 60%,#5ab8ec)', bgc = t.bg || 'radial-gradient(400px 200px at 50% -60px,#d6ecfa,transparent 70%),#f2f8fc'; return `<span class="lk-mini" style="background:${bgc}"><i class="lk-top" style="background:${t.top}"></i><i class="lk-tk" style="background:${tk}"></i><i class="lk-card" style="background:${(t.v || '').match(/--surface:([^;]+)/)?.[1] || '#fff'}"></i><i class="lk-tab" style="background:${t.tab || '#fff'}"><b style="background:${t.sw[1]}"></b></i></span>` };
// Settings → Notifications: one switch per group (notif.{key} on the user; missing = on) and quiet hours.
const NOTIF_GROUPS = [
  ['games', 'Games near you', 'New open games in your city, games that need players, weekly games you play, rec centers you follow'],
  ['friends', 'Friends', 'Friend requests, and when friends post or join a game'],
  ['courts', 'Courts', 'New courts in your city, players at a court you starred'],
  ['ranks', 'Points and rankings', 'Moving up, close to a new title or golden ticket, Player of the week race, your weekly recap'],
  ['teams', 'Teams and tournaments', 'Your team, brackets and schedules, last call to sign up'],
  ['feed', 'Feed', 'Likes, comments, tags and shares on your posts'],
];
const notifOn = k => (S.me?.notif || {})[k] !== false;
const notifSummary = () => { const off = NOTIF_GROUPS.filter(([k]) => !notifOn(k)).length; return (off ? `${NOTIF_GROUPS.length - off} of ${NOTIF_GROUPS.length} on` : 'All on') + (notifOn('quiet') ? ' · quiet 11:30 PM to 6:30 AM' : '') };
function openNotifSettings() {
  const row = ([k, t, d]) => `<label class="setrow nf-switch"><div><strong>${t}</strong><small>${d}</small></div><input type="checkbox" class="switch" data-nk="${k}" ${notifOn(k) ? 'checked' : ''}></label>`;
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="openSettings()">‹</button><div><div class="label">Settings</div><h2>Notifications</h2></div></div>
  <p class="pg-sub">Pick what NextMatch tells you about. Your own games (reminders, changes, scores to confirm) and messages always come through.</p>
  ${NOTIF_GROUPS.map(row).join('')}
  <div class="pg-h" style="margin-top:16px">Quiet hours</div>${row(['quiet', 'No alerts 11:30 PM to 6:30 AM', 'They wait in your notifications instead. Alerts about your own game soon still come through.'])}
  <p class="muted" style="margin-top:12px">Games near you: at most 3 alerts a day, so a busy city doesn’t flood your phone.</p>
  <div class="actions"><button class="btn btn-ghost" onclick="enablePush()">Turn on phone alerts</button></div>`, 'notifset');
  $('#sheetbody').onchange = async e => { const c = e.target.closest('[data-nk]'); if (!c) return;
    const notif = { ...(S.me.notif || {}), [c.dataset.nk]: c.checked }; S.me.notif = notif;
    try { await updateDoc(doc(db, 'users', S.uid), { notif }); toast(c.checked ? 'On.' : 'Off.') } catch (x) { console.error(x); toast('Couldn’t save. Try again.'); c.checked = !c.checked } };
}
// Settings → Widgets: what they look like and how to add them (the widgets themselves are in the iPhone app).
function openWidgetsHelp() {
  const now = Date.now(), next = S.myGames.filter(g => g.status === 'open' && toDate(g.when) > now).sort((a, b) => toDate(a.when) - toDate(b.when))[0];
  const open = S.games.filter(g => g.status === 'open' && !g.leagueId && toDate(g.when) > now && !(g.players || []).includes(S.uid)).sort((a, b) => toDate(a.when) - toDate(b.when)).slice(0, 2);
  const em = g => g.sport === 'Flag football' ? '🏈' : '🏀', when = g => `${dayLabel(toDate(g.when))} ${timeOf(toDate(g.when))}`;
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="openSettings()">‹</button><div><div class="label">Settings</div><h2>Widgets</h2></div></div>
  <p class="pg-sub">Put NextMatch on your iPhone home screen and lock screen. They update by themselves.</p>
  <div class="wg-demo"><div class="wg sm"><small>NEXT GAME</small>${next ? `<b>${em(next)} ${esc(next.format)}</b><span>${esc(when(next))}</span><span class="mut">${esc(next.venue)}</span>` : '<b>No game yet</b><span class="mut">Tap to find one</span>'}</div>
  <div class="wg sm"><small>OPEN GAMES · ${esc(myCity().split(',')[0].toUpperCase())}</small>${open.map(g => `<span><b>${em(g)} ${esc(g.format)}</b> · ${esc(when(g))}</span><span class="mut">${esc(g.venue)}</span>`).join('') || '<span class="mut">No open games right now</span>'}</div></div>
  <div class="wg lock"><small>${next ? `${em(next)} NEXT GAME · ${esc(next.format)}` : 'NEXTMATCH'}</small><b>${next ? esc(when(next)) : 'No game yet'}</b><span>${next ? esc(next.venue) : 'Tap to find one'}</span></div>
  <ol class="wg-steps"><li><b>Home screen:</b> press and hold an empty spot until the apps wiggle, tap <b>Edit</b> → <b>Add Widget</b>, search <b>NextMatch</b>, pick <b>Next game</b> or <b>Open games</b>, then <b>Add Widget</b>.</li>
  <li><b>Lock screen:</b> press and hold the lock screen, tap <b>Customize</b> → <b>Lock Screen</b>, tap the box under the clock, pick <b>NextMatch</b>.</li>
  <li>Open NextMatch once after signing in so the widget knows it’s you.</li></ol>`, 'widgets');
}
// ★ a court: you hear when a crowd is there (favPlaces on the user, up to 20).
async function toggleFavPlace(pid) {
  const fav = new Set(S.me.favPlaces || []), on = !fav.has(pid);
  if (on && fav.size >= 20) return toast('You can star up to 20 courts.');
  on ? fav.add(pid) : fav.delete(pid); S.me.favPlaces = [...fav];
  try { await updateDoc(doc(db, 'users', S.uid), { favPlaces: on ? arrayUnion(pid) : arrayRemove(pid) }); toast(on ? 'Starred. We’ll tell you when players are there.' : 'Unstarred.') } catch (e) { console.error(e); toast('Couldn’t save. Try again.') }
  const b = document.querySelector(`[data-fav="${pid}"]`); if (b) { b.classList.toggle('on', on); b.textContent = on ? '★ Starred' : '☆ Star' }
}
function openThemes() {
  const cur = currentLook(), mini = t => { const tk = t.ticket || 'linear-gradient(135deg,#0d5a92,#2b8fd2 60%,#5ab8ec)', bgc = t.bg || 'radial-gradient(400px 200px at 50% -60px,#d6ecfa,transparent 70%),#f2f8fc'; return `<span class="lk-mini" style="background:${bgc}"><i class="lk-top" style="background:${t.top}"></i><i class="lk-tk" style="background:${tk}"></i><i class="lk-card" style="background:${(t.v || '').match(/--surface:([^;]+)/)?.[1] || '#fff'}"></i><i class="lk-tab" style="background:${t.tab || '#fff'}"><b style="background:${t.sw[1]}"></b></i></span>` };
  const group = g => `<div class="pg-h" style="margin-top:16px">${g}</div><div class="lk-grid">${LOOKS.filter(t => t.group === g).map(t => `<button class="lk ${t.id === cur ? 'on' : ''}" aria-pressed="${t.id === cur}" data-look="${t.id}">${mini(t)}<span class="lk-name">${t.id === cur ? '✓ ' : ''}${esc(t.name)}</span></button>`).join('')}</div>`;
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="openSettings()">‹</button><div><div class="label">Settings</div><h2>App theme</h2></div></div><p class="pg-sub">Pick how NextMatch looks on this phone. It changes right away, and you can switch any time.</p>${['Colors', 'Styles', 'Gaming'].map(group).join('')}<div style="height:30px"></div>`, 'postgame');
  $('#sheetbody').onclick = e => { const b = e.target.closest('button[data-look]'); if (!b) return; applyLook(b.dataset.look); render();
    // Mark the new pick in place (no redraw of the page, so it doesn't jump or slide).
    $('#sheetbody').querySelectorAll('button[data-look]').forEach(x => { const on = x === b, nm = x.querySelector('.lk-name'); x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); if (nm) nm.textContent = (on ? '✓ ' : '') + LOOKS.find(t => t.id === x.dataset.look).name });
    toast(LOOKS.find(x => x.id === b.dataset.look).name + ' is on.') };
}
/* Falling snow behind the app and on the sign-in screen (FEATURES.winter). */
function addSnow(parent, n) {
  const box = document.createElement('div'); box.className = 'snow'; box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < n; i++) {
    const flake = i % 5 < 2, f = document.createElement('i'), size = flake ? 12 + Math.random() * 12 : 5 + Math.random() * 8, dur = (flake ? 13 : 9) + Math.random() * 12;
    // About 2 in 5 are ❄ snowflake shapes (text style, so they take the theme color); the rest are soft round flakes.
    if (flake) { f.className = 'flake'; f.textContent = '\u2744\uFE0E' }
    f.style.cssText = `font-size:${size.toFixed(0)}px;left:${Math.random() * 100}%;width:${size}px;height:${size}px;opacity:${(0.55 + Math.random() * 0.45).toFixed(2)};animation-duration:${dur.toFixed(1)}s,${(3 + Math.random() * 4).toFixed(1)}s;animation-delay:-${(Math.random() * dur).toFixed(1)}s,-${(Math.random() * 4).toFixed(1)}s;--y:${Math.random() * 100}vh`;
    box.appendChild(f);
  }
  parent.prepend(box);
}
if (FEATURES.winter) { addSnow(document.body, innerWidth < 700 ? 34 : 60); addSnow(document.getElementById('gate'), 40) }

/* ================= State ================= */
const S = {
  uid: null, me: null, tab: 'today', play: 'games', feed: 'all', sport: 'All', fmt: 'All',
  games: [], posts: [], players: [], convos: [], paywall: false, myCode: '', following: new Set(), followers: new Set(), friendCount: {}, postCache: {}, workouts: [],
  thread: null, msgs: [], profile: null, users: {}, profilePosts: {}, loaded: {},
  runs: [], myRuns: [], myGames: [], challenges: [], tinbox: [], teamInbox: {}, inboxAs: null, chat: null, places: [], placeCache: {}, covers: {}, coverPreview: null, mePhotoPreview: null, world: {}, leagues: [], staffLeagues: [], leagueCache: {}, leagueStats: {}, leagueStand: {}, leagueGames: {}, leagueEntries: {}, kidsByTeam: {}, myKids: [], seasonsFilter: 'all', rankScope: 'city', rankPeriod: 'all', rankSport: 'all', teams: [], myTeams: [], notifs: [], blocked: new Set(), team: null, teamMsgs: [], teamReqs: [], myReq: {}, gameCache: {}, teamCache: {}
};
let subs = [], citySubs = [], threadSub = null, commentSub = null, teamSubs = [], sheetSub = null, worldSubs = {}, leagueSubs = {}, pageSubs = [];
const unsubAll = () => { [...subs, ...citySubs, ...teamSubs, ...pageSubs, ...Object.values(worldSubs), ...Object.values(leagueSubs).flat()].forEach(u => u()); worldSubs = {}; leagueSubs = {}; pageSubs = []; S.world = {}; S.leagueStats = {}; S.leagueStand = {}; S.leagueGames = {}; subs = []; citySubs = []; teamSubs = []; threadSub?.(); threadSub = null; sheetSub?.(); sheetSub = null };
const myName = () => S.me?.name || 'Player';
const myCity = () => S.me?.city || 'Austin, TX';

/* ───────── Seasons: Winter (Dec–Feb), Spring (Mar–May), Summer (Jun–Aug), Fall (Sep–Nov) ───────── */
function seasonOf(d = new Date()) {
  const m = d.getMonth(), y = d.getFullYear(), yy = n => String(n).slice(2);
  if (m === 11 || m < 2) { const start = m === 11 ? y : y - 1; return { key: `${start}-winter`, label: `Winter ${start}–${yy(start + 1)}`, start: new Date(start, 11, 1), end: new Date(start + 1, 2, 1) } }
  const name = m < 5 ? 'spring' : m < 8 ? 'summer' : 'fall', sm = { spring: 2, summer: 5, fall: 8 }[name];
  return { key: `${y}-${name}`, label: `${name[0].toUpperCase() + name.slice(1)} ${y}`, start: new Date(y, sm, 1), end: new Date(y, sm + 3, 1) };
}
const SEASON = seasonOf();
// A player's points and record for "this season" or "all-time".
// Points for a ranking: all-time or this season, all sports or one (sp / ssp are kept by the server per sport).
const SPK = { Basketball: 'b', 'Flag football': 'f' };
function statsFor(p, period, sport = 'all') {
  const total = period === 'season'
    ? (p.seasonKey === SEASON.key ? { rp: p.seasonRp || 0, w: p.seasonWins || 0, l: p.seasonLosses || 0 } : { rp: 0, w: 0, l: 0 })
    : { rp: p.rp || 0, w: p.wins || 0, l: p.losses || 0 };
  const k = SPK[sport]; if (!k) return total;
  // Before the server has sorted someone's games by sport: a one-sport player's points are all in that sport.
  if (!p.sp) return (p.sports || []).length === 1 && p.sports[0] === sport ? total : { rp: 0, w: 0, l: 0 };
  const x = period === 'season' ? (p.ssp?.key === SEASON.key ? p.ssp[k] : null) : p.sp[k];
  return { rp: x?.rp || 0, w: x?.w || 0, l: x?.l || 0 };
}

/* ───────── Finding a city (every U.S. city and town, stored as "Austin, TX") ───────── */
const STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
let CITY_LIST = null, cityLoad = null;
// The list is big, so it's only downloaded the first time someone looks for a city.
function loadCities() {
  if (CITY_LIST) return Promise.resolve(CITY_LIST);
  return cityLoad ??= import('./us-cities.js').then(m => {
    CITY_LIST = m.default.split('\n').map(line => {
      const [name, st, pop, lat, lng] = line.split('|'), label = `${name}, ${st}`;
      return { name: label, city: name, st, pop: +pop || 0, lat: +lat, lng: +lng, key: norm(`${name} ${st}`), long: norm(`${name} ${STATE_NAMES[st] || ''}`) };
    }).filter(c => !CITY_FILTER || CITY_FILTER.has(c.name));
    return CITY_LIST;
  }).catch(e => { cityLoad = null; throw e });
}
const CITY_FILTER = Array.isArray(CITIES) && CITIES.length ? new Set(CITIES) : null;
// Exact stored name from whatever someone typed ("austin tx", "Austin, Texas" → "Austin, TX").
async function cityName(typed) {
  const list = await loadCities(), k = norm(typed); if (!k) return null;
  return (list.find(c => c.key === k || c.long === k) || list.find(c => norm(c.city) === k))?.name || null;
}
// Matches by start of name, then start of any word, then anywhere; bigger places first.
function findCities(q, n = 40) {
  const k = norm(q); if (!k || !CITY_LIST) return [];
  const a = [], b = [], c = [];
  for (const x of CITY_LIST) {
    if (x.key.startsWith(k) || x.long.startsWith(k)) a.push(x);
    else if (x.key.split(' ').some(w => w.startsWith(k))) b.push(x);
    else if (k.length > 2 && x.key.includes(k)) c.push(x);
    if (a.length >= n) break;
  }
  return [...a, ...b, ...c].slice(0, n);
}
function nearestCity(lat, lng) {
  let best = null, d = Infinity;
  for (const x of CITY_LIST || []) { const dy = x.lat - lat, dx = (x.lng - lng) * Math.cos(lat * Math.PI / 180), e = dx * dx + dy * dy - (x.pop > 5000 ? 1e-4 : 0); if (e < d) { d = e; best = x } }
  return best;
}
function locateCity(done) {
  if (!navigator.geolocation) return toast('Location isn’t available here. Type your city instead.');
  toast('Finding your city…');
  navigator.geolocation.getCurrentPosition(async p => { await loadCities(); const c = nearestCity(p.coords.latitude, p.coords.longitude); c ? done(c.name) : toast('Couldn’t match your location to a city.') },
    () => toast('Location isn’t available. Type your city instead.'), { timeout: 10000, maximumAge: 600000 });
}
const popText = c => c.pop >= 1e6 ? (c.pop / 1e6).toFixed(1) + 'M people' : c.pop >= 1e4 ? Math.round(c.pop / 1e3) + 'K people' : c.pop ? c.pop.toLocaleString() + ' people' : STATE_NAMES[c.st] || '';
const cityRows = list => list.map(c => `<button type="button" class="city-opt" role="option" data-city="${esc(c.name)}"><span>${esc(c.city)}<em>, ${esc(c.st)}</em></span><small>${popText(c)}</small></button>`).join('');
// An input that suggests cities as you type (used on the setup screen and in Edit profile).
function cityField(id, value = '') {
  return `<div class="cityfield"><input id="${id}" value="${esc(value)}" required autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list" placeholder="Start typing your city"><button type="button" class="near" id="${id}-near">⌖ Near me</button><div class="city-sug" id="${id}-list" role="listbox" hidden></div></div>`;
}
function bindCityField(id) {
  const input = document.getElementById(id), list = document.getElementById(id + '-list');
  const show = async () => {
    if (!input.value.trim()) { list.hidden = true; return }
    if (!CITY_LIST) { list.innerHTML = '<p class="muted">Loading cities…</p>'; list.hidden = false; try { await loadCities() } catch { list.innerHTML = '<p class="muted">Couldn’t load the city list. Check your connection.</p>'; return } }
    const r = findCities(input.value, 8);
    list.innerHTML = r.length ? cityRows(r) : `<p class="muted">No U.S. city matches “${esc(input.value)}”.</p>`;
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
  };
  const pick = name => { input.value = name; list.hidden = true; input.setAttribute('aria-expanded', 'false') };
  input.addEventListener('input', show);
  input.addEventListener('focus', () => loadCities().catch(() => { }), { once: true });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !list.hidden) { const f = list.querySelector('.city-opt'); if (f) { e.preventDefault(); pick(f.dataset.city) } } if (e.key === 'Escape') list.hidden = true });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true }, 150));
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => { const b = e.target.closest('.city-opt'); if (b) pick(b.dataset.city) });
  document.getElementById(id + '-near').onclick = () => locateCity(pick);
}
const recentCities = () => ls.get('recentCities', []).filter(n => typeof n === 'string' && n.includes(', '));
function rememberCity(name) { ls.set('recentCities', [name, ...recentCities().filter(c => c !== name)].slice(0, 5)) }
// The city finder behind the city button at the top of the app.
function openCityPicker() {
  sheet(`<h2>Pick your city</h2><p class="muted" id="citycount">Every city and town in the U.S. You’ll see games, teams and players there.</p><div class="city-search"><input id="cityq" type="search" autocomplete="off" placeholder="Search, e.g. Waco or Springfield, IL" aria-label="Search U.S. cities" aria-controls="citylist"><button type="button" class="btn btn-ghost btn-sm" id="citynear">⌖ Near me</button></div><div class="label city-group">Now showing: ${esc(myCity())}</div><div id="citylist" class="city-list" role="listbox" aria-label="Cities"><p class="muted" style="padding:16px 4px">Loading cities…</p></div>`, 'city');
  const q = $('#cityq');
  const draw = () => {
    const body = $('#citylist'); if (!body || !CITY_LIST) return;
    const v = q.value;
    if (v.trim()) { const r = findCities(v); body.innerHTML = r.length ? cityRows(r) : `<p class="muted" style="padding:16px 4px">No U.S. city matches “${esc(v)}”. Check the spelling, or add the state, like “Springfield, IL”.</p>`; return }
    const byName = new Map(CITY_LIST.map(c => [c.name, c]));
    const recent = recentCities().filter(n => n !== myCity()).map(n => byName.get(n)).filter(Boolean);
    const st = (myCity().split(', ')[1]) || 'TX', near = CITY_LIST.filter(c => c.st === st).slice(0, 10);
    body.innerHTML = (recent.length ? `<div class="label city-group">Recent</div>${cityRows(recent)}` : '') + `<div class="label city-group">Biggest in ${esc(STATE_NAMES[st] || st)}</div>${cityRows(near)}<div class="label city-group">Biggest in the U.S.</div>${cityRows(CITY_LIST.slice(0, 10))}`;
  };
  q.oninput = draw;
  q.onkeydown = e => { if (e.key === 'Enter') { const f = $('#citylist .city-opt'); if (f) { e.preventDefault(); setCity(f.dataset.city) } } };
  $('#citylist').onclick = e => { const b = e.target.closest('.city-opt'); if (b) setCity(b.dataset.city) };
  $('#citynear').onclick = () => locateCity(setCity);
  loadCities().then(list => { if ($('#citycount')) $('#citycount').textContent = `${list.length.toLocaleString()} cities and towns across the U.S. You’ll see games, teams and players there.`; draw() })
    .catch(() => { const b = $('#citylist'); if (b) b.innerHTML = '<p class="muted" style="padding:16px 4px">Couldn’t load the city list. Check your connection and try again.</p>' });
}
async function setCity(name) {
  closeSheet(); if (!name || name === myCity()) return;
  try { await updateDoc(doc(db, 'users', S.uid), { city: name }); rememberCity(name); toast('Showing ' + name + '.') } catch (x) { console.error(x); toast('Couldn’t change city.') }
}
const first = () => myName().split(' ')[0];
const fail = what => err => { console.error(what, err); toast(err?.code === 'failed-precondition' ? `The ${what} list is still being set up. Try again in a few minutes.` : `Couldn’t load ${what}. Check your connection and refresh.`) };

/* ================= Sign in / sign up ================= */
let gateEmail = ls.get('lastEmail', ''), gateMode = gateEmail ? 'signin' : 'welcome';
const AUTH_ERRORS = {
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/invalid-credential': 'That email and password don’t match. Try again or reset your password.',
  'auth/wrong-password': 'That email and password don’t match. Try again or reset your password.',
  'auth/user-not-found': 'No account uses that email. Create one instead.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/weak-password': 'Use at least 8 characters for your password.',
  'auth/too-many-requests': 'Too many tries. Wait a minute, then try again.',
  'auth/popup-closed-by-user': 'The sign-in window was closed before finishing.',
  'auth/cancelled-popup-request': 'The sign-in window was closed before finishing.',
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
  'auth/account-exists-with-different-credential': 'This email already signed up another way. Use that method (for example, email and password) instead.',
  'auth/operation-not-allowed': 'This sign-in method isn’t turned on yet. The app owner needs to enable it in Firebase.',
  'auth/unauthorized-domain': 'This website address isn’t approved for sign-in yet. The app owner needs to add it in Firebase.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.'
};
const authMsg = e => AUTH_ERRORS[e?.code] || 'Something went wrong. Please try again.';
// Opening the app: the opening screen (and on iPhone the app's launch screen) stays up until Today has everything
// it shows (your games, rankings, weather), at most 3 seconds, so the page appears finished instead of shifting into place.
let READY = false;
function appReady() { if (READY) return; READY = true; if (NATIVE) cap('SplashScreen', 'hide', { fadeOutDuration: 200 }).catch(() => { }) }
if (NATIVE) setTimeout(appReady, 6000);
function waitForToday(done) {
  const t0 = Date.now();
  const check = () => {
    const have = S.loaded.myGames && S.loaded.games && S.loaded.players && S.worldBest !== undefined && Object.values(WX).every(c => !c.loading);
    if (have || Date.now() - t0 > 3000) { done(); return }
    try { today() } catch { } // asks for the weather of your next game
    setTimeout(check, 60);
  };
  check();
}
function showGate(html) { appReady(); $('#app').hidden = true; $('#tabbar').hidden = true; $('#gate').hidden = false; $('#gatebody').innerHTML = html }
function renderGate(msg = '', ok = false) {
  const m = gateMode; if (m === 'welcome') return welcomeScreen();
  const title = m === 'signup' ? 'Create your <span>account.</span>' : m === 'reset' ? 'Reset your <span>password.</span>' : 'Welcome <span>back.</span>';
  const sub = m === 'signup' ? 'Free. Takes about a minute.' : m === 'reset' ? 'Enter your account email. We’ll send you a link to set a new password.' : 'Sign in to see who’s playing near you.';
  showGate(`<button type="button" class="ob-back ob-back-gate" data-mode="${m === 'reset' ? 'signin' : 'welcome'}" aria-label="Back">‹</button><div class="wordmark">NextMatch<small>Sports &amp; Fitness</small></div><h1>${title}</h1><p>${sub}</p>
  ${m !== 'reset' ? `<div class="auth-sso">${FEATURES.google ? `<button type="button" class="sso sso-google" data-sso="google">${GOOGLE_G}Continue with Google</button>` : ''}${FEATURES.apple ? `<button type="button" class="sso sso-apple" data-sso="apple">${APPLE}Continue with Apple</button>` : ''}</div>${FEATURES.google || FEATURES.apple ? '<div class="or">OR WITH EMAIL</div>' : ''}` : ''}
  <form id="authform" novalidate>
    <label class="field" for="a-email"><span>Email</span><input id="a-email" type="email" autocomplete="email" required maxlength="120" value="${esc(gateEmail)}"></label>
    ${m !== 'reset' ? `<label class="field" for="a-pass"><span>Password</span><input id="a-pass" type="password" required minlength="${m === 'signup' ? 8 : 1}" maxlength="100" autocomplete="${m === 'signup' ? 'new-password' : 'current-password'}">${m === 'signup' ? '<small style="opacity:.7;font-size:12px">At least 8 characters.</small>' : ''}</label>` : ''}
    <button class="btn btn-primary" id="a-go">${m === 'signup' ? 'Create free account' : m === 'reset' ? 'Send reset link' : 'Sign in'}</button>
  </form>
  ${msg ? `<div class="${ok ? 'auth-ok' : 'auth-err'}" role="alert">${esc(msg)}</div>` : ''}
  <div class="auth-links">${m === 'signin' ? '<button data-mode="signup">New here? Create an account</button><button data-mode="reset">Forgot password?</button>' : m === 'signup' ? '<button data-mode="signin">Have an account? Sign in</button>' : '<button data-mode="signin">‹ Back to sign in</button>'}</div>
  <p class="fine">Adults 18+ · Points have no cash value.<br>By continuing you agree to our <a href="${SITE}/terms.html" target="_blank" rel="noopener">Terms</a> and <a href="${SITE}/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</p>`);
  $('#gatebody').querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { gateMode = b.dataset.mode; renderGate() });
  $('#gatebody').querySelectorAll('[data-sso]').forEach(b => b.onclick = () => sso(b.dataset.sso, b));
  $('#authform').onsubmit = async e => {
    e.preventDefault();
    const email = $('#a-email').value.trim(), pass = $('#a-pass')?.value || '';
    gateEmail = email;
    if (!/^\S+@\S+\.\S+$/.test(email)) return renderGate('Enter a valid email address.');
    if (m === 'signup' && pass.length < 8) return renderGate('Use at least 8 characters for your password.');
    if (m === 'signin' && !pass) return renderGate('Enter your password.');
    ls.set('lastEmail', email);
    const btn = $('#a-go'); btn.disabled = true; btn.textContent = 'One moment…';
    try {
      if (m === 'signup') await createUserWithEmailAndPassword(auth, email, pass);
      else if (m === 'signin') await signInWithEmailAndPassword(auth, email, pass);
      else { await sendPasswordResetEmail(auth, email); gateMode = 'signin'; renderGate('If an account uses that email, a reset link is on its way. Check your inbox and spam folder.', true) }
    } catch (err) { renderGate(authMsg(err)) }
  };
}
async function sso(kind, btn) {
  btn.disabled = true;
  try {
    let provider;
    if (kind === 'google') { provider = new GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' }) }
    else { provider = new OAuthProvider('apple.com'); provider.addScope('email'); provider.addScope('name') }
    if (NATIVE) {
      // The iPhone's own Google / Apple sign-in sheet, then the same Firebase account as on the website.
      const r = await cap('FirebaseAuthentication', kind === 'google' ? 'signInWithGoogle' : 'signInWithApple', { scopes: kind === 'google' ? [] : ['email', 'name'] }), c = r?.credential || {};
      await signInWithCredential(auth, kind === 'google' ? GoogleAuthProvider.credential(c.idToken, c.accessToken) : new OAuthProvider('apple.com').credential({ idToken: c.idToken, rawNonce: c.nonce }));
      const nm = [r?.additionalUserInfo?.profile?.given_name, r?.additionalUserInfo?.profile?.family_name].filter(Boolean).join(' ') || r?.user?.displayName;
      if (nm && !OB.name) OB.name = nm.slice(0, 40);
    } else await signInWithPopup(auth, provider);
  } catch (err) { if (NATIVE && /cancel/i.test(err?.message || '')) { btn.disabled = false; return } renderGate(authMsg(err)) }
}

/* ================= Delete account ================= */
// Settings → Delete account. Type DELETE to confirm. The server removes the profile, posts, friends list,
// invite code and upcoming games you host, hands your teams to the next member, then deletes the sign-in.
function deleteAccountSheet() {
  sheet(`<h2>Delete your account?</h2><p class="muted" style="margin-top:8px">This removes your profile, posts, friends, player points and invite code for good. Teams you captain go to the next player on the roster. Past games and messages stay so other players’ records aren’t broken. This can’t be undone.</p>
    <label class="field" for="del-in" style="margin-top:14px"><span>Type DELETE to confirm</span><input id="del-in" autocomplete="off" autocapitalize="characters"></label>
    <div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Keep my account</button><button class="btn btn-primary danger-fill" id="del-go" disabled>Delete for good</button></div>`);
  $('#del-in').oninput = e => { $('#del-go').disabled = e.target.value.trim().toUpperCase() !== 'DELETE' };
  $('#del-go').onclick = async () => {
    const b = $('#del-go'); b.disabled = true; b.textContent = 'Deleting…';
    try { await httpsCallable(fns, 'deleteAccount')({}); closeSheet(); await signOut(auth).catch(() => { }); gateMode = 'welcome'; renderGate(); toast('Your account was deleted.') }
    catch (e) { console.error(e); b.disabled = false; b.textContent = 'Delete for good'; toast('Couldn’t delete your account. Check your connection and try again.') }
  };
}

/* ================= Account types, plans and invite codes ================= */
// Player ($11.99 a month, first week free) plays: games, challenges, teams, posts, comments, likes, messages.
// Scout ($19.99 a month): scout reports on every player, a private watch list, messages to any player,
// and a Scout badge. Viewer (free): looks around. A player who hasn't paid is view-only too.
// The paywall only applies when the owner turns it on (config/app { paywall: true }); until then everyone
// can do everything. Payments go through the App Store once the app is there; invites give free time now.
// Plans are App Store subscriptions (functions/iap.js checks each purchase with Apple). Organizers get the
// organizer plan (half price) only through an Apple offer code ("Redeem a code"), and keep it by running 8 games a month.
const PLANS = { player: { name: 'Player', price: '$11.99', per: 'month', trial: '1 week free' }, scout: { name: 'Scout', price: '$19.99', per: 'month' }, viewer: { name: 'Viewer', price: 'Free', per: '' }, organizer: { name: 'Organizer', price: '$5.99', per: 'month' } };
const PRODUCT = { player: 'com.nextmatch.sports.player.monthly', scout: 'com.nextmatch.sports.scout.monthly', organizer: 'com.nextmatch.sports.organizer.monthly' };
const APP_STORE_URL = 'https://apps.apple.com/app/id6852176414';
const LAUNCH_FREE_MAX = 150, ORG_GAMES = 8;
const INVITE_GOAL = 10;
const roleOf = (p = S.me) => p?.role || 'player';
const paidUntil = () => S.me?.paidUntil ? toDate(S.me.paidUntil) : null;
const isPaid = () => { const d = paidUntil(); return !!d && d > new Date() };
const canPlay = () => !S.paywall || (roleOf() === 'player' && isPaid());
const canMessage = () => !S.paywall || (['player', 'scout'].includes(roleOf()) && isPaid());
const isScout = (p = S.me) => roleOf(p) === 'scout';
const myPlan = () => S.me?.paidPlan || '';
// Call at the start of anything a paid player does. Returns true (and shows the plan screen) when locked.
function needPlan(kind = 'play') { if (kind === 'message' ? canMessage() : canPlay()) return false; openPlans(kind); return true }
function openPlans(kind = 'play') {
  const r = roleOf(), want = r === 'scout' ? 'scout' : 'player';
  const why = !S.paywall ? 'NextMatch is free right now.' : kind === 'message' ? 'Messaging is for players and scouts.' : r === 'scout' ? 'Playing games is for player accounts.' : r === 'viewer' ? 'Viewers can look around. To play, pick the player plan.' : 'Your player plan isn’t active yet.';
  const active = isPaid() && S.me?.paidSource === 'appstore' ? myPlan() : '';
  const gift = S.me?.comp ? `<div class="plan-launch"><b>Free forever</b><span>NextMatch gave you free access for good. You never need a plan.</span></div>` : '';
  const left = Math.max(0, LAUNCH_FREE_MAX - (S.launchFreeCount || 0));
  const card = k => `<div class="plan-card ${k === want ? 'best' : ''}"><div class="plan-top"><b>${PLANS[k].name}</b><span><strong>${PLANS[k].price}</strong> / ${PLANS[k].per}</span></div>${PLANS[k].trial ? `<p class="plan-trial">${PLANS[k].trial} for new subscribers, then ${PLANS[k].price} a ${PLANS[k].per}</p>` : ''}<ul>${(k === 'player' ? ['Post and join games', 'Challenge anyone', 'Earn player points and titles', 'Coming soon: qualify for NextMatch cash-prize tournaments with no entry fee', 'Teams, posts, comments and messages'] : ['Scout reports on every player', 'Private watch list', 'Message any player', 'Scout badge on your profile']).map(x => `<li>✓ ${x}</li>`).join('')}</ul>
    ${active === k ? '<p class="plan-on">✓ Your plan</p>' : NATIVE ? `<button class="btn ${k === want ? 'btn-primary' : 'btn-ghost'}" style="width:100%;margin-top:12px" onclick="subscribe('${k}')">${PLANS[k].trial ? 'Start free week' : 'Subscribe'}</button>` : ''}</div>`;
  sheet(`<div class="label">NextMatch plans</div><h2 style="margin-top:6px">Unlock ${want === 'scout' ? 'scouting' : 'playing'}</h2><p class="muted" style="margin-top:6px">${why}</p>
    ${gift}${left && !S.me?.comp ? `<div class="plan-launch"><b>First month free</b><span>The first ${LAUNCH_FREE_MAX} players and scouts on NextMatch get a month on us${S.me?.launchFree ? ' (you’re one of them)' : `: ${left} left`}.</span></div>` : ''}
    ${active === 'organizer' ? `<div class="plan-card best"><div class="plan-top"><b>Organizer</b><span><strong>${PLANS.organizer.price}</strong> / month</span></div><p class="plan-trial">Half price while you run ${ORG_GAMES} games a month.${S.me?.orgUntil ? ` Ends ${toDate(S.me.orgUntil).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: switch to the player plan to keep playing.` : ''}</p><p class="plan-on">✓ Your plan</p></div>` : ''}
    ${card('player')}${card('scout')}${active === 'organizer' ? '' : orgCard()}
    ${NATIVE ? `<div class="plan-links"><button class="link" onclick="restorePurchases()">Restore purchases</button> · <button class="link" onclick="redeemCode()">Redeem a code</button>${active ? ' · <button class="link" onclick="manageSub()">Manage or cancel</button>' : ''}</div>
    <p class="plan-legal">Payment is charged to your Apple Account. Plans renew every month unless you cancel at least 24 hours before the end of the month. Manage or cancel anytime in your Apple Account settings. <a class="link" href="${SITE}/terms.html" target="_blank" rel="noopener">Terms of Use</a> · <a class="link" href="${SITE}/privacy.html" target="_blank" rel="noopener">Privacy Policy</a></p>`
    : `<a class="btn btn-primary" style="width:100%;margin-top:14px;text-align:center" href="${APP_STORE_URL}" target="_blank" rel="noopener">Get the iPhone app to subscribe</a><p class="plan-legal">Plans are bought in the NextMatch iPhone app. Once you subscribe there, it works here too with the same account.</p>`}
    ${roleOf() === 'viewer' ? '' : `<button class="plan-viewer" onclick="setRole('viewer')"><span><b>Viewer</b><small>Free · watch games, rankings and highlights</small></span><em>Switch to viewer</em></button>`}
    <div class="plan-free"><b>Get 6 months free</b><p>Invite people with your code. When ${INVITE_GOAL} of them start a paid plan, yours is free for 6 months.</p><button class="btn btn-ghost btn-sm" onclick="openInvite()">Get my invite code</button></div>`);
  storePrices();
}
// Organizer plan: only through a code from NextMatch, so the card asks for one (owner sees requests in Settings).
function orgCard() {
  const sent = !!S.me?.organizerApply;
  return `<div class="plan-card org"><div class="plan-top"><b>Organizer</b><span><strong>${PLANS.organizer.price}</strong> / month</span></div><p class="plan-trial">3 months free with an organizer code, then half the player price</p>
    <ul>${['Everything in the Player plan', 'For people who run games, tournaments and seasons', `Keep the price by organizing ${ORG_GAMES} games a month`].map(x => `<li>✓ ${x}</li>`).join('')}</ul>
    ${sent ? '<p class="plan-on">✓ Request sent. NextMatch will message you your code.</p>' : `<button class="btn btn-ghost" style="width:100%;margin-top:12px" onclick="organizerApply()">Apply to be an organizer</button>`}
    ${NATIVE ? '<button class="link" style="display:block;margin:10px auto 0" onclick="redeemCode()">I have an organizer code</button>' : ''}</div>`;
}
async function organizerApply() {
  try { await updateDoc(doc(db, 'users', S.uid), { organizerApply: serverTimestamp() }); S.me.organizerApply = new Date(); toast('Sent. NextMatch will message you your organizer code.'); openPlans() }
  catch (e) { console.error(e); toast('Couldn’t send that. Try again.') }
}
// Owner only: people who asked to be organizers, newest first. Tap a name to open them and message their code.
async function orgRequests() {
  if (!S.admin) return;
  sheet(`<h2>Organizer requests</h2><p class="muted" style="font-size:13px;margin-top:4px">Only you can see this page. Make codes with GitHub → Actions → Set up plans and codes (codes), then message each person their code.</p><div class="loading" style="margin-top:14px">Loading…</div>`, 'orgreq');
  let list = [];
  try { list = (await getDocs(query(collection(db, 'users'), where('organizerApply', '!=', null), limit(500)))).docs.map(d => ({ id: d.id, ...d.data() })).filter(u => u.organizerApply).sort((a, b) => toDate(b.organizerApply) - toDate(a.organizerApply)) } catch (x) { console.error(x) }
  if ($('#sb')?.dataset.kind !== 'orgreq') return;
  const when = t => { const d = toDate(t); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) };
  $('#sb .loading').outerHTML = list.length ? list.map(u => `<div class="pill-row" data-k="${u.id}">${avatar(u.name, '', photoOf(u.id))}<div style="min-width:0"><button onclick="closeSheet();openProfile('${u.id}')"><strong>${esc(u.name || 'Player')}</strong></button><small>${esc(u.city || '')} · asked ${when(u.organizerApply)}${u.paidPlan === 'organizer' ? ' · ✓ on the organizer plan' : ''}</small></div></div>`).join('') : '<p class="muted" style="margin-top:14px">No requests yet.</p>';
}
// App Store prices in the shopper's own currency (once per visit).
let PRICES_LOADED = false;
async function storePrices() {
  if (!NATIVE || PRICES_LOADED) return;
  try {
    const { products = [] } = await cap('NativePurchases', 'getProducts', { productIdentifiers: Object.values(PRODUCT), productType: 'subs' });
    for (const p of products) { const k = Object.keys(PRODUCT).find(x => PRODUCT[x] === p.identifier); if (k && p.priceString) PLANS[k].price = p.priceString }
    PRICES_LOADED = true;
  } catch (e) { console.warn('prices', e) }
}
// Buying: Apple's sheet, then the server checks the purchase with Apple and unlocks the account.
async function subscribe(k) {
  if (!NATIVE) return window.open(APP_STORE_URL, '_blank');
  if (!PRODUCT[k]) return;
  try {
    toast('Opening the App Store…');
    const { data } = await httpsCallable(fns, 'iapToken')({});
    const tx = await cap('NativePurchases', 'purchaseProduct', { productIdentifier: PRODUCT[k], productType: 'subs', appAccountToken: data.token });
    await sendPurchase(tx);
  } catch (e) {
    if (/cancel/i.test(e?.message || '')) return;
    console.error(e); toast(e?.message && !/internal/i.test(e.message) ? e.message : 'Couldn’t finish the purchase. You weren’t charged twice; try Restore purchases.');
  }
}
async function sendPurchase(tx, quiet = false) {
  if (!tx?.jwsRepresentation) return null;
  try {
    const r = (await httpsCallable(fns, 'iapVerify')({ jws: tx.jwsRepresentation })).data;
    if (!quiet && r?.plan) { closeSheet(); toast(r.plan === 'scout' ? 'You’re a scout. Happy scouting!' : r.plan === 'organizer' ? 'Organizer plan on. Run 8 games a month to keep half price.' : 'You’re in. Go find a game!') }
    return r;
  } catch (e) { if (!quiet) toast(e?.message || 'Couldn’t check the purchase. Try Restore purchases.'); return null }
}
async function restorePurchases() {
  if (!NATIVE) return;
  try {
    toast('Checking with the App Store…');
    await cap('NativePurchases', 'restorePurchases').catch(() => { });
    const { purchases = [] } = await cap('NativePurchases', 'getPurchases', { productType: 'subs', onlyCurrentEntitlements: true });
    let ok = 0; for (const p of purchases) if (await sendPurchase(p, true)) ok++;
    toast(ok ? 'Your plan is back.' : 'No active NextMatch plan on this Apple Account.'); if (ok) closeSheet();
  } catch (e) { console.error(e); toast('Couldn’t reach the App Store. Try again.') }
}
// Organizer codes (and any other Apple offer code): Apple's own redeem screen; the purchase arrives through the listener.
let REDEEMING = 0;
function redeemCode() { REDEEMING = Date.now(); if (NATIVE) cap('NativePurchases', 'presentOfferCodeRedeemSheet').catch(e => { console.error(e); toast('Couldn’t open the code screen.') }) }
function manageSub() { if (NATIVE) cap('NativePurchases', 'manageSubscriptions').catch(() => window.open('https://apps.apple.com/account/subscriptions', '_blank')) }
// Renewals, codes and purchases finished outside the app reach the phone here; on each open the current plan is sent once.
let IAP_ON = false;
function iapStart() {
  if (!NATIVE || IAP_ON) return; IAP_ON = true;
  try { window.Capacitor.addListener('NativePurchases', 'transactionUpdated', tx => sendPurchase(tx, Date.now() - REDEEMING > 10 * 60e3)) } catch (e) { console.warn(e) }
  setTimeout(async () => { try { const { purchases = [] } = await cap('NativePurchases', 'getPurchases', { productType: 'subs', onlyCurrentEntitlements: true }); for (const p of purchases) await sendPurchase(p, true) } catch { } }, 4000);
}
async function setRole(k) {
  if (!PLANS[k] || roleOf() === k) return;
  // A player plan doesn't cover scouting: switching to scout means the scout plan.
  if (k === 'scout' && S.paywall && S.me?.paidSource === 'appstore' && isPaid() && myPlan() !== 'scout') return subscribe('scout');
  try { await updateDoc(doc(db, 'users', S.uid), { role: k }); S.me.role = k; toast(`You’re now a ${PLANS[k].name.toLowerCase()}.`); closeSheet(); render() } catch (e) { console.error(e); toast('Couldn’t switch. Try again.') }
}
// Your invite code: 6 letters and numbers, claimed once and kept forever.
async function myInviteCode() {
  if (S.myCode) return S.myCode;
  try { const q = await getDocs(query(collection(db, 'inviteCodes'), where('uid', '==', S.uid), limit(1))); if (q.docs[0]) return S.myCode = q.docs[0].id } catch (e) { console.error(e) }
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 5; i++) {
    const code = [...Array(6)].map(() => abc[Math.floor(Math.random() * abc.length)]).join('');
    try { await setDoc(doc(db, 'inviteCodes', code), { uid: S.uid, at: serverTimestamp() }); return S.myCode = code } catch { }
  }
  return null;
}
async function openInvite() {
  sheet(`<div class="label">Invite friends</div><h2 style="margin-top:6px">Get 6 months free</h2><p class="muted" style="margin-top:6px">When ${INVITE_GOAL} people you invite sign up and start a paid plan, yours is free for 6 months.</p><div id="inv-box"><div class="loading">Getting your code…</div></div>`);
  const code = await myInviteCode(), n = Math.min(S.me?.invites || 0, INVITE_GOAL), box = $('#inv-box'); if (!box) return;
  if (!code) { box.innerHTML = '<p class="muted">Couldn’t get your code. Check your connection.</p>'; return }
  const link = `${SITE}/?invite=${code}`;
  box.innerHTML = `<div class="inv-code" aria-label="Your invite code">${code}</div>
    <div class="inv-prog"><div class="tt-bar"><i style="width:${n / INVITE_GOAL * 100}%"></i></div><p><b>${n} of ${INVITE_GOAL}</b> started a paid plan${S.me?.inviteRewarded ? ' · <b>6 months unlocked</b>' : ''}</p></div>
    <button class="btn btn-primary" style="width:100%" onclick="shareInvite('${code}')">${ic('share')} Share invite link</button>
    <p class="muted" style="font-size:12px;margin-top:10px;text-align:center">They can also type your code when they sign up. They count once they start a paid player or scout plan.</p>`;
  window._invLink = link;
}
function shareInvite(code) { const url = window._invLink || SITE, text = `Play pickup basketball and flag football with me on NextMatch. Use my code ${code} when you sign up.`; (navigator.share ? navigator.share({ title: 'NextMatch', text, url }) : navigator.clipboard.writeText(text + ' ' + url).then(() => toast('Invite link copied.'))).catch(() => { }) }
// Invite links (…/?invite=CODE) are remembered until sign-up.
(() => { const c = new URLSearchParams(location.search).get('invite'); if (c && /^[A-Z0-9]{6}$/i.test(c)) ls.set('invite', c.toUpperCase()) })();

/* ---------- Scouts ---------- */
const WATCH = { ids: null };
async function watchIds() { if (WATCH.ids) return WATCH.ids; try { WATCH.ids = new Set((await getDocs(collection(db, 'users', S.uid, 'watchlist'))).docs.map(d => d.id)) } catch { WATCH.ids = new Set() } return WATCH.ids }
async function toggleWatch(uid) {
  if (needPlan('message')) return;
  const ids = await watchIds(), on = ids.has(uid), r = doc(db, 'users', S.uid, 'watchlist', uid);
  try { on ? await deleteDoc(r) : await setDoc(r, { at: serverTimestamp() }); on ? ids.delete(uid) : ids.add(uid); toast(on ? 'Removed from your watch list.' : 'Added to your watch list.'); render() } catch (e) { console.error(e); toast('Couldn’t update your watch list.') }
}
async function openWatchlist() {
  const ids = [...await watchIds()]; await ensureUsers(ids);
  sheet(`<div class="label">Scouting</div><h2 style="margin-top:6px">Watch list</h2>${ids.length ? ids.map(u => `<div class="fr-row"><button class="fr-who" onclick="closeSheet();openProfile('${u}')">${avatar(nameOf(u), '', photoOf(u))}<span><b>${esc(nameOf(u))}</b><small>${esc((S.users[u]?.city || '').split(',')[0])} · ${(S.users[u]?.rp || 0).toLocaleString()} pts · ${S.users[u]?.wins || 0}–${S.users[u]?.losses || 0}</small></span></button><button class="icon-btn" aria-label="Message" onclick="closeSheet();openThread('${u}')">${ic('msg')}</button></div>`).join('') : '<p class="muted" style="margin-top:10px">No one yet. Tap “☆ Watch” on a player’s profile to track them here.</p>'}`);
}
// Scout report: the full picture of a player, from their confirmed games. Scouts only.
async function scoutReport(uid) {
  const box = $('#scout-rep'); if (!box) return;
  if (!isScout()) { box.innerHTML = `<div class="scout-lock">${ic('trophy')}<div><b>Full stats are for scouts</b><small>Points per game, win rate, recent form and every result.</small></div><button class="btn btn-ghost btn-sm" onclick="openPlans('scout')">See Scout</button></div>`; return }
  try {
    const q = await getDocs(query(collection(db, 'games'), where('players', 'array-contains', uid), limit(100)));
    const games = q.docs.map(d => ({ id: d.id, ...d.data() })).filter(g => g.status === 'final' && g.final).sort((a, b) => toDate(b.when) - toDate(a.when));
    const side = g => (g.home || []).includes(uid) ? 'home' : 'away', won = g => g.final.winner === side(g);
    const pts = games.map(g => g.final.players?.[uid]?.scored).filter(x => typeof x === 'number'), w = games.filter(won).length;
    const form = games.slice(0, 10).map(g => `<i class="${won(g) ? 'w' : 'l'}">${won(g) ? 'W' : 'L'}</i>`).join('');
    const el = $('#scout-rep'); if (!el) return;
    el.innerHTML = `<section class="card pf-card"><h2>Scout report</h2><div class="pf-grid"><div><b>${games.length}</b><span>Games</span></div><div><b>${games.length ? Math.round(w / games.length * 100) : 0}%</b><span>Win rate</span></div><div><b>${pts.length ? (pts.reduce((a, b) => a + b, 0) / pts.length).toFixed(1) : '—'}</b><span>Points / game</span></div></div>
      ${form ? `<div class="label" style="margin-top:14px">Last ${Math.min(10, games.length)}</div><div class="form-row">${form}</div>` : ''}
      ${games.slice(0, 8).map(g => `<button class="sr-row" onclick="openGame('${g.id}')"><span>${toDate(g.when).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><span>${esc(g.format)} ${esc(g.sport)}</span><b class="${won(g) ? 'w' : 'l'}">${won(g) ? 'W' : 'L'} ${g.final[side(g)]}–${g.final[side(g) === 'home' ? 'away' : 'home']}</b></button>`).join('') || '<p class="muted" style="font-size:13px;margin-top:10px">No confirmed games yet.</p>'}</section>`;
  } catch (e) { console.error(e) }
}

/* ================= Welcome, account, and step-by-step setup ================= */
// Signed out: a welcome screen (Create account / I already have an account), then the account screen.
// Signed in without a player card: 6 short steps with a progress bar, one thing per screen:
// name + picture, city, sports + positions, height (optional), app theme, alerts. Then "You're in".
const OB = { step: 0, role: '', invite: ls.get('invite', ''), name: '', photo: '', city: '', sports: new Set(['Basketball']), pos: new Set(), ft: '', inch: '', lb: '', saved: false };
// Steps: 0 account type, 1 name, 2 city, 3 sports, 4 about you, 5 look, 6 alerts (7 = done).
// Scouts and viewers skip sports and about you.
const obOrder = () => OB.role && OB.role !== 'player' ? [0, 1, 2, 5, 6] : [0, 1, 2, 3, 4, 5, 6];
const obMove = d => { const o = obOrder(), i = o.indexOf(OB.step); OB.step = i < 0 ? 7 : (o[i + d] ?? (d > 0 ? 7 : 0)) };
function welcomeScreen() {
  showGate(`<div class="ob-welcome">
    <div class="wordmark">NextMatch<small>Sports &amp; Fitness</small></div>
    <h1>Your next game is <span>one tap away.</span></h1>
    <ul class="ob-points">
      <li>${ic('swords')}<span><b>Challenge anyone</b>1v1 to 5v5 hoops, 1v1 to 7v7 flag football</span></li>
      <li>${ic('trophy')}<span><b>Climb your city</b>Win games, earn points, go from Rookie to Legend</span></li>
      <li>${ic('map')}<span><b>Find courts and fields</b>See who’s playing near you tonight</span></li>
    </ul>
    <div class="ob-actions"><button class="btn btn-primary" data-mode="signup">Create account</button><button class="btn ob-ghost" data-mode="signin">I already have an account</button></div>
    <p class="fine">Free · Adults 18+ · Points have no cash value.</p></div>`);
  $('#gatebody').querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { gateMode = b.dataset.mode; renderGate() });
}
const obBar = step => { const o = obOrder(), n = o.indexOf(step) + 1, t = o.length; return `<div class="ob-top"><button type="button" class="ob-back" ${n > 1 ? '' : 'hidden'} aria-label="Back" data-ob="back">‹</button><div class="ob-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${t}" aria-valuenow="${n}" aria-label="Step ${n} of ${t}"><i style="width:${n / t * 100}%"></i></div><span class="ob-count">${n}/${t}</span></div>` };
function renderSetup(user, msg = '') {
  if (!OB.name && user.displayName) OB.name = user.displayName.slice(0, 40);
  const n = OB.step, err = msg ? `<div class="auth-err" role="alert">${esc(msg)}</div>` : '';
  const next = (label = 'Next') => `<button class="btn btn-primary ob-next" data-ob="next">${label}</button>`;
  let body = '';
  if (n === 0) body = `<h2 class="ob-h">How will you use NextMatch?</h2><p class="ob-sub">You can switch later in Settings.</p>
    <div class="ob-roles">${[['player', 'Player', 'Play games, challenge anyone, earn points and titles.'], ['scout', 'Scout', 'Scout reports on every player, a watch list, and message any player.'], ['viewer', 'Viewer', 'Follow the action: games, rankings, highlights and courts.']].map(([k, t, d]) => `<button type="button" class="ob-role ${OB.role === k ? 'on' : ''}" aria-pressed="${OB.role === k}" data-role="${k}"><span><b>${t}</b><small>${d}</small></span><em>${PLANS[k].price}${PLANS[k].per ? '<small>/' + PLANS[k].per + '</small>' : ''}</em></button>`).join('')}</div>
    <p class="ob-label">Invite code <span>(optional)</span></p><input id="ob-invite" class="ob-input ob-code" maxlength="6" autocapitalize="characters" placeholder="ABC123" value="${esc(OB.invite)}">
    ${err}${next()}`;
  else if (n === 1) body = `<h2 class="ob-h">What should we call you?</h2><p class="ob-sub">This is the name other players see.</p>
    <button type="button" class="ob-photo" data-ob="photo" aria-label="Add a profile picture">${OB.photo ? `<img src="${OB.photo}" alt="">` : `${ic('camera')}<small>Add photo</small>`}</button>
    <input id="ob-name" class="ob-input" maxlength="40" autocomplete="nickname" placeholder="Your name" value="${esc(OB.name)}">
    ${err}${next()}`;
  else if (n === 2) body = `<h2 class="ob-h">Where do you play?</h2><p class="ob-sub">You’ll see games, players and rankings here. You can change it any time.</p>
    ${cityField('ob-city', OB.city)}${err}${next()}`;
  else if (n === 3) body = `<h2 class="ob-h">What do you play?</h2><p class="ob-sub">Pick one or both.</p>
    <div class="ob-sports">${SPORTS.map(s => `<button type="button" class="ob-sport ${sportCls(s)} ${OB.sports.has(s) ? 'on' : ''}" aria-pressed="${OB.sports.has(s)}" data-sport="${s}"><b>${s}</b><small>${s === 'Basketball' ? '1v1 to 5v5' : '1v1 to 7v7'}</small><i>${OB.sports.has(s) ? '✓' : ''}</i></button>`).join('')}</div>
    ${OB.sports.size ? `<p class="ob-label">Positions <span>(optional)</span></p><div class="ob-bubs">${[...new Set([...SPORTS].filter(s => OB.sports.has(s)).flatMap(s => POSITIONS[s] || []))].map(x => `<button type="button" class="ob-bub ${OB.pos.has(x) ? 'on' : ''}" aria-pressed="${OB.pos.has(x)}" data-pos="${x}">${x}</button>`).join('')}</div>` : ''}
    ${err}${next()}`;
  else if (n === 4) body = `<h2 class="ob-h">About you</h2><p class="ob-sub">Optional. Helps players pick fair matchups.</p>
    <p class="ob-label">Height</p><div class="ob-row"><select id="ob-ft" class="ob-input" aria-label="Feet"><option value="">— ft</option>${[4, 5, 6, 7].map(f => `<option ${String(f) === OB.ft ? 'selected' : ''}>${f}</option>`).join('')}</select><select id="ob-in" class="ob-input" aria-label="Inches"><option value="">— in</option>${[...Array(12).keys()].map(i => `<option ${String(i) === OB.inch ? 'selected' : ''}>${i}</option>`).join('')}</select></div>
    <p class="ob-label">Weight</p><div class="ob-row"><input id="ob-lb" class="ob-input" type="number" inputmode="numeric" min="60" max="400" placeholder="lb" value="${esc(OB.lb)}"></div>
    ${err}${next()}<button type="button" class="ob-skip" data-ob="skip">Skip</button>`;
  else if (n === 5) body = `<h2 class="ob-h">Pick your look</h2><p class="ob-sub">Tap one to try it. You can change it later in Settings.</p>
    <div class="lk-grid ob-looks">${LOOKS.map(t => `<button type="button" class="lk ${t.id === currentLook() ? 'on' : ''}" data-look="${t.id}">${lookMini(t)}<span class="lk-name">${esc(t.name)}</span></button>`).join('')}</div>
    ${err}<button class="btn btn-primary ob-next" data-ob="save">Create my player card</button>
    <p class="fine ob-agree">By continuing you confirm you’re 18 or older and agree to play fair and respect other players.</p>`;
  else if (n === 6) body = `<h2 class="ob-h">Don’t miss a challenge</h2><p class="ob-sub">Get an alert when someone challenges you, messages you, or a game is about to start.</p>
    <div class="ob-alert-art">${ic('bell')}</div>${err}
    <button class="btn btn-primary ob-next" data-ob="push">Turn on alerts</button><button type="button" class="ob-skip" data-ob="done">Not now</button>`;
  else return youreIn(user);
  showGate(`<div class="ob">${obBar(n)}<div class="ob-body">${body}</div></div>`);
  const g = $('#gatebody');
  if (n === 2) bindCityField('ob-city');
  g.querySelector('#ob-name')?.focus();
  g.onclick = async e => {
    const rl = e.target.closest('[data-role]'); if (rl) { OB.invite = $('#ob-invite')?.value || OB.invite; OB.role = rl.dataset.role; return renderSetup(user) }
    const sp = e.target.closest('[data-sport]'), po = e.target.closest('[data-pos]'), lk = e.target.closest('button[data-look]'), a = e.target.closest('[data-ob]')?.dataset.ob;
    if (sp) { const s = sp.dataset.sport; OB.sports.has(s) ? OB.sports.delete(s) : OB.sports.add(s); return renderSetup(user) }
    if (po) { const x = po.dataset.pos; OB.pos.has(x) ? OB.pos.delete(x) : OB.pos.add(x); po.classList.toggle('on'); return }
    if (lk) { applyLook(lk.dataset.look); return renderSetup(user) }
    if (!a) return;
    if (a === 'back') { obMove(-1); return renderSetup(user) }
    if (a === 'photo') { OB.name = $('#ob-name').value; return pickPhoto() }
    if (a === 'skip') { obMove(1); return renderSetup(user) }
    if (a === 'next') {
      if (n === 0) { OB.invite = $('#ob-invite').value.trim().toUpperCase(); if (!OB.role) return renderSetup(user, 'Pick how you’ll use NextMatch.'); if (OB.invite && !/^[A-Z0-9]{6}$/.test(OB.invite)) return renderSetup(user, 'Invite codes are 6 letters and numbers. Leave it empty if you don’t have one.'); if (OB.invite) { const c = await getDoc(doc(db, 'inviteCodes', OB.invite)).catch(() => null); if (!c?.exists()) return renderSetup(user, 'That invite code wasn’t found. Check it, or leave it empty.') } }
      if (n === 1) { OB.name = $('#ob-name').value.trim().replace(/\s+/g, ' '); if (OB.name.length < 2) return renderSetup(user, 'Enter a name with at least 2 letters.') }
      if (n === 2) { const c = await cityName($('#ob-city').value).catch(() => null); if (!c) { OB.city = $('#ob-city').value; return renderSetup(user, 'Pick your city from the list. Add the state if needed, like “Springfield, IL”.') } OB.city = c }
      if (n === 3 && !OB.sports.size) return renderSetup(user, 'Pick at least one sport.');
      if (n === 4) { OB.ft = $('#ob-ft').value; OB.inch = $('#ob-in').value; OB.lb = $('#ob-lb').value }
      obMove(1); return renderSetup(user);
    }
    if (a === 'save') return saveSetup(user, e.target.closest('button'));
    if (a === 'push') { await enablePush(true); OB.step = 7; return renderSetup(user) }

    if (a === 'done') { OB.step = 7; return renderSetup(user) }
  };
  async function pickPhoto() {
    pickFile('image/*', false, async f => {
      const cut = await cropPhoto(f, { ratio: 1, round: true, title: 'Crop profile picture' });
      if (cut) { try { OB.photo = await encodeImage(cut, 256, { quality: 0.78, limit: 39000 }) } catch { } }
      renderSetup(user);
    });
  }
}
async function saveSetup(user, btn) {
  if (OB.saved) { OB.step = 6; return renderSetup(user) }
  btn.disabled = true; btn.textContent = 'Saving…';
  const heightIn = OB.ft ? (+OB.ft * 12 + (+OB.inch || 0)) : 0, weightLb = Math.round(+OB.lb) || 0;
  try {
    await setDoc(doc(db, 'users', user.uid), { name: OB.name, city: OB.city, sports: OB.role === 'player' ? [...SPORTS].filter(s => OB.sports.has(s)) : [], role: OB.role || 'player', ...(OB.invite ? { invitedBy: OB.invite } : {}), rp: 0, wins: 0, losses: 0, adult: true, createdAt: serverTimestamp() });
    ls.set('invite', '');
    const extra = {};
    if (OB.photo) extra.photo = OB.photo;
    if (OB.role === 'player' && OB.pos.size) extra.position = [...OB.pos].join(', ');
    if (heightIn >= 48 && heightIn <= 95) extra.heightIn = heightIn;
    if (weightLb >= 60 && weightLb <= 400) extra.weightLb = weightLb;
    if (Object.keys(extra).length) await updateDoc(doc(db, 'users', user.uid), extra).catch(e => console.error(e));
    OB.saved = true; S.uid = user.uid; OB.step = 6; renderSetup(user);
  } catch (err) { console.error(err); renderSetup(user, 'Couldn’t save your player card. Check your connection and try again.') }
}
// Last screen: your new Rookie card, then into the app.
function youreIn(user) {
  showGate(`<div class="ob ob-done"><div class="ob-body">
    <p class="ob-kicker">You’re in</p><h2 class="ob-h">Welcome to NextMatch, ${esc(OB.name.split(' ')[0])}.</h2>
    ${OB.role && OB.role !== 'player' ? `<p class="ob-sub">${OB.role === 'scout' ? 'Your Scout account is ready. Open any player’s profile to see their scout report and add them to your watch list.' : 'You’re set up as a viewer. Follow games, rankings and highlights. Switch to a player account any time to play.'}</p>` : ''}
    <section class="card season metal m-rookie ob-card" ${OB.role && OB.role !== 'player' ? 'hidden' : ''}><div class="season-top"><div style="min-width:0"><div class="label">${esc(OB.city)}</div><div class="big" style="margin-top:8px">0<small>player points</small></div></div><span class="tier">★ Rookie</span></div>
      <div class="ob-card-who">${OB.photo ? `<img src="${OB.photo}" alt="">` : `<span class="avatar">${esc(OB.name[0] || '?')}</span>`}<span><b>${esc(OB.name)}</b><small>${esc([...OB.sports].join(' · '))}${OB.pos.size ? ' · ' + esc([...OB.pos].slice(0, 2).join(', ')) : ''}</small></span></div>
      <p class="ob-card-next">1,000 points to Contender. Win your first game to get started.</p></section>
    <button class="btn btn-primary ob-next" data-go="play">Find a game</button><button type="button" class="ob-skip" data-go="friends">Add friends</button></div></div>`);
  $('#gatebody').onclick = e => { const b = e.target.closest('[data-go]'); if (!b) return; const to = b.dataset.go; enterApp(user); if (to === 'play') go('play', { play: 'games' }); else setTimeout(() => openSearch('players'), 300) };
}

onAuthStateChanged(auth, async user => {
  window.__nmStarted = true; document.querySelector('body > .setup-box')?.remove();
  unsubAll();
  if (!user) { appReady(); if (S.uid) gateMode = 'signin'; S.uid = null; S.me = null; S.tab = 'today'; $('#overlay').innerHTML = ''; renderGate(); return }
  S.uid = user.uid;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (!snap.exists()) { appReady(); renderSetup(user) } else enterApp(user, snap.data());
  } catch (err) { console.error(err); showGate(`<div class="wordmark">NextMatch<small>Sports &amp; Fitness</small></div><h1>Can’t <span>connect.</span></h1><p>Check your internet connection, then refresh the page.</p>`) }
});

function enterApp(user, data) {
  S.me = data ? { id: user.uid, ...data } : S.me;
  const reveal = () => { $('#gate').hidden = true; $('#app').hidden = false; $('#tabbar').hidden = false; render(); appReady() };
  if (READY || S.tab !== 'today' || location.hash.length > 1) reveal(); else waitForToday(reveal);
  subs.push(onSnapshot(doc(db, 'users', S.uid), d => { if (d.exists()) { const cityChanged = S.me?.city !== d.data().city; S.me = { id: S.uid, ...d.data() }; if (cityChanged || !citySubs.length) subscribeCity(); renderSoon(); pgWatch() } }, fail('your profile')));
  pgSubscribe(); iapStart();
  // Organizer tools: games I host, my weekly games and the rec center pages I help run.
  subs.push(onSnapshot(query(collection(db, 'runs'), where('hostUid', '==', S.uid), limit(60)), q => { S.myRuns = q.docs.map(d => ({ id: d.id, ...d.data() })); drawOrgDash(); drawRunPage() }, fail('your open runs')));
  subs.push(onSnapshot(query(collection(db, 'games'), where('hostUid', '==', S.uid), limit(150)), q => { S.hosted = q.docs.map(d => ({ id: d.id, ...d.data() })); drawOrgDash() }, fail('hosted games')));
  subs.push(onSnapshot(query(collection(db, 'series'), where('hostUid', '==', S.uid), limit(30)), q => { S.mySeries = q.docs.map(d => ({ id: d.id, ...d.data() })); drawOrgDash() }, fail('weekly games')));
  subs.push(onSnapshot(query(collection(db, 'centers'), where('staff', 'array-contains', S.uid), limit(10)), q => { S.myCenters = q.docs.map(d => ({ id: d.id, ...d.data() })); drawOrgDash() }, fail('rec centers')));
  subs.push(onSnapshot(doc(db, 'config', 'launchFree'), d => { S.launchFreeCount = d.data()?.count || 0 }, () => { }));
  subs.push(onSnapshot(doc(db, 'config', 'app'), d => { const on = !!d.data()?.paywall, adm = (d.data()?.admins || []).map(x => String(x).toLowerCase()), isAdm = adm.includes(S.uid.toLowerCase()) || adm.includes((auth.currentUser?.email || '').toLowerCase()); if (on !== S.paywall || isAdm !== !!S.admin) { S.paywall = on; S.admin = isAdm; renderSoon() } }, () => { }));
  subs.push(onSnapshot(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(120)), q => { S.posts = q.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.posts = true; preloadPosts(S.posts); ensureUsers(S.posts.map(p => p.uid)); renderSoon() }, fail('posts')));
  subs.push(onSnapshot(collection(db, 'users', S.uid, 'following'), q => {
    S.following = new Set(q.docs.map(d => d.id));
    // Older adds were saved without who they were to; fill that in so the other player sees the request.
    q.docs.forEach(d => { if (!d.data().to && !d.metadata?.hasPendingWrites) setDoc(d.ref, { at: d.data().at || serverTimestamp(), to: d.id, from: S.uid }).catch(() => { }) });
    renderSoon();
  }, fail('follows')));
  // Everyone who added you. Added you + you added them = friends; added you only = a friend request.
  subs.push(onSnapshot(query(collectionGroup(db, 'following'), where('to', '==', S.uid), limit(500)), q => { S.followers = new Set(q.docs.map(d => d.ref.parent.parent.id)); renderSoon() }, fail('friend requests')));
  subs.push(onSnapshot(collection(db, 'users', S.uid, 'workouts'), q => { S.workouts = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('workouts')));
  subs.push(onSnapshot(query(collection(db, 'conversations'), where('members', 'array-contains', S.uid), orderBy('updatedAt', 'desc'), limit(50)), q => { S.convos = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('messages')));
  // Chats you started with a team.
  subs.push(onSnapshot(query(collection(db, 'teamInbox'), where('uid', '==', S.uid), limit(50)), q => { S.tinbox = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('team chats')));
  startPresence();
  subs.push(onSnapshot(query(collection(db, 'games'), where('players', 'array-contains', S.uid), orderBy('when', 'desc'), limit(40)), q => { S.myGames = q.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.myGames = true; S.myGames.forEach(g => ensureUsers([...g.home, ...g.away])); renderSoon() }, fail('your games')));
  // Games where another player challenged you by name.
  // The #1 player on all of NextMatch (most player points) gets the "Best in the World" title.
  subs.push(onSnapshot(query(collection(db, 'users'), orderBy('rp', 'desc'), limit(1)), q => { const d = q.docs[0]; const id = d && (d.data().rp || 0) > 0 ? d.id : ''; if (id !== S.worldBest) { S.worldBest = id; renderSoon() } }, () => { S.worldBest = S.worldBest ?? '' }));
  subs.push(onSnapshot(query(collection(db, 'games'), where('challengedUid', '==', S.uid), limit(20)), q => { S.challenges = q.docs.map(d => ({ id: d.id, ...d.data() })); ensureUsers(S.challenges.map(g => g.hostUid)); renderSoon() }, fail('challenges')));
  subs.push(onSnapshot(query(collection(db, 'teams'), where('members', 'array-contains', S.uid), limit(20)), q => { S.myTeams = q.docs.map(d => ({ id: d.id, ...d.data() })); S.myTeams.forEach(t => S.teamCache[t.id] = t); renderSoon() }, fail('your teams')));
  subs.push(onSnapshot(query(collection(db, 'users', S.uid, 'notifications'), orderBy('at', 'desc'), limit(50)), q => { S.notifs = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon(); if ($('#notifsheet')) openNotifs(false) }, fail('notifications')));
  subs.push(onSnapshot(collection(db, 'users', S.uid, 'blocked'), q => { S.blocked = new Set(q.docs.map(d => d.id)); renderSoon() }, fail('blocked players')));
  subs.push(onSnapshot(query(collection(db, 'leagues'), where('staff', 'array-contains', S.uid), limit(50)), q => { S.staffLeagues = q.docs.map(d => ({ id: d.id, ...d.data() })); S.staffLeagues.forEach(l => S.leagueCache[l.id] = l); renderSoon() }, fail('your seasons')));
  subs.push(onSnapshot(query(collectionGroup(db, 'kids'), where('parentUid', '==', S.uid)), q => { S.myKids = q.docs.map(d => ({ id: d.id, teamId: d.ref.parent.parent.id, ...d.data() })); renderSoon() }, fail('your kids')));
  render();
  route();
  if (FEATURES.pushKey && (NATIVE ? nativePerm === 'granted' : 'Notification' in window && Notification.permission === 'granted')) enablePush(true);
}
function subscribeCity() {
  citySubs.forEach(u => u()); citySubs = []; S.loaded.games = S.loaded.players = false;
  const since = startOfDay(); since.setDate(since.getDate() - 3);
  citySubs.push(onSnapshot(query(collection(db, 'games'), where('city', '==', myCity()), where('when', '>=', Timestamp.fromDate(since)), orderBy('when'), limit(150)), q => { S.games = q.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.games = true; S.games.forEach(g => ensureUsers([...g.home, ...g.away])); renderSoon() }, fail('games')));
  citySubs.push(onSnapshot(query(collectionGroup(db, 'here'), where('city', '==', myCity()), where('at', '>=', Timestamp.fromMillis(Date.now() - HERE_MS)), limit(100)), q => { S.here = q.docs.map(d => d.data()); renderSoon() }, fail('check-ins')));
  citySubs.push(onSnapshot(query(collection(db, 'runs'), where('city', '==', myCity()), where('endsAt', '>=', Timestamp.now()), orderBy('endsAt'), limit(60)), q => { S.runs = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon(); drawRunPage() }, fail('open runs')));
  citySubs.push(onSnapshot(query(collection(db, 'places'), where('city', '==', myCity()), limit(300)), q => { S.places = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('places')));
  citySubs.push(onSnapshot(query(collection(db, 'teams'), where('city', '==', myCity()), limit(100)), q => { S.teams = q.docs.map(d => ({ id: d.id, ...d.data() })); S.teams.forEach(t => S.teamCache[t.id] = t); S.loaded.teams = true; renderSoon() }, fail('teams')));
  citySubs.push(onSnapshot(query(collection(db, 'leagues'), where('city', '==', myCity()), limit(60)), q => { S.leagues = q.docs.map(d => ({ id: d.id, ...d.data() })); S.leagues.forEach(l => S.leagueCache[l.id] = l); S.loaded.leagues = true; renderSoon() }, fail('seasons')));
  citySubs.push(onSnapshot(query(collection(db, 'users'), where('city', '==', myCity()), limit(300)), q => { S.players = q.docs.map(d => ({ id: d.id, ...d.data() })); S.players.forEach(p => S.users[p.id] = p); S.loaded.players = true; renderSoon() }, fail('players')));
}

/* ================= Rendering ================= */
let raf = 0;
function renderSoon() { cancelAnimationFrame(raf); raf = requestAnimationFrame(render) }
// While a sheet or full page is open, the page underneath is held still: on iPhones, tapping a text box would
// otherwise scroll the page behind (the feed showed through above the keyboard, and you came back to a
// different post). The open sheet also follows the part of the screen the keyboard leaves free.
const LOCK = { on: false, y: 0 };
function lockPage() { if (LOCK.on) return; LOCK.on = true; LOCK.y = scrollY; Object.assign(document.body.style, { position: 'fixed', top: -LOCK.y + 'px', left: '0', right: '0', width: '100%' }) }
function unlockPage() { if (!LOCK.on) return; LOCK.on = false; Object.assign(document.body.style, { position: '', top: '', left: '', right: '', width: '' }); scrollTo(0, LOCK.y) }
new MutationObserver(() => { if (!document.querySelector('#overlay .sheet-back:not(.out)')) unlockPage() }).observe(document.getElementById('overlay'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
if (window.visualViewport) { const vv = visualViewport, fit = () => { const r = document.documentElement.style; r.setProperty('--vvh', vv.height + 'px'); r.setProperty('--vvt', vv.offsetTop + 'px') }; vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit() }
// A page opened from Settings gets a "‹ Settings" button (and a left-to-right swipe) back to Settings.
let setClosedAt = 0;
function sheet(html, kind = '', opts = {}) {
  const prev = $('#sb'), fs = kind !== 'settings' && (prev ? prev.dataset.kind === 'settings' || prev.dataset.fs === '1' : Date.now() - setClosedAt < 600);
  $('#overlay').innerHTML = `<div class="sheet-back${opts.instant ? ' instant' : ''}" id="sb" role="dialog" aria-modal="true" data-kind="${kind}"${fs ? ' data-fs="1"' : ''}><div class="sheet"><div class="grab"></div>${fs ? '<button class="sheet-backbtn" onclick="backToSettings()" aria-label="Back to Settings">‹ Settings</button>' : ''}<div id="sheetbody">${html}</div></div></div>`;
  if (fs) { const own = $('#sb .sp-back'); if (own) { $('#sb .sheet-backbtn').remove(); own.removeAttribute('onclick'); own.setAttribute('aria-label', 'Back to Settings'); own.onclick = backToSettings } }
  if (opts.instant) requestAnimationFrame(() => requestAnimationFrame(() => $('#sb')?.classList.remove('instant')));
  $('#sb').onclick = e => { if (e.target.id === 'sb') closeSheet() }; if (kind !== 'postgame') swipeDown($('#sb .sheet'), closeSheet); lockPage(); if (matchMedia('(hover:hover) and (pointer:fine)').matches) setTimeout(() => $('#sb .sheet')?.querySelector('input:not([type=checkbox]):not([type=radio]),textarea')?.focus(), 30) }
function backToSettings() { commentSub?.(); commentSub = null; sheetSub?.(); sheetSub = null; openSettings({ instant: true }) }
// Pop-ups that slide up from the bottom can be swiped back down: drag from the handle, or from anywhere
// in the pop-up when it's scrolled to the top. Let go past about a third (or flick down) and it closes.
function swipeDown(el, close) {
  if (!el) return; let y0 = null, x0 = 0, t0 = 0, dy = 0, dragging = false;
  el.addEventListener('touchstart', e => { if (e.touches.length !== 1 || matchMedia('(min-width:640px)').matches) return; const onGrab = !!e.target.closest('.grab,.np-grab,.rc-grab'); if (!onGrab && el.scrollTop > 0) return; if (e.target.closest('input[type=range],.chat-swipe,.cal-strip,.lk-grid,.np-themes,.ed-row,.nf-rqbox')) return; y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = Date.now(); dy = 0; dragging = false }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (y0 === null) return; dy = e.touches[0].clientY - y0;
    if (!dragging && Math.abs(e.touches[0].clientX - x0) > Math.abs(dy)) { y0 = null; return }
    if (!dragging) { if (dy > 8 && el.scrollTop <= 0) { dragging = true; el.style.transition = 'none' } else if (dy < 0) { y0 = null; return } else return }
    e.preventDefault(); el.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  const end = () => {
    if (y0 === null) return; y0 = null; if (!dragging) return; dragging = false; el.style.transition = '';
    const fast = dy / Math.max(1, Date.now() - t0) > 0.6;
    if (dy > el.offsetHeight / 3 || (fast && dy > 40)) { el.style.transform = `translateY(${el.offsetHeight}px)`; setTimeout(close, 180) } else el.style.transform = '';
  };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}
function closeSheet() {
  commentSub?.(); commentSub = null; sheetSub?.(); sheetSub = null; S.sheetGame = null;
  // Let the sheet slide back down before removing it. The ids come off right away so the rest of the app sees it as closed.
  const back = $('#sb'); if (!back) return;
  if (back.dataset.kind === 'settings' || back.dataset.fs === '1') setClosedAt = Date.now();
  back.removeAttribute('id'); back.querySelector('#sheetbody')?.removeAttribute('id'); back.classList.add('out'); unlockPage();
  setTimeout(() => back.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#sb')) closeSheet(); else if (document.querySelector('.rc-panel')) closeReelComments(); else if ($('.reels')) closeOverlay() } });
// The five main pages. Opening anything else from one of them remembers it (and how far you'd scrolled),
// so a swipe in from the left edge brings you back there.
const MAIN_TABS = new Set(['today', 'play', 'feed', 'map', 'me']);
function rememberBack(to) { if (MAIN_TABS.has(S.tab) && !MAIN_TABS.has(to)) S.backTo = { tab: S.tab, play: S.play, feed: S.feed, y: scrollY } }
function goBack() {
  if (S.tab === 'chat') return go('messages');
  const b = S.backTo || { tab: 'today' }, o = {}; ['play', 'feed'].forEach(k => { if (b[k] !== undefined) o[k] = b[k] });
  go(b.tab || 'today', o); if (b.y) { scrollTo(0, b.y); requestAnimationFrame(() => scrollTo(0, b.y)) }
}
function go(tab, opts = {}) {
  // Keep a copy of the page you're leaving, so swiping back shows it underneath (see "Swipes").
  if (tab !== S.tab && innerWidth < 960) { if (MAIN_TABS.has(S.tab) && !MAIN_TABS.has(tab)) { SNAP.back = snapView(); SNAP.backTab = S.tab } if (S.tab === 'messages') SNAP.messages = snapView() }
  // Remember where you came from, so a swipe back out of Messages returns there.
  rememberBack(tab);
  S.tab = tab; Object.assign(S, opts); showBar(); closeCreate();
  if (tab !== 'chat') { threadSub?.(); threadSub = null; S.chat = null }
  if (tab !== 'messages' && tab !== 'chat') watchPresence([])
  if (tab !== 'team') { teamSubs.forEach(u => u()); teamSubs = []; teamInside = []; teamInsideId = null }
  if (tab !== 'league') { pageSubs.forEach(u => u()); pageSubs = [] }
  render(); window.scrollTo(0, 0);
}

/* Links like https://your-site.web.app/#game/abc open the right screen (used by notifications). */
async function route() {
  const h = decodeURIComponent(location.hash.slice(1)); if (!h || !S.me) return;
  history.replaceState(null, '', location.pathname);
  routeTo(h);
}
function routeTo(h) {
  const [kind, id] = String(h).split('/');
  if (kind === 'game' && id) openGame(id);
  else if (kind === 'team' && id) openTeam(id);
  else if (kind === 'place' && id) { go('map'); openPlace(id) }
  else if (kind === 'league' && id) openLeague(id);
  else if (kind === 'chat' && id) openThread(id);
  else if (kind === 'notifications') openNotifs();
  else if (kind === 'profile' && id) openProfile(id);
  else if ((kind === 'post' || kind === 'comments') && id) openPostById(id);
  else if (kind === 'tour' && id) openChat({ kind: 'tour', id });
  else if (kind === 'tin' && id) openTinById(id);
  else if (kind === 'messages') go('messages');
  // From the newer alerts: main pages and Play sections.
  else if (kind === 'today') go('today');
  else if (kind === 'play' || kind === 'rankings' || kind === 'tournaments') { S.play = { play: 'games', rankings: 'players', tournaments: 'tours' }[kind]; go('play'); render() }
  else if (kind === 'profile') openProfile(S.uid);
}
// From a notification: open a post's page (with its comments), loading the post if it isn't on screen yet.
async function openPostById(pid) {
  let p = findPost(pid);
  if (!p) { try { const d = await getDoc(doc(db, 'posts', pid)); if (!d.exists()) return toast('That post was deleted.'); p = { id: d.id, ...d.data() }; S.postCache[pid] = p } catch (e) { console.error(e); return } }
  openComments(pid, p.uid);
}
async function openTinById(cid) {
  try { const d = await getDoc(doc(db, 'teamInbox', cid)); if (!d.exists()) return go('messages'); const m = { id: cid, ...d.data() }; if (m.uid !== S.uid) S.inboxAs = m.teamId; openChat({ kind: 'tin', id: cid, meta: m }) } catch (e) { console.error(e); go('messages') }
}
window.addEventListener('hashchange', route);

const TABS = [['today', 'Today'], ['play', 'Play'], ['create', ''], ['feed', 'Feed'], ['map', 'Map']];
function shell() {
  const on = ['profile', 'team', 'league'].includes(S.tab) ? 'play' : S.tab;
  $('#tabbar').innerHTML = `<div class="rail-brand wordmark">NextMatch<small>Sports &amp; Fitness</small></div>` + TABS.map(([k, l]) => k === 'create' ? `<button class="tab-create ${$('#fab') ? 'open' : ''}" aria-label="Create" aria-haspopup="menu" onclick="openCreate()"><span>${ic('plus')}</span></button>` : `<button class="tab ${on === k ? 'on' : ''}" aria-label="${l}" ${on === k ? 'aria-current="page"' : ''} onclick="go('${k}')">${ic(k)}<span>${l}</span></button>`).join('') + `<button class="tab desk-only ${['messages', 'chat'].includes(S.tab) ? 'on' : ''}" onclick="S.thread=null;go('messages')">${ic('msg')}<span>Messages</span></button><button class="tab desk-only ${S.tab === 'me' ? 'on' : ''}" onclick="go('me')">${ic('me')}<span>Profile</span></button><div class="rail-foot">Adults 18+ · Points have no cash value.</div>`;
  const unread = S.convos.filter(c => isUnread(c) && !S.blocked.has(otherOf(c))).length, bell = S.notifs.filter(n => !n.read).length;
  // Your profile picture at the top right opens your profile (like Facebook).
  $('#btn-me').innerHTML = avatar(myName(), 'xs', photoOf(S.uid)); $('#btn-me').classList.toggle('on', S.tab === 'me'); $('#btn-me').setAttribute('aria-current', S.tab === 'me' ? 'page' : 'false');
  $('#btn-msg').innerHTML = ic('msg') + (unread ? `<span class="badge-count">${unread}</span>` : '');
  $('#btn-bell').innerHTML = ic('bell') + (bell ? `<span class="badge-count">${bell > 9 ? '9+' : bell}</span>` : '');
  $('#cityname').textContent = myCity();
}
function render() {
  if (!S.me || $('#app').hidden) return;
  widgetSync();
  // Keep whatever someone is typing when live data re-renders the page.
  const a = document.activeElement, keep = a && a.id && $('#view').contains(a) ? { id: a.id, v: a.value, s: a.selectionStart } : null;
  shell();
  const V = { today, play, feed, map: mapPage, me: mePage, messages, chat: chatPage, profile: profilePage, team: teamPage, league: leaguePage }[S.tab] || today;
  const vt = {}; document.querySelectorAll('#view video.auto-vid').forEach(v => { if (v.currentTime) vt[v.src] = v.currentTime });
  // A new page is drawn from scratch. When the same page redraws because data changed (a like, a new
  // message, someone coming online), only the parts that changed are updated, so pictures and videos
  // don't reload and the screen doesn't jump.
  const view = $('#view'), html = V();
  if (view.dataset.tab === S.tab && S.tab !== 'map' && view.firstChild) morph(view, html); else { view.innerHTML = html; view.dataset.tab = S.tab }
  bindAutoVideos(view, vt); watchMore(view);
  if (keep) { const el = document.getElementById(keep.id); if (el) { el.value = keep.v; el.focus(); try { el.setSelectionRange(keep.s, keep.s) } catch { } } }
  if (S.tab === 'map') mountMap();
  document.body.classList.toggle('in-chat', S.tab === 'chat');
  if (S.tab === 'messages') bindInbox();
  if (S.tab === 'chat') { const b = $('#bubbles'); if (b) { b.scrollTop = b.scrollHeight; bindAutoVideos(b) } watchPresence(S.chat?.other ? [S.chat.other] : []) }
  if (S.tab === 'team') { const b = $('#teamchat'); if (b && !b.dataset.user) b.scrollTop = b.scrollHeight }
  if ($('#sb')?.dataset.kind === 'game' && !$('#sb').contains(document.activeElement)) drawGameSheet();
}

// Updates the children of `el` to match `html`, keeping every element that stays the same.
// Elements with data-k="…" are matched by that key, so a new post at the top doesn't redraw the rest.
// data-keep leaves an element's inside alone (the map).
const MORPH_T = document.createElement('template'), MORPH_KEEP = new Set(['data-av', 'data-bound', 'data-user', 'data-lazy-done']);
function morph(el, html) { MORPH_T.innerHTML = html; morphKids(el, MORPH_T.content) }
function morphKids(a, b) {
  const keyed = new Map(); for (const c of a.children) if (c.dataset.k) keyed.set(c.dataset.k, c);
  let cur = a.firstChild;
  for (const nb of [...b.childNodes]) {
    let match = null;
    const k = nb.nodeType === 1 && nb.dataset.k;
    if (k) { match = keyed.get(k); if (match && match.tagName !== nb.tagName) match = null; if (match) keyed.delete(k) }
    else if (cur && cur.nodeType === nb.nodeType && (nb.nodeType !== 1 || (cur.tagName === nb.tagName && !cur.dataset.k))) match = cur;
    if (match) { if (match !== cur) a.insertBefore(match, cur); else cur = cur.nextSibling; morphNode(match, nb) }
    else a.insertBefore(nb, cur);
  }
  while (cur) { const n = cur.nextSibling; cur.remove(); cur = n }
}
function morphNode(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return }
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name) && !MORPH_KEEP.has(at.name)) a.removeAttribute(at.name);
  for (const at of b.attributes) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  if (a.tagName === 'VIDEO' || a.tagName === 'IMG' || (a.hasAttribute('data-keep') && a.firstChild)) return;
  if (a.tagName === 'TEXTAREA') { if (a !== document.activeElement) a.value = b.value; return }
  morphKids(a, b);
  if (a.tagName === 'INPUT' && a !== document.activeElement) { if (a.value !== b.value) a.value = b.value; a.checked = b.checked }
  if (a.tagName === 'SELECT' && a !== document.activeElement) a.value = b.value;
}

// Long lists draw a dozen items at a time; the next dozen are added as you scroll near the bottom.
const MORE_IO = window.IntersectionObserver ? new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; const k = e.target.dataset.more; MORE_IO.unobserve(e.target); S[k] = (S[k] || 12) + 12; renderSoon() }), { rootMargin: '600px' }) : null;
function watchMore(root) { root.querySelectorAll('[data-more]').forEach(el => MORE_IO ? MORE_IO.observe(el) : (S[el.dataset.more] = 999)) }

/* ================= Shared helpers ================= */
const ok = uid => !S.blocked.has(uid);
const nameOf = uid => uid === S.uid ? myName() : S.users[uid]?.name || 'Player';
const loadingUsers = new Set();
function ensureUsers(ids) { const miss = [...new Set(ids)].filter(u => u && !S.users[u] && !loadingUsers.has(u)); if (!miss.length) return; miss.forEach(u => loadingUsers.add(u)); Promise.all(miss.map(loadUser)).then(renderSoon) }
async function loadUser(uid) { if (S.users[uid]) return S.users[uid]; try { const d = await getDoc(doc(db, 'users', uid)); if (d.exists()) S.users[uid] = { id: uid, ...d.data() } } catch (e) { console.error(e) } return S.users[uid] }
const myTeamIds = () => new Set(S.myTeams.map(t => t.id));
const fpTotal = () => S.workouts.reduce((t, w) => t + (w.fp || 0), 0);

/* ================= Games ================= */
const mine = g => g.players?.includes(S.uid);
const sideOf = (g, uid = S.uid) => g.home?.includes(uid) ? 'home' : g.away?.includes(uid) ? 'away' : null;
const other = s => s === 'home' ? 'away' : 'home';
const size = g => parseInt(g.format);
function sideName(g, s) {
  if (g[s + 'TeamName']) return g[s + 'TeamName'];
  const ids = g[s] || [];
  if (!ids.length) return s === 'home' ? g.hostName : 'Open';
  return nameOf(ids[0]) + (ids.length > 1 ? ` +${ids.length - 1}` : '');
}
const gameTitle = g => g.away?.length || g.awayTeamName ? `${sideName(g, 'home')} vs ${sideName(g, 'away')}` : sideName(g, 'home');
const getGame = id => S.gameCache[id] || S.games.find(x => x.id === id) || S.myGames.find(x => x.id === id) || S.challenges.find(x => x.id === id);
const started = g => toDate(g.when) <= new Date();
// Games can be scored from an hour before their start time (players who start early, or "Now" games).
const canScore = g => toDate(g.when) - Date.now() <= 36e5;
function canJoin(g, s) {
  if (g.status !== 'open' || mine(g) || (g[s] || []).length >= size(g)) return false;
  // A challenge to one player keeps the other side for them until they accept.
  if (s === 'away' && g.challengedUid && !g.away.length && g.challengedUid !== S.uid) return false;
  const tid = g[s + 'TeamId']; return !tid || myTeamIds().has(tid);
}
// Challenges waiting for my answer: to me by name, or to a team I captain.
const challengeForMe = g => g.status === 'open' && !started(g) && !(g.away || []).length && !g.leagueId && g.hostUid !== S.uid && ok(g.hostUid)
  && (g.challengedUid === S.uid || (!!g.awayTeamId && S.myTeams.some(t => t.id === g.awayTeamId && t.captainUid === S.uid)));
function myChallenges() { const seen = new Set(); return [...S.challenges, ...S.games].filter(g => !seen.has(g.id) && seen.add(g.id) && challengeForMe(g)).sort((a, b) => toDate(a.when) - toDate(b.when)) }
// Accepting a challenge asks the same question: do you have a game ball? Both can bring one.
function acceptChallenge(id) {
  if (needPlan()) return; const g = getGame(id); if (!g || !challengeForMe(g)) return toast('That challenge is no longer open.');
  const theirs = (g.balls || []).length;
  sheet(`<h2>${ballIcon('')} Do you have a game ball?</h2><p class="muted" style="margin-top:6px">${theirs ? `${esc(g.hostName.split(' ')[0])} is bringing a ball. You can bring yours too and pick which one to use when you get there.` : `${esc(g.hostName.split(' ')[0])} doesn’t have a ball. Someone needs to bring one.`}</p><div class="actions" style="flex-direction:column;align-items:stretch"><button class="btn btn-primary" onclick="acceptWithBall('${id}',true)">Yes, I’ll bring a ball</button><button class="btn btn-ghost" onclick="acceptWithBall('${id}',false)">No, I don’t have one</button></div>`);
}
async function acceptWithBall(id, ball) {
  const g = getGame(id); if (!g) return closeSheet();
  if (!ball && !(g.balls || []).length && !confirm('Nobody has a ball for this game yet. Accept anyway? Sort it out with them in Messages before game time.')) return;
  closeSheet(); await joinGame(id, 'away', ball);
}
// Who's bringing a game ball: shown on the game, with a button to say you'll bring one (or won't after all).
const ballIcon = sport => `<span class="ball-ic" aria-hidden="true">${sport === 'Flag football' || sport === 'Football' ? '🏈' : '🏀'}</span>`;
function ballLine(g) {
  if (g.status === 'final' || !sideOf(g)) return '';
  const b = (g.balls || []).filter(u => (g.players || []).includes(u)), mine = b.includes(S.uid);
  return `<div class="ball-line ${b.length ? '' : 'none'}">${ballIcon(g.sport)}<span>${b.length ? `<b>Game ball:</b> ${b.length === 1 && mine ? 'You’re bringing one' : `${b.map(u => u === S.uid ? 'you' : esc(nameOf(u).split(' ')[0])).join(' and ')} ${b.length > 1 ? 'are each bringing one · pick one when you get there' : 'is bringing one'}`}` : '<b>No one has a ball yet.</b> Someone needs to bring one.'}</span><button class="btn btn-ghost btn-sm" onclick="toggleBall('${g.id}')">${mine ? 'I can’t bring it' : 'I’ll bring one'}</button></div>`;
}
async function toggleBall(id) { const g = getGame(id); if (!g) return; const mine = (g.balls || []).includes(S.uid); try { await updateDoc(doc(db, 'games', id), { balls: mine ? arrayRemove(S.uid) : arrayUnion(S.uid) }); toast(mine ? 'Got it. Someone else needs to bring a ball.' : 'Thanks! You’re bringing the ball.') } catch (e) { console.error(e); toast('Couldn’t save. Try again.') } }
async function declineChallenge(id) {
  const g = getGame(id); if (!g || !challengeForMe(g)) return toast('That challenge is no longer open.');
  try { await updateDoc(doc(db, 'games', id), { status: 'declined', responseBy: S.uid }); closeSheet(); toast('Challenge declined. ' + nameOf(g.hostUid).split(' ')[0] + ' will be told.') } catch (e) { console.error(e); toast('Couldn’t decline. Try again.') }
}
const needsMyConfirm = g => g.status === 'reported' && sideOf(g) && sideOf(g) !== g.report.side;
function statusChip(g) {
  if (g.status === 'final') return `<span class="chip-s final">Final ${g.final.home}–${g.final.away}</span>`;
  if (g.status === 'confirmed') return '<span class="chip-s">Awarding points…</span>';
  if (g.status === 'reported') return `<span class="chip-s warn">${needsMyConfirm(g) ? 'Confirm score' : 'Score reported'}</span>`;
  if (g.status === 'disputed') return '<span class="chip-s bad">Disputed</span>';
  if (g.status === 'declined') return '<span class="chip-s bad">Declined</span>';
  if (started(g) && mine(g)) return '<span class="chip-s warn">Report score</span>';
  return '';
}
function gameRow(g) {
  const w = toDate(g.when), n = (g.home?.length || 0) + (g.away?.length || 0), sd = sideOf(g);
  const lv = liveOf(g);
  const line = lv ? `<span class="live-tag">Live</span> ${lv.h}–${lv.a}` : g.status !== 'open' || started(g) ? statusChip(g) : `${sd ? (g.hostUid === S.uid ? '★ Your game' : '✓ You’re in') : esc(g.need)} · ${n}/${size(g) * 2} players`;
  return `<button class="game ${sportCls(g.sport)}" onclick="openGame('${g.id}')"><div class="fmt">${esc(g.format)}<small>${sportTag(g.sport)}</small></div><div style="min-width:0"><h3>${esc(gameTitle(g))}</h3><div class="sub">${esc(g.venue)}${modeFull(g) ? ' · ' + esc(modeFull(g).name) : ''}</div><div class="sub" style="color:var(--sport);font-weight:700">${line}</div></div><div class="right"><span class="time">${dayLabel(w) === 'Today' ? timeOf(w) : w.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><span class="rp">Win +${WIN_POINTS}</span></div></button>`;
}

function openGame(id) {
  S.sheetGame = id;
  sheet('<div class="loading">Loading game…</div>', 'game');
  sheetSub?.(); sheetSub = onSnapshot(doc(db, 'games', id), d => {
    if (S.sheetGame !== id) return;
    if (!d.exists()) { $('#sheetbody').innerHTML = '<h2>Game not found</h2><p class="muted">The host may have canceled it.</p><div class="actions"><button class="btn btn-primary" onclick="closeSheet()">OK</button></div>'; return }
    S.gameCache[id] = { id, ...d.data() }; ensureUsers([...S.gameCache[id].home, ...S.gameCache[id].away]); drawGameSheet();
  }, fail('this game'));
}
function drawGameSheet() {
  const g = getGame(S.sheetGame); if (!g || !$('#sheetbody') || $('#sb')?.dataset.kind !== 'game') return;
  const keep = $('#rf') ? [...$('#rf').querySelectorAll('input')].map(i => [i.id, i.value]) : null;
  const keepY = $('#rfy, #cfk') ? [...document.querySelectorAll('#rfy input, #cfk input')].map(i => [i.id, i.value]) : null;
  const w = toDate(g.when), sd = sideOf(g), host = g.hostUid === S.uid;
  // Season games: load the season; youth games: load my team's kids so I can enter their points.
  const L = g.leagueId && S.leagueCache[g.leagueId];
  if (g.leagueId && !L) getDoc(doc(db, 'leagues', g.leagueId)).then(d => { if (d.exists()) { S.leagueCache[d.id] = { id: d.id, ...d.data() }; drawGameSheet() } }).catch(() => { });
  const youth = L?.division === 'youth' || g.sport === 'Football', myTeam = sd && g[sd + 'TeamId'];
  if (youth && myTeam) watchKids(myTeam);
  const myKids = youth && myTeam ? (S.kidsByTeam[myTeam] || []).filter(k => k.status === 'approved') : [];
  const kidInputs = (prefix, label) => myKids.length ? `<fieldset class="rf-side rf-kids"><legend><span>${esc(label)}</span><b id="${prefix}-total">0</b></legend>${myKids.map(k => `<label class="rf-p" for="${prefix}-${k.id}"><span>${k.jersey ? '#' + esc(k.jersey) + ' ' : ''}${esc(k.name)}</span><input id="${prefix}-${k.id}" data-kid="${k.id}" type="number" inputmode="numeric" min="0" max="999" placeholder="0" aria-label="Points scored by ${esc(k.name)}"></label>`).join('')}</fieldset>` : `<p class="muted" style="font-size:12px;margin-top:8px">No approved players on your team yet, so no individual points will be recorded.</p>`;
  const col = s => `<div class="side-col"><div class="label">${s === 'home' ? 'Home' : 'Away'}${g[s + 'TeamName'] ? ' · Team' : ''}</div>${!g[s + 'TeamName'] && (g[s] || []).length === 1 ? `<button class="side-name" onclick="closeSheet();openProfile('${g[s][0]}')"><h3>${esc(sideName(g, s))}${g[s][0] === g.hostUid ? ' <small>★ Host</small>' : ''}</h3></button><div class="roster" hidden>` : `<h3>${esc(sideName(g, s))}</h3><div class="roster">`}${(g[s] || []).map(u => `<button class="chip" onclick="closeSheet();openProfile('${u}')">${esc(nameOf(u))}${u === g.hostUid ? ' ★' : ''}</button>`).join('') || '<span class="muted" style="font-size:13px">No one yet</span>'}</div><div class="muted" style="font-size:12px;margin-top:8px">${(g[s] || []).length}/${size(g)}</div>${canJoin(g, s) ? `<button class="btn btn-primary btn-sm" style="margin-top:10px" onclick="joinGame('${g.id}','${s}')">Join ${s}</button>` : g[s + 'TeamId'] && !myTeamIds().has(g[s + 'TeamId']) && !mine(g) && g.status === 'open' ? '<p class="muted" style="font-size:12px;margin-top:8px">Team members only</p>' : ''}</div>`;
  let result = '';
  if (g.status === 'declined') result = `<div class="result-box bad"><div class="label">Challenge declined</div><p>${esc(nameOf(g.responseBy))} said no to this one.</p></div>`;
  else if (challengeForMe(g)) result = `<div class="result-box"><div class="label">${g.challengedUid === S.uid ? 'You’ve been challenged' : 'Your team has been challenged'}</div><p>${esc(g.hostName)} wants to play ${esc(g.format)}${modeFull(g) ? ': <b>' + esc(modeFull(g).name) + '</b>' : ''}. Check the rules below, then accept to take the other side.</p></div>`;
  else if (g.status === 'final' && (g.final.youth || youth)) result = `<div class="result-box final"><div class="label">Final · confirmed by both coaches</div><div class="final-score">${g.final.home}–${g.final.away}</div><p>${g.final.winner ? esc(sideName(g, g.final.winner)) + ' wins.' : 'A draw.'} Kids’ points are in the ${L ? `<button class="link" onclick="closeSheet();openLeague('${L.id}')">${esc(L.name)}</button>` : 'season'} leaders.</p></div>`;
  else if (g.status === 'final') result = `<div class="result-box final"><div class="label">Final · ${g.report?.side === 'host' ? 'entered by the organizer' : 'confirmed by both sides'}</div><div class="final-score">${g.final.home}–${g.final.away}</div><p>${g.final.winner ? esc(sideName(g, g.final.winner)) + ' wins.' : 'A draw.'}</p><div class="earned">${['home', 'away'].map(s => `<div class="earned-side"><span class="label">${esc(sideName(g, s))}${g.final.winner === s ? ' · Win' : ''}</span>${(g[s] || []).map(u => `<div class="earned-row ${u === S.uid ? 'me' : ''}"><span>${esc(nameOf(u))}${u === S.uid ? ' (you)' : ''}<small>${g.final.winner === s ? WIN_POINTS + ' win + ' : ''}${scoredBy(g, u, s)} scored</small></span><b>+${earnedBy(g, u, s)}</b></div>`).join('')}</div>`).join('')}</div><p class="muted" style="font-size:12px;margin-top:8px">Player points earned in this game.</p>${sideOf(g) ? `<button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="shareGame('${g.id}')">${ic('camera')} Post the result</button>` : ''}</div>`;
  else if (g.status === 'confirmed') result = `<div class="result-box"><div class="label">Score confirmed</div><div class="final-score">${g.report.home}–${g.report.away}</div><p>Awarding player points…</p></div>`;
  else if (g.organized && host && canScore(g) && ['open', 'disputed', 'reported'].includes(g.status)) result = g.home.length && g.away.length
    ? `<div class="result-box"><div class="label">You’re running this game: enter the final score</div><p class="muted" style="font-size:13px;margin-bottom:10px">It counts right away (no one has to confirm), and players get their points.</p><form class="rf" onsubmit="orgScore(event,'${g.id}')"><div class="score-form"><label for="oh"><span>${esc(sideName(g, 'home'))}</span><input id="oh" type="number" inputmode="numeric" min="0" max="999" required></label><span class="dash">–</span><label for="oa"><span>${esc(sideName(g, 'away'))}</span><input id="oa" type="number" inputmode="numeric" min="0" max="999" required></label></div><div class="actions" style="justify-content:flex-start"><button class="btn btn-primary">Save final score</button></div></form></div>`
    : `<div class="result-box"><div class="label">Waiting for players</div><p>Both sides need at least one player before you can enter a score.</p></div>`;
  else if (g.status === 'reported') {
    const r = g.report;
    result = `<div class="result-box warn"><div class="label">Score reported by ${esc(nameOf(r.by))}</div><div class="final-score">${r.home}–${r.away}</div><p>${esc(sideName(g, 'home'))} ${r.home}, ${esc(sideName(g, 'away'))} ${r.away}.</p>${r.players && !youth ? `<p class="muted" style="font-size:13px;margin-top:4px">Points: ${breakdown(g, 'home', r.players)} | ${breakdown(g, 'away', r.players)}</p>` : ''}${needsMyConfirm(g) && youth ? `<p style="margin-top:6px">Does ${r.home}–${r.away} match what happened? Add your players’ points, then confirm.</p><form id="cfk">${kidInputs('ck', 'Your players’ points')}<div class="actions" style="justify-content:flex-start"><button class="btn btn-primary btn-sm">✓ Confirm ${r.home}–${r.away}</button><button type="button" class="btn btn-ghost btn-sm" onclick="respond('${g.id}','disputed')">Dispute</button></div></form>` : needsMyConfirm(g) ? `<p style="margin-top:6px">Do the scores match what happened? Points are awarded once you confirm.</p><div class="actions" style="justify-content:flex-start"><button class="btn btn-primary btn-sm" onclick="respond('${g.id}','confirmed')">✓ Confirm ${r.home}–${r.away}</button><button class="btn btn-ghost btn-sm" onclick="respond('${g.id}','disputed')">Dispute</button></div>` : sd ? `<p class="muted" style="margin-top:6px">Waiting for someone on the ${other(r.side)} side to confirm.</p>` : ''}</div>`;
  } else if (sd && canScore(g)) {
    const ready = g.home.length && g.away.length;
    result = `<div class="result-box ${g.status === 'disputed' ? 'bad' : ''}">${g.status === 'disputed' ? `<div class="label">Score disputed</div><p style="margin-bottom:10px">The last report (${g.report.home}–${g.report.away}) was disputed. Agree on the score, then report it again.</p>` : '<div class="label">Report the final score</div>'}${ready && youth ? `<form id="rfy" class="rf"><div class="score-form"><label for="rh"><span>${esc(sideName(g, 'home'))}</span><input id="rh" type="number" inputmode="numeric" min="0" max="999" required></label><span class="dash">–</span><label for="ra"><span>${esc(sideName(g, 'away'))}</span><input id="ra" type="number" inputmode="numeric" min="0" max="999" required></label></div>${kidInputs('rk', 'Your players’ points')}<button class="btn btn-primary btn-sm" style="margin-top:12px">Submit final score</button></form><p class="muted" style="font-size:12px;margin-top:8px">The other coach confirms the score and adds their players’ points.</p>` : ready ? `<form id="rf" class="rf"><div class="rf-sides">${['home', 'away'].map(s => `<fieldset class="rf-side"><legend><span>${esc(sideName(g, s))}</span><b id="rt-${s}">0</b></legend>${g[s].map(u => `<label class="rf-p" for="rp-${u}"><span>${esc(nameOf(u))}${u === S.uid ? ' (you)' : ''}</span><input id="rp-${u}" data-side="${s}" data-uid="${u}" type="number" inputmode="numeric" min="0" max="999" placeholder="0" aria-label="Points scored by ${esc(nameOf(u))}"></label>`).join('')}</fieldset>`).join('')}</div><button class="btn btn-primary btn-sm" style="margin-top:12px">Submit final score</button></form><p class="muted" style="font-size:12px;margin-top:8px">Enter the points each player scored. Team totals add up for you. The other side confirms before anyone gets points.</p>` : '<p class="muted">Both sides need at least one player before a score can be reported.</p>'}</div>`;
  }
  $('#sheetbody').innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><span class="sportbar ${sportCls(g.sport)}"><span class="dot"></span>${esc(g.sport)} · ${esc(g.format)}${modeFull(g) ? ' · ' + esc(modeFull(g).name) : ''}</span><span style="display:flex;gap:4px"><button class="more" aria-label="Share a link to this game" onclick="shareGameLink('${g.id}')">${ic('share')}</button><button class="more" aria-label="More options" onclick="moreMenu('game','${g.id}','${g.hostUid}')">⋯</button></span></div>${g.centerId ? `<button class="league-link" onclick="openCenter('${g.centerId}')">🏟 ${esc(g.centerName || 'Rec center')} ›</button>` : ''}${g.organized ? `<p class="org-line">Organized by ${esc(g.hostName)}${host ? ' (you, not playing)' : ''}${g.seriesId ? ' · every week' : ''}</p>` : g.seriesId ? '<p class="org-line">Every week</p>' : ''}${g.leagueId ? `<button class="league-link" onclick="closeSheet();openLeague('${g.leagueId}')">${ic(L?.type === 'tournament' ? 'trophy' : 'today')} ${esc(g.leagueName || 'Season game')} ›</button>` : ''}<h2 style="margin-top:8px">${esc(gameTitle(g))}</h2><div style="display:grid;gap:4px;font-size:14px;margin-top:10px"><span>◷ ${dayLabel(w)}, ${timeOf(w)}</span><span>⌖ ${esc(g.venue)}, ${esc(g.city)} · <a class="link" href="${mapsLink(g)}" target="_blank" rel="noopener">Directions ↗</a></span>${wxLine(g)}<span style="color:var(--gold);font-weight:700">Win: +${WIN_POINTS} player points, plus 1 for every point you score</span></div>${liveBox(g)}${result}${ballLine(g)}<div class="sides-grid">${col('home')}${col('away')}</div>${modeFull(g) ? `<details class="mode-rules" open><summary class="label">Rules · ${esc(modeFull(g).name)}</summary>${rulesHTML(modeFull(g))}</details>` : `<p class="muted" style="font-size:13px;margin-top:12px">${OLD_RULES[g.sport] || ''}</p>`}<div class="actions">${challengeForMe(g) ? `<button class="btn btn-ghost" onclick="declineChallenge('${g.id}')">Decline</button><button class="btn btn-primary" onclick="closeSheet();acceptChallenge('${g.id}')">Accept challenge</button>` : ''}${host && g.status === 'open' ? `<button class="btn btn-ghost" onclick="cancelGame('${g.id}')">Cancel game</button>` : ''}${sd && !host && g.status === 'open' ? `<button class="btn btn-ghost" onclick="leaveGame('${g.id}')">Leave game</button>` : ''}${sd && !['final', 'confirmed'].includes(g.status) ? `<button class="btn btn-primary" onclick="startGame('${g.id}')">Open scoreboard</button>` : sd && g.status === 'final' && !g.leagueId ? `<button class="btn btn-ghost" onclick="closeSheet()">Close</button><button class="btn btn-primary" onclick="rematch('${g.id}')">↻ Rematch</button>` : `<button class="btn btn-ghost" onclick="closeSheet()">Close</button>`}</div>`;
  // Youth forms: keep typed values, show totals, check they add up.
  const kidsOf = (form, prefix) => { const m = {}; let sum = 0, bad = false; form.querySelectorAll('input[data-kid]').forEach(i => { const v = i.value.trim() === '' ? 0 : Number(i.value); if (!Number.isInteger(v) || v < 0 || v > 999) bad = true; m[i.dataset.kid] = v; sum += v }); const t = document.getElementById(prefix + '-total'); if (t) t.textContent = sum; return { m, sum, bad } };
  const fy = $('#rfy');
  if (fy) {
    if (keepY) keepY.forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v });
    fy.oninput = () => kidsOf(fy, 'rk'); kidsOf(fy, 'rk');
    fy.onsubmit = e => {
      e.preventDefault(); const h = +$('#rh').value, a = +$('#ra').value, k = kidsOf(fy, 'rk'), mine = sd === 'home' ? h : a;
      if (!Number.isInteger(h) || !Number.isInteger(a) || $('#rh').value === '' || $('#ra').value === '') return toast('Enter both team scores.');
      if (k.bad) return toast('Points must be whole numbers from 0 to 999.');
      if (myKids.length && k.sum !== mine) return toast(`Your players’ points add up to ${k.sum}, but your team scored ${mine}.`);
      reportScore(g.id, h, a, null, myKids.length ? k.m : null);
    };
  }
  const fc = $('#cfk');
  if (fc) {
    if (keepY) keepY.forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v });
    fc.oninput = () => kidsOf(fc, 'ck'); kidsOf(fc, 'ck');
    fc.onsubmit = e => {
      e.preventDefault(); const k = kidsOf(fc, 'ck'), mine = g.report[sd];
      if (k.bad) return toast('Points must be whole numbers from 0 to 999.');
      if (myKids.length && k.sum !== mine) return toast(`Your players’ points add up to ${k.sum}, but your team scored ${mine}.`);
      respond(g.id, 'confirmed', myKids.length ? k.m : null);
    };
  }
  const f = $('#rf');
  if (f) {
    if (keep) keep.forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v });
    const totals = () => { const t = { home: 0, away: 0 }; f.querySelectorAll('input').forEach(i => t[i.dataset.side] += Math.max(0, parseInt(i.value) || 0)); $('#rt-home').textContent = t.home; $('#rt-away').textContent = t.away; return t };
    f.oninput = totals; totals();
    f.onsubmit = e => {
      e.preventDefault(); const pts = {};
      for (const i of f.querySelectorAll('input')) { const v = i.value.trim() === '' ? 0 : Number(i.value); if (!Number.isInteger(v) || v < 0 || v > 999) return toast('Points must be whole numbers from 0 to 999.'); pts[i.dataset.uid] = v }
      const t = totals(); if (!t.home && !t.away) return toast('Enter the points each player scored.');
      reportScore(g.id, t.home, t.away, pts);
    };
  }
}
async function joinGame(id, side, ball = false) {
  if (needPlan()) return;
  const g = getGame(id); if (!g || !canJoin(g, side)) return toast('You can’t join that side.');
  try { await updateDoc(doc(db, 'games', id), { [side]: arrayUnion(S.uid), players: arrayUnion(S.uid), ...(ball ? { balls: arrayUnion(S.uid) } : {}) }); toast('You’re in. See you there.') }
  catch (e) { console.error(e); toast('Couldn’t join. The game may be full.') }
}
async function leaveGame(id) {
  const g = getGame(id), sd = sideOf(g); if (!sd) return;
  try { await updateDoc(doc(db, 'games', id), { [sd]: arrayRemove(S.uid), players: arrayRemove(S.uid), ...((g.balls || []).includes(S.uid) ? { balls: arrayRemove(S.uid) } : {}) }); toast('You left the game.') }
  catch (e) { console.error(e); toast('Couldn’t update the game. Try again.') }
}
function cancelGame(id) {
  sheet(`<h2>Cancel this game?</h2><p class="muted">Everyone who joined will see it disappear from their schedule.</p><div class="actions"><button class="btn btn-ghost" onclick="openGame('${id}')">Keep it</button><button class="btn btn-primary" id="cg">Cancel game</button></div>`);
  $('#cg').onclick = async () => { try { await deleteDoc(doc(db, 'games', id)); closeSheet(); toast('Game canceled.') } catch (e) { console.error(e); toast('Couldn’t cancel. Try again.') } };
}
async function reportScore(id, h, a, players = null, kids = null) {
  const g = getGame(id), sd = sideOf(g);
  if (!sd || !Number.isInteger(h) || !Number.isInteger(a) || h < 0 || a < 0 || h > 999 || a > 999) return toast('Enter both scores as whole numbers.');
  const report = { by: S.uid, side: sd, home: h, away: a, at: serverTimestamp() };
  if (players) report.players = Object.fromEntries([...g.home, ...g.away].map(u => [u, players[u] || 0]));
  if (kids) report.kids = kids;
  try { await updateDoc(doc(db, 'games', id), { status: 'reported', report }); toast('Score sent. The other side will be asked to confirm.') }
  catch (e) { console.error(e); toast('Couldn’t submit the score. Try again.') }
}
// Organizer-run game: the organizer's score counts right away.
async function orgScore(ev, id) {
  ev.preventDefault(); const h = parseInt($('#oh').value, 10), a = parseInt($('#oa').value, 10);
  if (!Number.isInteger(h) || !Number.isInteger(a) || h < 0 || a < 0 || h > 999 || a > 999) return toast('Enter both scores as whole numbers.');
  try { await updateDoc(doc(db, 'games', id), { status: 'confirmed', responseBy: S.uid, report: { by: S.uid, side: 'host', home: h, away: a, at: serverTimestamp() } }); toast('Final score saved. Players get their points.') }
  catch (e) { console.error(e); toast('Couldn’t save the score. Try again.') }
}
async function respond(id, status, kids = null) {
  try { await updateDoc(doc(db, 'games', id), { status, responseBy: S.uid, ...(kids && status === 'confirmed' ? { confirmKids: kids } : {}) }); toast(status === 'confirmed' ? 'Confirmed. Points are on the way.' : 'Disputed. Talk it out, then report again.') }
  catch (e) { console.error(e); toast('Couldn’t save your answer. Try again.') }
}
/* ───────── Courts, fields and parks near a city (from OpenStreetMap, via the server) ───────── */
// Directions open the phone's own maps app: Apple Maps on iPhone, iPad and Mac, Google Maps on Android and
// everything else. Settings → Maps app can override it (saved on the phone as nm_mapsApp: 'auto' | 'apple' | 'google').
const appleDevice = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
const mapsApp = () => { const m = ls.get('mapsApp', 'auto'); return m === 'apple' || m === 'google' ? m : 'auto' };
function dirLink(lat, lng, name = '', fallback = '') {
  const hasPin = Number.isFinite(lat) && Number.isFinite(lng), where = hasPin ? `${lat},${lng}` : fallback || name;
  const m = mapsApp(), app = m === 'auto' ? (appleDevice() ? 'apple' : 'google') : m;
  return app === 'apple'
    ? `https://maps.apple.com/?daddr=${encodeURIComponent(where)}${name ? '&q=' + encodeURIComponent(name) : ''}`
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(where)}`;
}
function mapsAppSheet() {
  const m = mapsApp(), opt = (k, t, d) => `<button class="ah-opt ${m === k ? 'on' : ''}" aria-pressed="${m === k}" onclick="setMapsApp('${k}')"><b>${t}</b><small>${d}</small></button>`;
  sheet(`<h2>Maps app</h2><p class="muted" style="font-size:14px;margin:6px 0 14px">Which app opens when you tap Directions to a court, field or game.</p>
  <div style="display:grid;gap:10px">${opt('auto', 'Automatic', 'Apple Maps on iPhone, Google Maps on Android.')}${opt('apple', 'Apple Maps', 'Always open Apple Maps.')}${opt('google', 'Google Maps', 'Always open Google Maps.')}</div>
  <div class="actions"><button class="btn btn-ghost" onclick="openSettings()">Done</button></div>`);
}
function setMapsApp(k) { ls.set('mapsApp', k); mapsAppSheet(); renderSoon() }
const mapsLink = g => dirLink(g.venueLat, g.venueLng, g.venue, `${g.venue} ${g.city}`);
const VENUES = {};
function loadVenues(city) {
  return VENUES[city] ??= (async () => {
    try { // the saved list is quickest; the server refreshes it when it's over a month old
      const d = await getDoc(doc(db, 'venues', city.replace(/[^A-Za-z0-9]+/g, '_')));
      if (d.exists() && Date.now() - toDate(d.data().updatedAt) < 30 * 864e5) return d.data().venues || [];
    } catch { }
    return (await httpsCallable(fns, 'venues')({ city })).data.venues || [];
  })().catch(e => { delete VENUES[city]; throw e });
}
const COVER_RATIO = 2.6; // cover photos are this many times wider than tall, on the profile and in the crop frame
const VENUE_ICON = { 'Basketball court': '◉', Field: '▭', 'Sports court': '◎', 'Rec center': '⌂', Park: '♣', Gym: '⌂' };
const milesBetween = (a, b, c, d) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 3959 };
function bindVenueField(id, city, sportOf) {
  const input = document.getElementById(id), list = document.getElementById(id + '-list'), hint = document.getElementById(id + '-hint'), quick = document.getElementById(id + '-quick');
  let venues = [], loaded = false, chosen = null;
  // Places people already picked for games in this city come first, so something always shows.
  const usedNames = () => new Set(S.games.filter(g => g.city === city).map(g => norm(g.venue)));
  const pool = () => {
    const used = usedNames(), known = new Set(venues.map(v => norm(v.name)));
    const extra = S.games.filter(g => g.city === city && g.venue && !known.has(norm(g.venue)) && known.add(norm(g.venue)))
      .map(g => ({ name: g.venue, kind: 'Used for games', sports: ['Basketball', 'Flag football'], park: '', address: '', lat: g.venueLat, lng: g.venueLng, count: 1, custom: true }));
    return [...venues, ...extra].map(v => ({ v, used: used.has(norm(v.name)) }));
  };
  const ranked = q => {
    const k = norm(q), words = k.split(' ').filter(Boolean), sport = sportOf(), kindRank = { 'Basketball court': 0, Field: 0, 'Sports court': 1, 'Rec center': 2, Park: 3, 'Used for games': 1 };
    return pool().filter(({ v }) => v.sports.includes(sport) && (!words.length || words.every(w => norm(`${v.name} ${v.park} ${v.address} ${v.kind}`).includes(w))))
      .map(x => ({ ...x, score: kindRank[x.v.kind] - (x.used ? 2 : 0) - (k && norm(x.v.name).startsWith(k) ? 3 : 0) + (x.v.mi ?? 50) / 100 }))
      .sort((a, b) => a.score - b.score).map(x => x);
  };
  const detail = ({ v, used }) => [used ? 'Games here' : v.kind, v.park, v.count > 1 ? v.count + (v.kind === 'Field' ? ' fields' : ' courts') : '', v.lit ? 'Lights' : '', v.mi != null ? (v.mi < 10 ? v.mi.toFixed(1) : Math.round(v.mi)) + ' mi from center' : ''].filter(Boolean).join(' · ');
  const show = () => {
    if (document.activeElement !== input) return;
    const r = ranked(input.value).slice(0, 8);
    list.innerHTML = r.length ? r.map(x => `<button type="button" class="city-opt venue-opt" role="option" data-name="${esc(x.v.name)}"><span><i aria-hidden="true">${VENUE_ICON[x.v.kind] || '★'}</i>${esc(x.v.name)}</span><small>${esc(detail(x))}</small></button>`).join('')
      : `<p class="muted">${!loaded ? 'Loading places…' : input.value.trim() ? `No match in ${esc(city)}. Keep typing to use your own place.` : `No ${esc(sportOf().toLowerCase())} spots found nearby. Type the place.`}</p>`;
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
  };
  const drawQuick = () => {
    const r = ranked('').slice(0, 6);
    quick.innerHTML = r.map(x => `<button type="button" class="chip ${chosen && chosen.name === x.v.name ? 'on' : ''}" data-name="${esc(x.v.name)}">${VENUE_ICON[x.v.kind] || '★'} ${esc(x.v.name)}</button>`).join('');
  };
  const find = name => pool().find(x => x.v.name === name)?.v;
  const pick = name => {
    const v = find(name); if (!v) return;
    chosen = Number.isFinite(v.lat) ? v : null; input.value = v.name; list.hidden = true; input.setAttribute('aria-expanded', 'false');
    hint.textContent = v.custom ? 'A place used for other games here.' : `${v.kind}${v.park ? ' in ' + v.park : ''}${v.address ? ' · ' + v.address : ''}. Directions will point here.`;
    drawQuick();
  };
  input.addEventListener('focus', show);
  input.addEventListener('input', () => { if (chosen && input.value !== chosen.name) chosen = null; show(); drawQuick() });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !list.hidden) { const f = list.querySelector('.venue-opt'); if (f && input.value.trim()) { e.preventDefault(); pick(f.dataset.name) } } if (e.key === 'Escape') list.hidden = true });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true }, 150));
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => { const b = e.target.closest('.venue-opt'); if (b) pick(b.dataset.name) });
  quick.addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) pick(b.dataset.name) });
  drawQuick();
  Promise.all([loadVenues(city), loadCities().catch(() => null)]).then(([v, cities]) => {
    const c = cities?.find(x => x.name === city);
    venues = v.map(x => ({ ...x, mi: c && Number.isFinite(x.lat) ? milesBetween(c.lat, c.lng, x.lat, x.lng) : null }));
    loaded = true;
    if (!document.body.contains(hint)) return;
    hint.textContent = v.length ? `${v.length} courts, fields and parks in ${city}, from OpenStreetMap. Or type any place.` : `We couldn’t find courts or fields in ${city} on the map yet. Type the place.`;
    drawQuick(); show();
  }).catch(() => { loaded = true; if (document.body.contains(hint)) hint.textContent = 'Couldn’t load nearby places right now. Type the place instead.' });
  return { picked: () => chosen && input.value === chosen.name ? chosen : null, refresh: () => { if (chosen && !chosen.sports.includes(sportOf())) chosen = null; drawQuick(); show() } };
}
function postGame(vs = '', vsTeam = '', leagueId = '', vsUid = '', preset = null) {
  if (needPlan()) return;
  const L0 = leagueId && S.leagueCache[leagueId], sports0 = [...SPORTS, ...(S.myTeams.some(t => t.sport === 'Football') ? ['Football'] : [])], sport0 = preset?.sport || L0?.sport || S.teamCache[vsTeam]?.sport || (S.me.sports || [])[0], fmt0 = preset?.format || '3v3';
  // Default time: the next evening-friendly slot at least an hour away (today, or tomorrow at 6 PM).
  const def = startOfDay(); def.setHours([9, 12, 15, 17, 18, 19, 20, 21].find(h => def.getTime() + h * 36e5 > Date.now() + 36e5) ?? 42, 0, 0, 0);
  const local = new Date(def - def.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  // Full page with tap-to-choose bubbles. The hidden <select>s keep the choices; the bubbles mirror them.
  const sec = (id, title, extra = '') => `<div class="pg-sec" id="${id}-sec"><div class="pg-h">${title}</div>${extra}<div class="bubs" id="${id}-b" role="radiogroup" aria-label="${title}"></div></div>`;
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div style="min-width:0"><div class="label">${vs ? 'Challenge' : 'Open match'}</div><h2>${vs ? 'Challenge ' + esc(vs.split(' ')[0]) : 'Post a game'}</h2></div></div>
  <p class="pg-sub">${vs ? `Set up the game and ${esc(vs.split(' ')[0])} gets a challenge to accept.` : `Anyone in ${esc(myCity())} can join.`}</p>
  <form id="pg">
  <select id="pgs" hidden>${sports0.map(s => `<option value="${s}" ${sport0 === s ? 'selected' : ''}>${s === 'Football' ? 'Tackle (youth)' : s}</option>`).join('')}</select>
  <select id="pgl" hidden></select><select id="pgf" hidden></select><select id="pgm" hidden></select><select id="pgt" hidden></select><select id="pgo" hidden></select>
  <select id="pgc" hidden><option value="">Me</option>${vs ? '' : (S.myCenters || []).map(c => `<option value="${c.id}" ${preset?.centerId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
  <select id="pgr" hidden><option value="">Just this once</option>${vs ? '' : `<option value="week" ${preset?.repeat ? 'selected' : ''}>Every week, same day and time</option>`}</select>
  <select id="pgn" hidden>${(vs ? ['Challenge: ' + vs] : ['Open challenge', 'Need players', 'Team challenge', 'Casual run']).map(x => `<option>${esc(x.slice(0, 40))}</option>`).join('')}</select>
  ${sec('pgs', 'Sport')}${sec('pgl', 'Season or tournament')}${sec('pgf', 'Game size')}<div class="pg-sec" id="pgm-sec"><div class="pg-h">Game mode</div><div class="bubs" id="pgm-b" role="radiogroup" aria-label="Game mode"></div><div class="mode-rules" id="pgm-rules"></div></div>${sec('pgn', 'Type of game')}${sec('pgc', 'Post as')}${sec('pgt', 'Play as')}${sec('pgo', 'Opponent team')}
  <div class="pg-sec"><label class="pg-h" for="pgv">Where</label><div class="cityfield venuefield"><input id="pgv" required minlength="2" maxlength="100" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pgv-list" placeholder="Search courts, fields and parks"><div class="city-sug" id="pgv-list" role="listbox" hidden></div></div><div class="venue-quick" id="pgv-quick" aria-label="Quick picks"></div><p class="muted venue-hint" id="pgv-hint">Looking up courts and fields in ${esc(myCity())}…</p></div>
  <div class="pg-sec"><div class="pg-h">When</div><div class="bubs" id="pgday-b" role="radiogroup" aria-label="Day"></div><div class="bubs" id="pgtime-b" role="radiogroup" aria-label="Time" style="margin-top:8px"></div><div id="pgd-wrap" hidden style="margin-top:10px"><input id="pgd" type="datetime-local" required value="${local}" aria-label="Exact day and time"></div><p class="pg-clash" id="pg-clash" role="status" hidden></p></div>
  ${sec('pgr', 'Repeat')}<div class="pg-sec ball-q"><div class="pg-h">${ballIcon('')} Do you have a game ball?</div><div class="bubs" id="pgball" role="radiogroup" aria-label="Do you have a game ball?"><button type="button" class="bub" data-b="1" aria-pressed="false">Yes, I’ll bring one</button><button type="button" class="bub" data-b="0" aria-pressed="false">No</button></div><p class="muted ball-note">Someone needs to bring a ball${vs ? ` · ${esc(vs.split(' ')[0])} will be asked too` : ''}. If you both bring one, pick which to use when you get there.</p></div>
  <p id="pgerr" class="auth-err" hidden></p>
  <div class="pg-foot"><div class="pg-sum" id="pg-sum"></div><button class="btn btn-primary" id="pggo">${vs ? 'Send challenge' : 'Post game'}</button></div></form>`, 'postgame');
  // Day and time bubbles write the hidden date field.
  const pad = n => String(n).padStart(2, '0'), toLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const TIMES = [9, 12, 15, 17, 18, 19, 20, 21], hourText = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  let nowPick = false; // "Now": the game starts the moment it's posted
  const drawWhen = () => {
    const cur = new Date($('#pgd').value), days = [...Array(7)].map((_, i) => { const d = startOfDay(); d.setDate(d.getDate() + i); return d });
    const sameDay = (a, b) => a.toDateString() === b.toDateString(), custom = !$('#pgd-wrap').hidden;
    $('#pgday-b').innerHTML = days.map((d, i) => `<button type="button" class="bub ${!isNaN(cur) && sameDay(d, cur) ? 'on' : ''}" aria-pressed="${!isNaN(cur) && sameDay(d, cur)}" data-day="${i}">${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</button>`).join('');
    const isToday = !isNaN(cur) && sameDay(cur, new Date());
    $('#pgtime-b').innerHTML = (isToday ? `<button type="button" class="bub sm ${nowPick ? 'on' : ''}" aria-pressed="${nowPick}" data-h="now">⚡ Now</button>` : '') + TIMES.map(h => { const t = new Date(cur); t.setHours(h, 0, 0, 0); const past = t < new Date(), on = !nowPick && !custom && cur.getHours() === h && cur.getMinutes() === 0; return `<button type="button" class="bub sm ${on ? 'on' : ''}" aria-pressed="${on}" data-h="${h}" ${past ? 'disabled' : ''}>${hourText(h)}</button>` }).join('') + `<button type="button" class="bub sm ${custom && !nowPick ? 'on' : ''}" data-h="other">Other time</button>`;
  };
  $('#pgday-b').onclick = e => { const b = e.target.closest('[data-day]'); if (!b) return; nowPick = false; const cur = new Date($('#pgd').value), d = startOfDay(); d.setDate(d.getDate() + +b.dataset.day); d.setHours(isNaN(cur) ? 18 : cur.getHours(), isNaN(cur) ? 0 : cur.getMinutes()); if (d < new Date()) { const next = TIMES.find(h => { const t = new Date(d); t.setHours(h, 0, 0, 0); return t > new Date() }); if (next) d.setHours(next, 0) } $('#pgd').value = toLocal(d); syncAll() };
  $('#pgtime-b').onclick = e => { const b = e.target.closest('[data-h]'); if (!b || b.disabled) return; nowPick = b.dataset.h === 'now';
    if (nowPick) { $('#pgd').value = toLocal(new Date()); $('#pgd-wrap').hidden = true } else if (b.dataset.h === 'other') { $('#pgd-wrap').hidden = false; $('#pgd').focus() } else { const d = new Date($('#pgd').value); d.setHours(+b.dataset.h, 0, 0, 0); $('#pgd').value = toLocal(d); $('#pgd-wrap').hidden = true } syncAll() };
  $('#pgd').oninput = () => { nowPick = false; syncAll() };
  // One row of bubbles per hidden select; a row with a single fixed choice is hidden.
  function syncAll() {
    ['pgs', 'pgl', 'pgf', 'pgm', 'pgn', 'pgc', 'pgt', 'pgo', 'pgr'].forEach(id => {
      const sel = $('#' + id), box = $('#' + id + '-b'); if (!sel || !box) return;
      const opts = [...sel.options];
      box.innerHTML = opts.map(o => `<button type="button" class="bub ${id === 'pgs' ? 'big ' + sportCls(o.value === 'Football' ? 'Flag football' : o.value) : ''} ${o.selected ? 'on' : ''}" aria-pressed="${o.selected}" data-v="${esc(o.value)}">${id === 'pgs' ? `` : ''}${esc(o.textContent)}</button>`).join('');
      $('#' + id + '-sec').hidden = id === 'pgl' ? $('#pgl-sec').dataset.off === '1' : (['pgt', 'pgo', 'pgn', 'pgc', 'pgr'].includes(id) && opts.length <= 1) || (id === 'pgr' && !!lid) || (id === 'pgo' && $('#pgt').value === '__org');
      box.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; sel.value = b.dataset.v; sel.dispatchEvent(new Event('change')); syncAll() };
    });
    drawWhen();
    const own = $('#pgm').value === 'bown', m = own ? customMode(OWN) : modeById($('#pgm').value);
    const ob = (k, v, label) => `<button type="button" class="bub sm ${OWN[k] === v ? 'on' : ''}" aria-pressed="${OWN[k] === v}" data-ok="${k}" data-ov="${v}">${label}</button>`;
    $('#pgm-sec').hidden = !m; $('#pgm-rules').innerHTML = !m ? '' : (own ? `<div class="own-rules">
      <div class="label">Scoring</div><div class="bubs">${ob('inc', 2, '1s &amp; 2s')}${ob('inc', 3, '2s &amp; 3s')}</div>
      <div class="label">Play to</div><div class="bubs">${OWN_TO.map(v => ob('to', v, v ? v : 'No score limit')).join('')}</div>
      <div class="label">Time limit</div><div class="bubs">${OWN_MIN.map(v => ob('min', v, v ? v + ' min' : 'No time limit')).join('')}<button type="button" class="bub sm ${OWN_MIN.includes(OWN.min) ? '' : 'on'}" data-ok="min" data-ov="other">${OWN_MIN.includes(OWN.min) ? 'Other' : OWN.min + ' min'}</button></div>
      <div id="own-min-wrap" ${OWN.other ? '' : 'hidden'} style="margin-top:8px"><input id="own-min" type="number" inputmode="numeric" min="1" max="90" placeholder="Minutes (1 to 90)" value="${OWN_MIN.includes(OWN.min) ? '' : OWN.min}" aria-label="Time limit in minutes"></div>
      ${!OWN.to && !OWN.min ? '<p class="muted">Pick a score to play to or a time limit (or both).</p>' : ''}</div>` : '') + `<div class="label">Rules both sides agree to</div>${rulesHTML(m)}`;
    if (own) {
      $('#pgm-rules').querySelectorAll('[data-ok]').forEach(b => b.onclick = () => { const k = b.dataset.ok, v = b.dataset.ov; if (v === 'other') { OWN.other = true; syncAll(); $('#own-min')?.focus(); return } OWN[k] = +v; if (k === 'min') OWN.other = false; syncAll() });
      const mi = $('#own-min'); if (mi) mi.onchange = () => { const n = Math.round(+mi.value); if (n >= 1 && n <= 90) OWN.min = n; syncAll() };
    }
    const d = new Date($('#pgd').value), v = $('#pgv').value.trim();
    // Another NextMatch game at the same place around then: just a friendly note. Several games can run at
    // once (half court), and NextMatch doesn't own the courts, so nobody is ever stopped from posting.
    const clash = !isNaN(d) && v && [...S.games, ...S.myGames].find(g => norm(g.venue) === norm(v) && !['declined', 'final', 'confirmed'].includes(g.status) && Math.abs(toDate(g.when) - d) < 60 * 6e4);
    $('#pg-clash').hidden = !clash; if (clash) $('#pg-clash').innerHTML = `👋 There’s also a ${esc(clash.format)} ${esc(clash.sport.toLowerCase())} game here at <b>${timeOf(toDate(clash.when))}</b>. You can still post yours, or <button type="button" class="link" onclick="closeSheet();openGame('${clash.id}')">join theirs</button>.`;
    $('#pg-sum').innerHTML = `<b>${esc($('#pgf').value)} ${esc($('#pgs').value === 'Football' ? 'Tackle' : $('#pgs').value)}${m ? ' · ' + esc(m.name) : ''}</b><span>${nowPick ? 'Starting now' : isNaN(d) ? 'Pick a time' : dayLabel(d) + ', ' + timeOf(d)}${v ? ' · ' + esc(v) : ''}</span>`;
  }
  let lid = leagueId;
  const OWN = { ...ownRules(preset?.custom || { inc: 2, to: 11, min: 0 }) };
  const fill = () => {
    const sp = $('#pgs').value, leagues = myLeagues().filter(l => l.sport === sp && (l.teamIds || []).some(t => myTeamIds().has(t)) && leagueStatus(l) !== 'Finished');
    if (!leagues.some(l => l.id === lid)) lid = '';
    if (sp === 'Football' && !lid && leagues.length) lid = leagues[0].id; // tackle football is season-only
    const L = lid && S.leagueCache[lid];
    $('#pgl').innerHTML = (sp === 'Football' ? '' : '<option value="">Pickup game</option>') + leagues.map(l => `<option value="${l.id}" ${l.id === lid ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
    $('#pgl-sec').dataset.off = !leagues.length && sp !== 'Football' ? '1' : '';
    const mineT = L ? S.myTeams.filter(t => L.teamIds.includes(t.id)) : S.myTeams.filter(t => t.sport === sp && !t.youth);
    const opp = L ? L.teamIds.filter(t => !myTeamIds().has(t)).map(t => ({ id: t, name: L.teamNames?.[t] || 'Team' })) : S.teams.filter(t => t.sport === sp && !t.youth && !myTeamIds().has(t.id) && ok(t.captainUid));
    $('#pgf').innerHTML = (L ? [L.format] : FORMATS[sp]).map(f => `<option ${f === fmt0 || f === L?.format ? 'selected' : ''}>${f}</option>`).join('');
    fillModes();
    $('#pgt').innerHTML = (L ? '' : `<option value="">Just me (pickup)</option>`) + mineT.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('') + (L || vs ? '' : `<option value="__org" ${preset?.organize ? 'selected' : ''}>I’m organizing, not playing</option>`);
    $('#pgo').innerHTML = (L ? '' : `<option value="">Anyone</option>`) + opp.map(t => `<option value="${t.id}" ${t.id === vsTeam ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    $('#pgo-sec .pg-h').textContent = L ? 'Opponent' : 'Opponent team (optional)';
    const need = L ? (L.type === 'tournament' ? 'Tournament game' : 'Season game') : null;
    if (need && ![...$('#pgn').options].some(o => o.value === need)) $('#pgn').insertAdjacentHTML('afterbegin', `<option>${need}</option>`);
    if (need) $('#pgn').value = need;
    syncAll();
  };
  // Game modes for the chosen sport and size, keeping the current pick when it still fits.
  function fillModes() {
    const sp = $('#pgs').value, f = $('#pgf').value, list = modesFor(sp, f), cur = $('#pgm').value;
    const pick = list.find(m => m.id === cur) || list.find(m => m.id === preset?.mode) || defaultMode(sp, f);
    $('#pgm').innerHTML = list.map(m => `<option value="${m.id}" ${m === pick ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  }
  $('#pgf').onchange = () => { fillModes(); syncAll() };
  $('#pgs').onchange = () => { lid = ''; fill(); venueBox.refresh() };
  $('#pgl').onchange = () => { lid = $('#pgl').value; fill() };
  fill();
  const venueBox = bindVenueField('pgv', myCity(), () => $('#pgs').value);
  if (preset?.venue) $('#pgv').value = preset.venue.name;
  $('#pgv').addEventListener('input', () => syncAll()); $('#pgv-quick').addEventListener('click', () => setTimeout(syncAll, 0)); $('#pgv-list').addEventListener('click', () => setTimeout(syncAll, 0));
  syncAll();
  $('#pgball').onclick = e => { const b = e.target.closest('[data-b]'); if (!b) return; $('#pgball').querySelectorAll('.bub').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }); $('#pgerr').hidden = true };
  $('#pg').onsubmit = async e => {
    e.preventDefault(); const when = nowPick ? new Date() : new Date($('#pgd').value), venue = $('#pgv').value.trim(), err = $('#pgerr');
    if (venue.length < 2) { err.hidden = false; err.textContent = 'Add where you’re playing.'; return }
    if (isNaN(when) || when < Date.now() - 6e4) { err.hidden = false; err.textContent = 'Pick a time in the future.'; return }
    const org = $('#pgt').value === '__org', ht = org ? '' : $('#pgt').value, at = org ? '' : $('#pgo').value, L = lid && S.leagueCache[lid];
    const center = (S.myCenters || []).find(c => c.id === $('#pgc').value), weekly = !L && $('#pgr').value === 'week';
    if ($('#pgs').value === 'Football' && !L) { err.hidden = false; err.textContent = 'Tackle football games are played in a youth season. Enter your team in one first.'; return }
    if (L && (!ht || !at)) { err.hidden = false; err.textContent = `Pick your team and an opponent from ${L.name}.`; return }
    const ballAns = $('#pgball .on')?.dataset.b; if (ballAns === undefined) { err.hidden = false; err.textContent = 'Answer: do you have a game ball?'; $('#pgball').scrollIntoView({ block: 'center', behavior: 'smooth' }); return }
    $('#pggo').disabled = true;
    try {
      const g = { hostUid: S.uid, hostName: myName(), sport: $('#pgs').value, format: $('#pgf').value, ...($('#pgm').value ? { mode: $('#pgm').value } : {}), ...($('#pgm').value === 'bown' ? { custom: (({ inc, to, min }) => ({ inc, to: !to && !min ? 21 : to, min }))(OWN) } : {}), need: $('#pgn').value, venue, city: myCity(), when: Timestamp.fromDate(when), home: org ? [] : [S.uid], away: [], players: org ? [] : [S.uid], balls: ballAns === '1' && !org ? [S.uid] : [], status: 'open', createdAt: serverTimestamp() };
      if (org) g.organized = true;
      if (center) Object.assign(g, { centerId: center.id, centerName: center.name });
      const spot = venueBox.picked() || (preset?.venue && venue === preset.venue.name && Number.isFinite(preset.venue.lat) ? preset.venue : null); if (spot) Object.assign(g, { venueLat: spot.lat, venueLng: spot.lng });
      if (ht) Object.assign(g, { homeTeamId: ht, homeTeamName: S.teamCache[ht].name });
      if (at) Object.assign(g, { awayTeamId: at, awayTeamName: L ? L.teamNames?.[at] || 'Team' : S.teamCache[at].name });
      if (L) Object.assign(g, { leagueId: L.id, leagueName: L.name });
      if (vsUid && !L) g.challengedUid = vsUid;
      if (preset?.placeId && preset.venue && venue === preset.venue.name) g.placeId = preset.placeId;
      // Every week: save the repeating game first; the server posts each next one a week ahead.
      if (weekly) {
        const keep = ['hostUid', 'hostName', 'sport', 'format', 'mode', 'custom', 'need', 'venue', 'venueLat', 'venueLng', 'placeId', 'city', 'centerId', 'centerName'];
        const sr = await addDoc(collection(db, 'series'), { ...Object.fromEntries(keep.filter(k => g[k] !== undefined).map(k => [k, g[k]])), day: when.getDay(), hour: when.getHours(), minute: when.getMinutes(), organized: org, active: true, firstWhen: g.when, createdAt: serverTimestamp() });
        g.seriesId = sr.id;
      }
      await addDoc(collection(db, 'games'), g); closeSheet(); go('play', { play: 'games', sport: 'All', fmt: 'All' }); toast(weekly ? `Posted. A new game goes up every ${when.toLocaleDateString('en-US', { weekday: 'long' })} at ${timeOf(when)}.` : g.challengedUid ? 'Challenge sent to ' + vs.split(' ')[0] + '.' : at && !L ? 'Challenge sent to ' + g.awayTeamName + '.' : 'Game posted.');
    } catch (x) { console.error(x); err.hidden = false; err.textContent = 'Couldn’t post the game. Check your connection and try again.'; $('#pggo').disabled = false }
  };
}

/* ================= Organizer tools: dashboard, repeating games, rec center pages ================= */
// Organizer dashboard: everything you run in one place, with this month's count toward the organizer plan.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const seriesWhen = s => { const d = new Date(); d.setHours(s.hour, s.minute, 0, 0); return `Every ${DAYS[s.day]} · ${timeOf(d)}` };
const OD = { leagueGames: [], entries: [], loaded: false };
const myOrgLeagues = () => (S.staffLeagues || []).filter(l => l.organizerUid === S.uid);
const gameSize = g => 2 * (parseInt(g.format, 10) || 0);
function orgMonthCount() {
  const now = new Date(), from = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), ids = new Set();
  [...(S.hosted || []), ...OD.leagueGames].forEach(g => { const t = toDate(g.finalAt).getTime(); if (g.status === 'final' && t >= from) ids.add(g.id) });
  return ids.size;
}
/* ================= Open runs and open gyms ================= */
// An organizer posts a drop-in time: when, where (with the address), what it costs and where to send the money.
// NextMatch never touches the money: the pay link opens the organizer's own payment app.
const PAY_HOW = { door: 'Pay at the door', cashapp: 'Cash App', venmo: 'Venmo', paypal: 'PayPal', zelle: 'Zelle', applecash: 'Apple Cash', other: 'Other' };
const PAY_HINT = { door: 'Cash or card at the door (optional note)', cashapp: '$cashtag, like $NextMatchRuns', venmo: '@username', paypal: 'PayPal.me name, like NextMatchRuns', zelle: 'Phone number or email for Zelle', applecash: 'Phone number or email for Apple Cash', other: 'How to pay' };
const runName = r => r.title || (r.kind === 'gym' ? 'Open gym' : 'Open run');
const runFeeText = r => r.fee > 0 ? `$${+r.fee % 1 ? (+r.fee).toFixed(2) : r.fee} to get in` : 'Free';
const runWhen = r => { const a = toDate(r.when), b = toDate(r.endsAt); return `${dayLabel(a)}, ${timeOf(a)} – ${timeOf(b)}` };
const runLive = r => toDate(r.endsAt) > Date.now();
function upcomingRuns() { return (S.runs || []).filter(r => runLive(r) && ok(r.hostUid)).sort((a, b) => toDate(a.when) - toDate(b.when)) }
function myUpcomingRuns() { return (S.myRuns || []).filter(runLive).sort((a, b) => toDate(a.when) - toDate(b.when)) }
const runById = id => (S.runs || []).find(r => r.id === id) || (S.myRuns || []).find(r => r.id === id) || S.runCache?.[id];
function payLink(pay) {
  const t = String(pay?.to || '').trim();
  if (pay?.how === 'cashapp') return 'https://cash.app/$' + encodeURIComponent(t.replace(/^\$/, ''));
  if (pay?.how === 'venmo') return 'https://venmo.com/u/' + encodeURIComponent(t.replace(/^@/, ''));
  if (pay?.how === 'paypal') return 'https://paypal.me/' + encodeURIComponent(t.replace(/^(https?:\/\/)?(www\.)?paypal\.me\//i, ''));
  return '';
}
function runRow(r) {
  const a = toDate(r.when), going = (r.going || []).length, me = (r.going || []).includes(S.uid), live = a <= Date.now();
  return `<button class="game run-row ${sportCls(r.sport)}" data-k="run${r.id}" onclick="openRun('${r.id}')"><div class="fmt">${r.kind === 'gym' ? 'GYM' : 'RUN'}<small>${sportTag(r.sport)}</small></div><div style="min-width:0"><h3>${esc(runName(r))}${r.centerName ? ' · ' + esc(r.centerName) : ''}</h3><div class="sub">${esc(r.venue)}</div><div class="sub" style="color:var(--sport);font-weight:700">${live ? '<span class="live-tag">Open now</span> ' : ''}${me ? '✓ You’re going · ' : ''}${going} going${r.cap ? ` of ${r.cap}` : ''}</div></div><div class="right"><span class="time">${dayLabel(a) === 'Today' ? timeOf(a) : a.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><span class="rp run-fee ${r.fee > 0 ? '' : 'free'}">${r.fee > 0 ? '$' + r.fee : 'Free'}</span></div></button>`;
}
function runsSection(runs) {
  if (!runs.length) return '';
  return `<section class="runs-sec"><div class="od-h"><div class="label">Open runs and open gyms</div><button class="link" onclick="postRun()">＋ Post one</button></div><div class="games">${runs.slice(0, 8).map(runRow).join('')}</div></section>`;
}
async function openRun(id) {
  let r = runById(id);
  if (!r) { try { const d = await getDoc(doc(db, 'runs', id)); if (!d.exists()) return toast('That open run was canceled.'); r = { id, ...d.data() }; (S.runCache ??= {})[id] = r } catch (e) { console.error(e); return toast('Couldn’t open it. Try again.') } }
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div style="min-width:0"><div class="label">${r.kind === 'gym' ? 'Open gym' : 'Open run'} · ${esc(r.sport)}</div><h2>${esc(runName(r))}</h2></div></div><div id="runp" data-id="${id}"></div>`, 'postgame');
  $('#sb').dataset.page = 'run'; drawRunPage();
  if ((r.going || []).length) ensureUsers(r.going);
}
function drawRunPage() {
  const box = $('#runp'); if (!box || $('#sb')?.dataset.page !== 'run') return;
  const r = runById(box.dataset.id); if (!r) return;
  const host = r.hostUid === S.uid, going = r.going || [], me = going.includes(S.uid), full = r.cap > 0 && going.length >= r.cap, link = payLink(r.pay);
  const pay = r.fee > 0 ? `<div class="run-pay"><div class="label">Where to pay</div><b>${esc(PAY_HOW[r.pay?.how] || 'Ask the organizer')}</b>${r.pay?.to ? `<span class="run-to">${esc(r.pay.to)}</span>` : ''}
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">${link ? `<a class="btn btn-primary btn-sm" href="${esc(link)}" target="_blank" rel="noopener">Pay $${esc(String(r.fee))} with ${esc(PAY_HOW[r.pay.how])} ↗</a>` : ''}${r.pay?.to && r.pay.how !== 'door' ? `<button class="btn btn-ghost btn-sm" onclick="copyText(${esc(JSON.stringify(r.pay.to))},'Copied.')">Copy</button>` : ''}</div>
    <p class="muted run-safe">The money goes straight to the organizer. NextMatch doesn’t handle it or give refunds, so only pay people you trust.</p></div>` : '';
  box.innerHTML = `<div class="run-card ${sportCls(r.sport)}">
    <div class="run-price ${r.fee > 0 ? '' : 'free'}"><b>${r.fee > 0 ? '$' + esc(String(r.fee)) : 'FREE'}</b><small>${r.fee > 0 ? 'to get in' : 'no cost to play'}</small></div>
    <div class="pf-row"><span class="pf-ic">◷</span><span><b>${esc(runWhen(r))}</b></span></div>
    <div class="pf-row"><span class="pf-ic">⌖</span><span><b>${esc(r.venue)}</b>${r.address ? `<br>${esc(r.address)}` : ''}<br><a class="link" href="${dirLink(r.venueLat, r.venueLng, r.venue, r.address || r.venue)}" target="_blank" rel="noopener">Directions ↗</a>${r.placeId ? ` · <button class="link" onclick="closeSheet();routeTo('place/${r.placeId}')">Court page</button>` : ''}</span></div>
    <div class="pf-row"><span class="pf-ic">★</span><span>Run by <button class="link" onclick="openProfile('${r.hostUid}')">${esc(r.centerName || r.hostName)}</button></span></div>
    ${r.note ? `<div class="pf-row"><span class="pf-ic">✎</span><span>${esc(r.note)}</span></div>` : ''}</div>
    ${pay}
    <div class="run-going"><div class="label">${going.length} going${r.cap ? ` · ${r.cap} spots` : ''}</div><div class="run-faces">${going.slice(0, 24).map(u => `<button onclick="openProfile('${u}')" title="${esc(S.users[u]?.name || '')}">${avatar(S.users[u]?.name || (u === S.uid ? myName() : '?'), 'sm', photoOf(u))}</button>`).join('') || '<span class="muted">Be the first to say you’re going.</span>'}</div></div>
    <div class="actions" style="flex-direction:column;align-items:stretch">
      ${host ? `<button class="btn btn-primary" onclick="postRun('${r.id}')">Edit</button><button class="btn btn-ghost" onclick="shareRun('${r.id}')">Share</button><button class="btn btn-ghost danger" onclick="deleteRun('${r.id}')">Cancel it</button>`
      : `<button class="btn ${me ? 'btn-ghost' : 'btn-primary'}" ${!me && full ? 'disabled' : ''} onclick="runGoing('${r.id}')">${me ? 'I can’t make it' : full ? 'Full' : 'I’m going'}</button><button class="btn btn-ghost" onclick="shareRun('${r.id}')">Share</button>`}
    </div>`;
}
async function runGoing(id) {
  const r = runById(id); if (!r) return; const me = (r.going || []).includes(S.uid);
  try { await updateDoc(doc(db, 'runs', id), { going: me ? arrayRemove(S.uid) : arrayUnion(S.uid) }); toast(me ? 'Taken off the list.' : r.fee > 0 ? `You’re on the list. Bring $${r.fee} or pay ahead.` : 'You’re on the list. See you there.') }
  catch (e) { console.error(e); toast(r.cap && (r.going || []).length >= r.cap ? 'It just filled up.' : 'Couldn’t save. Try again.') }
}
function shareRun(id) {
  const r = runById(id); if (!r) return; const url = SITE + '/#run/' + id;
  const text = `${runName(r)} at ${r.venue}, ${runWhen(r)}. ${runFeeText(r)}. On NextMatch:`;
  (navigator.share ? navigator.share({ title: runName(r), text, url }) : navigator.clipboard.writeText(text + ' ' + url).then(() => toast('Link copied.'))).catch(() => { });
}
async function deleteRun(id) { if (!confirm('Cancel this open run? Everyone going gets told.')) return; try { await deleteDoc(doc(db, 'runs', id)); closeSheet(); toast('Canceled.') } catch (e) { console.error(e); toast('Couldn’t cancel it. Try again.') } }
function copyText(t, msg = 'Copied.') { navigator.clipboard?.writeText(t).then(() => toast(msg), () => toast(t)) }

// Post (or edit) an open run / open gym.
function postRun(id = '') {
  const old = id ? runById(id) : null;
  const pad = n => String(n).padStart(2, '0'), ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const st = old ? toDate(old.when) : (() => { const d = startOfDay(); d.setHours(18, 0, 0, 0); if (d < Date.now()) d.setDate(d.getDate() + 1); return d })();
  const en = old ? toDate(old.endsAt) : new Date(st.getTime() + 2 * 36e5);
  const F = { kind: old?.kind || 'run', sport: old?.sport || (S.me.sports || []).find(x => SPORTS.includes(x)) || 'Basketball', fee: old ? +old.fee : 0, how: old?.pay?.how || 'cashapp', placeId: old?.placeId || '', lat: old?.venueLat, lng: old?.venueLng };
  const bub = (grp, v, t, on) => `<button type="button" class="bub ${on ? 'on' : ''}" aria-pressed="${on}" data-${grp}="${v}">${t}</button>`;
  const places = (S.places || []).filter(p => !p.osm).slice(0, 12);
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="${old ? `openRun('${id}')` : 'closeSheet()'}">‹</button><div style="min-width:0"><div class="label">Organizer</div><h2>${old ? 'Edit open run' : 'Open run or open gym'}</h2></div></div>
  <p class="pg-sub">Players in ${esc(myCity())} see the time, the address, what it costs and where to pay.</p>
  <form id="rf">
    <div class="pg-sec"><div class="pg-h">What is it?</div><div class="bubs" id="rf-kind">${bub('kind', 'run', 'Open run', F.kind === 'run')}${bub('kind', 'gym', 'Open gym', F.kind === 'gym')}</div></div>
    <div class="pg-sec"><div class="pg-h">Sport</div><div class="bubs" id="rf-sport">${SPORTS.map(x => bub('sport', x, x, F.sport === x)).join('')}</div></div>
    <div class="pg-sec"><label class="pg-h" for="rf-title">Name <span class="muted">(optional)</span></label><input id="rf-title" maxlength="60" placeholder="Like “Sunday Night Run”" value="${esc(old?.title || '')}"></div>
    ${(S.myCenters || []).length ? `<div class="pg-sec"><div class="pg-h">Post as</div><div class="bubs" id="rf-as">${bub('as', '', 'Me', !old?.centerId)}${S.myCenters.map(c => bub('as', c.id, esc(c.name), old?.centerId === c.id)).join('')}</div></div>` : ''}
    <div class="pg-sec"><label class="pg-h" for="rf-venue">Court or gym</label><input id="rf-venue" required minlength="2" maxlength="100" placeholder="Like “Pan Am Rec Center”" value="${esc(old?.venue || '')}">
      ${places.length ? `<div class="venue-quick" id="rf-places">${places.map(p => `<button type="button" class="chip ${F.placeId === p.id ? 'on' : ''}" data-pid="${p.id}">${esc(p.name)}</button>`).join('')}</div>` : ''}</div>
    <div class="pg-sec"><label class="pg-h" for="rf-addr">Address</label><div class="cityfield"><input id="rf-addr" maxlength="160" autocomplete="off" placeholder="Street, city" value="${esc(old?.address || '')}"><div class="city-sug" id="rf-addr-list" role="listbox" hidden></div></div></div>
    <div class="pg-sec"><div class="pg-h">When</div><div class="run-when"><label>Day<input id="rf-day" type="date" required value="${ymd(st)}"></label><label>Starts<input id="rf-st" type="time" required value="${hm(st)}"></label><label>Ends<input id="rf-en" type="time" required value="${hm(en)}"></label></div></div>
    <div class="pg-sec"><div class="pg-h">Cost to get in</div><div class="bubs" id="rf-fee">${[0, 5, 10, 15].map(v => bub('fee', v, v ? '$' + v : 'Free', F.fee === v)).join('')}${bub('fee', 'other', 'Other', ![0, 5, 10, 15].includes(F.fee))}</div>
      <div id="rf-feeo" ${[0, 5, 10, 15].includes(F.fee) ? 'hidden' : ''} style="margin-top:8px"><label class="muted" for="rf-feev">Amount ($)</label><input id="rf-feev" type="number" min="1" max="500" step="0.5" inputmode="decimal" value="${[0, 5, 10, 15].includes(F.fee) ? '' : F.fee}"></div></div>
    <div class="pg-sec" id="rf-pay" ${F.fee > 0 ? '' : 'hidden'}><div class="pg-h">Where do players send the money?</div><div class="bubs" id="rf-how">${Object.entries(PAY_HOW).map(([k, t]) => bub('how', k, t, F.how === k)).join('')}</div>
      <input id="rf-to" maxlength="80" style="margin-top:8px" value="${esc(old?.pay?.to || '')}" placeholder="${esc(PAY_HINT[F.how])}"><p class="muted run-safe">The money goes straight to you. NextMatch doesn’t handle payments.</p></div>
    <div class="pg-sec"><label class="pg-h" for="rf-cap">Spots <span class="muted">(leave empty for no limit)</span></label><input id="rf-cap" type="number" min="1" max="200" inputmode="numeric" value="${old?.cap || ''}"></div>
    <div class="pg-sec"><label class="pg-h" for="rf-note">Anything else? <span class="muted">(optional)</span></label><textarea id="rf-note" maxlength="400" rows="3" placeholder="Like “Bring a white and a dark shirt. Games to 15, winners stay.”">${esc(old?.note || '')}</textarea></div>
    <p id="rferr" class="auth-err" hidden></p>
    <div class="pg-foot"><div class="pg-sum" id="rf-sum"></div><button class="btn btn-primary" id="rfgo">${old ? 'Save' : 'Post it'}</button></div>
  </form>`, 'postgame');
  const f = $('#rf'), pick = (sel, key, after) => f.querySelector(sel)?.addEventListener('click', e => { const b = e.target.closest('.bub'); if (!b) return; b.parentNode.querySelectorAll('.bub').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }); after(b.dataset[key]); sum() });
  const feeNow = () => { const b = f.querySelector('#rf-fee .on')?.dataset.fee; return b === 'other' ? Math.max(0, Math.min(500, Math.round((+$('#rf-feev').value || 0) * 100) / 100)) : +b || 0 };
  const sum = () => { const fee = feeNow(); $('#rf-pay').hidden = !fee; $('#rf-sum').textContent = `${F.kind === 'gym' ? 'Open gym' : 'Open run'} · ${fee ? '$' + fee : 'Free'}` };
  pick('#rf-kind', 'kind', v => F.kind = v); pick('#rf-sport', 'sport', v => F.sport = v); pick('#rf-as', 'as', v => F.as = v);
  pick('#rf-fee', 'fee', v => { $('#rf-feeo').hidden = v !== 'other'; if (v === 'other') $('#rf-feev').focus() });
  pick('#rf-how', 'how', v => { F.how = v; $('#rf-to').placeholder = PAY_HINT[v] });
  $('#rf-feev').addEventListener('input', sum);
  $('#rf-places')?.addEventListener('click', e => { const b = e.target.closest('[data-pid]'); if (!b) return; const p = placeById(b.dataset.pid); if (!p) return;
    $('#rf-places').querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b)); F.placeId = p.id; F.lat = p.lat; F.lng = p.lng; $('#rf-venue').value = p.name; if (p.address) $('#rf-addr').value = p.address });
  $('#rf-venue').addEventListener('input', () => { if (F.placeId && placeById(F.placeId)?.name !== $('#rf-venue').value) { F.placeId = ''; $('#rf-places')?.querySelectorAll('.chip').forEach(x => x.classList.remove('on')) } });
  addressSuggest($('#rf-addr'), $('#rf-addr-list'), () => null, a => { F.lat = a.lat; F.lng = a.lng; if (!$('#rf-venue').value.trim() && a.name) $('#rf-venue').value = a.name });
  F.as = old?.centerId || '';
  sum();
  f.addEventListener('submit', async e => {
    e.preventDefault(); const err = $('#rferr'); err.hidden = true; const bad = m => { err.textContent = m; err.hidden = false };
    const day = $('#rf-day').value, start = new Date(`${day}T${$('#rf-st').value}`); let end = new Date(`${day}T${$('#rf-en').value}`);
    if (isNaN(start) || isNaN(end)) return bad('Pick the day, start and end time.');
    if (end <= start) end = new Date(end.getTime() + 864e5); // ends after midnight
    if (end - start > 12 * 36e5) return bad('An open run can be up to 12 hours long.');
    if (!old && start < Date.now() - 36e5) return bad('That time already passed.');
    const fee = feeNow(), how = f.querySelector('#rf-how .on')?.dataset.how || 'door', to = $('#rf-to').value.trim();
    if (f.querySelector('#rf-fee .on')?.dataset.fee === 'other' && !fee) return bad('Type how much it costs, or pick Free.');
    if (fee && how !== 'door' && to.length < 2) return bad(`Add your ${PAY_HOW[how]} so players know where to send it.`);
    const venue = $('#rf-venue').value.trim(); if (venue.length < 2) return bad('Add the court or gym name.');
    const c = (S.myCenters || []).find(x => x.id === F.as), cap = parseInt($('#rf-cap').value) || 0;
    const data = { hostUid: S.uid, hostName: myName().slice(0, 40), kind: F.kind, sport: F.sport, title: $('#rf-title').value.trim().slice(0, 60), when: Timestamp.fromDate(start), endsAt: Timestamp.fromDate(end),
      venue, address: $('#rf-addr').value.trim().slice(0, 160), city: old?.city || myCity(), fee, cap: Math.min(200, Math.max(0, cap)), note: $('#rf-note').value.trim().slice(0, 400), going: old?.going || [] };
    if (F.placeId) data.placeId = F.placeId;
    if (Number.isFinite(F.lat) && Number.isFinite(F.lng)) { data.venueLat = F.lat; data.venueLng = F.lng }
    if (fee) data.pay = how === 'door' && !to ? { how } : { how, to };
    if (c) { data.centerId = c.id; data.centerName = c.name.slice(0, 60) }
    $('#rfgo').disabled = true;
    try {
      if (old) { await setDoc(doc(db, 'runs', id), { ...data, createdAt: old.createdAt, editedAt: serverTimestamp(), ...(old.remindAlert ? { remindAlert: true } : {}) }); toast('Saved. Everyone going hears about changes.'); openRun(id) }
      else { const ref = await addDoc(collection(db, 'runs'), { ...data, createdAt: serverTimestamp() }); toast(`Posted. Players in ${myCity().split(',')[0]} get an alert.`); openRun(ref.id) }
    } catch (e2) { console.error(e2); bad('Couldn’t save. Check the details and try again.'); $('#rfgo').disabled = false }
  });
}

function orgDash() {
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div style="min-width:0"><div class="label">Organizer</div><h2>Dashboard</h2></div></div><div id="od" class="od"></div>`, 'postgame');
  $('#sb').dataset.page = 'orgdash'; drawOrgDash(); loadOrgDash();
}
async function loadOrgDash() {
  const ls = myOrgLeagues().slice(0, 10);
  try {
    const games = await Promise.all(ls.map(l => getDocs(query(collection(db, 'games'), where('leagueId', '==', l.id), limit(200))).then(r => r.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => [])));
    const ents = await Promise.all(ls.map(l => getDocs(collection(db, 'leagues', l.id, 'entries')).then(r => r.docs.map(d => ({ id: d.id, league: l, ...d.data() })).filter(e => !(l.teamIds || []).includes(e.id))).catch(() => [])));
    Object.assign(OD, { leagueGames: games.flat(), entries: ents.flat(), loaded: true });
  } catch (e) { console.error(e) }
  drawOrgDash();
}
function drawOrgDash() {
  const box = $('#od'); if (!box || $('#sb')?.dataset.page !== 'orgdash') return;
  const now = Date.now(), hosted = S.hosted || [], onPlan = myPlan() === 'organizer', n = orgMonthCount();
  const upcoming = hosted.filter(g => toDate(g.when) > now - 2 * 36e5 && ['open', 'reported', 'disputed'].includes(g.status)).sort((a, b) => toDate(a.when) - toDate(b.when));
  const toScore = hosted.filter(g => g.organized && started(g) && ['open', 'disputed', 'reported'].includes(g.status) && g.home.length && g.away.length);
  const noBall = upcoming.filter(g => !started(g) && toDate(g.when) - now < 864e5 && !(g.balls || []).length);
  const leagues = myOrgLeagues().filter(l => leagueStatus(l) !== 'Finished');
  const todo = [
    ...OD.entries.map(e => [`<b>${esc(e.teamName)}</b> wants to enter ${esc(e.league.name)}`, `closeSheet();openLeague('${e.league.id}')`, 'Review']),
    ...toScore.map(g => [`Enter the final score: <b>${esc(g.format)} ${esc(g.sport.toLowerCase())}</b>, ${dayLabel(toDate(g.when))}`, `openGame('${g.id}')`, 'Enter']),
    ...noBall.map(g => [`No one has a game ball yet for ${dayLabel(toDate(g.when)).toLowerCase()} at ${timeOf(toDate(g.when))}`, `openGame('${g.id}')`, 'Open']),
  ];
  const row = (title, sub, act, btn, k) => `<div class="od-row" data-k="${k}"><div style="min-width:0"><strong>${title}</strong>${sub ? `<small>${sub}</small>` : ''}</div>${btn ? `<button class="btn btn-ghost btn-sm" onclick="${act}">${btn}</button>` : ''}</div>`;
  const sec = (title, body, add = '') => `<section class="od-sec"><div class="od-h"><h3>${title}</h3>${add}</div>${body}</section>`;
  const pct = Math.min(100, n / ORG_GAMES * 100);
  box.innerHTML = `
    <div class="od-count ${n >= ORG_GAMES ? 'done' : ''}"><div><div class="label">Games organized this month</div><b>${n}<small> of ${ORG_GAMES}</small></b></div><span class="pg-bar"><i style="width:${pct.toFixed(0)}%"></i></span>
      <p>${onPlan ? (n >= ORG_GAMES ? 'You’re set for the organizer price this month.' : `${ORG_GAMES - n} more finished game${ORG_GAMES - n === 1 ? '' : 's'} this month keep${ORG_GAMES - n === 1 ? 's' : ''} your organizer price.`) + (S.me?.orgShort ? ' Last month came up short, so this month counts.' : '') : 'Games you host or run in your tournaments and seasons count once they’re final.'}</p></div>
    <div class="od-quick"><button class="btn btn-primary" onclick="postGame('','','','',{organize:true})">Post a game</button><button class="btn btn-ghost" onclick="postGame('','','','',{organize:true,repeat:true})">Weekly game</button><button class="btn btn-ghost" onclick="postRun()">Open run / gym</button><button class="btn btn-ghost" onclick="closeSheet();createLeague('tournament')">Tournament</button><button class="btn btn-ghost" onclick="closeSheet();createLeague('season')">Season</button></div>
    ${sec('Waiting on you', todo.length ? todo.map((t, i) => row(t[0], '', t[1], t[2], 'todo' + i)).join('') : `<p class="muted od-empty">${OD.loaded ? 'Nothing right now.' : 'Checking…'}</p>`)}
    ${sec('Coming up', upcoming.length ? upcoming.slice(0, 12).map(g => row(`${esc(g.format)} ${esc(g.sport)}${g.centerName ? ' · ' + esc(g.centerName) : ''}`, `${dayLabel(toDate(g.when))}, ${timeOf(toDate(g.when))} · ${esc(g.venue)} · ${g.players.length}/${gameSize(g)} players${g.organized ? ' · you’re organizing' : ''}`, `openGame('${g.id}')`, 'Open', g.id)).join('') : '<p class="muted od-empty">No games coming up. Post one, or set up a weekly game.</p>')}
    ${sec('Open runs and open gyms', myUpcomingRuns().length ? myUpcomingRuns().map(r => row(`${esc(runName(r))} · ${esc(r.venue)}`, `${runWhen(r)} · ${esc(runFeeText(r))} · ${(r.going || []).length} going`, `openRun('${r.id}')`, 'Open', 'run' + r.id)).join('') : '<p class="muted od-empty">None yet. Post a drop-in time with the price and where to pay.</p>', '<button class="link" onclick="postRun()">＋ New</button>')}
    ${sec('Weekly games', (S.mySeries || []).length ? S.mySeries.map(x => row(`${esc(x.format)} ${esc(x.sport)} · ${esc(x.venue)}`, `${seriesWhen(x)}${x.centerName ? ' · ' + esc(x.centerName) : ''}${x.active ? '' : ' · paused'}`, `seriesMenu('${x.id}')`, x.active ? 'Manage' : 'Paused', x.id)).join('') : '<p class="muted od-empty">Set a game once and it’s posted every week, a week ahead.</p>', `<button class="link" onclick="postGame('','','','',{organize:true,repeat:true})">＋ New</button>`)}
    ${sec('Tournaments and seasons', leagues.length ? leagues.map(l => row(esc(l.name), `${l.type === 'tournament' ? 'Tournament' : 'Season'} · ${leagueStatus(l)} · ${(l.teamIds || []).length} teams`, `closeSheet();openLeague('${l.id}')`, 'Open', l.id)).join('') : '<p class="muted od-empty">None running right now.</p>')}
    ${sec('Rec center pages', ((S.myCenters || []).length ? S.myCenters.map(c => row(`${esc(c.name)}${c.official ? ' <i class="ofc">✓ Official</i>' : ''}`, `${esc(c.city)} · ${c.followers || 0} follower${c.followers === 1 ? '' : 's'}`, `openCenter('${c.id}')`, 'Open', c.id)).join('') : '<p class="muted od-empty">Run games for a rec center, gym or school? Give it its own page that players can follow.</p>'), `<button class="link" onclick="editCenter()">＋ New page</button>`)}`;
}
// Pause, start again or stop a weekly game.
function seriesMenu(id) {
  const x = (S.mySeries || []).find(s => s.id === id); if (!x) return;
  sheet(`<h2>${esc(x.format)} ${esc(x.sport)}</h2><p class="muted" style="margin-top:4px">${seriesWhen(x)} · ${esc(x.venue)}</p><p class="muted" style="font-size:13px;margin-top:10px">Each week’s game is posted a week ahead. Games already posted stay up; cancel one from its game page.</p>
    <div class="actions" style="flex-direction:column;align-items:stretch"><button class="btn btn-ghost" onclick="seriesSet('${id}',${!x.active})">${x.active ? 'Pause it' : 'Start it again'}</button><button class="btn btn-ghost danger" onclick="seriesDelete('${id}')">Stop for good</button><button class="btn btn-ghost" onclick="orgDash()">Back</button></div>`);
}
async function seriesSet(id, active) { try { await updateDoc(doc(db, 'series', id), { active }); toast(active ? 'Started again.' : 'Paused. No new games until you start it again.'); orgDash() } catch (e) { console.error(e); toast('Couldn’t change it. Try again.') } }
async function seriesDelete(id) { if (!confirm('Stop this weekly game for good? Games already posted stay up.')) return; try { await deleteDoc(doc(db, 'series', id)); toast('Stopped.'); orgDash() } catch (e) { console.error(e); toast('Couldn’t stop it. Try again.') } }

// Rec center page: name, logo, Official badge (set by NextMatch), its court, weekly games, upcoming games,
// tournaments and seasons run by its staff. Players follow it; staff post games as the center.
const CENTERS = {};
async function openCenter(id) {
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div style="min-width:0"><div class="label">Rec center</div><h2>Loading…</h2></div></div><div class="od"><div class="loading" style="height:120px;margin-top:16px"></div></div>`, 'postgame');
  $('#sb').dataset.page = 'center'; $('#sb').dataset.center = id;
  try {
    const snap = await getDoc(doc(db, 'centers', id)); if (!snap.exists()) { closeSheet(); return toast('That page is gone.') }
    const c = { id, ...snap.data() }, staff = (c.staff || []).slice(0, 10);
    const [fan, games, series, leagues, people] = await Promise.all([
      getDoc(doc(db, 'centers', id, 'fans', S.uid)).then(d => d.exists()).catch(() => false),
      getDocs(query(collection(db, 'games'), where('centerId', '==', id), limit(80))).then(r => r.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => []),
      getDocs(query(collection(db, 'series'), where('centerId', '==', id), limit(30))).then(r => r.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => []),
      getDocs(query(collection(db, 'leagues'), where('organizerUid', 'in', staff), limit(30))).then(r => r.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => []),
      Promise.all(staff.map(u => getDoc(doc(db, 'users', u)).then(d => ({ id: u, ...(d.data() || {}) })).catch(() => ({ id: u })))),
    ]);
    CENTERS[id] = { c, fan, games, series, leagues, people }; drawCenter(id);
  } catch (e) { console.error(e); toast('Couldn’t open that page. Try again.') }
}
function drawCenter(id) {
  const X = CENTERS[id], b = $('#sb'); if (!X || !b || b.dataset.page !== 'center' || b.dataset.center !== id) return;
  const { c, fan, games, series, leagues, people } = X, staff = (c.staff || []).includes(S.uid), owner = c.ownerUid === S.uid, now = Date.now();
  const up = games.filter(g => toDate(g.when) > now - 2 * 36e5 && g.status === 'open').sort((a, b) => toDate(a.when) - toDate(b.when));
  const ls = leagues.filter(l => leagueStatus(l) !== 'Finished'), place = c.placeId && placeById(c.placeId);
  const logo = c.logo ? `<img class="ct-logo" src="${esc(c.logo)}" alt="${esc(c.name)} logo">` : avatar(c.name, 'ct-logo');
  const row = (title, sub, act, k) => `<button class="od-row tap" data-k="${k}" onclick="${act}"><div style="min-width:0"><strong>${title}</strong><small>${sub}</small></div><span class="muted">›</span></button>`;
  $('#sheetbody').innerHTML = `<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div style="min-width:0"><div class="label">Rec center</div><h2>${esc(c.name)}</h2></div></div>
  <div class="od">
    <div class="ct-head">${logo}<div style="min-width:0">${c.official ? '<i class="ofc big">✓ Official rec center</i>' : '<span class="muted" style="font-size:13px">Rec center page</span>'}<p class="muted">${esc(c.city)} · ${c.followers || 0} follower${c.followers === 1 ? '' : 's'}</p></div></div>
    ${c.about ? `<p class="ct-about">${esc(c.about)}</p>` : ''}
    <div class="od-quick"><button class="btn ${fan ? 'btn-ghost' : 'btn-primary'}" onclick="followCenter('${id}',${!fan})">${fan ? '✓ Following' : 'Follow'}</button>${place ? `<button class="btn btn-ghost" onclick="openPlace('${place.id}')">📍 ${esc(place.name)}</button>` : c.venue ? `<span class="ct-venue">📍 ${esc(c.venue)}</span>` : ''}</div>
    ${staff ? `<div class="od-quick"><button class="btn btn-primary" onclick="postGame('','','','',{organize:true,centerId:'${id}'})">Post a game</button><button class="btn btn-ghost" onclick="postGame('','','','',{organize:true,repeat:true,centerId:'${id}'})">Weekly game</button><button class="btn btn-ghost" onclick="editCenter('${id}')">Edit page</button>${owner ? `<button class="btn btn-ghost" onclick="centerStaff('${id}')">Staff</button>` : ''}</div>` : ''}
    ${S.admin ? `<div class="od-quick"><button class="btn btn-ghost" onclick="setCenterOfficial('${id}',${!c.official})">${c.official ? 'Remove Official badge' : 'Mark as Official'}</button><small class="muted">Owner only</small></div>` : ''}
    <section class="od-sec"><div class="od-h"><h3>Every week</h3></div>${series.filter(x => x.active).length ? series.filter(x => x.active).map(x => `<div class="od-row" data-k="${x.id}"><div style="min-width:0"><strong>${esc(x.format)} ${esc(x.sport)}${x.organized ? '' : ' · with ' + esc(x.hostName)}</strong><small>${seriesWhen(x)} · ${esc(x.venue)}</small></div></div>`).join('') : '<p class="muted od-empty">No weekly games yet.</p>'}</section>
    <section class="od-sec"><div class="od-h"><h3>Upcoming games</h3></div>${up.length ? up.slice(0, 15).map(g => row(`${esc(g.format)} ${esc(g.sport)} · ${esc(g.need)}`, `${dayLabel(toDate(g.when))}, ${timeOf(toDate(g.when))} · ${esc(g.venue)} · ${g.players.length}/${gameSize(g)} players`, `openGame('${g.id}')`, g.id)).join('') : '<p class="muted od-empty">No games posted right now.</p>'}</section>
    <section class="od-sec"><div class="od-h"><h3>Tournaments and seasons</h3></div>${ls.length ? ls.map(l => row(esc(l.name), `${l.type === 'tournament' ? 'Tournament' : 'Season'} · ${leagueStatus(l)} · ${(l.teamIds || []).length} teams`, `closeSheet();openLeague('${l.id}')`, l.id)).join('') : '<p class="muted od-empty">None right now.</p>'}</section>
    <section class="od-sec"><div class="od-h"><h3>Staff</h3></div><div class="ct-staff">${people.map(p => `<button class="pill-row" onclick="closeSheet();openProfile('${p.id}')">${avatar(p.name || 'Staff', '', p.photo || '')}<span><strong>${esc(p.name || 'Staff')}</strong><small>${p.id === c.ownerUid ? 'Runs this page' : 'Staff'}</small></span></button>`).join('')}</div></section>
  </div>`;
}
async function followCenter(id, on) {
  const X = CENTERS[id]; if (!X) return;
  try { if (on) await setDoc(doc(db, 'centers', id, 'fans', S.uid), { at: serverTimestamp() }); else await deleteDoc(doc(db, 'centers', id, 'fans', S.uid)); X.fan = on; X.c.followers = Math.max(0, (X.c.followers || 0) + (on ? 1 : -1)); drawCenter(id); toast(on ? `Following ${X.c.name}.` : 'Unfollowed.') }
  catch (e) { console.error(e); toast('Couldn’t change that. Try again.') }
}
async function setCenterOfficial(id, on) {
  try { await httpsCallable(fns, 'centerOfficial')({ id, on }); CENTERS[id].c.official = on; drawCenter(id); toast(on ? 'Marked Official.' : 'Official badge removed.') }
  catch (e) { console.error(e); toast(e?.message || 'Couldn’t change it.') }
}
// Make or edit a rec center page.
function editCenter(id = '') {
  if (!id && needPlan()) return;
  const c = id ? CENTERS[id]?.c || (S.myCenters || []).find(x => x.id === id) : null;
  const places = (S.places || []).filter(p => !p.osm && !p.hidden).sort((a, b) => a.name.localeCompare(b.name));
  sheet(`<h2>${c ? 'Edit page' : 'New rec center page'}</h2><p class="muted" style="font-size:13px;margin-top:4px">For a rec center, gym, school or league. Players can follow it and see every game you post for it. NextMatch adds the ✓ Official badge once we’ve checked it’s really them.</p>
    <form id="ctf" style="margin-top:12px">
      <div class="ct-logo-edit"><span id="ctl-prev">${c?.logo ? `<img class="ct-logo" src="${esc(c.logo)}" alt="">` : '<span class="ct-logo ct-initials">Logo</span>'}</span><label class="btn btn-ghost btn-sm" for="ctl">Add logo<input id="ctl" type="file" accept="image/*" hidden></label></div>
      <label class="field"><span>Name</span><input id="ctn" required minlength="2" maxlength="60" value="${esc(c?.name || '')}" placeholder="Pan Am Recreation Center"></label>
      <label class="field"><span>Court or field</span><select id="ctp"><option value="">Pick from the Map (optional)</option>${places.map(p => `<option value="${p.id}" ${c?.placeId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Address or where to find you</span><input id="ctv" maxlength="100" value="${esc(c?.venue || '')}" placeholder="2100 E 3rd St"></label>
      <label class="field"><span>About</span><textarea id="cta" maxlength="300" rows="3" placeholder="Open runs, leagues, hours…">${esc(c?.about || '')}</textarea></label>
      <p id="cterr" class="auth-err" hidden></p>
      <div class="actions"><button type="button" class="btn btn-ghost" onclick="${id ? `openCenter('${id}')` : 'orgDash()'}">Cancel</button><button class="btn btn-primary" id="ctgo">${c ? 'Save' : 'Make the page'}</button></div>
    </form>`);
  let logo = c?.logo || '';
  $('#ctl').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const bmp = await decodeImage(f); logo = await encodeImage(bmp, 256, { crop: 'square', quality: 0.8, limit: 55000 }); bmp.close?.(); $('#ctl-prev').innerHTML = `<img class="ct-logo" src="${logo}" alt="">` } catch { toast('That picture didn’t work. Try another.') } };
  $('#ctf').onsubmit = async e => {
    e.preventDefault(); $('#ctgo').disabled = true;
    const d = { name: $('#ctn').value.trim(), city: c?.city || myCity(), about: $('#cta').value.trim(), logo, venue: $('#ctv').value.trim() };
    if ($('#ctp').value) d.placeId = $('#ctp').value;
    try {
      if (c) { const { id: _i, placeId: _p, ...rest } = c; await setDoc(doc(db, 'centers', id), { ...rest, ...d }); delete CENTERS[id]; toast('Saved.'); openCenter(id) }
      else { const r = await addDoc(collection(db, 'centers'), { ...d, ownerUid: S.uid, staff: [S.uid], createdAt: serverTimestamp() }); toast('Your page is up.'); openCenter(r.id) }
    } catch (x) { console.error(x); $('#cterr').hidden = false; $('#cterr').textContent = 'Couldn’t save the page. Check the name and try again.'; $('#ctgo').disabled = false }
  };
}
// Staff (only the person who made the page): add someone by name, or remove them.
function centerStaff(id) {
  const X = CENTERS[id]; if (!X) return;
  const draw = (found = []) => {
    $('#sheetbody').innerHTML = `<h2>Staff</h2><p class="muted" style="font-size:13px;margin-top:4px">Staff can post games for ${esc(X.c.name)}, run its weekly games and edit the page. Up to 10.</p>
      <div style="margin-top:12px">${X.people.map(p => `<div class="od-row" data-k="${p.id}"><div style="min-width:0"><strong>${esc(p.name || 'Staff')}</strong><small>${p.id === X.c.ownerUid ? 'Runs this page' : 'Staff'}</small></div>${p.id === X.c.ownerUid ? '' : `<button class="btn btn-ghost btn-sm" onclick="centerStaffSet('${id}','${p.id}',false)">Remove</button>`}</div>`).join('')}</div>
      <label class="field" style="margin-top:14px"><span>Add someone</span><input id="cts" placeholder="Type their name" autocomplete="off"></label><div id="cts-r">${found.map(p => `<div class="od-row"><div style="min-width:0"><strong>${esc(p.name)}</strong><small>${esc(p.city || '')}</small></div><button class="btn btn-ghost btn-sm" onclick="centerStaffSet('${id}','${p.id}',true)">Add</button></div>`).join('')}</div>
      <div class="actions"><button class="btn btn-ghost" onclick="openCenter('${id}')">Done</button></div>`;
    const q = $('#cts'); let tm; q.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => { const v = q.value.trim(); if (v.length < 2) return; const r = (await remoteNames('users', v.toLowerCase())).filter(p => !(X.c.staff || []).includes(p.id)); const keep = q.value; draw(r); $('#cts').value = keep; $('#cts').focus() }, 300) };
  };
  sheet('<h2>Staff</h2>'); draw();
}
async function centerStaffSet(id, uid, on) {
  const X = CENTERS[id]; if (!X) return;
  if (on && (X.c.staff || []).length >= 10) return toast('Up to 10 staff.');
  try { await updateDoc(doc(db, 'centers', id), { staff: on ? arrayUnion(uid) : arrayRemove(uid) }); delete CENTERS[id]; toast(on ? 'Added.' : 'Removed.'); await openCenter(id); centerStaff(id) }
  catch (e) { console.error(e); toast('Couldn’t change the staff. Try again.') }
}
// A rec center that uses this court: a link at the top of the court's page.
const CENTER_AT = {};
async function placeCenter(p) {
  if (!(p.id in CENTER_AT)) { try { const r = await getDocs(query(collection(db, 'centers'), where('placeId', '==', p.id), limit(1))); CENTER_AT[p.id] = r.docs[0] ? { id: r.docs[0].id, ...r.docs[0].data() } : null } catch { CENTER_AT[p.id] = null } }
  const c = CENTER_AT[p.id], box = $('#pl-center'); if (!box || !c) return;
  box.innerHTML = `<button class="ct-banner" onclick="openCenter('${c.id}')">${c.logo ? `<img class="ct-logo sm" src="${esc(c.logo)}" alt="">` : avatar(c.name, 'ct-logo sm')}<span><b>${esc(c.name)}${c.official ? ' <i class="ofc">✓ Official</i>' : ''}</b><small>Runs games here · see their schedule</small></span><span class="muted">›</span></button>`;
}

/* ================= Search page: courts and fields, players, teams ================= */
// A full page (like Facebook's): back arrow and search box on top, recent searches and suggestions before you type.
// Players and teams: everyone in your city (already loaded) plus anyone whose name starts with what you typed.
// Courts and fields: the places list for your city. Recent searches are kept on this device only.
const SEARCH = { q: '', kind: 'all', remote: {}, venues: [], seen: {} };
const titleCase = s => s.replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase());
async function remoteNames(coll, q) {
  const key = coll + ':' + q; if (key in SEARCH.remote) return SEARCH.remote[key];
  const start = titleCase(q);
  try { const r = await getDocs(query(collection(db, coll), where('name', '>=', start), where('name', '<', start + ''), limit(8))); return SEARCH.remote[key] = r.docs.map(d => ({ id: d.id, ...d.data() })) }
  catch (e) { console.error(e); return [] }
}
const hit = (q, ...fields) => { const words = q.split(/\s+/).filter(Boolean); const hay = fields.filter(Boolean).join(' ').toLowerCase(); return words.every(w => hay.includes(w)) };
const rank = (q, name) => (name.toLowerCase().startsWith(q) ? 0 : 1);
// Recent searches: typed searches and the players, teams and places you opened. Newest first, 15 at most.
const recentKey = () => 'recentSearch_' + S.uid;
const recents = () => ls.get(recentKey(), []).filter(r => r && typeof r.name === 'string');
const sameRecent = (a, b) => a.t === b.t && (a.id ? a.id === b.id : a.name.toLowerCase() === b.name.toLowerCase());
function saveRecent(r) { ls.set(recentKey(), [{ ...r, at: Date.now() }, ...recents().filter(x => !sameRecent(x, r))].slice(0, 15)) }
function removeRecent(i, e) { e?.stopPropagation(); const list = recents(); list.splice(i, 1); ls.set(recentKey(), list); drawSearch() }
function clearRecents() { ls.set(recentKey(), []); drawSearch() }

// mode 'challenge': the page is for picking a player to challenge (from Quick challenge on Today).
function openSearch(kind = SEARCH.kind, mode) {
  closeSheet();
  let page = $('#spage');
  if (!page) SEARCH.mode = mode || null;
  SEARCH.kind = SEARCH.mode === 'message' ? 'all' : SEARCH.mode ? 'players' : kind;
  if (!page) {
    page = document.createElement('div'); page.id = 'spage'; page.className = 'spage'; page.setAttribute('role', 'dialog'); page.setAttribute('aria-label', 'Search');
    page.innerHTML = `<div class="sp-top"><div class="sp-top-in"><button class="sp-back" aria-label="Back" onclick="closeSearch()">‹</button><label class="search-box" for="sq">${ic('search')}<input id="sq" type="search" placeholder="Search NextMatch" autocomplete="off" enterkeyhint="search" aria-label="Search courts, fields, players or teams"></label></div></div><div class="sp-body"><div class="chips search-kinds" role="tablist"></div><div id="sres" aria-live="polite"></div></div>`;
    document.body.appendChild(page); document.body.classList.add('sp-open');
    const input = $('#sq'); input.value = SEARCH.q;
    let timer; input.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { SEARCH.q = input.value; drawSearch() }, 180) };
    input.onkeydown = e => { if (e.key === 'Enter' && input.value.trim()) { SEARCH.q = input.value; saveRecent({ t: 'q', name: input.value.trim() }); input.blur(); drawSearch() } };
    loadVenues(myCity()).then(v => { SEARCH.venues = v; drawSearch() }).catch(() => { SEARCH.venues = null; drawSearch() });
  }
  const pick = !!SEARCH.mode, msg = SEARCH.mode === 'message';
  $('#sq').placeholder = msg ? 'Search players or teams' : pick ? 'Search for a player to challenge' : 'Search NextMatch';
  $('.sp-title')?.remove();
  if (pick) $('.search-kinds').insertAdjacentHTML('beforebegin', (msg ? '<div class="sp-title"><h2>New message</h2><p class="muted">Search for a player or a team to message.</p></div>' : '<div class="sp-title"><h2>Who do you want to challenge?</h2><p class="muted">Pick a player, then set up the game.</p></div>'));
  $('.search-kinds').hidden = pick;
  $('.search-kinds').innerHTML = [['all', 'All'], ['places', 'Courts & fields'], ['players', 'Players'], ['teams', 'Teams']].map(([k, l]) => `<button class="chip ${SEARCH.kind === k ? 'on' : ''}" role="tab" aria-selected="${SEARCH.kind === k}" onclick="openSearch('${k}')">${l}</button>`).join('');
  setTimeout(() => $('#sq')?.focus(), 60);
  drawSearch();
}
function closeSearch() { $('#spage')?.remove(); document.body.classList.remove('sp-open') }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#spage') && !$('#sb')) closeSearch() });

const placeRow = (v, i) => `<button class="s-row pill-row" onclick="pickPlace(${i})"><span class="s-ic">${VENUE_ICON[v.kind] || '★'}</span><span><b>${esc(v.name)}</b><small>${esc(v.kind)}${v.park && !v.name.includes(v.park) ? ' · ' + esc(v.park) : ''}${v.lit ? ' · Lights' : ''}</small></span><em>›</em></button>`;
const sPlayerRow = p => { SEARCH.seen[p.id] = p; return `<button class="s-row pill-row" onclick="pickPlayer('${p.id}')">${avatar(p.name, '', p.photo)}<span><b>${esc(p.name)}${p.id === S.uid ? ' (you)' : ''}</b><small>${esc(p.city || '')} · ${esc((p.sports || []).join(' · '))}</small></span><em class="mono">${(p.rp || 0).toLocaleString()} pts</em></button>` };
const sTeamRow = t => { SEARCH.seen[t.id] = t; return `<button class="s-row pill-row ${sportCls(t.sport)}" onclick="pickTeam('${t.id}')"><span class="s-ic team">${ic('users')}</span><span><b>${esc(t.name)}</b><small>${esc(t.sport)} · ${esc(t.city)} · ${t.members.length} player${t.members.length === 1 ? '' : 's'}</small></span><em>›</em></button>` };
const RECENT_LABEL = { q: 'Search', player: 'Player', team: 'Team', place: 'Court or field' };
function recentRow(r, i) {
  const icon = r.t === 'player' ? avatar(r.name, '', S.users[r.id]?.photo) : `<span class="s-ic ${r.t === 'q' ? 'q' : ''}">${r.t === 'q' ? '◷' : r.t === 'team' ? ic('users') : VENUE_ICON[r.v?.kind] || '★'}</span>`;
  return `<div class="s-row s-recent pill-row" role="button" tabindex="0" onclick="pickRecent(${i})" onkeydown="if(event.key==='Enter')pickRecent(${i})">${icon}<span><b>${esc(r.name)}</b><small>${RECENT_LABEL[r.t]}${r.sub ? ' · ' + esc(r.sub) : ''}</small></span><button class="s-x" aria-label="Remove ${esc(r.name)} from recent searches" onclick="removeRecent(${i},event)">✕</button></div>`;
}

async function drawSearch() {
  const box = $('#sres'); if (!box) return;
  const q = SEARCH.q.trim().toLowerCase(), k = SEARCH.kind, want = x => (SEARCH.mode !== 'message' || x !== 'places') && (k === 'all' || k === x), cap = k === 'all' ? 4 : 20;
  const venues = SEARCH.venues || [];
  if (!q) {
    const typeOk = r => SEARCH.mode === 'message' ? r.t === 'player' || r.t === 'team' : SEARCH.mode ? r.t === 'player' : k === 'all' || r.t === 'q' || { places: 'place', players: 'player', teams: 'team' }[k] === r.t;
    const rec = recents().map((r, i) => [r, i]).filter(([r]) => typeOk(r));
    let html = `<div class="label s-head">Recent${rec.length ? '<button class="link" onclick="clearRecents()">Clear all</button>' : ''}</div>${rec.length ? rec.map(([r, i]) => recentRow(r, i)).join('') : '<p class="muted s-note" style="margin-top:4px">No recent searches yet. What you search for and open shows up here.</p>'}`;
    if (want('players') && k === 'players' && !SEARCH.mode) { const sug = suggestedPlayers(30); if (sug.length) html = `<div class="label s-head">Suggested for you</div>${sug.slice(0, 12).map(sugRow).join('')}` + html }
    if (want('players')) { const top = S.players.filter(p => p.id !== S.uid && ok(p.id) && roleOf(p) === 'player').sort((a, b) => (b.rp || 0) - (a.rp || 0)).slice(0, k === 'all' ? 4 : 12); if (top.length) html += `<div class="label s-head">Top players in ${esc(myCity())}</div>${top.map(sPlayerRow).join('')}` }
    if (want('places')) html += `<div class="label s-head">Courts & fields near you</div>${SEARCH.venues === null ? '<p class="muted s-note">Couldn’t load places right now.</p>' : venues.length ? venues.slice(0, k === 'all' ? 4 : 30).map(v => placeRow(v, venues.indexOf(v))).join('') : '<p class="muted s-note">Loading places…</p>'}`;
    if (want('teams')) { const ts = S.teams.filter(t => !t.youth && ok(t.captainUid)).sort((a, b) => (b.rp || 0) - (a.rp || 0)).slice(0, k === 'all' ? 3 : 12); if (ts.length) html += `<div class="label s-head">Teams in ${esc(myCity())}</div>${ts.map(sTeamRow).join('')}` }
    box.innerHTML = html; return;
  }
  const places = want('places') ? venues.map((v, i) => [v, i]).filter(([v]) => hit(q, v.name, v.park, v.kind, (v.sports || []).join(' '))).sort((a, b) => rank(q, a[0].name) - rank(q, b[0].name)) : [];
  const localP = want('players') ? S.players.filter(p => hit(q, p.name)) : [], localT = want('teams') ? S.teams.filter(t => hit(q, t.name, t.sport)) : [];
  const render = (rp = [], rt = []) => {
    const merge = (a, b) => { const m = new Map(); [...a, ...b].forEach(x => m.set(x.id, x)); return [...m.values()] };
    const players = merge(localP, rp).filter(p => ok(p.id) && !(SEARCH.mode && p.id === S.uid)).sort((a, b) => rank(q, a.name) - rank(q, b.name) || (b.rp || 0) - (a.rp || 0));
    const teams = merge(localT, rt).filter(t => ok(t.captainUid)).sort((a, b) => rank(q, a.name) - rank(q, b.name));
    const sec = (title, rows, all) => rows.length ? `<div class="label s-head">${title}${k === 'all' && rows.length > cap ? `<button class="link" onclick="openSearch('${all}')">See all ${rows.length} →</button>` : ''}</div>${rows.slice(0, cap).join('')}` : '';
    const html = sec('Courts & fields', places.map(([v, i]) => placeRow(v, i)), 'places') + sec('Players', players.map(sPlayerRow), 'players') + sec('Teams', teams.map(sTeamRow), 'teams');
    box.innerHTML = html || `<p class="muted s-note">Nothing matches “${esc(SEARCH.q.trim())}”${k === 'places' ? ` in ${esc(myCity())}` : ''}. Check the spelling or try fewer letters.</p>`;
  };
  render();
  if (q.length >= 2 && (want('players') || want('teams'))) {
    const [rp, rt] = await Promise.all([want('players') ? remoteNames('users', q) : [], want('teams') ? remoteNames('teams', q) : []]);
    if (SEARCH.q.trim().toLowerCase() === q && SEARCH.kind === k && $('#sres')) render(rp, rt);
  }
}
function pickPlayer(id) {
  const p = SEARCH.seen[id] || S.users[id], challenge = SEARCH.mode === 'challenge', message = SEARCH.mode === 'message';
  if (p && id !== S.uid) saveRecent({ t: 'player', id, name: p.name, sub: p.city || '' });
  closeSearch();
  if (challenge && p && id !== S.uid) postGame(p.name, '', '', id); else if (message && id !== S.uid) openThread(id); else openProfile(id);
}
function pickTeam(id) { const t = SEARCH.seen[id] || S.teamCache[id], message = SEARCH.mode === 'message'; if (t) { saveRecent({ t: 'team', id, name: t.name, sub: t.sport }); S.teamCache[id] ??= t } closeSearch(); message ? messageTeam(id) : openTeam(id) }
function pickPlace(i) { const v = (SEARCH.venues || [])[i]; if (!v) return; saveRecent({ t: 'place', name: v.name, sub: v.kind, v }); closeSearch(); showVenue(v) }
function pickRecent(i) {
  const r = recents()[i]; if (!r) return;
  if (r.t === 'q') { SEARCH.q = r.name; $('#sq').value = r.name; saveRecent(r); return drawSearch() }
  if (r.t === 'player' && SEARCH.mode) return pickPlayer(r.id);
  if (r.t === 'team' && SEARCH.mode === 'message') return pickTeam(r.id);
  saveRecent(r); closeSearch();
  if (r.t === 'player') openProfile(r.id); else if (r.t === 'team') openTeam(r.id); else if (r.v) showVenue(r.v);
}
function showVenue(v) {
  const near = g => g.venue.toLowerCase() === v.name.toLowerCase() || (Number.isFinite(g.venueLat) && Number.isFinite(v.lat) && milesBetween(g.venueLat, g.venueLng, v.lat, v.lng) < 0.15);
  const games = S.games.filter(g => g.status === 'open' && toDate(g.when) >= new Date() && ok(g.hostUid) && near(g)).slice(0, 6);
  const sport = (v.sports || []).find(s => SPORTS.includes(s)) || (S.me.sports || [])[0];
  window._venue = v;
  sheet(`<button class="back-btn" onclick="openSearch()">‹ Back to search</button><div class="label" style="margin-top:14px">${VENUE_ICON[v.kind] || '★'} ${esc(v.kind)}</div><h2 style="margin-top:6px">${esc(v.name)}</h2><div style="display:grid;gap:4px;font-size:14px;margin-top:10px">${v.park && !v.name.includes(v.park) ? `<span>In ${esc(v.park)}</span>` : ''}${v.address ? `<span>⌖ ${esc(v.address)}</span>` : ''}<span>${[(v.sports || []).join(' and '), v.count > 1 ? v.count + ' courts' : '', v.lit ? 'Has lights' : ''].filter(Boolean).join(' · ')}</span><a class="link" href="${dirLink(v.lat, v.lng, v.name, v.name + ' ' + myCity())}" target="_blank" rel="noopener">Directions ↗</a></div><div class="sec" style="margin-top:18px"><h2 style="font-size:20px">Upcoming games here</h2></div>${games.length ? `<div class="games">${games.map(gameRow).join('')}</div>` : '<div class="empty">No games posted here yet.</div>'}<div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Close</button><button class="btn btn-primary" onclick="postGame('','','','',{sport:'${sport}',venue:window._venue})">＋ Post a game here</button></div>`);
}

/* ================= Map: courts and fields around you ================= */
// Places players add (collection "places", with photos in places/{id}/photos) plus the places found
// automatically from OpenStreetMap (loadVenues). The map library (Leaflet) loads the first time the Map opens.
const PLACE_KINDS = ['Basketball court', 'Field', 'Sports court', 'Rec center', 'Park', 'Gym'];
const PRICE_UNITS = ['per visit', 'per day', 'per month', 'per year'];
const MAP = { filter: 'all', map: null, el: null, layer: null, lib: null, venues: [], pick: null };
const priceText = p => p.cost === 'Paid' ? `$${Number(p.price).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${p.priceUnit || ''}`.trim() : 'Free';
function loadLeaflet() {
  return MAP.lib ??= new Promise((ok, bad) => {
    if (window.L) return ok(window.L);
    const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
    s.onload = () => ok(window.L); s.onerror = () => { MAP.lib = null; bad(new Error('map')) }; document.head.appendChild(s);
  });
}
async function cityCenter() { const list = await loadCities().catch(() => []); const c = list.find(x => x.name === myCity()); return c ? [c.lat, c.lng] : [30.2672, -97.7431] }
// The street map. On Apple devices (the iPhone app, Safari on iPhone/Mac) it's a real Apple Map (MapKit JS) that
// handles dragging and zooming itself, with the pins placed on it; everywhere else, or if Apple Maps can't load
// (no key yet, no signal), it's Leaflet with OpenStreetMap. Settings → Maps app also picks the map. Both kinds
// answer the same few calls (setView, getCenter, getBounds, getZoom, panTo, on moveend/click), and pins go
// through addPin/clearPins, so the rest of the map code doesn't care which one it got.
// Apple Maps inside the iPhone app is off for now (Apple refuses the key there); the app uses the street map.
const APPLE_MAPS_IN_APP = false;
const appleMapOn = () => !!MAP_TILES?.url && !MAPKIT_BAD && (APPLE_MAPS_IN_APP || !NATIVE) && (mapsApp() === 'auto' ? appleDevice() : mapsApp() === 'apple');
let MAPKIT = null, MAPKIT_BAD = false, MAPKIT_WHY = '';
function loadMapKit() {
  return MAPKIT ??= (async () => {
    const { APPLE_MAPS_TOKEN: t } = await import('./apple-maps.js').catch(() => ({}));
    if (!t) throw new Error('no Apple Maps key');
    // No crossOrigin here: inside the iPhone app the page isn't a website, and asking for it can make the load fail.
    if (!window.mapkit) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.js'; s.onload = ok; s.onerror = () => bad(new Error('Apple’s map code didn’t download')); document.head.appendChild(s) });
    const mk = window.mapkit;
    mk.init({ authorizationCallback: done => done(t), language: 'en' });
    // A bad or expired key: switch every map back to the street map.
    mk.addEventListener('error', e => { if (/Unauthorized|Too Many|Malformed/i.test(e?.status || '') && !MAPKIT_BAD) { MAPKIT_BAD = true; MAPKIT_WHY = 'Apple said: ' + e.status; if (NATIVE) renderSoon(); if (MAP.map?._am) { MAP.el = MAP.map = null; render() } } });
    return mk;
  })().catch(e => { MAPKIT = null; throw e });
}
// Address suggestions while typing (Add a court or field). Picking one fills the address and calls pick({lat, lng, name}).
const ADDR_SAMPLE = [['Reverchon Park', '3505 Maple Ave', 'Dallas', 'TX', '75219', 32.8045, -96.8146], ['Kiest Park', '3080 S Hampton Rd', 'Dallas', 'TX', '75224', 32.7166, -96.8662],
  ['', '2201 Ross Ave', 'Dallas', 'TX', '75201', 32.7887, -96.7980], ['Kaufman City Park', '600 E Mulberry St', 'Kaufman', 'TX', '75142', 32.5898, -96.3053], ['', '1500 Marilla St', 'Dallas', 'TX', '75201', 32.7767, -96.7970]];
function addressSuggest(input, box, near, pick) {
  if (!ADDRESS_SEARCH || !input || !box) return;
  let timer, ask = 0, list = [];
  const hide = () => { box.hidden = true; box.innerHTML = '' };
  const line = a => [[a.house, a.street].filter(Boolean).join(' '), a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const show = () => {
    if (!list.length) return hide();
    box.innerHTML = list.map((a, i) => `<button type="button" role="option" data-i="${i}"><b>${esc(a.name || line(a).split(',')[0])}</b><small>${esc(a.name ? line(a) : line(a).split(', ').slice(1).join(', '))}</small></button>`).join('');
    box.hidden = false;
  };
  async function lookup(q) {
    const n = ++ask, c = near();
    let found = [];
    if (ADDRESS_SEARCH === 'sample') {
      const w = q.toLowerCase(); found = ADDR_SAMPLE.filter(x => x.join(' ').toLowerCase().includes(w.split(' ')[0]) || x[1].toLowerCase().startsWith(w)).map(([name, street, city, state, zip, lat, lng]) => ({ name, house: '', street, city, state, zip, lat, lng }));
    } else {
      const u = `${ADDRESS_SEARCH}?q=${encodeURIComponent(q)}&limit=6&lang=en&bbox=-125,24,-66,50${c ? `&lat=${c[0]}&lon=${c[1]}` : ''}`;
      const r = await fetch(u).then(x => x.ok ? x.json() : { features: [] }).catch(() => ({ features: [] }));
      found = (r.features || []).filter(f => !f.properties.countrycode || f.properties.countrycode === 'US').map(f => { const p = f.properties, [lng, lat] = f.geometry.coordinates;
        return { name: p.name && p.name !== p.street ? p.name : '', house: p.housenumber || '', street: p.street || (p.name && !p.housenumber ? '' : ''), city: p.city || p.town || p.village || p.county || '', state: US_STATE[p.state] || p.state || '', zip: p.postcode || '', lat, lng } })
        .filter(a => a.street || a.name);
    }
    if (n !== ask || document.activeElement !== input) return;
    list = found.slice(0, 5); show();
  }
  input.addEventListener('input', () => { clearTimeout(timer); const q = input.value.trim(); if (q.length < 3) { ask++; return hide() } timer = setTimeout(() => lookup(q), 300) });
  input.addEventListener('blur', () => setTimeout(hide, 200));
  box.addEventListener('pointerdown', e => e.preventDefault()); // keep the keyboard up while tapping a suggestion
  box.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; const a = list[+b.dataset.i]; input.value = line(a) || a.name; hide(); ask++; pick(a) });
}
const US_STATE = { Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY', 'District of Columbia': 'DC' };

// Inside the iPhone app Apple refuses its web map ("Unauthorized": the page isn't a website), so the app shows
// the map from the live site in a frame (public/map-frame.html) and talks to it with messages.
function frameMap(el, center, zoom) {
  return new Promise((ok, bad) => {
    const f = document.createElement('iframe'), ll = c => Array.isArray(c) ? c : [c.lat, c.lng];
    f.src = SITE + '/map-frame.html'; f.title = 'Map'; f.setAttribute('allow', '');
    f.style.cssText = 'border:0;width:100%;height:100%;display:block;position:absolute;inset:0';
    el.classList.add('apple-map'); el.style.position ||= 'relative'; el.appendChild(f);
    const st = { c: ll(center), z: zoom, b: null }, on = {}, taps = new Map(), queue = [];
    let live = false, shown = false, seq = 0;
    // Pins are remembered, because the frame reloads when the map is moved to another spot on the page.
    const placed = new Map();
    const post = msg => {
      if (msg.t === 'pin') placed.set(msg.id, msg); else if (msg.t === 'move-pin' && placed.has(msg.id)) placed.get(msg.id).lat = msg.lat, placed.get(msg.id).lng = msg.lng; else if (msg.t === 'clear') placed.clear();
      live ? f.contentWindow?.postMessage(msg, SITE) : queue.push(msg);
    };
    const stop = () => removeEventListener('message', onMsg);
    const fail = why => { clearTimeout(timer); stop(); if (!shown) { f.remove(); el.classList.remove('apple-map'); bad(new Error(why)) }
      else if (!MAPKIT_BAD) { MAPKIT_BAD = true; MAPKIT_WHY = why; if (MAP.map === m) { MAP.el = MAP.map = null; render() } } };
    const timer = setTimeout(() => fail('the map page didn’t answer'), 15000);
    const sportColor = cls => { const x = document.createElement('span'); x.className = cls; x.style.display = 'none'; document.body.appendChild(x); const v = getComputedStyle(x).getPropertyValue('--sport').trim(); x.remove(); return v };
    function onMsg(e) {
      if (!f.isConnected && !el.isConnected) return;
      if (e.source !== f.contentWindow || e.origin !== SITE || !e.data?.nmMap) return;
      const d = e.data;
      if (d.t === 'ready') {
        f.contentWindow.postMessage({ t: 'init', c: st.c, z: st.z, dark: matchMedia('(prefers-color-scheme: dark)').matches, colors: { hoops: sportColor('sport-hoops'), flag: sportColor('sport-flag') } }, SITE);
        if (live) placed.forEach(x => f.contentWindow.postMessage(x, SITE)); // reloaded: put the pins back
        else { live = true; queue.splice(0).forEach(x => f.contentWindow.postMessage(x, SITE)) }
      } else if (d.t === 'shown') { clearTimeout(timer); shown = true; ok(m) }
      else if (d.t === 'error') fail(String(d.why || 'error').slice(0, 120));
      else if (d.t === 'move' && Array.isArray(d.c)) { st.c = d.c; st.z = d.z; st.b = d.b; (on.moveend || []).forEach(x => x()) }
      else if (d.t === 'click') (on.click || []).forEach(x => x({ latlng: { lat: d.lat, lng: d.lng } }));
      else if (d.t === 'pin') taps.get(d.id)?.();
    }
    addEventListener('message', onMsg);
    // Before the map reports where it is, work out the edges from the center and zoom.
    const guess = () => { const k = 360 / (256 * 2 ** st.z), w = (el.clientWidth || 360) * k / 2, h = (el.clientHeight || 360) * k / 2 * Math.cos(st.c[0] * Math.PI / 180); return { n: st.c[0] + h, s: st.c[0] - h, e: st.c[1] + w, w: st.c[1] - w } };
    const m = {
      _fm: true, _post: post, _taps: taps, _id: () => 'p' + (++seq),
      setView(c, z, animate = false) { st.c = ll(c); st.z = z; post({ t: 'view', c: st.c, z, animate }); return m },
      panTo(c) { st.c = ll(c); post({ t: 'view', c: st.c, z: st.z, animate: true }); return m },
      getCenter() { return { lat: st.c[0], lng: st.c[1] } },
      getZoom() { return st.z },
      getBounds() { const b = st.b || guess(); return { getNorth: () => b.n, getSouth: () => b.s, getEast: () => b.e, getWest: () => b.w } },
      on(ev, fn) { (on[ev] ||= []).push(fn); return m },
      invalidateSize() { return m }
    };
  });
}
async function makeMap(el, center, zoom, opts = {}) {
  if (appleMapOn() && NATIVE) { try { return await frameMap(el, center, zoom) } catch (e) { console.warn('Apple Maps', e); MAPKIT_WHY = e?.message || String(e); renderSoon() } }
  else if (appleMapOn()) { try { return appleMap(await loadMapKit(), el, center, zoom) } catch (e) { console.warn('Apple Maps', e); MAPKIT_WHY = e?.message || String(e); if (NATIVE) renderSoon() } }
  const L = await loadLeaflet();
  const m = L.map(el, { zoomControl: opts.zoomControl !== false, attributionControl: !!MAP_TILES?.url }).setView(center, zoom);
  if (MAP_TILES?.url) L.tileLayer(MAP_TILES.url, { maxZoom: 19, attribution: MAP_TILES.attribution || '' }).addTo(m);
  else el.classList.add('no-tiles');
  return m;
}
function appleMap(mk, el, center, zoom) {
  el.classList.add('apple-map');
  const am = new mk.Map(el, { showsCompass: mk.FeatureVisibility.Hidden, showsScale: mk.FeatureVisibility.Hidden, showsMapTypeControl: false,
    showsZoomControl: true, showsUserLocationControl: false, isRotationEnabled: false, showsPointsOfInterest: true,
    colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? mk.Map.ColorSchemes.Dark : mk.Map.ColorSchemes.Light });
  // Zoom levels are Leaflet's (12 = a town), turned into the matching span for this map's size.
  const size = () => ({ x: el.clientWidth || 360, y: el.clientHeight || 360 });
  const rect = ([lat, lng], z) => {
    const sc = 256 * 2 ** z, s = size(), x = (lng + 180) / 360, sin = Math.sin(lat * Math.PI / 180), y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
    return new mk.MapRect(x - s.x / sc / 2, y - s.y / sc / 2, s.x / sc, s.y / sc);
  };
  const ll = c => Array.isArray(c) ? c : [c.lat, c.lng];
  const on = {};
  am.addEventListener('region-change-end', () => (on.moveend || []).forEach(f => f()));
  am.addEventListener('single-tap', e => { const c = am.convertPointOnPageToCoordinate(e.pointOnPage); (on.click || []).forEach(f => f({ latlng: { lat: c.latitude, lng: c.longitude } })) });
  const m = {
    _am: am, _mk: mk, _pins: [],
    setView(c, z, animate = false) { const go = () => am.setVisibleMapRectAnimated(rect(ll(c), z), animate); el.clientWidth ? go() : requestAnimationFrame(go); return m },
    panTo(c) { am.setCenterAnimated(new mk.Coordinate(...ll(c)), true); return m },
    getCenter() { const c = am.center; return { lat: c.latitude, lng: c.longitude } },
    getZoom() { const w = am.visibleMapRect.size.width; return w > 0 ? Math.log2(size().x / (256 * w)) : zoom },
    getBounds() { const b = am.region.toBoundingRegion(); return { getNorth: () => b.northLatitude, getSouth: () => b.southLatitude, getEast: () => b.eastLongitude, getWest: () => b.westLongitude } },
    on(ev, f) { (on[ev] ||= []).push(f); return m },
    invalidateSize() { return m }
  };
  m.setView(center, zoom);
  return m;
}
// Pins on either kind of map. Returns something with setLatLng, for the pin you move when adding a place.
function addPin(m, at, p, community, onClick) {
  const [lat, lng] = Array.isArray(at) ? at : [at.lat, at.lng];
  if (m._fm) {
    const id = m._id(), sp = (p.sports || [])[0];
    m._post({ t: 'pin', id, lat, lng, community: !!community, sport: sportCls(sp) === 'sport-flag' ? 'flag' : 'hoops', icon: community ? SPORT_PIN[sp] || VENUE_ICON[p.kind] || '★' : VENUE_ICON[p.kind] || '★', label: p.name || 'Place' });
    if (onClick) m._taps.set(id, onClick);
    return { setLatLng: c => m._post({ t: 'move-pin', id, lat: c.lat, lng: c.lng }) };
  }
  if (m._am) {
    const mk = m._mk, html = pinHtml(p, community);
    const a = new mk.Annotation(new mk.Coordinate(lat, lng), () => { const d = document.createElement('div'); d.innerHTML = html; d.style.cssText = 'width:34px;height:34px'; return d },
      { calloutEnabled: false, title: '', accessibilityLabel: p.name || 'Place', displayPriority: mk.FeatureDisplayPriority.Required, anchorOffset: new DOMPoint(0, 0) });
    if (onClick) a.addEventListener('select', () => { onClick(); setTimeout(() => { a.selected = false }, 0) });
    m._am.addAnnotation(a); m._pins.push(a);
    return { setLatLng: c => { a.coordinate = new mk.Coordinate(c.lat, c.lng) } };
  }
  const L = window.L; m._pinLayer ||= L.layerGroup().addTo(m);
  const mkr = L.marker([lat, lng], { icon: L.divIcon({ className: '', html: pinHtml(p, community), iconSize: [34, 34], iconAnchor: [17, 34] }), title: p.name, zIndexOffset: community ? 500 : 0 });
  if (onClick) mkr.on('click', onClick);
  mkr.addTo(m._pinLayer);
  return mkr;
}
function clearPins(m) {
  if (m._fm) { m._post({ t: 'clear' }); m._taps.clear(); return }
  if (m._am) { if (m._pins.length) m._am.removeAnnotations(m._pins); m._pins = [] }
  else m._pinLayer?.clearLayers();
}
// Pins: places a player has confirmed (added) show as a basketball court 🏀 or a football field 🏈 in color.
// Places only found on the map, that no player has confirmed yet, keep their icon but are grayed out.
const SPORT_PIN = { Basketball: '🏀', 'Flag football': '🏈' };
const pinHtml = (p, community) => `<span class="pin ${community ? 'pin-c' : 'pin-u'} ${sportCls((p.sports || [])[0])}"><b>${community ? SPORT_PIN[(p.sports || [])[0]] || VENUE_ICON[p.kind] || '★' : VENUE_ICON[p.kind] || '★'}</b></span>`;
// Community places, then the automatically found ones that nobody has added yet.
// all = true adds the nearby towns the map has loaded while you moved it (pins only; the lists stay your city).
const SHOW_UNCONFIRMED = false;
function mapPlaces(all = false) {
  const f = MAP.filter, seen = new Set(), mine = [...S.places, ...(all ? NEAR.places : [])].filter(p => !p.hidden && ok(p.addedBy) && !seen.has(p.id) && seen.add(p.id));
  // Parks and courts found on OpenStreetMap that no player has added are left off the map (the owner found
  // they crowded it); flip SHOW_UNCONFIRMED to bring them back as gray pins.
  const found = !SHOW_UNCONFIRMED ? [] : [...MAP.venues, ...(all ? NEAR.venues : [])].filter(v => Number.isFinite(v.lat) && !mine.some(p => milesBetween(p.lat, p.lng, v.lat, v.lng) < 0.04)).map(v => ({ ...v, id: 'osm' + v.lat.toFixed(5).replace(/[.-]/g, '') + '_' + v.lng.toFixed(5).replace(/[.-]/g, ''), osm: true, access: 'Public', cost: 'Free' })).filter(v => !seen.has(v.id) && seen.add(v.id));
  return [...mine, ...found].filter(p => f === 'all' || (f === 'hoops' && (p.sports || []).includes('Basketball')) || (f === 'flag' && (p.sports || []).includes('Flag football')) || (f === 'free' && p.cost === 'Free') || (f === 'public' && p.access === 'Public'));
}
function mapPage() {
  const list = mapPlaces(), mine = list.filter(p => !p.osm);
  const chip = (k, l) => `<button class="chip ${MAP.filter === k ? 'on' : ''}" aria-pressed="${MAP.filter === k}" onclick="mapFilter('${k}')">${l}</button>`;
  const card = p => `<button class="place-card ${sportCls((p.sports || [])[0])} ${p.osm ? 'unconf' : ''}" onclick="openPlace('${p.id}')">${p.thumb ? `<img src="${esc(p.thumb)}" alt="">` : `<span class="pc-art">${p.osm ? VENUE_ICON[p.kind] || '★' : SPORT_PIN[(p.sports || [])[0]] || VENUE_ICON[p.kind] || '★'}</span>`}<span style="min-width:0"><b>${esc(p.name)}</b><small>${esc(p.kind)} · ${esc((p.sports || []).join(' & '))}</small><span class="pc-tags">${p.osm ? '<i class="unc">Not confirmed</i>' : `<i class="ok">✓ Confirmed</i><i class="${p.access === 'Private' ? 'priv' : ''}">${esc(p.access || 'Public')}</i><i class="${p.cost === 'Paid' ? 'paid' : ''}">${esc(priceText(p))}</i>`}</span></span></button>`;
  return `<div class="map-top"><div><h1>Map</h1><p class="muted" style="margin-top:4px">Courts and fields in ${esc(myCity())}</p></div><button class="btn btn-primary btn-sm" onclick="addPlace()">＋ Add a court or field</button></div>
  <div class="chips" style="margin:14px 0 12px">${chip('all', 'All')}${chip('hoops', 'Basketball')}${chip('flag', 'Flag football')}${chip('free', 'Free')}${chip('public', 'Public')}</div>
  <div id="mapmount" class="map-mount" data-keep><div class="loading">Loading map…</div></div>
  <p class="muted map-note map-key">${SHOW_UNCONFIRMED ? '<span class="pin-k pin-c">🏀</span> Confirmed by a player <span class="pin-k pin-u">◉</span> Not confirmed yet · Move around the map to see parks and courts anywhere in the U.S.' : '<span class="pin-k pin-c">🏀</span> Courts and fields added by players · Know one that’s missing? <button class="link" onclick="addPlace()">Add it to the map</button>'}</p>${NATIVE && MAPKIT_WHY ? `<p class="muted map-note" style="font-size:12px">Apple Maps didn’t load (${esc(MAPKIT_WHY)}), so this is the street map.</p>` : ''}
  ${MAP_TILES?.url ? '' : '<p class="muted map-note">Preview: the street map appears in the live app. Pins are in their real spots.</p>'}
  <div class="sec"><h2>Added by players</h2><span class="label">${mine.length}</span></div>${mine.length ? `<div class="place-list">${mine.map(card).join('')}</div>` : '<div class="empty">No courts or fields added here yet. Be the first: tap “Add a court or field”.</div>'}
  ${list.length > mine.length ? `<div class="sec"><h2>Not confirmed yet</h2><span class="label">${list.length - mine.length}</span></div><p class="muted" style="font-size:13px;margin:-4px 0 10px">Gray on the map. Been to one? Tap it to confirm it.</p><div class="place-list">${list.filter(p => p.osm).slice(0, 12).map(card).join('')}</div>` : ''}`;
}
function mapFilter(k) { MAP.filter = k; render() }
// The map itself is kept between redraws of the page and moved back into place each time.
async function mountMap() {
  const mount = $('#mapmount'); if (!mount) return;
  if (!MAP.el) {
    const el = MAP.el = document.createElement('div'); el.className = 'map-box';
    mount.replaceChildren(el);
    let m; try { m = await makeMap(el, await cityCenter(), 12) } catch { MAP.el = null; mount.innerHTML = '<div class="empty">Couldn’t load the map. Check your connection.</div>'; return }
    if (MAP.el !== el) return; MAP.map = m; MAP.city = myCity(); MAP.nearBound = false;
    if (!$('#mapmount')) return;
    if (SHOW_UNCONFIRMED) loadVenues(myCity()).then(v => { MAP.venues = v; if (S.tab === 'map') render() }).catch(() => { });
  } else { mount.replaceChildren(MAP.el); if (!MAP.map) return; if (MAP.city !== myCity()) { MAP.city = myCity(); MAP.venues = []; MAP.map.setView(await cityCenter(), 12); if (SHOW_UNCONFIRMED) loadVenues(myCity()).then(v => { MAP.venues = v; if (S.tab === 'map') render() }).catch(() => { }) } }
  MAP.map.invalidateSize();
  if (!MAP.nearBound) { MAP.nearBound = true; MAP.map.on('moveend', () => loadNearby()) }
  // Every court and field a player has confirmed, anywhere in the U.S. (loaded once).
  if (!NEAR.allLoaded) { NEAR.allLoaded = true; getDocs(query(collection(db, 'places'), limit(2000))).then(r => { NEAR.places.push(...r.docs.map(d => ({ id: d.id, ...d.data() }))); if (S.tab === 'map') drawPins() }).catch(e => { NEAR.allLoaded = false; console.error(e) }) }
  drawPins(); loadNearby();
}
function drawPins() {
  if (!MAP.map) return;
  clearPins(MAP.map);
  mapPlaces(true).forEach(p => addPin(MAP.map, [p.lat, p.lng], p, !p.osm, () => openPlace(p.id)));
}
// Courts, fields and parks anywhere in the U.S.: whatever part of the map you're looking at loads its towns'
// places (6 towns at a time, nearest the middle first, then the next 6, and so on), shown gray until a player
// confirms them. Each town is looked up once per visit; the server keeps a saved copy, so repeats are quick.
const NEAR = { cities: new Set(), venues: [], places: [], busy: false };
async function loadNearby() {
  if (!MAP.map || NEAR.busy) return;
  const z = MAP.map.getZoom(); MAP.el?.classList.toggle('zoomed-out', z < 8); if (z < 8) return;
  const c = MAP.map.getCenter(), b = MAP.map.getBounds(), inView = x => x.lat <= b.getNorth() && x.lat >= b.getSouth() && x.lng >= b.getWest() && x.lng <= b.getEast();
  const list = await loadCities().catch(() => []), minPop = z >= 11 ? 0 : z >= 10 ? 500 : z >= 9 ? 2000 : 8000;
  const near = list.filter(x => Number.isFinite(x.lat) && x.name !== myCity() && !NEAR.cities.has(x.name) && (x.pop || 0) >= minPop && inView(x))
    .map(x => ({ x, d: milesBetween(c.lat, c.lng, x.lat, x.lng) })).sort((a, q) => a.d - q.d).slice(0, 6);
  if (!near.length) return;
  NEAR.busy = true;
  await Promise.all(near.map(async ({ x }) => {
    NEAR.cities.add(x.name);
    const [v, pl] = await Promise.all([(SHOW_UNCONFIRMED ? loadVenues(x.name).catch(() => []) : []), getDocs(query(collection(db, 'places'), where('city', '==', x.name), limit(200))).then(r => r.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => [])]);
    NEAR.venues.push(...v); NEAR.places.push(...pl);
  }));
  NEAR.busy = false;
  if (S.tab === 'map') { drawPins(); setTimeout(loadNearby, 400) } // keep filling in the rest of the view
}
const placeById = id => S.places.find(p => p.id === id) || mapPlaces(true).find(p => p.id === id) || S.placeCache?.[id];

async function openPlace(id) {
  const p = placeById(id); if (!p) return;
  if (MAP.map && S.tab === 'map') MAP.map.panTo([p.lat, p.lng]);
  window._venue = { name: p.name, kind: p.kind, sports: p.sports, lat: p.lat, lng: p.lng, address: p.address, park: p.park };
  const sport = (p.sports || []).find(s => SPORTS.includes(s)) || (S.me.sports || [])[0];
  const mine = p.addedBy === S.uid, tags = `<span class="pc-tags big"><i class="${p.access === 'Private' ? 'priv' : ''}">${p.access === 'Private' ? 'Private' : 'Public'}</i><i class="${p.cost === 'Paid' ? 'paid' : ''}">${p.cost === 'Paid' ? esc(priceText(p)) + ' to get in' : 'Free to play'}</i></span>`;
  const body = photos => `<div class="ph-strip">${pendingHTML(p.id)}${photos.length || (PENDING[p.id] || []).length ? photos.map(ph => `<figure><img src="${esc(ph.data)}" alt="Photo of ${esc(p.name)} by ${esc(ph.name)}" loading="lazy"><figcaption>${esc(ph.name)}${p.osm ? '' : ` <button class="ph-more" aria-label="Options for this photo" onclick="photoMenu('${p.id}','${ph.id}','${ph.uid}')">⋯</button>`}</figcaption></figure>`).join('') : `<div class="ph-empty">${VENUE_ICON[p.kind] || '★'}<span>No pictures yet</span></div>`}</div>
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:start;margin-top:14px"><div style="min-width:0"><div class="label">${VENUE_ICON[p.kind] || '★'} ${esc(p.kind)} · ${esc((p.sports || []).join(' & '))}</div><h2 style="margin-top:6px">${esc(p.name)}</h2></div>${p.osm ? '' : `<button class="more" aria-label="More options" onclick="placeMenu('${p.id}')">⋯</button>`}</div>
    ${tags}${p.osm ? '' : (() => { const on = (S.me.favPlaces || []).includes(p.id); return `<button type="button" class="chip fav-court ${on ? 'on' : ''}" data-fav="${p.id}" onclick="toggleFavPlace('${p.id}')" aria-label="Star this court: get an alert when players are here">${on ? '★ Starred' : '☆ Star'}</button>` })()}
    <div class="pf-row"><span class="pf-ic">⌖</span><span>${esc(p.address || p.park || 'No address yet')} · <a class="link" href="${dirLink(p.lat, p.lng, p.name, p.address)}" target="_blank" rel="noopener">Directions ↗</a></span></div>
    ${p.notes ? `<div class="pf-row"><span class="pf-ic">✎</span><span>${esc(p.notes)}</span></div>` : ''}
    ${p.osm ? '' : `<div class="here-box" id="pl-here">${hereHTML(p, (S.here || []).filter(h => h.place === p.id))}</div>`}
    ${(() => { const rs = upcomingRuns().filter(r => r.placeId === p.id || r.venue === p.name); return rs.length ? `<div class="label" style="margin:14px 0 6px">Open runs here</div><div class="games">${rs.slice(0, 4).map(runRow).join('')}</div>` : '' })()}
    ${p.osm ? `<div class="result-box unconf-box" style="margin-top:12px"><div class="label">Not confirmed yet</div><p>This spot was found on the map, but no player has confirmed it. Been here? Confirm what it is and it shows up in color for everyone.</p><div class="row" style="margin-top:10px;flex-wrap:wrap;gap:8px">${(p.sports?.length ? p.sports : ['Basketball', 'Flag football']).filter(x => SPORT_PIN[x]).map(x => `<button class="btn btn-primary btn-sm" onclick="confirmPlace('${x}')">${SPORT_PIN[x]} Yes, it’s a ${x === 'Basketball' ? 'basketball court' : 'football field'}</button>`).join('')}<button class="btn btn-ghost btn-sm" onclick="addPlace(window._venue)">＋ Add pictures and details</button></div></div>` : `<div class="pf-row"><span class="pf-ic">${ic('users')}</span><span>Added by ${p.addedBy === 'nextmatch' ? '<b>NextMatch</b> · launch court' : `<button class="link" onclick="closeSheet();openProfile('${p.addedBy}')">${esc(mine ? 'you' : p.addedByName)}</button>`}</span></div>`}
    <div id="pl-center"></div>
    <div class="sec" style="margin-top:16px"><h2 style="font-size:20px">NextMatch schedule</h2></div><div id="pl-sched"><p class="muted" style="font-size:13px">Looking up games…</p></div>
    <div class="sec" style="margin-top:16px"><h2 style="font-size:20px">Players who’ve played here</h2></div><div id="pl-players"><p class="muted" style="font-size:13px">Looking up games…</p></div>
    <div class="actions">${p.osm ? '' : `<label class="btn btn-ghost" for="ph-add">${ic('camera')} Add pictures<input id="ph-add" type="file" accept="image/*" multiple hidden></label>`}<button class="btn btn-primary" onclick="postGame('','','','',{sport:'${sport}',venue:window._venue,placeId:'${p.osm ? '' : p.id}'})">＋ Post a game here</button></div>`;
  sheet(body([]), 'place'); $('#sb').dataset.place = p.id;
  const draw = photos => { const b = $('#sheetbody'); if (!b || $('#sb')?.dataset.kind !== 'place') return; b.innerHTML = body(photos); bindPhotoAdd(p); playersHere(p); placeSchedule(p); placeCenter(p); if (!p.osm) loadHere(p) };
  if (p.osm) return draw([]);
  draw([]);
  try { const r = await getDocs(query(collection(db, 'places', p.id, 'photos'), orderBy('at', 'desc'), limit(12))); draw(r.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => !x.hidden && ok(x.uid))) } catch (e) { console.error(e) }
}
// Games at a place: linked to it, or with the same place name. Looked up once per minute per place.
const PLACE_GAMES = {};
function gamesAtPlace(p) {
  const c = PLACE_GAMES[p.id]; if (c && Date.now() - c.at < 60000) return c.p;
  const pr = (async () => {
    const qs = [getDocs(query(collection(db, 'games'), where('venue', '==', p.name), limit(100)))];
    if (!p.osm) qs.push(getDocs(query(collection(db, 'games'), where('placeId', '==', p.id), limit(100))));
    const seen = new Map(); (await Promise.all(qs)).forEach(r => r.docs.forEach(d => seen.set(d.id, { id: d.id, ...d.data() })));
    return [...seen.values()].filter(g => g.status !== 'declined');
  })();
  PLACE_GAMES[p.id] = { at: Date.now(), p: pr }; pr.catch(() => delete PLACE_GAMES[p.id]);
  return pr;
}
// Calendar of the next two weeks: games NextMatch players have posted here and when they start.
// Any number of games can be at the same time (half court), so it never blocks a time.
// NextMatch doesn't run the courts, so the note under it says so.
const SCHED = { place: '', day: null };
async function placeSchedule(p) {
  const box = $('#pl-sched'); if (!box) return;
  let games; try { games = await gamesAtPlace(p) } catch (e) { console.error(e); box.innerHTML = '<p class="muted" style="font-size:13px">Couldn’t load the schedule right now.</p>'; return }
  const el = $('#pl-sched'); if (!el) return;
  const now = Date.now(), soon = games.filter(g => toDate(g.when).getTime() > now - 2 * 36e5 && !['final', 'confirmed'].includes(g.status)).sort((a, b) => toDate(a.when) - toDate(b.when));
  const days = [...Array(14)].map((_, i) => { const d = startOfDay(); d.setDate(d.getDate() + i); return d });
  const on = d => soon.filter(g => toDate(g.when).toDateString() === d.toDateString());
  if (SCHED.place !== p.id) { SCHED.place = p.id; const first = days.findIndex(d => on(d).length); SCHED.day = first < 0 ? 0 : first }
  const day = days[SCHED.day], list = on(day);
  window._schedPick = i => { SCHED.day = i; placeSchedule(p) };
  el.innerHTML = `<div class="cal-strip" role="tablist" aria-label="Pick a day">${days.map((d, i) => { const n = on(d).length; return `<button class="cal-day ${i === SCHED.day ? 'on' : ''} ${n ? 'busy' : ''}" role="tab" aria-selected="${i === SCHED.day}" aria-label="${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}: ${n ? n + ' game' + (n > 1 ? 's' : '') : 'no games yet'}" onclick="_schedPick(${i})"><small>${i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' })}</small><b>${d.getDate()}</b><i>${n ? '●'.repeat(Math.min(n, 3)) : ''}</i></button>` }).join('')}</div>
  <div class="cal-list">${list.length ? list.map(g => { const w = toDate(g.when), m = modeFull(g), lv = liveOf(g); return `<button class="cal-slot ${sportCls(g.sport)}" onclick="closeSheet();openGame('${g.id}')"><span class="cal-time"><b>${timeOf(w)}</b><small>${lv ? `<span class="live-tag">Live</span> ${lv.h}–${lv.a}` : started(g) ? 'Started' : 'Starts'}</small></span><span style="min-width:0"><b>${esc(g.format)} ${esc(g.sport)}${m ? ' · ' + esc(m.name) : ''}</b><small>${esc(gameTitle(g))}${g.status === 'open' && !started(g) ? ` · ${(g.home?.length || 0) + (g.away?.length || 0)}/${size(g) * 2} players` : ''}</small></span><span class="muted">›</span></button>` }).join('') : `<p class="cal-free">Nothing booked on NextMatch ${SCHED.day === 0 ? 'today' : 'on ' + day.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}. Post one for any time.</p>`}</div>
  <p class="cal-note">Games posted on NextMatch and when they start. More than one game can be here at the same time, and others may be playing too.</p>`;
}
// Everyone who has been in a game here that has already started: games linked to the place, or with the same place name.
async function playersHere(p) {
  const box = $('#pl-players'); if (!box) return;
  try {
    const games = (await gamesAtPlace(p)).filter(g => toDate(g.when) <= new Date());
    const count = {}; games.forEach(g => [...(g.home || []), ...(g.away || [])].forEach(u => count[u] = (count[u] || 0) + 1));
    const ids = Object.keys(count).filter(ok).sort((a, b) => count[b] - count[a]);
    await ensureUsers(ids);
    const el = $('#pl-players'); if (!el) return;
    el.innerHTML = ids.length ? `<p class="muted" style="font-size:13px;margin-bottom:8px">${games.length} game${games.length === 1 ? '' : 's'} played here by ${ids.length} player${ids.length === 1 ? '' : 's'}</p><div class="pl-grid">${ids.slice(0, 24).map(u => `<button class="pl-chip" onclick="closeSheet();openProfile('${u}')">${avatar(nameOf(u), 'sm', photoOf(u))}<span><b>${esc(nameOf(u))}</b><small>${count[u]} game${count[u] === 1 ? '' : 's'}</small></span></button>`).join('')}</div>` : '<p class="muted" style="font-size:13px">No games played here yet. Post one and be the first.</p>';
  } catch (e) { console.error(e); box.innerHTML = '<p class="muted" style="font-size:13px">Couldn’t load players right now.</p>' }
}
// Pictures are shrunk on the phone before saving (JPEG), so they load fast and fit the database.
// Each picture is decoded once, in the background where the phone allows, and encoded without freezing the screen.
async function decodeImage(file) {
  if (window.createImageBitmap) { try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { } }
  return new Promise((done, fail) => { const img = new Image(), url = URL.createObjectURL(file); img.onload = () => { URL.revokeObjectURL(url); done(img) }; img.onerror = () => { URL.revokeObjectURL(url); fail(new Error('Not a picture')) }; img.src = url });
}
const blobToDataURL = b => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = fail; r.readAsDataURL(b) });
// crop: 'square' for profile pictures, a width-to-height ratio (like 2.6) for cover photos, or none.
async function encodeImage(src, max, { quality = 0.72, crop = null, limit = 440000 } = {}) {
  const W = src.width, H = src.height, ratio = crop === 'square' ? 1 : crop; let sx = 0, sy = 0, sw = W, sh = H;
  if (ratio) { if (W / H > ratio) { sw = H * ratio; sx = (W - sw) / 2 } else { sh = W / ratio; sy = (H - sh) / 2 } }
  const k = Math.min(1, max / Math.max(sw, sh)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  c.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  let q = quality, out;
  do { const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); out = blob ? await blobToDataURL(blob) : c.toDataURL('image/jpeg', q); q -= 0.12 } while (out.length > limit && q > 0.3);
  return out;
}
async function shrinkPhoto(file, max = 1000, quality = 0.72) { const bmp = await decodeImage(file); try { return await encodeImage(bmp, max, { quality }) } finally { bmp.close?.() } }
// Court and field pictures: they show right away with "Uploading…", and all upload at the same time.
const PENDING = {}; // place id → [{ key, url, state: 'up' | 'done' | 'fail' }]
const pendingHTML = id => (PENDING[id] || []).map(x => `<figure class="ph-up ${x.state}" data-key="${x.key}"><img src="${x.url}" alt="Your new picture"><figcaption><span>${x.state === 'fail' ? 'Didn’t upload' : x.state === 'done' ? '✓ Added' : 'Uploading…'}</span></figcaption></figure>`).join('');
function startPhotoUpload(p, files) {
  const list = [...files].slice(0, 6).map((f, i) => ({ f, key: Date.now() + '-' + i, url: URL.createObjectURL(f), state: 'up' }));
  if (!list.length) return;
  (PENDING[p.id] ??= []).unshift(...list);
  const strip = document.querySelector(`#sb .ph-strip`); if (strip) { strip.querySelector('.ph-empty')?.remove(); strip.insertAdjacentHTML('afterbegin', pendingHTML(p.id)); strip.scrollTo({ left: 0 }) }
  const mark = (x, state) => { x.state = state; const el = document.querySelector(`.ph-up[data-key="${x.key}"]`); if (el) { el.className = 'ph-up ' + state; el.querySelector('span').textContent = state === 'fail' ? 'Didn’t upload' : '✓ Added' } };
  let thumbDone = !!p.thumb;
  Promise.all(list.map(async x => {
    try {
      const bmp = await decodeImage(x.f), data = await encodeImage(bmp, 1000);
      if (!thumbDone) { thumbDone = true; encodeImage(bmp, 240, { quality: 0.7, limit: 59000 }).then(thumb => updateDoc(doc(db, 'places', p.id), { thumb })).catch(() => { }).finally(() => bmp.close?.()) } else bmp.close?.();
      await addDoc(collection(db, 'places', p.id, 'photos'), { uid: S.uid, name: myName(), data, at: serverTimestamp() });
      mark(x, 'done'); return true;
    } catch (e) { console.error(e); mark(x, 'fail'); return false }
  })).then(r => {
    const ok = r.filter(Boolean).length; toast(ok ? `Added ${ok} picture${ok === 1 ? '' : 's'}.` : 'Couldn’t add those pictures. Check your connection.');
    setTimeout(() => { PENDING[p.id] = (PENDING[p.id] || []).filter(x => x.state === 'up'); list.forEach(x => URL.revokeObjectURL(x.url)); if ($('#sb')?.dataset.kind === 'place' && $('#sb').dataset.place === p.id) openPlace(p.id) }, 1500);
  });
}
function bindPhotoAdd(p) {
  const input = $('#ph-add'); if (!input) return;
  input.onchange = () => { if (input.files.length) startPhotoUpload(p, input.files); input.value = '' };
}

function placeMenu(id) {
  const p = placeById(id); if (!p) return;
  const items = p.addedBy === S.uid
    ? [`<button class="create-opt" onclick="addPlace(null,'${id}')"><span class="ic">✎</span><span><b>Edit details</b><small>Name, price, address and more</small></span></button>`, `<button class="create-opt" onclick="deletePlace('${id}')"><span class="ic">✕</span><span><b>Delete this place</b><small>Removes it from the map for everyone</small></span></button>`]
    : [`<button class="create-opt" onclick="reportSheet('place','${id}','${p.addedBy}','this place')"><span class="ic">⚑</span><span><b>Report this place</b><small>Wrong, fake or inappropriate</small></span></button>`];
  sheet(`<h2>Options</h2>${items.join('')}<div class="actions"><button class="btn btn-ghost" onclick="openPlace('${id}')">Back</button></div>`);
}
function photoMenu(placeId, photoId, uid) {
  const p = placeById(placeId), can = uid === S.uid || p?.addedBy === S.uid;
  sheet(`<h2>Picture</h2>${can ? `<button class="create-opt" onclick="deletePhoto('${placeId}','${photoId}')"><span class="ic">✕</span><span><b>Delete picture</b><small>Removes it for everyone</small></span></button>` : ''}${uid !== S.uid ? `<button class="create-opt" onclick="reportSheet('photo','${placeId}/${photoId}','${uid}','this picture')"><span class="ic">⚑</span><span><b>Report picture</b><small>Only the NextMatch team sees reports</small></span></button>` : ''}<div class="actions"><button class="btn btn-ghost" onclick="openPlace('${placeId}')">Back</button></div>`);
}
async function deletePhoto(placeId, photoId) { try { await deleteDoc(doc(db, 'places', placeId, 'photos', photoId)); toast('Picture deleted.'); openPlace(placeId) } catch (e) { console.error(e); toast('Couldn’t delete it.') } }
async function deletePlace(id) { if (!confirmTwice('delplace-' + id, 'Tap Delete again to remove this place for everyone.')) return; try { await deleteDoc(doc(db, 'places', id)); closeSheet(); toast('Place deleted.') } catch (e) { console.error(e); toast('Couldn’t delete it.') } }
function confirmTwice(key, msg) { if (window._confirm === key) { window._confirm = null; return true } window._confirm = key; toast(msg); setTimeout(() => { if (window._confirm === key) window._confirm = null }, 4000); return false }

// Add (or edit) a court or field: details, a pin on a small map, and pictures.
// One tap to confirm a place found on the map: it's saved as a player-added place (public and free until
// someone edits it), so its pin turns into a basketball court or football field for everyone.
async function confirmPlace(sport) {
  if (needPlan()) return;
  const v = window._venue; if (!v || !Number.isFinite(v.lat)) return;
  const d = { name: (v.name || '').slice(0, 80), kind: sport === 'Basketball' ? 'Basketball court' : 'Field', sports: [sport], access: 'Public', cost: 'Free', price: 0, priceUnit: '', address: (v.address || (v.park ? v.park + ', ' : '') + myCity()).slice(0, 140), notes: '', lat: +v.lat.toFixed(6), lng: +v.lng.toFixed(6) };
  if (d.name.length < 2) d.name = d.kind;
  if (d.address.length < 5) d.address = (d.name + ', ' + myCity()).slice(0, 140);
  const ref = doc(collection(db, 'places')), meta = { city: myCity(), addedBy: S.uid, addedByName: myName() };
  setDoc(ref, { ...d, ...meta, createdAt: serverTimestamp() }).catch(x => { console.error(x); toast('Couldn’t confirm it. Check your connection and try again.') });
  S.placeCache = { ...S.placeCache, [ref.id]: { id: ref.id, ...d, ...meta } };
  toast(`Confirmed. ${d.name} is on the map as a ${sport === 'Basketball' ? 'basketball court' : 'football field'}.`);
  if (S.tab === 'map') render(); openPlace(ref.id);
}
async function addPlace(prefill = null, editId = '') {
  if (needPlan()) return;
  const e = editId ? placeById(editId) : null, v = e || prefill || {};
  const seg = (name, opts, cur) => `<div class="choice" role="radiogroup">${opts.map(o => `<label><input type="radio" name="${name}" value="${o}" ${cur === o ? 'checked' : ''}><span>${o === 'Paid' ? 'Costs money' : o}</span></label>`).join('')}</div>`;
  const sp = new Set(v.sports || [(S.me.sports || ['Basketball'])[0]].filter(s => s !== 'Football'));
  sheet(`<h2>${e ? 'Edit place' : 'Add a court or field'}</h2><p class="muted">Help players find places to play. Everyone can see what you add.</p><form id="apf">
  <label class="field" for="ap-name"><span>Name</span><input id="ap-name" required minlength="2" maxlength="80" placeholder="Like “Pease Park courts”" value="${esc(v.name || '')}"></label>
  <div class="two-up"><label class="field" for="ap-kind"><span>Type</span><select id="ap-kind">${PLACE_KINDS.map(k => `<option ${(v.kind || 'Basketball court') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
  <div class="field"><span>Sports</span><div class="chips" id="ap-sports">${['Basketball', 'Flag football'].map(s => `<button type="button" class="chip ${sp.has(s) ? 'on' : ''}" aria-pressed="${sp.has(s)}" data-s="${s}">${s}</button>`).join('')}</div></div></div>
  <div class="field"><span>Who can play?</span>${seg('ap-access', ['Public', 'Private'], v.access || 'Public')}</div>
  <div class="field"><span>Does it cost money to get in?</span>${seg('ap-cost', ['Free', 'Paid'], v.cost || 'Free')}</div>
  <div class="two-up" id="ap-pricebox" ${v.cost === 'Paid' ? '' : 'hidden'}><label class="field" for="ap-price"><span>Price ($)</span><input id="ap-price" type="number" inputmode="decimal" min="0.5" max="1000" step="0.5" placeholder="5" value="${v.price || ''}"></label><label class="field" for="ap-unit"><span>How often</span><select id="ap-unit">${PRICE_UNITS.map(u => `<option ${v.priceUnit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label></div>
  <label class="field" for="ap-addr"><span>Address</span><input id="ap-addr" required minlength="5" maxlength="140" autocomplete="street-address" placeholder="Start typing the address" value="${esc(v.address || '')}"></label>
  <div id="ap-sug" class="addr-sug" role="listbox" hidden></div>
  <div class="field"><span id="ap-where">Where is it? Pick an address above, or tap the map to drop the pin.</span><div id="ap-map" class="map-box small"></div><button type="button" class="link" id="ap-here" style="margin-top:6px">⌖ Use my location</button></div>
  <label class="field" for="ap-notes"><span>Good to know (optional)</span><input id="ap-notes" maxlength="300" placeholder="Lights until 10 pm, bring your own ball…" value="${esc(v.notes || '')}"></label>
  ${e ? '' : `<div class="field"><span>Pictures (up to 6)</span><label class="btn btn-ghost btn-sm" for="ap-photos" style="width:max-content">${ic('camera')} Choose pictures</label><input id="ap-photos" type="file" accept="image/*" multiple hidden><div class="ph-prev" id="ap-prev"></div></div>`}
  <p id="ap-err" class="auth-err" hidden></p>
  <div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary" id="ap-go">${e ? 'Save' : 'Add to the map'}</button></div></form>`, 'addplace');
  $('#ap-sports').querySelectorAll('.chip').forEach(b => b.onclick = () => { b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')) });
  document.querySelectorAll('input[name=ap-cost]').forEach(r => r.onchange = () => { $('#ap-pricebox').hidden = r.value !== 'Paid' || !r.checked });
  let files = [];
  $('#ap-photos') && ($('#ap-photos').onchange = ev => { files = [...ev.target.files].slice(0, 6); $('#ap-prev').innerHTML = files.map(f => `<img src="${URL.createObjectURL(f)}" alt="">`).join('') });
  // Small map to place the pin.
  let pin = Number.isFinite(v.lat) ? [v.lat, v.lng] : null, m = null, mk = null;
  const put = ll => { pin = [ll.lat, ll.lng]; if (!m) return; if (mk) mk.setLatLng(ll); else mk = addPin(m, ll, v, true) };
  addressSuggest($('#ap-addr'), $('#ap-sug'), () => m ? [m.getCenter().lat, m.getCenter().lng] : pin, a => {
    put({ lat: a.lat, lng: a.lng }); m?.setView([a.lat, a.lng], 17);
    if (!$('#ap-name').value.trim() && a.name) $('#ap-name').value = a.name;
    $('#ap-where').textContent = 'Pin placed at that address. Not quite right? Tap the map where it really is to move it.';
  });
  try {
    const start = pin || (MAP.map ? [MAP.map.getCenter().lat, MAP.map.getCenter().lng] : await cityCenter());
    m = await makeMap($('#ap-map'), start, pin ? 16 : 13);
    if (pin) mk = addPin(m, pin, v, true);
    m.on('click', ev => put(ev.latlng)); setTimeout(() => m.invalidateSize(), 250);
    $('#ap-here').onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(pos => { const ll = { lat: pos.coords.latitude, lng: pos.coords.longitude }; put(ll); m.setView([ll.lat, ll.lng], 17) }, () => toast('Couldn’t get your location. Tap the map instead.')) : toast('Tap the map instead.');
  } catch { $('#ap-map').innerHTML = '<p class="muted" style="padding:12px">Couldn’t load the map.</p>' }
  $('#apf').onsubmit = async ev => {
    ev.preventDefault(); const err = $('#ap-err'), fail = t => { err.hidden = false; err.textContent = t };
    const sports = [...document.querySelectorAll('#ap-sports .chip.on')].map(b => b.dataset.s), cost = document.querySelector('input[name=ap-cost]:checked').value, price = cost === 'Paid' ? Math.round(Number($('#ap-price').value) * 100) / 100 : 0;
    if (!sports.length) return fail('Pick at least one sport.');
    if (cost === 'Paid' && !(price > 0 && price <= 1000)) return fail('Enter the price in dollars, like 5.');
    if (!pin) return fail('Tap the map to show where it is.');
    const d = { name: $('#ap-name').value.trim(), kind: $('#ap-kind').value, sports, access: document.querySelector('input[name=ap-access]:checked').value, cost, price, priceUnit: cost === 'Paid' ? $('#ap-unit').value : '', address: $('#ap-addr').value.trim(), notes: $('#ap-notes').value.trim(), lat: +pin[0].toFixed(6), lng: +pin[1].toFixed(6) };
    if (d.name.length < 2) return fail('Add the name of the place.');
    if (d.address.length < 5) return fail('Add the address.');
    $('#ap-go').disabled = true;
    try {
      if (e) { await updateDoc(doc(db, 'places', e.id), d); toast('Saved.'); return openPlace(e.id) }
      if (files[0]) d.thumb = await shrinkPhoto(files[0], 240, 0.7).catch(() => undefined);
      if (!d.thumb) delete d.thumb;
      const ref = doc(collection(db, 'places'));
      // Saved on the phone at once and sent to the server in the background.
      setDoc(ref, { ...d, city: myCity(), addedBy: S.uid, addedByName: myName(), createdAt: serverTimestamp() }).catch(x => { console.error(x); toast('Couldn’t save ' + d.name + '. Check your connection and try again.') });
      const place = { id: ref.id, ...d, city: myCity(), addedBy: S.uid, addedByName: myName() };
      S.placeCache = { ...S.placeCache, [ref.id]: place };
      toast(d.name + ' is on the map.'); MAP.filter = 'all'; go('map'); openPlace(ref.id);
      if (files.length) startPhotoUpload({ ...place, thumb: d.thumb }, files);
    } catch (x) { console.error(x); fail('Couldn’t save. Check your connection and try again.'); $('#ap-go').disabled = false }
  };
}

/* ================= Tournaments: entry fee, prize, bracket ================= */
// Money is handled outside the app for now (cash, Cash App, Venmo): the organizer ticks off who paid and
// marks the prize as handed over. The bracket is single elimination; the organizer taps each game's winner.
const money = n => '$' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const feeText = l => l.entryFee > 0 ? `${money(l.entryFee)} per team` : 'Free to enter';
/* ================= NextMatch tournaments (coming soon) ================= */
// Cash-prize tournaments run by NextMatch. Free entry for players who reach each event's points level.
// No dates, prize amounts or rules yet: those get announced before each event (keep the wording that way
// until the owner has the money set aside and the rules checked). Interest is saved in tournamentInterest.
const PG = {
  name: 'Proving Ground', min: 2500,
  events: [
    // city/venue/date show on the cards and tickets; cap = how many players can claim a spot (0 = not set yet).
    // Keep min and cap in step with PG_EVENTS in functions/lib.js (the server checks them).
    { id: 'pg-iso', name: 'Iso Kings', format: '1v1', sport: 'Basketball', min: 2500, cap: 150, city: 'Dallas, TX', venue: 'Venue announced soon', date: 'Date announced soon', blurb: 'Just you, one ball, one defender. 15-minute games, single elimination.' },
    { id: 'pg-heist', name: 'Half-Court Heist', format: '3v3', sport: 'Basketball', min: 2500, cap: 0, city: 'Dallas, TX', venue: 'Venue announced soon', date: 'Date announced soon', blurb: 'Three on three, half court, winners stay.' },
    { id: 'pg-classic', name: 'Full-Court Classic', format: '5v5', sport: 'Basketball', min: 2500, cap: 0, city: 'Dallas, TX', venue: 'Venue announced soon', date: 'Date announced soon', blurb: 'Bring your five. Full court, full refs.' },
    { id: 'pg-seven', name: 'Gridiron Seven', format: '7v7', sport: 'Flag football', min: 2500, cap: 0, city: 'Dallas, TX', venue: 'Venue announced soon', date: 'Date announced soon', blurb: 'Seven on seven flag. Best squad in the state.' }
  ]
};
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const myState = () => STATES[(myCity().split(',')[1] || '').trim().toUpperCase()] || 'Texas';
const pgQualified = (p = S.me) => roleOf(p) === 'player' && (p.rp || 0) >= PG.min;
// Spots claimed: pgEntries/{eventId}/claims/{uid}, loaded for all four events into S.pgClaims (eventId → Map uid → claim).
const pgClaimsOf = id => S.pgClaims?.[id] || new Map();
const pgEntries = p => PG.events.filter(e => pgClaimsOf(e.id).has(p.id || p.uid));
const pgTaken = e => pgClaimsOf(e.id).size, pgFull = e => !!e.cap && pgTaken(e) >= e.cap && !pgClaimsOf(e.id).has(S.uid);
const pgSpots = e => e.cap ? `${pgTaken(e).toLocaleString()} of ${e.cap.toLocaleString()} spots taken` : `${pgTaken(e).toLocaleString()} in · spot limit announced soon`;
function pgSubscribe() {
  S.pgClaims = {};
  PG.events.forEach(e => subs.push(onSnapshot(query(collection(db, 'pgEntries', e.id, 'claims'), limit(500)), q => { S.pgClaims[e.id] = new Map(q.docs.map(d => [d.id, d.data()])); renderSoon() }, () => { })));
}
async function pgClaim(id) {
  const e = PG.events.find(x => x.id === id); if (!e) return;
  if (roleOf() !== 'player' || (S.me.rp || 0) < e.min) return toast(`You need ${e.min.toLocaleString()} player points to claim a spot.`);
  if (pgFull(e)) return toast(`All ${e.cap} spots in ${e.name} are taken.`);
  try { await setDoc(doc(db, 'pgEntries', id, 'claims', S.uid), { uid: S.uid, name: myName(), city: S.me.city || '', at: serverTimestamp() }); toast(`You’re in ${e.name}! Your golden ticket is on your profile.`); if (navigator.vibrate) navigator.vibrate(15) }
  catch (x) { console.error(x); toast('Couldn’t save your spot. Try again.') }
}
async function pgUnclaim(id) {
  const e = PG.events.find(x => x.id === id); if (!e || !confirm(`Give up your spot in ${e.name}? Someone else can take it.`)) return;
  try { await deleteDoc(doc(db, 'pgEntries', id, 'claims', S.uid)); toast('Spot given back.') } catch (x) { console.error(x); toast('Couldn’t change that. Try again.') }
}
// Owner only (config/app admins: email or user id): for each NextMatch tournament, who claimed a spot and
// who tapped "Count me in", closest to qualifying first. Copy puts the list on the clipboard for a spreadsheet.
// Free forever (owner only): the server keeps the list and unlocks those accounts with no subscription.
async function compAdmin() {
  if (!S.admin) return;
  const draw = (people, note = '') => `<h2>Free forever</h2><p class="muted" style="font-size:13px;margin-top:4px">Only you can see this page. Add someone's email (the one they sign in with). They never pay, even when plans are on. People who haven't signed up yet are unlocked when they do.</p>
    <form id="compf" style="display:flex;gap:8px;margin-top:12px"><input id="compe" type="email" required placeholder="their@email.com" autocomplete="off" style="flex:1"><button class="btn btn-primary btn-sm">Add</button></form>
    ${note ? `<p class="auth-err" style="margin-top:8px">${esc(note)}</p>` : ''}
    <div style="margin-top:12px">${people === null ? '<div class="loading">Loading the list…</div>' : people.length ? people.map(p => `<div class="team-row"><div style="min-width:0"><strong>${esc(p.name || p.email)}</strong><small>${esc(p.email)} · ${p.signedUp ? 'Free forever' : 'Unlocked when they sign up'}</small></div><button class="btn btn-ghost btn-sm" data-off="${esc(p.email)}">Remove</button></div>`).join('') : '<p class="muted">No one yet.</p>'}</div>
    <div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Done</button></div>`;
  let people = null;
  const show = note => {
    $('#sheetbody').innerHTML = draw(people, note);
    $('#compf').onsubmit = async ev => { ev.preventDefault(); const e = $('#compe').value.trim(); try { const r = (await httpsCallable(fns, 'compGrant')({ email: e, on: true })).data; toast(r.signedUp ? `${r.email} is free forever.` : `${r.email} will be free forever once they sign up.`); load() } catch (x) { show(x?.message || 'Couldn’t add them.') } };
    document.querySelectorAll('[data-off]').forEach(b => b.onclick = async () => { if (!confirm(`Take ${b.dataset.off} off the free forever list? They'll need a plan to keep playing.`)) return; try { await httpsCallable(fns, 'compGrant')({ email: b.dataset.off, on: false }); toast('Removed.'); load() } catch (x) { show(x?.message || 'Couldn’t remove them.') } });
  };
  const load = async () => { try { people = (await httpsCallable(fns, 'compList')({})).data.people || [] } catch (x) { people = []; return show(x?.message || 'Couldn’t load the list.') } show() };
  sheet(draw(null)); show(); load();
}
async function pgAdmin(id = PG.events[0].id) {
  if (!S.admin) return;
  const e = PG.events.find(x => x.id === id) || PG.events[0];
  const tabs = `<div class="chips" style="margin:10px 0 4px;flex-wrap:wrap">${PG.events.map(x => `<button class="chip ${x.id === e.id ? 'on' : ''}" onclick="pgAdmin('${x.id}')">${x.format} ${esc(x.name)}</button>`).join('')}</div>`;
  sheet(`<h2>Tournament lists</h2><p class="muted" style="font-size:13px;margin-top:4px">Only you can see this page.</p>${tabs}<div class="loading" style="margin-top:14px">Loading…</div>`, 'pgadmin');
  let fans = [];
  try { fans = (await getDocs(query(collection(db, 'users'), where('tournamentInterest', 'array-contains', e.id), limit(500)))).docs.map(d => ({ id: d.id, ...d.data() })) } catch (x) { console.error(x) }
  if ($('#sb')?.dataset.kind !== 'pgadmin') return;
  const claims = [...pgClaimsOf(e.id).values()].sort((a, b) => toDate(a.at) - toDate(b.at));
  const claimed = new Set(claims.map(c => c.uid));
  fans = fans.filter(u => !claimed.has(u.id)).sort((a, b) => (b.rp || 0) - (a.rp || 0));
  const when = t => { const d = toDate(t); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) };
  const row = (uid, name, sub, right) => `<div class="pill-row pga-row" data-k="${uid}">${avatar(name, '', photoOf(uid))}<div style="min-width:0"><button onclick="closeSheet();openProfile('${uid}')"><strong>${esc(name)}</strong></button><small>${sub}</small></div><span class="pga-r">${right}</span></div>`;
  const cl = claims.map((c, i) => row(c.uid, c.name || 'Player', `${esc(c.city || '')}${c.at ? ` · claimed ${when(c.at)}` : ''}`, `#${i + 1}`)).join('') || '<div class="empty">No one has claimed a spot yet.</div>';
  const fl = fans.map(u => { const left = Math.max(0, e.min - (u.rp || 0)); return row(u.id, u.name || 'Player', `${esc(u.city || '')} · ${(u.rp || 0).toLocaleString()} pts`, left ? `${left.toLocaleString()} to go` : '<b class="pga-ok">Qualified</b>') }).join('') || '<div class="empty">No one has tapped “Count me in” yet.</div>';
  S.pgaCsv = ['List,Name,City,Points,Claimed or points to go', ...claims.map(c => ['Spot claimed', c.name, c.city, S.users?.[c.uid]?.rp ?? '', when(c.at)]), ...fans.map(u => ['Interested', u.name, u.city, u.rp || 0, Math.max(0, e.min - (u.rp || 0))])].map(r => Array.isArray(r) ? r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',') : r).join('\n');
  $('#sheetbody').innerHTML = `<h2>Tournament lists</h2><p class="muted" style="font-size:13px;margin-top:4px">Only you can see this page.</p>${tabs}
  <div class="pga-head"><b>${esc(e.name)}</b><span>📍 ${esc(e.city)} · ${e.min.toLocaleString()} pts to get in</span></div>
  <div class="label" style="margin:14px 0 8px">Spots claimed · ${claims.length}${e.cap ? ` of ${e.cap}` : ''}</div><div class="pga-list">${cl}</div>
  <div class="label" style="margin:18px 0 8px">Counted themselves in · ${fans.length}</div><div class="pga-list">${fl}</div>
  <div class="actions"><button class="btn btn-ghost" onclick="pgAdminCopy()">Copy list</button><button class="btn btn-primary" onclick="closeSheet()">Done</button></div>`;
}
async function pgAdminCopy() { try { await navigator.clipboard.writeText(S.pgaCsv || ''); toast('Copied. Paste it into a spreadsheet or email.') } catch { toast('Couldn’t copy on this device.') } }
// Pick a tournament: where and when each one is, how many spots are left, and a button to claim.
function pgChoose() {
  const row = e => { const mine = pgClaimsOf(e.id).has(S.uid), full = pgFull(e), q = (S.me.rp || 0) >= e.min, pct = e.cap ? Math.min(100, pgTaken(e) / e.cap * 100) : 0;
    return `<div class="pgx ${sportCls(e.sport)}"><div class="pgx-top"><span class="pg-fmt">${e.format}</span><b>${e.name}</b></div>
    <div class="pgx-info"><span>📍 ${esc(e.city)}</span><span>🏟 ${esc(e.venue)}</span><span>📅 ${esc(e.date)}</span></div>
    <div class="pgx-spots"><span>${pgSpots(e)}</span>${e.cap ? `<span class="pg-bar spots"><i style="width:${pct.toFixed(1)}%"></i></span>` : ''}</div>
    ${mine ? `<div class="pgx-act"><span class="pgx-in"><i class="tk-ic"></i> You’re in</span><button class="link" onclick="pgUnclaim('${e.id}');closeSheet()">Give up spot</button></div>` : full ? '<button class="btn btn-ghost btn-sm" disabled>All spots taken</button>' : q ? `<button class="btn btn-primary btn-sm" onclick="pgClaim('${e.id}');closeSheet()">Claim my spot</button>` : `<button class="btn btn-ghost btn-sm" disabled>${(e.min - (S.me.rp || 0)).toLocaleString()} pts to go</button>`}</div>` };
  sheet(`<div class="label">${PG.name} · Free entry</div><h2 style="margin-top:6px">Choose your tournament</h2><p class="muted" style="font-size:13px;margin-top:6px">Check where and when each one is before you claim. You can give your spot back any time.</p><div class="pgx-list">${PG.events.map(row).join('')}</div>`);
}
const tkNo = (uid, id) => String([...(uid + id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7)).padStart(4, '0');
// Small gold ticket next to a name in the rankings: the tournament they're in, or "Qualified".
const pgTicket = p => { if (!pgQualified(p)) return ''; const e = pgEntries(p); return ` <i class="mini-tk" title="${e.length ? 'In ' + e.map(x => x.name).join(', ') : 'Qualified for ' + PG.name}">${e.length ? esc(e[0].name) + (e.length > 1 ? ' +' + (e.length - 1) : '') : 'Qualified'}</i>` };
// The golden ticket: stub on the left (admit one, free entry), the tournament on the right.
// locked = not there yet: shown in silver with how many points to go.
function goldTicket(p, e, { locked = false, left = 0 } = {}) {
  const uid = p.id || S.uid;
  return `<div class="gt ${locked ? 'locked' : ''}" role="img" aria-label="${locked ? 'Locked ticket' : 'Golden ticket'}: ${esc(PG.name)} ${esc(e.name)} ${e.format}"><div class="gt-stub"><span>Admit one</span><b>${locked ? '🔒' : 'FREE'}</b><span>${locked ? 'Locked' : 'Entry'}</span></div><div class="gt-main"><span class="gt-k">NextMatch · ${PG.name}</span><b class="gt-name">${esc(e.name)}</b><span class="gt-sub">${e.sport === 'all' ? e.format : `${e.format} ${e.sport === 'Basketball' ? 'basketball' : 'flag football'}`} · ${esc((e.city || p.city || myCity()).split(',')[0])}</span><span class="gt-foot">${locked ? `${left.toLocaleString()} pts to unlock` : `${esc(p.name || myName())} · No. ${tkNo(uid, e.id)}`}</span></div></div>`;
}
// The unlock moment: the first time you have enough points (live, or the next time you open the app), the
// black and gold vault with the NM shield rattles and swings open, the screen shakes, and your golden ticket
// rises out of it on a beam of light with diamonds. Shown once per phone (nm_pgUnlocked_{uid} in localStorage). pgCelebrate(true) plays a preview from the locked ticket.
function pgWatch() {
  if (!S.me || roleOf() !== 'player' || !pgQualified()) return;
  const k = 'pgUnlocked_' + S.uid; if (ls.get(k, false)) return; ls.set(k, true);
  setTimeout(() => pgCelebrate(false), 1200);
}
// The NextMatch shield (gold "cut letters" NM). Drawn on a 200×220 grid; also used on the vault.
const NM_SHIELD = `<clipPath id="nmsh"><path d="M10 10 H190 V110 Q190 175 100 210 Q10 175 10 110 Z"/></clipPath>
  <g clip-path="url(#nmsh)"><rect width="200" height="220" fill="#0b0c0f"/><path d="M18 0 H48 L72 118 V0 H96 V230 H66 L42 112 V230 H18 Z" fill="url(#nmgv)"/><path d="M104 0 H134 L143 74 L152 0 H182 V230 H158 V96 L147 168 H139 L128 96 V230 H104 Z" fill="url(#nmgv)"/></g>
  <path d="M10 10 H190 V110 Q190 175 100 210 Q10 175 10 110 Z" fill="none" stroke="#0b0c0f" stroke-width="10"/><path d="M2 2 H198 V112 Q198 182 100 220 Q2 182 2 112 Z" fill="none" stroke="url(#nmgl)" stroke-width="3"/>`;
const NM_GOLD = `<linearGradient id="nmgl" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".35" stop-color="#e9c46a"/><stop offset=".7" stop-color="#b8862a"/><stop offset="1" stop-color="#f6d77a"/></linearGradient><linearGradient id="nmgv" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".45" stop-color="#e2b955"/><stop offset="1" stop-color="#9a6b16"/></linearGradient>`;
function pgCelebrate(preview = false) {
  if (document.querySelector('.pgc')) return;
  const me = { ...S.me, id: S.uid }, e = { id: 'pg-all', name: PG.name, format: '1v1 · 3v3 · 5v5 · 7v7', sport: 'all' };
  const defs = `<defs>${NM_GOLD}<linearGradient id="vbk" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2a2e36"/><stop offset=".55" stop-color="#16181d"/><stop offset="1" stop-color="#0b0c0f"/></linearGradient><linearGradient id="vsh" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".07"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="vvl" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7a1424"/><stop offset="1" stop-color="#3a0710"/></linearGradient><radialGradient id="vwg"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`;
  const svg = (h, body) => `<svg viewBox="0 0 250 ${h}" preserveAspectRatio="none" aria-hidden="true">${defs}${body}</svg>`;
  const front = `<rect width="250" height="150" rx="6" fill="url(#vbk)"/><rect width="250" height="150" fill="url(#vsh)"/><rect x="6" y="6" width="238" height="138" rx="4" fill="none" stroke="url(#nmgl)" stroke-width="1.5"/><rect x="14" y="14" width="222" height="122" rx="3" fill="none" stroke="#e9c46a" stroke-opacity=".25"/>${[[6, 6], [244, 6], [6, 144], [244, 144]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="url(#nmgl)"/>`).join('')}<g transform="translate(77 21) scale(.48)">${NM_SHIELD}</g>`;
  const lid = `<path d="M0 72 V14 Q0 2 12 2 H238 Q250 2 250 14 V72Z" fill="url(#vbk)"/><path d="M0 72 V14 Q0 2 12 2 H238 Q250 2 250 14 V72Z" fill="url(#vsh)"/><path d="M6 72 V16 Q6 8 14 8 H236 Q244 8 244 16 V72" fill="none" stroke="url(#nmgl)" stroke-width="1.5"/><rect y="64" width="250" height="8" fill="url(#nmgl)" opacity=".9"/><rect x="105" y="60" width="40" height="16" rx="3" fill="url(#nmgl)"/>`;
  const lidin = `<path d="M6 110 V14 Q6 4 16 4 H234 Q244 4 244 14 V110Z" fill="#4a0d16"/><path d="M6 110 V14 Q6 4 16 4 H234 Q244 4 244 14 V110Z" fill="none" stroke="url(#nmgl)" stroke-width="2"/><path d="M20 20 H230 V100 H20Z" fill="none" stroke="#e9c46a" stroke-opacity=".3"/>`;
  const inside = `<rect x="4" y="36" width="242" height="34" fill="url(#vvl)"/><ellipse cx="125" cy="44" rx="110" ry="34" fill="url(#vwg)" opacity=".85"/><rect x="70" y="42" width="110" height="5" rx="2" fill="#1a0306"/>`;
  const gem = `<svg viewBox="0 0 40 36" aria-hidden="true"><path d="M8 2h24l8 10L20 34 0 12z" fill="#b8ecff"/><path d="M8 2l5 10h14l5-10z" fill="#fff" opacity=".55"/><path d="M0 12h40L20 34z" fill="#5cc8ff"/><path d="M13 12l7 22 7-22z" fill="#fff" opacity=".25"/></svg>`;
  const star = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 0C11 7 13 9 20 10 13 11 11 13 10 20 9 13 7 11 0 10 7 9 9 7 10 0z" fill="#fff"/></svg>';
  const gems = [[-135, -270, 30, 1.9, -12], [128, -300, 24, 2.0, 10], [-120, -150, 20, 2.1, 8], [140, -165, 26, 2.05, -8]].map(([x, y, s, d, r]) => `<span class="pgc-gem" style="--x:${x}px;--y:${y}px;--s:${s}px;--d:${d}s;--r:${r}deg">${gem}</span>`).join('');
  const stars = [[-90, -330], [95, -350], [-150, -210], [150, -230], [0, -380], [-40, -120], [60, -130]].map(([x, y], i) => `<span class="pgc-star" style="--x:${x}px;--y:${y}px;--d:${(2 + i * .23).toFixed(2)}s;--s:${14 + (i % 3) * 6}px">${star}</span>`).join('');
  const motes = Array.from({ length: 22 }, (_, i) => `<i class="pgc-mote" style="--x:${(i - 11) * 9}px;--d:${(1.3 + (i % 7) * .35).toFixed(2)}s"></i>`).join('');
  const el = document.createElement('div'); el.className = 'pgc'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'You unlocked a golden ticket');
  el.innerHTML = `<div class="pgc-stage"><div class="pgc-beam"></div><div class="pgc-shadow"></div>
    <div class="pgc-chest"><div class="pgc-lidin">${svg(110, lidin)}</div><div class="pgc-inside">${svg(70, inside)}</div><div class="pgc-tk">${goldTicket(me, e)}</div>
    <div class="pgc-front">${svg(150, front)}</div><div class="pgc-lid">${svg(72, lid)}</div><div class="pgc-seam"></div></div>
    <div class="pgc-fx">${motes}${gems}${stars}</div></div><div class="pgc-flash"></div>
    <div class="pgc-text"><div class="label">${preview ? 'Here’s what you’re playing for' : 'Unlocked'}</div><h2>You’re eligible!</h2><p>${preview ? `Reach ${PG.min.toLocaleString()} player points and this golden ticket is yours: free entry into ${PG.name} cash-prize tournaments.` : `You reached ${PG.min.toLocaleString()} player points. Free entry into ${PG.name} cash-prize tournaments is yours.`}</p>
    ${(n => n ? `<div class="pgc-next"><span class="label">First up</span><b>${n.name} · ${n.format}</b><small>📍 ${esc(n.city)} · 📅 ${esc(n.date)}</small><small>${pgSpots(n)}</small></div>` : '')(PG.events.find(x => !pgFull(x)))}
    <div class="pgc-btns">${preview ? '<button class="btn btn-primary" data-x>Let’s get it</button>' : `<button class="btn btn-primary" data-go>Choose my tournament</button><button class="btn btn-ghost" data-x>Later</button>`}</div></div>`;
  document.body.appendChild(el);
  setTimeout(() => { el.querySelector('.pgc-stage')?.classList.add('shake'); if (navigator.vibrate) navigator.vibrate([40, 30, 80]) }, 1180);
  if (navigator.vibrate) setTimeout(() => navigator.vibrate([12, 60, 12]), 700);
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260) };
  el.querySelector('[data-x]')?.addEventListener('click', close);
  el.querySelector('[data-go]')?.addEventListener('click', () => { close(); pgChoose() });
}
function ticketsOf(p) {
  if (!pgQualified(p)) return ''; const e = pgEntries(p);
  if (!e.length) return `<div class="gt-qual"><i class="mini-tk">Qualified</i><span>Can get into ${PG.name} tournaments free. No spot claimed yet.</span></div>`;
  return `<div class="gt-row">${e.map(x => goldTicket(p, x)).join('')}</div>`;
}
function pgProgress(min = PG.min) {
  const rp = S.me.rp || 0, pct = Math.min(100, Math.round(rp / min * 100));
  return { rp, pct, left: Math.max(0, min - rp), ok: rp >= min };
}
// Small card on Today (players only): how close you are to free entry.
function pgCard() {
  if (roleOf() !== 'player') return '';
  const g = pgProgress(), me = { ...S.me, id: S.uid }, mine = pgEntries(me);
  const head = `<div class="sec" style="margin-top:0"><h2>Your tournament ticket</h2><button class="link" onclick="go('play',{play:'tours'})">Tournaments →</button></div>`;
  if (mine.length) return `<div class="pg-today">${head}<div class="gt-row" onclick="go('play',{play:'tours'})">${mine.map(e => goldTicket(me, e)).join('')}</div>${mine.map(e => walletBtn(e.id, mine.length > 1 ? e.name : '')).join('')}</div>`;
  if (g.ok) return `<div class="pg-today">${head}<button class="pg-card" onclick="pgChoose()"><span class="pg-ic"><i class="tk-ic"></i></span><span class="pg-ct"><span class="label">${PG.name} · You qualify</span><b>Claim your golden ticket: pick a tournament</b></span><em>›</em></button></div>`;
  return `<div class="pg-today">${head}<div onclick="go('play',{play:'tours'})">${goldTicket(me, PG.events[0], { locked: true, left: g.left })}<span class="pg-bar gt-bar"><i style="width:${g.pct}%"></i></span><p class="muted gt-hint">Reach ${PG.min.toLocaleString()} player points for free entry into ${PG.name} cash-prize tournaments. <button class="link" onclick="event.stopPropagation();pgCelebrate(true)">See what you’ll unlock ›</button></p></div></div>`;
}
// Apple Wallet: the player card ('card') or a golden ticket (an event id). The server makes and signs the pass.
const walletBtn = (kind, name = '') => `<button type="button" class="wallet-btn" onclick="addToWallet('${kind}')" aria-label="Add ${kind === 'card' ? 'your player card' : 'your golden ticket'} to Apple Wallet"><i class="wallet-ic" aria-hidden="true"></i><span><small>Add to</small>Apple Wallet${name ? ` · ${esc(name)}` : ''}</span></button>`;
async function addToWallet(kind) {
  try {
    const r0 = !appleDevice() ? null : (toast('Making your pass…'), (await httpsCallable(fns, 'walletLink')({ kind })).data);
    if (!appleDevice() && !window.__nmPreview) return toast('Apple Wallet works on iPhone. Open NextMatch on your iPhone to add it.');
    const r = r0 || (await httpsCallable(fns, 'walletLink')({ kind })).data;
    if (r?.preview) return walletPreview(kind);
    if (!r?.url) return toast('Apple Wallet is almost ready. Try again soon.');
    if (NATIVE) window.open(r.url, '_blank'); else location.href = r.url;
  } catch (e) { console.error(e); toast(e?.message?.includes('Claim') ? 'Claim your spot first.' : 'Couldn’t make the pass. Try again.') }
}
// Preview only: what the pass looks like in Wallet.
function walletPreview(kind) {
  const me = S.me, t = tierOf(me.rp || 0, S.uid), g = S.myGames.filter(x => x.status === "open" && toDate(x.when) > new Date()).sort((a, b) => toDate(a.when) - toDate(b.when))[0], ev = PG.events.find(e => e.id === kind);
  const f = (l, v) => `<div class="wp-f"><small>${l}</small><b>${esc(String(v))}</b></div>`;
  // Same metal as the player card (and as the real pass the server makes).
  const metal = t.world ? 'world' : t.best ? 'best' : t.name.toLowerCase().replace(/[^a-z]/g, '');
  sheet(`<h2>Your Wallet pass</h2><p class="muted" style="margin:4px 0 14px">On an iPhone this opens Apple’s “Add to Apple Wallet” sheet. Your card updates by itself after every game.</p>
  <div class="wp ${ev ? 'tk' : `wp-card m-${metal}`}"><div class="wp-top"><span class="wp-logo">NextMatch</span>${ev ? f('PROVING GROUND', 'Qualified') : f('TITLE', t.name)}</div>
  ${ev ? `<div class="wp-strip">GOLDEN TICKET</div>${f('TOURNAMENT', ev.name)}<div class="wp-row">${f('PLAYER', me.name)}${f('CITY', ev.city)}</div><div class="wp-row">${f('DATE', ev.date.replace(' announced soon', ' TBA'))}${f('ENTRY', 'No entry fee')}</div>`
    : `<div class="wp-metal card metal m-${metal}">${f('PLAYER POINTS', (me.rp || 0).toLocaleString())}</div><div class="wp-row">${f(myCity().split(',')[0].toUpperCase(), me.name)}${f('RECORD', `${me.wins || 0}-${me.losses || 0}`)}</div><div class="wp-row">${f('NEXT GAME', g ? `${g.format} · ${dayLabel(toDate(g.when))} ${timeOf(toDate(g.when))}` : 'Find one in the app')}${g ? f('WHERE', g.venue) : ''}</div>`}
  <div class="wp-qr" aria-hidden="true"></div><small class="wp-alt">${ev ? 'Show this at check-in' : 'Scan to see my NextMatch profile'}</small></div>`);
}
function pgSection() {
  const g = pgProgress(), mine = new Set(S.me.tournamentInterest || []), player = roleOf() === 'player';
  const ev = e => { const q = (S.me.rp || 0) >= e.min, on = mine.has(e.id), inn = pgClaimsOf(e.id).has(S.uid), full = pgFull(e), pct = e.cap ? Math.min(100, pgTaken(e) / e.cap * 100) : 0;
    return `<div class="pg-ev ${sportCls(e.sport)}" data-k="${e.id}"><div class="pg-ev-top"><span class="pg-fmt">${e.format}</span><span class="pg-sport">${e.sport === 'Basketball' ? '🏀' : '🏈'} ${e.sport}</span></div><b class="pg-ev-name">${e.name}</b><small>${e.blurb}</small>
    <div class="pg-ev-where">📍 ${esc(e.city.split(',')[0])} · 📅 ${esc(e.date.replace(' announced soon', ' TBA'))}</div>
    <div class="pg-ev-spots"><span>${pgSpots(e)}</span>${e.cap ? `<span class="pg-bar spots"><i style="width:${pct.toFixed(1)}%"></i></span>` : ''}</div>
    <div class="pg-ev-req ${q ? 'ok' : ''}">${q ? '✓ You qualify · Free entry' : `Free entry at ${e.min.toLocaleString()} pts${player ? ` · ${(e.min - (S.me.rp || 0)).toLocaleString()} to go` : ''}`}</div>
    ${!player ? '' : inn ? `<button class="btn btn-sm btn-ghost" onclick="pgUnclaim('${e.id}')"><i class="tk-ic"></i> You’re in · Give up spot</button>` : q ? (full ? '<button class="btn btn-sm btn-ghost" disabled>All spots taken</button>' : `<button class="btn btn-sm btn-primary" onclick="pgClaim('${e.id}')">Claim my spot</button>`) : `<button class="btn btn-sm ${on ? 'btn-ghost' : 'btn-primary'}" onclick="interest('${e.id}')">${on ? '✓ You’re on the list' : 'Count me in'}</button>`}</div>` };
  return `<section class="pg-hero"><div class="label">NextMatch tournaments · Coming soon</div><h2>${PG.name}</h2><p>Earn your way in. <b>Free entry</b> for players who reach the points level. <b>Play for cash prizes.</b></p>
    ${player ? `<div class="pg-me"><div><b>${g.ok ? 'You’re qualified <i class="tk-ic"></i>' : `${g.rp.toLocaleString()} / ${PG.min.toLocaleString()} pts`}</b><small>${g.ok ? 'You get in free when entries open.' : 'Win confirmed games and Player of the week (+250) to get there.'}</small></div><span class="pg-bar big"><i style="width:${g.pct}%"></i></span></div>` : ''}</section>
  <div class="pg-evs">${PG.events.map(ev).join('')}</div>
  <div class="label" style="margin:20px 0 8px">The road to the top</div>
  <ol class="pg-ladder"><li><span>1</span><div><b>${PG.name}</b><small>Local tournaments all year. Reach the level, get in free.</small></div></li><li><span>2</span><div><b>${esc(myState())} Takeover</b><small>The state championship. Top ${PG.name} players and teams get invited.</small></div></li><li><span>3</span><div><b>Last One Standing</b><small>The season finale. The best of the best, one champion.</small></div></li></ol>
  <p class="muted pg-fine">Dates, places, prizes and full rules are announced before each event. Points levels can be different for each tournament. A golden ticket like <i class="mini-tk">Iso Kings</i> next to a name means that player has a spot in that tournament. <i class="mini-tk">Qualified</i> means they have the points but haven’t picked a tournament yet.</p>
  <div class="label" style="margin:22px 0 8px">Player-run tournaments</div>`;
}
function playTournaments() {
  if (!S.loaded.leagues) return '<div class="loading">Loading tournaments…</div>';
  const mine = myLeagues().filter(l => l.type === 'tournament'), ids = new Set(mine.map(l => l.id));
  const others = S.leagues.filter(l => l.type === 'tournament' && !ids.has(l.id) && leagueStatus(l) !== 'Finished').sort((a, b) => toDate(a.start) - toDate(b.start));
  return `${pgSection()}
  ${mine.length ? `<div class="label" style="margin:4px 0 8px">Yours</div><div class="league-grid">${mine.map(leagueCard).join('')}</div>` : ''}
  <div class="label" style="margin:18px 0 8px">In ${esc(myCity())}</div><div class="league-grid">${others.map(leagueCard).join('') || '<div class="empty">No tournaments here yet. Start one: tap “＋ Create a tournament”.</div>'}</div>`;
}
// Bracket: a flat list of games {r: round, i: game number, a, b: team ids (first round only), w: winner}.
function bracketSize(n) { let p = 2; while (p < n) p *= 2; return p }
function makeBracket(l, seeds = null) {
  const teams = seeds || [...(l.teamIds || [])].sort((x, y) => (S.teamCache[y]?.rp || 0) - (S.teamCache[x]?.rp || 0)), P = bracketSize(teams.length);
  // Standard seeding so the best teams meet last: 1 v P, then the next pairs fill in from both ends.
  let order = [1]; while (order.length < P) { const n = order.length * 2 + 1; order = order.flatMap(s => [s, n - s]) }
  const games = [];
  for (let i = 0; i < P / 2; i++) games.push({ r: 0, i, a: teams[order[2 * i] - 1] || '', b: teams[order[2 * i + 1] - 1] || '', w: '' });
  for (let r = 1, n = P / 4; n >= 1; r++, n /= 2) for (let i = 0; i < n; i++) games.push({ r, i, a: '', b: '', w: '' });
  return games;
}
// Confirmed games between two teams of a league, newest last (optionally only those played from `from` up to `to`).
function meetings(l, a, b, from = 0, to = Infinity) {
  return (S.leagueGames[l.id] || []).filter(g => ((g.homeTeamId === a && g.awayTeamId === b) || (g.homeTeamId === b && g.awayTeamId === a)) && toDate(g.when) >= from && toDate(g.when) < to);
}
const teamWon = g => g?.status === 'final' && g.final?.winner ? g[g.final.winner + 'TeamId'] : '';
// When the bracket was made; only games from then on count toward it (6 hours early, for games set up just before).
const bracketFrom = l => l.bracketAt ? toDate(l.bracketAt).getTime() - 6 * 36e5 : l.type === 'season' ? Infinity : toDate(l.start).getTime() - 864e5;
// The bracket fills itself in from confirmed scores: the winner of the latest final game between the two teams moves on.
const bracketAuto = l => (a, b) => { const f = bracketFrom(l); return f === Infinity ? '' : teamWon(meetings(l, a, b, f).filter(g => g.status === 'final').pop()) };
// Works out who plays in every game from the first round, the winners picked so far, and confirmed scores.
function bracketView(list, auto = null) {
  const rounds = []; list.forEach(g => (rounds[g.r] ??= [])[g.i] = { ...g });
  rounds.forEach((games, r) => games.forEach((g, i) => {
    if (r > 0) { const p = rounds[r - 1]; g.a = p[2 * i]?.win || ''; g.b = p[2 * i + 1]?.win || '' }
    g.bye = r === 0 && (!g.a || !g.b) && (g.a || g.b);
    const picked = g.w && (g.w === g.a || g.w === g.b) ? g.w : '', fromScore = !g.bye && !picked && g.a && g.b && auto ? auto(g.a, g.b) : '';
    g.win = g.bye ? (g.a || g.b) : (picked || (fromScore === g.a || fromScore === g.b ? fromScore : '')); g.auto = !!fromScore && !picked;
  }));
  return rounds;
}
const roundName = (r, total) => r === total - 1 ? 'Final' : r === total - 2 ? 'Semifinals' : r === total - 3 ? 'Quarterfinals' : `Round ${r + 1}`;
function bracketHTML(l, org) {
  if (!l.bracket?.length) return `<section class="card"><p class="muted" style="font-size:14px">${org ? ((l.teamIds || []).length >= 2 ? 'When all the teams are in, make the bracket. Teams with more player points are seeded higher.' : 'You need at least 2 teams to make a bracket.') : 'The bracket shows up here once the organizer makes it.'}</p>${org && (l.teamIds || []).length >= 2 ? `<button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="setBracket('${l.id}')">Make the bracket</button>` : ''}</section>`;
  const rounds = bracketView(l.bracket, bracketAuto(l)), champ = rounds[rounds.length - 1]?.[0]?.win, name = t => t ? esc(l.teamNames?.[t] || 'Team') : '<span class="muted">TBD</span>';
  // Score shown next to each team: typed in by the organizer, or from the confirmed game.
  const scoreOf = (g, t) => {
    if (g.bye || !t || !g.win) return '';
    if (!g.auto && Number.isInteger(g.sa) && Number.isInteger(g.sb)) return t === g.a ? g.sa : g.sb;
    const m = g.auto && meetings(l, g.a, g.b, bracketFrom(l)).filter(x => x.status === 'final').pop(); return m?.final ? m.final[m.homeTeamId === t ? 'home' : 'away'] : '';
  };
  const side = (g, t, r) => `<div class="bk-team ${g.win && g.win === t ? 'won' : g.win && t ? 'lost' : ''} ${myTeamIds().has(t) ? 'mine' : ''}"><span>${name(t)}</span>${scoreOf(g, t) !== '' ? `<em class="bk-score">${scoreOf(g, t)}</em>` : ''}${org && t && g.a && g.b && !g.bye ? `<button class="bk-pick" aria-label="${esc(l.teamNames?.[t] || 'Team')} won" onclick="pickWinner('${l.id}',${r},${g.i},'${t}')">${g.win === t ? '✓ Won' : 'Won?'}</button>` : t && g.win === t ? '<b>✓</b>' : ''}</div>`;
  return `<div class="bracket">${rounds.map((games, r) => `<div class="bk-round"><div class="label">${roundName(r, rounds.length)}</div>${games.map(g => `<div class="bk-game">${g.bye ? `${side(g, g.a || g.b, r)}<div class="bk-team bye">Bye</div>` : side(g, g.a, r) + side(g, g.b, r)}${org && g.a && g.b && !g.bye ? `<button class="bk-enter" onclick="bracketScore('${l.id}',${r},${g.i})">${scoreOf(g, g.a) !== '' ? '✎ Edit score' : '＋ Enter score'}</button>` : ''}</div>`).join('')}</div>`).join('')}
  <div class="bk-round"><div class="label">Champion</div><div class="bk-champ ${champ ? 'on' : ''}">🏆<b>${champ ? esc(l.teamNames?.[champ] || 'Team') : 'To be decided'}</b>${l.prize ? `<small>Prize: ${esc(l.prize)}</small>` : ''}${champ && l.prize ? (org ? `<button class="btn btn-sm ${l.prizePaid ? 'btn-ghost' : 'btn-primary'}" onclick="togglePrizePaid('${l.id}')">${l.prizePaid ? '✓ Prize handed over' : 'Mark prize handed over'}</button>` : `<small>${l.prizePaid ? '✓ Prize handed over' : 'Prize not handed over yet'}</small>`) : ''}</div></div></div>
  <p class="muted" style="font-size:12px;margin-top:8px">Winners move on by themselves once a game’s score is confirmed.${org ? ' You can also tap Enter score under a game (the team with more points wins), or tap Won? to just pick the winner.' : ''}</p>
  ${org ? `<button class="link" style="margin-top:8px" onclick="${l.type === 'season' ? `playoffSheet('${l.id}')` : `setBracket('${l.id}')`}">↺ Redo the ${l.type === 'season' ? 'playoffs' : 'bracket'}</button>` : ''}`;
}
async function setBracket(id) {
  const l = S.leagueCache[id]; if (!l) return;
  if (l.bracket?.length && !confirmTwice('bracket-' + id, 'Tap “Redo the bracket” again to start over. Winners picked so far are cleared.')) return;
  try { await updateDoc(doc(db, 'leagues', id), { bracket: makeBracket(l), bracketAt: serverTimestamp(), prizePaid: false }); toast('Bracket made.') } catch (e) { console.error(e); toast('Couldn’t make the bracket.') }
}
async function pickWinner(id, r, i, team) {
  const l = S.leagueCache[id]; if (!l?.bracket) return;
  const list = l.bracket.map(g => { if (g.r !== r || g.i !== i) return g; const { sa, sb, ...rest } = g; return { ...rest, w: g.w === team ? '' : team } });
  // Clear later picks that no longer make sense after a change.
  const fixed = bracketView(list, bracketAuto(l)); const clean = list.map(g => { const keep = g.w && !fixed[g.r][g.i].bye && fixed[g.r][g.i].win === g.w; if (keep) return g; const { sa, sb, ...rest } = g; return { ...rest, w: '' } });
  try { await updateDoc(doc(db, 'leagues', id), { bracket: clean, prizePaid: false }) } catch (e) { console.error(e); toast('Couldn’t save. Try again.') }
}
// The organizer types in a bracket game's score; the team with more points wins and moves on.
function bracketScore(id, r, i) {
  const l = S.leagueCache[id]; if (!l?.bracket) return;
  const g = bracketView(l.bracket, bracketAuto(l))[r]?.[i]; if (!g?.a || !g?.b) return;
  const raw = l.bracket.find(x => x.r === r && x.i === i) || {}, nm = t => esc(l.teamNames?.[t] || 'Team');
  const has = Number.isInteger(raw.sa) && raw.w;
  sheet(`<div class="label">${roundName(r, bracketView(l.bracket).length)}</div><h2 style="margin-top:6px">Enter the score</h2><p class="muted">The team with more points wins and moves on in the bracket.</p>
  <form id="bks"><div class="bks-row"><label for="bksa">${nm(g.a)}</label><input id="bksa" type="number" inputmode="numeric" min="0" max="999" required value="${has ? raw.sa : ''}"></div>
  <div class="bks-row"><label for="bksb">${nm(g.b)}</label><input id="bksb" type="number" inputmode="numeric" min="0" max="999" required value="${has ? raw.sb : ''}"></div>
  <p class="auth-err" id="bkserr" hidden></p>
  <div class="actions">${has ? `<button type="button" class="btn btn-ghost" id="bksclr">Clear score</button>` : `<button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button>`}<button class="btn btn-primary">Save</button></div></form>`);
  const save = async (sa, sb) => {
    const w = sa === null ? '' : sa > sb ? g.a : g.b;
    const list = l.bracket.map(x => { if (x.r !== r || x.i !== i) return x; const { sa: _a, sb: _b, ...rest } = x; return sa === null ? { ...rest, w: '' } : { ...rest, w, sa, sb } });
    const fixed = bracketView(list, bracketAuto(l)), clean = list.map(x => { if (!x.w || (!fixed[x.r][x.i].bye && fixed[x.r][x.i].win === x.w)) return x; const { sa: _a, sb: _b, ...rest } = x; return { ...rest, w: '' } });
    try { await updateDoc(doc(db, 'leagues', id), { bracket: clean, prizePaid: false }); closeSheet(); toast(sa === null ? 'Score cleared.' : `${l.teamNames?.[w] || 'Team'} moves on.`) } catch (e) { console.error(e); toast('Couldn’t save. Try again.') }
  };
  $('#bksclr')?.addEventListener('click', () => save(null, null));
  $('#bks').onsubmit = e => {
    e.preventDefault(); const sa = +$('#bksa').value, sb = +$('#bksb').value, err = $('#bkserr');
    if (!Number.isInteger(sa) || !Number.isInteger(sb) || sa < 0 || sb < 0 || sa > 999 || sb > 999) { err.hidden = false; err.textContent = 'Enter whole numbers.'; return }
    if (sa === sb) { err.hidden = false; err.textContent = 'A bracket game needs a winner. The scores can’t be tied.'; return }
    save(sa, sb);
  };
}
async function togglePaid(id, team) {
  const l = S.leagueCache[id]; const paid = { ...(l.paid || {}) }; if (paid[team]) delete paid[team]; else paid[team] = true;
  try { await updateDoc(doc(db, 'leagues', id), { paid }) } catch (e) { console.error(e); toast('Couldn’t save. Try again.') }
}
async function togglePrizePaid(id) { const l = S.leagueCache[id]; try { await updateDoc(doc(db, 'leagues', id), { prizePaid: !l.prizePaid }) } catch (e) { console.error(e); toast('Couldn’t save.') } }
// The money card on a tournament page: fee, prize, spots, and who has paid.
/* ================= League details (like a flyer) ================= */
// Ages, game days and times, where, games + playoffs, players per team, free agents, contact, cost and where
// to pay, and the rules: pick an option for each rule, or type your own. Saved as `info` on the league.
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], WEEKDAYS_LONG = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const AGES = ['18+', '21+', '30+', '35+', '40+', '16+', 'All ages'];
const LG_RULES = [
  { k: 'score', t: 'Scoring', b: true, o: [['', 'Regular'], ['1s2s', '1s & 2s'], ['2s3s', '2s & 3s']] },
  { k: 'halves', t: 'Game', o: [['', 'Not set'], ['halves', 'Two halves'], ['quarters', 'Four quarters'], ['none', 'One running game']] },
  { k: 'min', t: 'Minutes', o: [[0, 'Not set'], [10, '10 min'], [16, '16 min'], [20, '20 min'], [24, '24 min'], [40, '40 min']], other: true, note: 'per half / quarter / game' },
  { k: 'to', t: 'Play to', b: true, o: [[0, 'No score cap'], [11, '11'], [15, '15'], [21, '21'], [25, '25'], [30, '30']] },
  { k: 'refs', t: 'Refs', o: [['', 'Not set'], ['refs', 'Refs call it'], ['self', 'Call your own']] },
  { k: 'timeouts', t: 'Timeouts per team', o: [[0, 'None'], [1, '1'], [2, '2'], [3, '3'], [4, '4']] },
  { k: 'fouls', t: 'Team fouls to bonus', b: true, o: [[0, 'No bonus'], [5, '5'], [7, '7'], [10, '10']] },
  { k: 'ot', t: 'Overtime', o: [['', 'Not set'], ['none', 'No overtime'], ['sudden', 'Sudden death'], ['2', '2 minutes'], ['3', '3 minutes'], ['5', '5 minutes']] },
  { k: 'subs', t: 'Subs', o: [['', 'Not set'], ['dead', 'Dead balls only'], ['any', 'Any time']] },
];
const ruleText = (r, sport) => {
  const out = [], R = r || {}, bb = sport === 'Basketball', name = (k, v) => LG_RULES.find(x => x.k === k)?.o.find(o => o[0] === v)?.[1];
  if (bb && R.score) out.push(['Scoring', name('score', R.score)]);
  if (R.halves) out.push(['Game', name('halves', R.halves) + (R.min ? (R.halves === 'none' ? `, ${R.min} minutes` : `, ${R.min} minutes each`) : '')]);
  else if (R.min) out.push(['Game length', `${R.min} minutes`]);
  if (bb && R.to) out.push(['Play to', String(R.to)]);
  if (R.refs) out.push(['Refs', name('refs', R.refs)]);
  if (R.timeouts) out.push(['Timeouts', `${R.timeouts} per team`]);
  if (bb && R.fouls) out.push(['Bonus', `After ${R.fouls} team fouls`]);
  if (R.ot) out.push(['Overtime', name('ot', R.ot)]);
  if (R.subs) out.push(['Subs', name('subs', R.subs)]);
  return out;
};
const hm12 = t => { const [h, m] = String(t || '').split(':').map(Number); return Number.isFinite(h) ? `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}` : '' };
const lgDays = i => (i?.days || []).map(d => WEEKDAYS_LONG[d]).join(' & ');
const lgTimes = i => i?.from ? hm12(i.from) + (i.to ? ' – ' + hm12(i.to) : '') : '';

function detailsFormHTML(l = {}, type = 'season') {
  const i = l.info || {}, R = i.rules || {}, bub = (grp, v, t, on) => `<button type="button" class="bub ${on ? 'on' : ''}" aria-pressed="${on}" data-${grp}="${esc(String(v))}">${t}</button>`;
  const ageOther = i.ages && !AGES.includes(i.ages), pay = i.pay || {};
  const maxes = type === 'tournament' ? [4, 8, 16, 32] : [4, 6, 8, 10, 12, 16, 20, 24];
  return `<div class="ld">
    <div class="ld-h">League details</div>
    <div class="pg-sec"><div class="pg-h">Ages</div><div class="bubs" id="ld-ages">${AGES.map(a => bub('ages', a, a, (i.ages || '18+') === a)).join('')}${bub('ages', 'other', 'Other', ageOther)}</div><input id="ld-ageo" maxlength="20" placeholder="Like “25 and up”" value="${ageOther ? esc(i.ages) : ''}" ${ageOther ? '' : 'hidden'} style="margin-top:8px"></div>
    <div class="pg-sec"><div class="pg-h">Game days</div><div class="bubs" id="ld-days">${WEEKDAYS.map((d, n) => bub('day', n, d, (i.days || []).includes(n))).join('')}</div></div>
    <div class="pg-sec"><div class="pg-h">Game times</div><div class="run-when"><label>From<input id="ld-from" type="time" value="${esc(i.from || '18:00')}"></label><label>To<input id="ld-to" type="time" value="${esc(i.to || '21:00')}"></label></div></div>
    <div class="pg-sec"><label class="pg-h" for="ld-venue">Where games are played</label><input id="ld-venue" maxlength="100" placeholder="Like “Pan Am Rec Center”" value="${esc(i.venue || '')}"><div class="cityfield" style="margin-top:8px"><input id="ld-addr" maxlength="160" autocomplete="off" placeholder="Address" value="${esc(i.address || '')}"><div class="city-sug" id="ld-addr-list" role="listbox" hidden></div></div></div>
    <div class="two-up"><label class="field" for="ld-max"><span>Team limit</span><select id="ld-max">${maxes.map(n => `<option ${(l.maxTeams || 8) === n ? 'selected' : ''}>${n}</option>`).join('')}${type === 'tournament' ? '' : `<option value="64" ${l.maxTeams === 64 ? 'selected' : ''}>No limit</option>`}</select></label><label class="field" for="ld-roster"><span>Players max per team</span><input id="ld-roster" type="number" min="0" max="30" inputmode="numeric" placeholder="No limit" value="${i.roster || ''}"></label></div>
    ${type === 'tournament' ? '' : `<div class="two-up"><label class="field" for="ld-games"><span>Regular season games</span><input id="ld-games" type="number" min="0" max="40" inputmode="numeric" placeholder="Like 6" value="${i.games || ''}"></label><label class="field" for="ld-po"><span>Playoffs</span><select id="ld-po"><option value="1" ${i.playoffs !== false ? 'selected' : ''}>Yes, playoffs</option><option value="0" ${i.playoffs === false ? 'selected' : ''}>No playoffs</option></select></label></div>`}
    <label class="field" for="ld-prize"><span>Prizes (optional)</span><input id="ld-prize" maxlength="80" placeholder="Like “Championship trophy & prizes”" value="${esc(l.prize || '')}"></label>
    <label class="nf-switch ld-agents"><span><b>Free agents welcome</b><small>Players with no team sign up, and you place them on a team.</small></span><input type="checkbox" class="switch" id="ld-agents" ${i.agents !== false ? 'checked' : ''}></label>
    <div class="ld-h">Cost and where to pay</div>
    <div class="two-up"><label class="field" for="ld-fee"><span>Entry fee per team ($)</span><input id="ld-fee" type="number" inputmode="decimal" min="0" max="1000" step="1" placeholder="0 = free" value="${l.entryFee || ''}"></label><label class="field" for="ld-afee"><span>Free agent fee ($)</span><input id="ld-afee" type="number" inputmode="decimal" min="0" max="1000" step="1" placeholder="0 = free" value="${i.agentFee || ''}"></label></div>
    <div class="pg-sec" id="ld-paybox"><div class="pg-h">Where do teams send the money?</div><div class="bubs" id="ld-how">${Object.entries(PAY_HOW).map(([k, t]) => bub('how', k, t, (pay.how || 'cashapp') === k)).join('')}</div><input id="ld-payto" maxlength="80" style="margin-top:8px" value="${esc(pay.to || '')}" placeholder="${esc(PAY_HINT[pay.how || 'cashapp'])}"><p class="muted run-safe">The money goes straight to you. NextMatch doesn’t handle payments.</p></div>
    <label class="field" for="ld-contact"><span>Questions? Contact (optional)</span><input id="ld-contact" maxlength="60" placeholder="Phone number or email" value="${esc(i.contact || '')}"></label>
    <div class="ld-h">Rules</div><p class="muted" style="font-size:13px;margin:-4px 0 8px">Pick an option for each rule, skip any you don’t need, or type your own below.</p>
    ${LG_RULES.map(x => `<div class="pg-sec ld-rule ${x.b ? 'bb-only' : ''}"><div class="pg-h">${x.t}${x.note ? ` <span class="muted">(${x.note})</span>` : ''}</div><div class="bubs" data-rule="${x.k}">${x.o.map(([v, t]) => bub('v', v, t, (R[x.k] ?? x.o[0][0]) === v)).join('')}${x.other ? bub('v', 'other', 'Other', R[x.k] && !x.o.some(o => o[0] === R[x.k])) : ''}</div>${x.other ? `<input id="ld-${x.k}o" type="number" min="1" max="90" inputmode="numeric" placeholder="Minutes" style="margin-top:8px" value="${R[x.k] && !x.o.some(o => o[0] === R[x.k]) ? R[x.k] : ''}" ${R[x.k] && !x.o.some(o => o[0] === R[x.k]) ? '' : 'hidden'}>` : ''}</div>`).join('')}
    <label class="field" for="ld-text"><span>Your own rules (optional)</span><textarea id="ld-text" maxlength="1500" rows="4" placeholder="Like “Winners stay on. No dunking in warmups. Jerseys provided.”">${esc(R.text || '')}</textarea></label>
  </div>`;
}
// Wire up the details form; returns read() → { info, entryFee, prize, maxTeams } or { error }.
function wireDetails(root, sport, l = {}) {
  const geo = { lat: l.info?.venueLat, lng: l.info?.venueLng };
  const one = el => el.addEventListener('click', e => { const b = e.target.closest('.bub'); if (!b) return; el.querySelectorAll('.bub').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }); el.dispatchEvent(new Event('pick')) });
  root.querySelectorAll('#ld-ages, #ld-how, [data-rule]').forEach(one);
  root.querySelector('#ld-days').addEventListener('click', e => { const b = e.target.closest('.bub'); if (!b) return; b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')) });
  root.querySelector('#ld-ages').addEventListener('pick', () => { const o = root.querySelector('#ld-ages .on')?.dataset.ages === 'other'; root.querySelector('#ld-ageo').hidden = !o; if (o) root.querySelector('#ld-ageo').focus() });
  root.querySelector('#ld-how').addEventListener('pick', () => { root.querySelector('#ld-payto').placeholder = PAY_HINT[root.querySelector('#ld-how .on').dataset.how] });
  root.querySelector('[data-rule="min"]').addEventListener('pick', () => { const o = root.querySelector('[data-rule="min"] .on')?.dataset.v === 'other'; root.querySelector('#ld-mino').hidden = !o; if (o) root.querySelector('#ld-mino').focus() });
  const sportNow = () => typeof sport === 'function' ? sport() : sport;
  const showBB = () => root.querySelectorAll('.bb-only').forEach(x => x.hidden = sportNow() !== 'Basketball');
  const showPay = () => { root.querySelector('#ld-paybox').hidden = !(+root.querySelector('#ld-fee').value > 0 || +root.querySelector('#ld-afee').value > 0) };
  root.querySelector('#ld-fee').addEventListener('input', showPay); root.querySelector('#ld-afee').addEventListener('input', showPay); showPay(); showBB();
  addressSuggest(root.querySelector('#ld-addr'), root.querySelector('#ld-addr-list'), () => null, a => { geo.lat = a.lat; geo.lng = a.lng; if (!root.querySelector('#ld-venue').value.trim() && a.name) root.querySelector('#ld-venue').value = a.name });
  return {
    showBB,
    read() {
      const v = id => root.querySelector(id)?.value.trim() || '', num = (id, max) => Math.max(0, Math.min(max, Math.round(+v(id) || 0)));
      const ageB = root.querySelector('#ld-ages .on')?.dataset.ages || '18+', ages = ageB === 'other' ? v('#ld-ageo').slice(0, 20) : ageB;
      const entryFee = num('#ld-fee', 1000), agentFee = num('#ld-afee', 1000), how = root.querySelector('#ld-how .on')?.dataset.how || 'door', to = v('#ld-payto');
      if ((entryFee || agentFee) && how !== 'door' && to.length < 2) return { error: `Add your ${PAY_HOW[how]} so teams know where to send the money.` };
      const rules = {};
      LG_RULES.forEach(x => { const b = root.querySelector(`[data-rule="${x.k}"] .on`); if (!b) return; let val = b.dataset.v;
        if (val === 'other') val = num('#ld-' + x.k + 'o', 90); else if (typeof x.o[0][0] === 'number') val = +val;
        if (x.b && sportNow() !== 'Basketball') return; if (val) rules[x.k] = val });
      const text = v('#ld-text').slice(0, 1500); if (text) rules.text = text;
      const info = { ages, days: [...root.querySelectorAll('#ld-days .on')].map(b => +b.dataset.day), from: v('#ld-from'), to: v('#ld-to'), venue: v('#ld-venue').slice(0, 100), address: v('#ld-addr').slice(0, 160),
        roster: num('#ld-roster', 30), agents: root.querySelector('#ld-agents').checked, agentFee, contact: v('#ld-contact').slice(0, 60), rules };
      if (root.querySelector('#ld-games')) { info.games = num('#ld-games', 40); info.playoffs = v('#ld-po') === '1' }
      if (Number.isFinite(geo.lat) && Number.isFinite(geo.lng)) { info.venueLat = geo.lat; info.venueLng = geo.lng }
      if (entryFee || agentFee) info.pay = how === 'door' && !to ? { how } : { how, to };
      if (l.info?.spotsAt) info.spotsAt = l.info.spotsAt;
      return { info, entryFee, prize: v('#ld-prize').slice(0, 80), maxTeams: Math.max((l.teamIds || []).length, +v('#ld-max') || 8) };
    }
  };
}
function editLeagueDetails(id) {
  const l = S.leagueCache[id]; if (!l || l.organizerUid !== S.uid) return;
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div style="min-width:0"><div class="label">${esc(l.name)}</div><h2>League details</h2></div></div><form id="ldf">${detailsFormHTML(l, l.type)}<p id="lderr" class="auth-err" hidden></p><div class="pg-foot"><div class="pg-sum"></div><button class="btn btn-primary" id="ldgo">Save</button></div></form>`, 'postgame');
  const w = wireDetails($('#ldf'), l.sport, l);
  $('#ldf').onsubmit = async e => {
    e.preventDefault(); const r = w.read(), err = $('#lderr'); if (r.error) { err.textContent = r.error; err.hidden = false; return }
    if (l.type === 'tournament' && ![4, 8, 16, 32, 64].includes(r.maxTeams)) r.maxTeams = 64;
    $('#ldgo').disabled = true;
    try { await updateDoc(doc(db, 'leagues', id), { info: r.info, entryFee: r.entryFee, prize: r.prize, maxTeams: r.maxTeams }); closeSheet(); toast('Saved.') }
    catch (x) { console.error(x); err.textContent = 'Couldn’t save. Check the details and try again.'; err.hidden = false; $('#ldgo').disabled = false }
  };
}
// The flyer card on the league page.
function leagueInfoHTML(l, org) {
  const i = l.info; if (!i && !org) return '';
  if (!i) return l.division === 'adult' ? `<section class="card ld-empty"><b>Add the league details</b><p class="muted">Game days and times, where, the cost and where to pay, free agents and the rules, like a flyer.</p><button class="btn btn-primary btn-sm" onclick="editLeagueDetails('${l.id}')">Add details</button></section>` : '';
  const n = (l.teamIds || []).length, left = l.maxTeams && l.maxTeams < 64 ? l.maxTeams - n : 0, link = payLink(i.pay), rules = ruleText(i.rules, l.sport);
  const agent = S.myAgent?.[l.id], fee = l.entryFee || 0, af = i.agentFee || 0;
  const lines = [l.maxTeams && l.maxTeams < 64 ? `${l.maxTeams} team limit` : '', i.roster ? `${i.roster} players max` : '', i.games ? `${i.games}-game season${i.playoffs ? ' + playoffs' : ''}` : i.playoffs && l.type !== 'tournament' ? 'Playoffs' : '', l.prize || ''].filter(Boolean);
  return `<section class="card ld-card ${sportCls(l.sport)}">
    <div class="ld-top"><div><b>AGES ${esc(i.ages || 'ALL')}</b>${i.agents ? '<small>No team? No problem. Sign up as a free agent and get placed on a team.</small>' : ''}</div><div><b>${esc(l.format.replace('v', '-ON-'))} PLAY</b><small>${lines.map(esc).join(' · ')}</small></div></div>
    <div class="ld-trio"><div><span>Game times</span><b>${esc(lgTimes(i) || 'TBA')}</b></div><div><span>Game days</span><b>${esc(lgDays(i) || 'TBA')}</b></div><div><span>Start date</span><b>${esc(toDate(l.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</b></div></div>
    ${i.venue || i.address ? `<div class="pf-row"><span class="pf-ic">⌖</span><span><b>${esc(i.venue || '')}</b>${i.address ? `<br>${esc(i.address)}` : ''}<br><a class="link" href="${dirLink(i.venueLat, i.venueLng, i.venue, i.address || i.venue)}" target="_blank" rel="noopener">Directions ↗</a></span></div>` : ''}
    <div class="ld-cost"><div><span>Per team</span><b>${fee ? money(fee) : 'Free'}</b></div>${i.agents ? `<div><span>Free agent</span><b>${af ? money(af) : 'Free'}</b></div>` : ''}${left > 0 ? `<div><span>Spots left</span><b>${left} team${left === 1 ? '' : 's'}</b></div>` : l.maxTeams < 64 && l.maxTeams ? '<div><span>Spots left</span><b>Full</b></div>' : ''}</div>
    ${(fee || af) && i.pay ? `<div class="run-pay"><div class="label">Where to pay</div><b>${esc(PAY_HOW[i.pay.how] || '')}</b>${i.pay.to ? `<span class="run-to">${esc(i.pay.to)}</span>` : ''}<div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">${link ? `<a class="btn btn-primary btn-sm" href="${esc(link)}" target="_blank" rel="noopener">Pay with ${esc(PAY_HOW[i.pay.how])} ↗</a>` : ''}${i.pay.to && i.pay.how !== 'door' ? `<button class="btn btn-ghost btn-sm" onclick="copyText(${esc(JSON.stringify(i.pay.to))})">Copy</button>` : ''}</div><p class="muted run-safe">Money goes straight to the organizer. NextMatch doesn’t handle it or give refunds.</p></div>` : ''}
    ${rules.length || i.rules?.text ? `<div class="ld-rules"><div class="label">Rules</div>${rules.map(([k, v]) => `<div class="ld-r"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}${i.rules?.text ? `<p class="ld-own">${esc(i.rules.text)}</p>` : ''}</div>` : ''}
    <p class="ld-foot">${i.agents ? 'Teams or free agents welcome' : 'Teams welcome'}${i.contact ? ` · Questions: <b>${esc(i.contact)}</b>` : ''}</p>
    <div class="row" style="gap:8px;flex-wrap:wrap">
      ${!org && i.agents && !(l.players || []).includes(S.uid) ? (agent ? `<span class="pill-note">✓ You’re signed up as a free agent</span><button class="btn btn-ghost btn-sm" onclick="leaveAgent('${l.id}')">Take me off</button>` : `<button class="btn btn-primary btn-sm" onclick="joinAgent('${l.id}')">Sign up as a free agent${af ? ' · ' + money(af) : ''}</button>`) : ''}
      ${org ? `<button class="btn btn-ghost btn-sm" onclick="editLeagueDetails('${l.id}')">Edit details</button><button class="btn btn-ghost btn-sm" onclick="spotsOpen('${l.id}')">📣 Tell players there are spots open</button>` : ''}
    </div>
    ${org && i.agents ? `<div class="label" style="margin-top:14px">Free agents · ${(S.leagueAgents?.[l.id] || []).length}</div>${(S.leagueAgents?.[l.id] || []).map(a => `<div class="team-row">${avatar(a.name, '', photoOf(a.id))}<div style="min-width:0"><strong>${esc(a.name)}</strong><small>${a.note ? esc(a.note) : 'Wants a team'}</small></div><span style="display:flex;gap:6px"><button class="btn btn-sm btn-ghost" onclick="openProfile('${a.id}')">Profile</button><button class="btn btn-sm btn-ghost" onclick="removeAgent('${l.id}','${a.id}')">Placed</button></span></div>`).join('') || '<p class="muted" style="font-size:13px;margin-top:6px">No free agents yet.</p>'}` : ''}
  </section>`;
}
async function joinAgent(id) {
  const l = S.leagueCache[id]; if (!l) return;
  const note = prompt('Anything the organizer should know? (position, height, experience). Optional.', '') ?? null; if (note === null) return;
  try { await setDoc(doc(db, 'leagues', id, 'agents', S.uid), { name: myName().slice(0, 40), note: note.trim().slice(0, 200), at: serverTimestamp() }); (S.myAgent ??= {})[id] = true; render(); toast(l.info?.agentFee ? `You’re signed up. Send ${money(l.info.agentFee)} to the organizer to hold your spot.` : 'You’re signed up. The organizer will place you on a team.') }
  catch (e) { console.error(e); toast('Couldn’t sign you up. Try again.') }
}
async function leaveAgent(id) { try { await deleteDoc(doc(db, 'leagues', id, 'agents', S.uid)); delete S.myAgent?.[id]; render(); toast('Taken off the free agent list.') } catch (e) { console.error(e); toast('Couldn’t change it. Try again.') } }
async function removeAgent(id, uid) { try { await deleteDoc(doc(db, 'leagues', id, 'agents', uid)); toast('Taken off the list.') } catch (e) { console.error(e); toast('Couldn’t change it. Try again.') } }
async function spotsOpen(id) {
  const l = S.leagueCache[id]; if (!l?.info) return; const last = l.info.spotsAt ? toDate(l.info.spotsAt) : 0;
  if (last && Date.now() - last < 3 * 864e5) return toast(`You can send this once every 3 days. Next one ${new Date(+last + 3 * 864e5).toLocaleDateString('en-US', { weekday: 'long' })}.`);
  if (!confirm(`Send an alert to players in ${l.city.split(',')[0]} who play ${l.sport.toLowerCase()} that ${l.name} has spots open?`)) return;
  try { await updateDoc(doc(db, 'leagues', id), { 'info.spotsAt': serverTimestamp() }); toast('Sent. Players in your city get the alert.') } catch (e) { console.error(e); toast('Couldn’t send it. Try again.') }
}

function tourMoneyHTML(l, org) {
  const teams = l.teamIds || [], paid = l.paid || {}, nPaid = teams.filter(t => paid[t]).length, mine = teams.filter(t => myTeamIds().has(t));
  return `<section class="card tour-money"><div class="tm-row"><div><span class="label">Entry fee</span><b>${feeText(l)}</b></div><div><span class="label">Prize</span><b>${esc(l.prize || 'Bragging rights')}</b></div><div><span class="label">Teams</span><b>${teams.length}${l.maxTeams && l.maxTeams < 64 ? ' / ' + l.maxTeams : ''}</b></div></div>
  ${l.entryFee > 0 ? `<p class="muted" style="font-size:13px;margin-top:10px">Paid to ${esc(l.organizerName)}${l.info?.pay ? ' with ' + esc(PAY_HOW[l.info.pay.how] || '') + (l.info.pay.to && l.info.pay.how !== 'door' ? ' (' + esc(l.info.pay.to) + ')' : '') : ' in person, Cash App or Venmo'}.${org ? ' Teams can see if you’ve marked them paid.' : ''}</p>
  ${mine.map(t => `<div class="pill-note tm-me ${paid[t] ? 'ok' : ''}">${esc(l.teamNames?.[t] || 'Your team')}: ${paid[t] ? '✓ Paid' : 'Not paid yet'}</div>`).join('')}
  ${org ? `<div class="label" style="margin-top:14px">Who has paid · ${nPaid} of ${teams.length} · ${money(nPaid * l.entryFee)} collected</div>${teams.map(t => `<div class="team-row">${avatar(l.teamNames?.[t] || 'T')}<div style="min-width:0"><strong>${esc(l.teamNames?.[t] || 'Team')}</strong><small>${paid[t] ? 'Paid ' + money(l.entryFee) : 'Not paid yet'}</small></div><button class="btn btn-sm ${paid[t] ? 'btn-ghost' : 'btn-primary'}" onclick="togglePaid('${l.id}','${t}')">${paid[t] ? '✓ Paid' : 'Mark paid'}</button></div>`).join('') || '<p class="muted" style="font-size:13px;margin-top:6px">No teams yet.</p>'}` : ''}` : ''}</section>`;
}

/* ================= Today ================= */
// Title tracker on your player card: where you are between your title and the next one, how many points to go,
// and the whole ladder of titles (done ones ticked, yours highlighted).
function titleTracker(rp, t, pct) {
  let lvl = 0; TIERS.forEach((x, j) => { if (rp >= x[1]) lvl = j }); const cur = TIERS[lvl], nx = TIERS[lvl + 1];
  const msg = nx ? `<b>${(nx[1] - rp).toLocaleString()}</b> points to <b>${nx[0]}</b>` : '<b>Top title reached.</b> You’re a Legend.';
  return `<div class="tt">${t.world ? '<div class="tt-best tt-world">Best in the World: you’re the #1 player on NextMatch</div>' : t.best ? `<div class="tt-best">Best in ${esc(myCity().split(',')[0])}: you’re #1 in the city</div>` : ''}
  <div class="tt-ends"><span>${cur[0]}</span><span>${nx ? `${nx[0]} · ${nx[1].toLocaleString()}` : 'Max'}</span></div>
  <div class="tt-bar" role="progressbar" aria-valuemin="${cur[1]}" aria-valuemax="${nx ? nx[1] : rp}" aria-valuenow="${rp}" aria-label="Points toward ${nx ? nx[0] : 'the top title'}"><i style="width:${pct}%"></i></div>
  <p class="tt-msg">${msg}${nx ? ` <span>· ${pct}% there</span>` : ''}</p>
  <ol class="tt-ladder">${TIERS.map((x, j) => `<li class="${j < lvl ? 'done' : j === lvl ? 'now' : ''}"><i>${j < lvl ? '✓' : j === lvl ? '★' : ''}</i><span>${x[0]}</span><small>${x[1] ? (x[1] >= 1000 ? x[1] / 1000 + 'k' : x[1]) : '0'}</small></li>`).join('')}</ol>
  <p class="muted tt-foot">Win confirmed games to earn points: ${WIN_POINTS} for a win plus 1 for every point you score.</p></div>`;
}
function seasonCard() {
  const rp = S.me.rp || 0, t = tierOf(rp, S.uid), pct = t.next ? Math.round((rp - t.min) / (t.next[1] - t.min) * 100) : 100, games = (S.me.wins || 0) + (S.me.losses || 0);
  const metal = t.world ? 'world' : t.best ? 'best' : t.name.toLowerCase().replace(/[^a-z]/g, '');
  return `<section class="card season metal m-${metal}"><div class="season-top"><div><div class="label">${SEASON.label} · ${esc(myCity())}</div><div class="big" style="margin-top:8px">${rp.toLocaleString()}<small>player points</small></div></div><span class="tier">★ ${t.name}</span></div>${titleTracker(rp, t, pct)}<div class="kv"><div><b>${S.me.wins || 0}–${S.me.losses || 0}</b><span>Record</span></div><div><b>${S.players.length ? '#' + (S.players.filter(p => (p.rp || 0) > rp).length + 1) : '—'}</b><span>City rank</span></div><div><b>${statsFor(S.me, 'season').rp.toLocaleString()}</b><span>Season pts</span></div></div></section>`;
}
function weekCard() {
  const wk = weekKey(), thisWeek = S.workouts.filter(w => w.week === wk), dow = (new Date().getDay() + 6) % 7;
  const active = new Set(thisWeek.map(w => (toDate(w.at).getDay() + 6) % 7));
  S.posts.filter(p => p.uid === S.uid && p.kind === 'Training' && weekKey(toDate(p.createdAt)) === wk).forEach(p => active.add((toDate(p.createdAt).getDay() + 6) % 7));
  return `<section class="card"><div class="season-top"><div><div class="label">This week</div><h2 style="margin-top:6px">${active.size} active day${active.size === 1 ? '' : 's'}</h2></div><div style="text-align:right"><div class="big" style="font-size:34px">${fpTotal()}</div><span class="label">Fitness pts</span></div></div><div class="week">${'MTWTFSS'.split('').map((d, i) => `<div class="${active.has(i) ? 'done' : ''} ${i === dow ? 'today' : ''}"><i>${active.has(i) ? '✓' : ''}</i>${d}</div>`).join('')}</div>${WEEKLY.map(w => { const d = thisWeek.some(x => x.challenge === w.id); return `<div class="wc"><div><b>${w.t}</b><small>${w.d} · +${w.fp} FP</small></div><button class="btn btn-sm ${d ? 'btn-ghost' : 'btn-primary'}" ${d ? 'disabled' : ''} onclick="doWorkout('${w.id}')">${d ? '✓ Done' : 'Complete'}</button></div>` }).join('')}</section>`;
}
function actionItems() {
  const items = [];
  S.myGames.forEach(g => {
    if (needsMyConfirm(g)) items.push(`<button class="todo warn" onclick="openGame('${g.id}')"><b>Confirm the score</b><span>${esc(nameOf(g.report.by))} reported ${g.report.home}–${g.report.away} for ${esc(gameTitle(g))}</span><em>Review →</em></button>`);
    else if (['open', 'disputed'].includes(g.status) && started(g) && g.home.length && g.away.length && Date.now() - toDate(g.when) < 7 * 864e5) items.push(`<button class="todo" onclick="openGame('${g.id}')"><b>${g.status === 'disputed' ? 'Re-report the score' : 'How did it go?'}</b><span>Report the final score for ${esc(gameTitle(g))}</span><em>Report →</em></button>`);
  });
  S.myTeams.filter(t => t.captainUid === S.uid && t.pending).forEach(t => items.push(`<button class="todo" onclick="openTeam('${t.id}')"><b>Join requests</b><span>${esc(t.name)}</span><em>Review →</em></button>`));
  return items.length ? `<div class="sec" style="margin-top:0"><h2>TO-DO Basket</h2><span class="label">${items.length} to do</span></div><div class="todos">${items.join('')}</div>` : '';
}
function challengesCard() {
  const list = myChallenges();
  return `<div class="sec"><h2>Challenges for you</h2>${list.length ? `<span class="label">${list.length} waiting</span>` : ''}</div>${list.length ? `<div class="games">${list.map(g => { const w = toDate(g.when); return `<div class="game chal ${sportCls(g.sport)}"><div class="fmt">${esc(g.format)}<small>${sportTag(g.sport)}</small></div><div style="min-width:0"><h3>${esc(g.homeTeamName || g.hostName)}</h3><div class="sub" style="color:var(--sport);font-weight:700">challenged ${g.challengedUid === S.uid ? 'you' : esc(g.awayTeamName)}${modeFull(g) ? ' · ' + esc(modeFull(g).name) : ''}</div><div class="sub">${dayLabel(w)}, ${timeOf(w)} · ${esc(g.venue)}</div></div><div class="row"><button class="btn btn-primary btn-sm" onclick="acceptChallenge('${g.id}')">Accept</button><button class="btn btn-ghost btn-sm" onclick="declineChallenge('${g.id}')">Decline</button><button class="link" onclick="openGame('${g.id}')">Details</button></div></div>` }).join('')}</div>` : '<div class="empty">No challenges right now. Open a player’s profile and tap ⚔ Challenge to call someone out.</div>'}`;
}
// Quick challenge on Today: challenge one player (pick them from search), or post an open match anyone can join.
function quickCard() {
  return `<div class="sec"><h2>Quick challenge</h2><button class="link" onclick="go('play',{play:'games'})">Find a game →</button></div><div class="qc-grid">${qcOptions()}</div>`;
}
function qcOptions() {
  const opt = (icon, title, text, action) => `<button class="qc-opt" onclick="${action}"><span class="qc-ic">${ic(icon)}</span><span><b>${title}</b><small>${text}</small></span><em>›</em></button>`;
  return opt('me', 'Challenge a player', 'Search for someone and send them a challenge', "closeSheet();openSearch('players','challenge')") + opt('users', 'Open match', `Post a game anyone in ${esc(myCity().split(',')[0])} can join`, 'closeSheet();postGame()');
}
// Right column on computers: your friends (with Challenge) and your invite code.
function railFriends() {
  const f = myFriends().slice(0, 6);
  return `<section class="card rail-card"><div class="sec" style="margin:0 0 6px"><h2 style="font-size:20px">Friends</h2><button class="link" onclick="openFriends()">All →</button></div>${f.map(u => `<div class="fr-row"><button class="fr-who" onclick="openProfile('${u}')"><span class="av-wrap">${avatar(nameOf(u), 'sm', photoOf(u))}${isOnline(u) ? '<i class="online"></i>' : ''}</span><span><b>${esc(nameOf(u))}</b><small>${isOnline(u) ? 'Active now' : esc((S.users[u]?.city || '').split(',')[0])}</small></span></button><button class="btn btn-ghost btn-sm" onclick="postGame('${esc(nameOf(u)).replace(/'/g, '&#39;')}','','','${u}',{format:'1v1'})">Challenge</button></div>`).join('') || '<p class="muted" style="font-size:13px">Add friends to challenge them from here.</p>'}</section>
  <section class="card rail-card"><b>Get 6 months free</b><p class="muted" style="font-size:13px;margin:4px 0 10px">Invite people. When ${INVITE_GOAL} start a paid plan, yours is free.</p><button class="btn btn-primary btn-sm" onclick="openInvite()">Get my invite code</button></section>`;
}
function today() {
  const now = new Date(), hr = now.getHours(), hi = hr < 12 ? 'Morning' : hr < 17 ? 'Afternoon' : 'Evening';
  const next = S.myGames.filter(g => g.status === 'open' && toDate(g.when) > new Date(Date.now() - 2 * 36e5)).sort((a, b) => toDate(a.when) - toDate(b.when))[0];
  // Only games you can still join today: not started, not finished or cancelled, a spot left, and not a challenge held for someone else.
  const openSpot = g => (g.home?.length || 0) < size(g) || (g.away?.length || 0) < size(g);
  const heldForOther = g => g.challengedUid && !(g.away || []).length && g.challengedUid !== S.uid && g.hostUid !== S.uid;
  const todays = S.games.filter(g => ok(g.hostUid) && dayLabel(toDate(g.when)) === 'Today' && g.status === 'open' && !started(g) && openSpot(g) && !heldForOther(g));
  let ticket;
  if (next) { const w = toDate(next.when); ticket = `<section class="ticket ${sportCls(next.sport)}" aria-label="Your next game"><div class="main"><div class="label">Next up · ${esc(next.format)} ${esc(next.sport)}</div><h2>${esc(gameTitle(next))}</h2><div class="meta"><span>◷ ${dayLabel(w)}, ${timeOf(w)}</span><span>⌖ ${esc(next.venue)}</span><span>${next.players.length} in</span>${wxLine(next, true)}</div>${liveOf(next) ? `<div class="tk-live"><span class="live-tag">Live</span> ${liveOf(next).h}–${liveOf(next).a}</div>` : ''}<div class="row"><button class="btn btn-primary btn-sm" onclick="startGame('${next.id}')">${ic('whistle', false, 'width="16" height="16"')} Open scoreboard</button><a class="btn btn-ghost btn-sm" href="${mapsLink(next)}" target="_blank" rel="noopener">Directions ↗</a><button class="btn btn-ghost btn-sm" onclick="openGame('${next.id}')">Details</button></div></div><div class="stub cd" data-when="${w.getTime()}" aria-label="Time until tip-off">${cdHTML(w.getTime())}</div></section>` }
  else ticket = `<section class="ticket"><div class="main"><div class="label">Next up</div><h2>No game on your <em>calendar.</em></h2><div class="meta"><span>Join a game below or post your own and see who shows up.</span></div><div class="row"><button class="btn btn-primary btn-sm" onclick="postGame()">＋ Post a game</button><button class="btn btn-ghost btn-sm" onclick="go('play',{play:'games'})">Browse games</button></div></div><div class="stub"><b style="font-family:var(--display)">0</b><small>Games booked</small></div></section>`;
  return `<div class="cols two"><div style="min-width:0"><div class="greet"><div><div class="label">${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}${FEATURES.winter ? '<span class="winter-pill">❄ Winter Season</span>' : ''}</div><h1 style="margin-top:6px">${hi}, <span>${esc(first())}.</span></h1></div></div>${roleOf() === 'player' ? `<div style="margin-bottom:18px">${ticket}</div><div style="margin-bottom:22px">${seasonCard()}${roleOf() === 'player' ? walletBtn('card') : ''}</div>${potwCard()}${pgCard()}${hereCard()}${actionItems()}${challengesCard()}` : `${potwCard()}${hereCard()}<section class="card role-banner">${isScout() ? `<div><b>Scouting ${esc(myCity().split(',')[0])}</b><small>Open any player to see their scout report, or check your watch list.</small></div><button class="btn btn-primary btn-sm" onclick="openWatchlist()">Watch list</button>` : `<div><b>Want to play?</b><small>Switch to a player account to join games, challenge people and earn points.</small></div><button class="btn btn-primary btn-sm" onclick="openPlans()">Become a player</button>`}</section>`}
  ${roleOf() === 'player' ? quickCard() : ''}
  <div class="sec"><h2>Today in ${esc(myCity())}</h2><button class="link" onclick="go('play',{play:'games'})">All games →</button></div>${!S.loaded.games ? '<div class="loading">Loading games…</div>' : `<div class="games">${todays.map(gameRow).join('') || '<div class="empty">No open games left today. Post one and see who shows up.</div>'}</div>`}
  ${rankChart()}
  ${window.innerWidth < 960 && FEATURES.workouts ? `<div style="display:grid;gap:18px;margin-top:22px">${weekCard()}</div>` : ''}
  </div><aside class="rail">${FEATURES.workouts ? weekCard() : ''}${railFriends()}</aside></div>`;
}

// Rank number in an old-English style: gold for 1st, silver for 2nd, bronze for the rest. With a profile
// picture, the number sits on the photo's top-left corner, half outside it. Used on Today and in Play → Rankings.
function rankBadge(i, photo) {
  if (i === null) return '<span class="rk-n"><b class="none">—</b></span>';
  const medal = i === 0 ? 'gold' : i === 1 ? 'silver' : 'bronze';
  return photo ? `<span class="rk-n rk-ph ${medal}"><img src="${esc(photo)}" alt="" loading="lazy"><b>${i + 1}</b></span>` : `<span class="rk-n ${medal}"><b>${i + 1}</b></span>`;
}
/* Front-page ranking chart: top players in your city by player points, with your spot. */
function rankChart() {
  if (!S.loaded.players) return `<div class="sec"><h2>${esc(myCity())} rankings</h2></div><div class="loading">Loading rankings…</div>`;
  const all = S.players.filter(p => ok(p.id) && roleOf(p) === 'player').sort((a, b) => (b.rp || 0) - (a.rp || 0) || a.name.localeCompare(b.name));
  if (!all.length) return '';
  const list = all.slice(0, 100), myRank = all.findIndex(p => p.id === S.uid);
  // Each player is a rounded pill. The box shows five at a time and scrolls. Your own pill sticks to the
  // bottom (the 5th spot) until you scroll down to where you really are, so you always see your number.
  const row = (p, i) => {
    const pts = p.rp || 0, me = p.id === S.uid, tip = `#${i + 1} · ${p.name} · ${pts.toLocaleString()} player points · ${p.wins || 0}–${p.losses || 0} · ${tierOf(pts, p.id).name}`;
    return `<li class="${me ? 'rk-me' : ''}" data-k="r${p.id}"><button class="pill-row rk-pill ${me ? 'me' : ''}" onclick="openProfile('${p.id}')" aria-label="${esc(tip)}. Open profile.">${rankBadge(i, photoOf(p.id) || p.photo)}<span class="rk-name">${esc(p.name)}${pgTicket(p)}${me ? ' <em>You</em>' : ''}<small>${p.wins || 0}–${p.losses || 0} · ${tierOf(pts, p.id).name}</small></span><span class="rk-val">${pts.toLocaleString()}<small>pts</small></span></button></li>`;
  };
  const extra = myRank >= list.length ? row(all[myRank], myRank) : '';
  return `<div class="sec"><h2>${esc(myCity())} rankings <small class="sec-sub">All-time</small></h2><button class="link" onclick="S.rankScope='city';S.rankPeriod='all';S.rankSport='all';go('play',{play:'players'})">Full list →</button></div><section class="rankpills" aria-label="Top players in ${esc(myCity())} by player points"><ol class="rk-scroll">${list.map(row).join('')}${extra}</ol><p class="muted rk-foot">${myRank >= 0 ? `You’re <b>#${myRank + 1}</b> of ${all.length} in ${esc(myCity())}. ` : ''}Scroll to see more players.</p></section>`;
}

/* ================= Play ================= */
function play() {
  const segs = [['games', 'Games'], ['tours', 'Tournaments'], ['players', 'Rankings'], ['leagues', 'Leagues'], ['teams', 'Teams']];
  if (!segs.some(x => x[0] === S.play)) S.play = 'games';
  const btn = S.play === 'tours' ? '<button class="btn btn-primary" onclick="createLeague(\'tournament\')">＋ Tournament</button>' : S.play === 'teams' ? '<button class="btn btn-primary" onclick="createTeam()">＋ Team</button>' : S.play === 'leagues' ? '<button class="btn btn-primary" onclick="createLeague()">＋ League</button>' : '<button class="btn btn-primary" onclick="postGame()">＋ Post a game</button>';
  return `<div class="greet"><div><div class="label">${esc(myCity())} · ${SEASON.label}</div><h1 style="margin-top:6px">Play</h1></div>${btn}</div><div class="seg" role="tablist">${segs.map(([k, l]) => `<button role="tab" aria-selected="${S.play === k}" class="${S.play === k ? 'on' : ''}" onclick="S.play='${k}';render()">${l}</button>`).join('')}</div>${{ games: playGames, tours: playTournaments, teams: playTeams, players: playPlayers, leagues: playLeagues }[S.play]()}`;
}
function playGames() {
  if (!S.loaded.games) return '<div class="loading">Loading games…</div>';
  const fm = S.sport === 'All' ? ['1v1', '2v2', '3v3', '4v4', '5v5', '6v6', '7v7'] : FORMATS[S.sport];
  const list = S.games.filter(g => ok(g.hostUid) && toDate(g.when) >= startOfDay() && (S.sport === 'All' || g.sport === S.sport) && (S.fmt === 'All' || g.format === S.fmt));
  const groups = {}; list.forEach(g => (groups[dayLabel(toDate(g.when))] ??= []).push(g));
  const runs = upcomingRuns().filter(r => S.sport === 'All' || r.sport === S.sport);
  return `${runsSection(runs)}<div class="toolbar"><div class="chips">${['All', ...SPORTS].map(s => `<button class="chip ${S.sport === s ? 'on' : ''}" onclick="S.sport='${s}';S.fmt='All';render()">${s !== 'All' ? `<span class="dot ${sportCls(s)}"></span>` : ''}${s}</button>`).join('')}</div><select aria-label="Game size" onchange="S.fmt=this.value;render()"><option value="All">Any size</option>${fm.map(f => `<option ${S.fmt === f ? 'selected' : ''}>${f}</option>`).join('')}</select></div><div class="games">${Object.entries(groups).map(([d, gs]) => `<div class="day-label">${d}</div>${gs.map(gameRow).join('')}`).join('') || `<div class="empty">No upcoming games in ${esc(myCity())}${S.sport !== 'All' || S.fmt !== 'All' ? ' that match' : ''}. Post the first one.</div>`}</div>
  <button class="card" style="width:100%;text-align:left;margin-top:16px;display:flex;gap:14px;align-items:center" onclick="startGame()"><span style="width:48px;height:48px;border-radius:12px;display:grid;place-items:center;background:var(--surface-2);color:var(--brand)">${ic('whistle', false, 'width="24" height="24"')}</span><span style="flex:1"><b style="display:block">Practice scoreboard</b><small class="muted">Try the clock and scoring without a game.</small></span><span class="link">Open →</span></button>`;
}
function teamRow(t) { const m = myTeamIds().has(t.id); return `<button class="lb-row ${sportCls(t.sport)}" onclick="openTeam('${t.id}')">${avatar(t.name, 'sm')}<span style="min-width:0"><strong>${esc(t.name)}${m ? ' · Your team' : ''}</strong><small>${t.youth ? 'Youth ' + esc(t.ageGroup || '') + ' · ' : ''}${esc(t.sport === 'Football' ? 'Tackle football' : t.sport)} · ${t.youth ? t.members.length + ' coach' + (t.members.length === 1 ? '' : 'es') : t.members.length + ' player' + (t.members.length === 1 ? '' : 's')} · ${tierOf(t.rp || 0).name}</small></span><span class="pts">${(t.rp || 0).toLocaleString()}<small>${t.wins || 0}–${t.losses || 0}</small></span></button>` }
function playTeams() {
  if (!S.loaded.teams) return '<div class="loading">Loading teams…</div>';
  const others = S.teams.filter(t => !myTeamIds().has(t.id) && ok(t.captainUid)).sort((a, b) => (b.rp || 0) - (a.rp || 0));
  return `${S.myTeams.length ? `<div class="label" style="margin-bottom:8px">Your teams</div><div class="lb" style="margin-bottom:20px">${S.myTeams.map(teamRow).join('')}</div>` : ''}<div class="label" style="margin-bottom:8px">Teams in ${esc(myCity())}</div><div class="lb">${others.map(teamRow).join('') || '<div class="empty" style="border:0">No other teams here yet. Start one and invite your crew.</div>'}</div>`;
}
// Rankings: my city or the whole world, this season or all-time.
function worldList(period) {
  if (!worldSubs[period]) {
    const q = period === 'season' ? query(collection(db, 'users'), where('seasonKey', '==', SEASON.key), orderBy('seasonRp', 'desc'), limit(100)) : query(collection(db, 'users'), orderBy('rp', 'desc'), limit(100));
    worldSubs[period] = onSnapshot(q, snap => { S.world[period] = snap.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('world rankings'));
  }
  return S.world[period];
}
function playPlayers() {
  const scope = S.rankScope, period = S.rankPeriod, md = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const mine = myLeagues(), inLeague = scope.startsWith('league:');
  const leaguePick = mine.length ? `<select class="rank-league" aria-label="Season or tournament" onchange="S.rankScope=this.value||'city';render()"><option value="">My seasons & tournaments…</option>${mine.map(l => `<option value="league:${l.id}" ${scope === 'league:' + l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : '';
  const filters = `<div class="rank-filters"><div class="seg seg-sm" role="group" aria-label="Where">${[['city', '⌖ ' + myCity()], ['world', 'World']].map(([k, l]) => `<button class="${scope === k ? 'on' : ''}" aria-pressed="${scope === k}" onclick="S.rankScope='${k}';render()">${esc(l)}</button>`).join('')}</div>${inLeague ? '' : `<div class="seg seg-sm" role="group" aria-label="Sport">${[['all', 'Both sports'], ['Basketball', '🏀 Basketball'], ['Flag football', '🏈 Flag football']].map(([k, l]) => `<button class="${S.rankSport === k ? 'on' : ''}" aria-pressed="${S.rankSport === k}" onclick="S.rankSport='${k}';render()">${l}</button>`).join('')}</div><div class="seg seg-sm" role="group" aria-label="When">${[['all', 'All-time'], ['season', SEASON.label]].map(([k, l]) => `<button class="${period === k ? 'on' : ''}" aria-pressed="${period === k}" onclick="S.rankPeriod='${k}';render()">${l}</button>`).join('')}</div>`}${leaguePick}</div>`;
  if (inLeague) { const l = S.leagueCache[scope.slice(7)]; return filters + (l ? leadersHTML(l, 100) + `<p class="muted" style="font-size:13px;margin-top:12px">Player points from games in ${esc(l.name)} only: 100 for a win plus 1 for every point scored. <button class="link" onclick="openLeague('${l.id}')">Open ${l.type} →</button></p>` : '<div class="loading">Loading…</div>') }
  const src = scope === 'city' ? (S.loaded.players ? S.players : null) : worldList(period);
  if (!src) return filters + '<div class="loading">Loading rankings…</div>';
  const sport = S.rankSport || 'all', plays = p => sport === 'all' || (p.sports || []).includes(sport) || statsFor(p, 'all', sport).rp > 0;
  const rows = src.filter(p => ok(p.id) && roleOf(p) === 'player' && plays(p)).map(p => ({ p, s: statsFor(p, period, sport) })).filter(x => scope === 'city' || x.s.rp > 0 || x.p.id === S.uid)
    .sort((a, b) => b.s.rp - a.s.rp || a.p.name.localeCompare(b.p.name));
  const row = ({ p, s }, i) => `<button class="lb-row pill-row ${p.id === S.uid ? 'me' : ''}" onclick="openProfile('${p.id}')">${rankBadge(i, photoOf(p.id) || p.photo)}<span style="min-width:0"><strong>${esc(p.name)}${pgTicket(p.id === S.uid ? S.me : p)}${p.id === S.uid ? ' · You' : ''}</strong><small>${scope === 'world' ? esc(p.city || '') + ' · ' : ''}${tierOf(p.rp || 0, p.id).name}</small></span><span class="pts">${s.rp.toLocaleString()}<small>${s.w}–${s.l}</small></span></button>`;
  const myIdx = rows.findIndex(x => x.p.id === S.uid), meIn = myIdx >= 0 && myIdx < 100, me = myIdx >= 0 ? rows[myIdx] : { p: { ...S.me, id: S.uid }, s: statsFor(S.me, period, sport) };
  const extra = !meIn ? row(me, myIdx >= 0 ? myIdx : null) : '';
  const note = period === 'season' ? `${SEASON.label} runs ${md(SEASON.start)} – ${md(new Date(SEASON.end - 864e5))}. Season points start over ${md(SEASON.end)}.` : 'All points since joining.';
  const where = (sport === 'all' ? '' : `in ${sport.toLowerCase()} `) + (scope === 'city' ? `in ${esc(myCity())}` : `worldwide${rows.length >= 100 ? ' (top 100)' : ''}`);
  return `${filters}<div class="lb lb-pills">${rows.slice(0, 100).map(row).join('') || `<div class="empty" style="border:0">No one has ${period === 'season' ? 'earned points this season' : 'earned points'} yet. Win a confirmed game to get on the board.</div>`}${extra}</div><p class="muted" style="font-size:13px;margin-top:12px">${rows.length} player${rows.length === 1 ? '' : 's'} ${where}, ranked by player points. ${note}${!meIn && scope === 'world' ? ' You’re not in the top 100 yet.' : ''}</p>`;
}
function playTours() {
  const interested = new Set(S.me.tournamentInterest || []);
  return TOURNAMENTS.map(t => `<section class="card tour ${sportCls(t.sport)}" style="margin-bottom:14px"><div class="art-box">${art(t.art)}</div><div class="body"><span class="sportbar"><span class="dot"></span>${t.sport} · ${t.format}</span><h2>${t.name}</h2><p class="muted" style="font-size:13px">${t.when} · ${t.where} · Group play, then single elimination · ${t.size} teams</p><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span class="label">Registration opens soon</span><button class="btn btn-sm ${interested.has(t.name) ? 'btn-ghost' : 'btn-primary'}" onclick="interest('${t.name}')">${interested.has(t.name) ? '✓ Interested' : 'I’m interested'}</button></div></div></section>`).join('') + `<p class="muted" style="font-size:13px">No entry fees or prizes yet. We’ll use the interest list to plan brackets.</p>`;
}
async function interest(name) { const has = (S.me.tournamentInterest || []).includes(name); try { await updateDoc(doc(db, 'users', S.uid), { tournamentInterest: has ? arrayRemove(name) : arrayUnion(name) }); toast(has ? 'Removed from the interest list.' : 'You’re on the interest list.') } catch (e) { console.error(e); toast('Couldn’t save. Try again.') } }

/* ================= Teams ================= */
/* ================= Seasons and tournaments ================= */
const isStaff = l => (l.staff || []).includes(S.uid);
// Seasons I'm part of: my team is in it, or I organize/coach in it, or my kid plays in it.
function myLeagues() {
  const mine = myTeamIds(), kidTeams = new Set(S.myKids.map(k => k.teamId)), seen = new Map();
  for (const l of [...S.staffLeagues, ...S.leagues]) if (!seen.has(l.id) && (isStaff(l) || (l.teamIds || []).some(t => mine.has(t) || kidTeams.has(t)))) seen.set(l.id, l);
  return [...seen.values()].sort((a, b) => toDate(b.start) - toDate(a.start));
}
const leagueStatus = l => { const now = Date.now(); return now < toDate(l.start) ? 'Upcoming' : now > toDate(l.end) ? 'Finished' : 'In progress' };
const shortDate = d => toDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
function leagueCard(l) {
  const mine = (l.teamIds || []).some(t => myTeamIds().has(t)), st = leagueStatus(l), n = (l.teamIds || []).length, tour = l.type === 'tournament';
  const teams = `${n}${l.maxTeams && l.maxTeams < 64 ? '/' + l.maxTeams : ''} team${n === 1 ? '' : 's'}`;
  return `<button class="card league-card ${sportCls(l.sport)}" onclick="openLeague('${l.id}')">
    <span class="lc-top"><span class="league-badge ${l.type}">${ic(tour ? 'trophy' : 'today')}${tour ? 'Tournament' : 'League'}</span><span class="lc-status ${st === 'In progress' ? 'live' : ''}">${esc(st)}</span></span>
    <h3>${esc(l.name)}</h3>
    <span class="lc-sport"><span class="dot"></span>${esc(divisionLabel(l))}</span>
    <span class="lc-meta"><span>${shortDate(l.start)} – ${shortDate(l.end)}</span><span>${teams}</span>${tour || l.division === 'adult' ? `<span>${l.entryFee > 0 ? money(l.entryFee) + ' entry' : 'Free entry'}</span>` : ''}${l.info?.days?.length ? `<span>${esc(lgDays(l.info))}${l.info.from ? ' ' + esc(hm12(l.info.from)) : ''}</span>` : ''}${l.info?.agents && leagueStatus(l) === 'Upcoming' ? '<span>Free agents welcome</span>' : ''}${tour && l.prize ? `<span class="prize">${ic('trophy')}${esc(l.prize)}</span>` : ''}</span>
    ${mine ? '<span class="lc-in">✓ Your team is in</span>' : isStaff(l) ? '<span class="lc-in">You organize this</span>' : ''}</button>`;
}
function playLeagues() {
  if (!S.loaded.leagues) return '<div class="loading">Loading seasons…</div>';
  const f = S.seasonsFilter, mine = myLeagues(), mineIds = new Set(mine.map(l => l.id));
  const pass = l => l.type !== 'tournament' && (f === 'all' || f === 'tournament' || (f === 'youth' ? l.division === 'youth' : l.type === f));
  const others = S.leagues.filter(l => !mineIds.has(l.id) && pass(l) && leagueStatus(l) !== 'Finished').sort((a, b) => toDate(a.start) - toDate(b.start));
  const chips = [['all', 'All leagues'], ['youth', 'Youth / little league']].map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" onclick="S.seasonsFilter='${k}';render()">${l}</button>`).join('');
  return `<div class="toolbar"><div class="chips">${chips}</div></div>${mine.filter(pass).length ? `<div class="label" style="margin:4px 0 8px">Yours</div><div class="league-grid">${mine.filter(pass).map(leagueCard).join('')}</div>` : ''}<div class="label" style="margin:18px 0 8px">In ${esc(myCity())}</div><div class="league-grid">${others.map(leagueCard).join('') || `<div class="empty">No ${f === 'tournament' ? 'tournaments' : f === 'youth' ? 'youth seasons' : 'leagues'} here yet. Start one: tap <b>＋ League</b>.</div>`}</div>`;
}
function createLeague(preset = 'season') {
  if (needPlan()) return;
  const day = n => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10) };
  sheet(`<h2>${preset === 'tournament' ? 'Create a tournament' : 'Create a league or tournament'}</h2><p class="muted">You’ll be the organizer. Team captains ask to enter and you approve them.</p><form id="cl"><div class="seg seg-sm" role="radiogroup" aria-label="Type" style="margin-top:12px"><button type="button" class="${preset === 'season' ? 'on' : ''}" data-type="season" aria-pressed="${preset === 'season'}">${ic('today')} League</button><button type="button" class="${preset === 'tournament' ? 'on' : ''}" data-type="tournament" aria-pressed="${preset === 'tournament'}">${ic('trophy')} Tournament</button></div><label class="field" for="cld"><span>Division</span><select id="cld">${DIVISIONS.map(d => `<option value="${d.id}">${d.label}</option>`).join('')}</select></label><label class="field" for="clf"><span>Game size</span><select id="clf"></select></label><label class="field" for="cla" id="cla-wrap" hidden><span>Age group</span><select id="cla">${AGE_GROUPS.map(a => `<option>${a}</option>`).join('')}</select></label><label class="field" for="cln"><span>Name</span><input id="cln" required minlength="3" maxlength="60" placeholder="e.g. ATX Fall Hoops League"></label><div class="two-up"><label class="field" for="cls"><span>Starts</span><input id="cls" type="date" required value="${day(7)}"></label><label class="field" for="cle"><span>Ends</span><input id="cle" type="date" required value="${day(70)}"></label></div><label class="field" for="clx"><span>About (optional)</span><textarea id="clx" maxlength="500" placeholder="Like “Clock out and hit the court for fast-paced 4-on-4 basketball.”"></textarea></label><div id="cl-money" hidden></div><p id="clerr" class="auth-err" hidden></p><p class="muted" style="font-size:12px;margin-top:10px" id="clnote"></p><div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary" id="clgo">Create</button></div></form>`);
  let type = preset;
  // Adult seasons and tournaments get the full flyer details (cost, where to pay, days and times, rules…).
  let W = null, drawnFor = '';
  const showMoney = () => { const d = DIVISIONS.find(x => x.id === $('#cld').value), box = $('#cl-money'); box.hidden = d.division !== 'adult';
    if (!box.hidden && drawnFor !== type) { drawnFor = type; box.innerHTML = detailsFormHTML({}, type); W = wireDetails(box, () => DIVISIONS.find(x => x.id === $('#cld').value).sport) } W?.showBB() };
  $('#cl .seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.type; $('#cl .seg').querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }); showMoney() };
  const fill = () => { const d = DIVISIONS.find(x => x.id === $('#cld').value); $('#clf').innerHTML = FORMATS[d.sport].filter(f => f !== '1v1').map(f => `<option ${f === d.format ? 'selected' : ''}>${f}</option>`).join(''); $('#cla-wrap').hidden = d.division !== 'youth'; $('#clnote').textContent = d.division === 'youth' ? 'Youth teams are run by adult coaches. Parents add their kids to a team and coaches approve them. Kids’ names and stats are only shown to their parents, their coaches and you.' : '' };
  $('#cld').onchange = () => { fill(); showMoney() }; fill(); showMoney();
  $('#cl').onsubmit = async e => {
    e.preventDefault(); const d = DIVISIONS.find(x => x.id === $('#cld').value), err = $('#clerr'), name = $('#cln').value.trim().replace(/\s+/g, ' ');
    const start = new Date($('#cls').value + 'T00:00'), end = new Date($('#cle').value + 'T23:59');
    if (name.length < 3) { err.hidden = false; err.textContent = 'Give it a name.'; return }
    if (isNaN(start) || isNaN(end) || end <= start) { err.hidden = false; err.textContent = 'The end date must be after the start date.'; return }
    $('#clgo').disabled = true;
    try {
      const l = { type, division: d.division, sport: d.sport, format: $('#clf').value, name, description: $('#clx').value.trim(), city: myCity(), start: Timestamp.fromDate(start), end: Timestamp.fromDate(end), organizerUid: S.uid, organizerName: myName(), teamIds: [], teamNames: {}, staff: [S.uid], createdAt: serverTimestamp() };
      if (d.division === 'youth') l.ageGroup = $('#cla').value;
      if (d.division === 'adult' && W) { const r = W.read(); if (r.error) { err.hidden = false; err.textContent = r.error; $('#clgo').disabled = false; return } Object.assign(l, { entryFee: r.entryFee, prize: r.prize, maxTeams: r.maxTeams, info: r.info }) }
      const r = await addDoc(collection(db, 'leagues'), l); closeSheet(); openLeague(r.id); toast((type === 'tournament' ? 'Tournament' : 'League') + ' created. Players in your city get an alert.');
    } catch (x) { console.error(x); err.hidden = false; err.textContent = 'Couldn’t create it. Check your connection and try again.'; $('#clgo').disabled = false }
  };
}
// Live data for one season: standings, leaders, games, and (for the organizer) entry requests.
function watchLeague(id) {
  if (leagueSubs[id]) return;
  const l = S.leagueCache[id]; if (!l) return;
  const list = leagueSubs[id] = [];
  list.push(onSnapshot(collection(db, 'leagues', id, 'standings'), q => { S.leagueStand[id] = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('standings')));
  const statsQ = l.division === 'adult' ? query(collection(db, 'leagues', id, 'stats'), where('youth', '==', false), orderBy('rp', 'desc'), limit(100))
    : isStaff(l) ? query(collection(db, 'leagues', id, 'stats'), orderBy('rp', 'desc'), limit(150)) : query(collection(db, 'leagues', id, 'stats'), where('parentUid', '==', S.uid));
  list.push(onSnapshot(statsQ, q => { S.leagueStats[id] = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.rp || 0) - (a.rp || 0)); renderSoon() }, fail('season leaders')));
  list.push(onSnapshot(query(collection(db, 'games'), where('leagueId', '==', id), orderBy('when'), limit(200)), q => { S.leagueGames[id] = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('schedule')));
  if (l.info?.agents && isStaff(l)) list.push(onSnapshot(collection(db, 'leagues', id, 'agents'), q => { (S.leagueAgents ??= {})[id] = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('free agents')));
  else if (l.info?.agents) getDoc(doc(db, 'leagues', id, 'agents', S.uid)).then(d => { if (d.exists()) { (S.myAgent ??= {})[id] = true; renderSoon() } }).catch(() => { });
  if (l.organizerUid === S.uid) list.push(onSnapshot(collection(db, 'leagues', id, 'entries'), q => { S.leagueEntries[id] = q.docs.map(d => ({ id: d.id, ...d.data() })); renderSoon() }, fail('entries')));
}
function openLeague(id) {
  closeSheet(); pageSubs.forEach(u => u()); pageSubs = [];
  rememberBack('league'); S.league = id; S.tab = 'league'; render(); window.scrollTo(0, 0);
  pageSubs.push(onSnapshot(doc(db, 'leagues', id), d => {
    if (!d.exists()) { S.leagueCache[id] = { missing: true }; renderSoon(); return }
    const fresh = !S.leagueCache[id] || S.leagueCache[id].missing;
    S.leagueCache[id] = { id, ...d.data() };
    if (fresh || !leagueSubs[id]) { (leagueSubs[id] || []).forEach(u => u()); delete leagueSubs[id]; watchLeague(id) }
    // my own pending entries (captains)
    S.myTeams.filter(t => t.captainUid === S.uid).forEach(t => getDoc(doc(db, 'leagues', id, 'entries', t.id)).then(e => { (S.myEntries ??= {})[id + '/' + t.id] = e.exists(); renderSoon() }).catch(() => { }));
    renderSoon();
  }, fail('this season')));
}
/* ---- Seasons: schedule and playoffs ---- */
// Every team plays every other team once (round robin, one round a week). Odd team count: one team rests each week.
function makeSchedule(teamIds) {
  const t = [...teamIds]; if (t.length % 2) t.push(''); const n = t.length, out = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) { const a = t[i], b = t[n - 1 - i]; if (a && b) out.push(r % 2 ? { w: r + 1, a: b, b: a } : { w: r + 1, a, b }) }
    t.splice(1, 0, t.pop());
  }
  return out;
}
async function setSchedule(id) {
  const l = S.leagueCache[id]; if (!l) return;
  if ((l.teamIds || []).length < 2) return toast('You need at least 2 teams first.');
  if (l.schedule?.length && !confirmTwice('sched-' + id, 'Tap “Redo the schedule” again to make a new one. Games already played still count.')) return;
  try { await updateDoc(doc(db, 'leagues', id), { schedule: makeSchedule([...l.teamIds].sort(() => Math.random() - .5)) }); toast('Schedule made. Captains can set up each game.') } catch (e) { console.error(e); toast('Couldn’t make the schedule.') }
}
function scheduleHTML(l, org) {
  const teams = l.teamIds || [], name = t => esc(l.teamNames?.[t] || 'Team');
  if (!l.schedule?.length) return org ? `<div class="sec"><h2>Season schedule</h2></div><section class="card"><p class="muted" style="font-size:14px">${teams.length >= 2 ? 'Make the schedule in one tap: every team plays every other team once, one round a week. Captains then pick the day and place for each game.' : 'Once at least 2 teams are in, you can make the schedule here.'}</p>${teams.length >= 2 ? `<button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="setSchedule('${l.id}')">Make the schedule</button>` : ''}</section>` : '';
  const mine = myTeamIds(), to = l.bracketAt ? toDate(l.bracketAt).getTime() - 6 * 36e5 : Infinity, used = new Set();
  const weeks = [...new Set(l.schedule.map(m => m.w))].sort((a, b) => a - b);
  const row = m => {
    // The first game between the two teams that isn't already matched to an earlier week.
    const g = meetings(l, m.a, m.b, toDate(l.start).getTime() - 864e5, to).find(x => !used.has(x.id)); if (g) used.add(g.id);
    const won = teamWon(g), score = g?.status === 'final' && g.final ? `${Math.max(g.final.home, g.final.away)}–${Math.min(g.final.home, g.final.away)}` : '';
    const side = t => `<span class="${won === t ? 'won' : won ? 'lost' : ''}">${name(t)}</span>`;
    const cap = (mine.has(m.a) || mine.has(m.b)) && S.teamCache[mine.has(m.a) ? m.a : m.b]?.captainUid === S.uid, other = mine.has(m.a) ? m.b : m.a;
    const right = g?.status === 'final' ? `<b>${won ? name(won) + ' won ' + score : 'Draw ' + score}</b>` : g ? `<button class="link" onclick="openGame('${g.id}')">${esc(toDate(g.when).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }))}</button>` : cap ? `<button class="btn btn-primary btn-sm" onclick="postGame('','${other}','${l.id}')">Set up</button>` : '<span class="muted">Not set yet</span>';
    return `<div class="sch-row ${mine.has(m.a) || mine.has(m.b) ? 'mine' : ''}"><div class="sch-teams">${side(m.a)}<small>vs</small>${side(m.b)}</div><div class="sch-res">${right}</div></div>`;
  };
  return `<div class="sec"><h2>Season schedule</h2></div><section class="card sched">${weeks.map(w => `<div class="label" style="margin:${w === weeks[0] ? 0 : 14}px 0 6px">Week ${w}</div>${l.schedule.filter(m => m.w === w).map(row).join('')}`).join('')}
  ${org ? `<button class="link" style="margin-top:10px" onclick="setSchedule('${l.id}')">↺ Redo the schedule</button>` : ''}</section>`;
}
// Playoffs: a bracket of the top teams in the standings (1st plays last, and so on).
function playoffSheet(id) {
  const l = S.leagueCache[id]; if (!l) return; const n = (l.teamIds || []).length;
  if (n < 2) return toast('You need at least 2 teams first.');
  const sizes = [2, 4, 8, 16].filter(k => k <= n);
  sheet(`<h2>Start the playoffs</h2><p class="muted">The top teams in the standings go into a bracket. 1st place plays the lowest seed. Winners move on as scores are confirmed.</p>
  <div style="display:grid;gap:8px;margin-top:14px">${sizes.map(k => `<button class="btn ${k === sizes[sizes.length - 1] ? 'btn-primary' : 'btn-ghost'}" onclick="startPlayoffs('${id}',${k})">Top ${k} teams</button>`).join('')}</div>
  ${l.bracket?.length ? '<p class="muted" style="font-size:13px;margin-top:12px">This replaces the playoff bracket you have now.</p>' : ''}<div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Cancel</button></div>`);
}
async function startPlayoffs(id, k) {
  const l = S.leagueCache[id]; if (!l) return;
  const seeds = standRows(l).slice(0, k).map(r => r.id);
  try { await updateDoc(doc(db, 'leagues', id), { bracket: makeBracket(l, seeds), bracketAt: serverTimestamp(), prizePaid: false }); closeSheet(); toast('Playoffs are set.') } catch (e) { console.error(e); toast('Couldn’t start the playoffs.') }
}
function playoffsHTML(l, org) {
  const over = toDate(l.end) < new Date();
  if (!l.bracket?.length) return org && (l.teamIds || []).length >= 2 ? `<div class="sec"><h2>Playoffs</h2></div><section class="card ${over ? 'getting-started' : ''}"><p class="muted" style="font-size:14px">${over ? 'The regular season is over. Start the playoffs: the top teams in the standings go into a bracket.' : 'When the regular season ends, start the playoffs here. The top teams in the standings go into a bracket.'}</p><button class="btn ${over ? 'btn-primary' : 'btn-ghost'} btn-sm" style="margin-top:12px" onclick="playoffSheet('${l.id}')">Start the playoffs</button></section>` : '';
  return `<div class="sec"><h2>Playoffs</h2></div>${bracketHTML(l, org)}`;
}
function standRows(l) {
  return (l.teamIds || []).map(t => ({ id: t, name: l.teamNames?.[t] || 'Team', w: 0, l: 0, t: 0, pf: 0, pa: 0, ...Object.fromEntries(Object.entries((S.leagueStand[l.id] || []).find(x => x.id === t) || {}).map(([k, v]) => [{ wins: 'w', losses: 'l', ties: 't' }[k] || k, v])) }))
    .sort((a, b) => b.w - a.w || a.l - b.l || (b.pf - b.pa) - (a.pf - a.pa));
}
function standingsHTML(l) {
  const rows = standRows(l);
  if (!rows.length) return '<div class="empty">No teams yet. Captains can enter from this page.</div>';
  return `<div class="table-scroll"><table class="standings"><thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col">W</th><th scope="col">L</th>${rows.some(r => r.t) ? '<th scope="col">T</th>' : ''}<th scope="col">PF</th><th scope="col">PA</th><th scope="col">+/−</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${myTeamIds().has(r.id) ? 'me' : ''}"><td>${i + 1}</td><td><button class="link-plain" onclick="openTeam('${r.id}')">${esc(r.name)}</button></td><td>${r.w}</td><td>${r.l}</td>${rows.some(x => x.t) ? `<td>${r.t}</td>` : ''}<td>${r.pf}</td><td>${r.pa}</td><td>${r.pf - r.pa > 0 ? '+' : ''}${r.pf - r.pa}</td></tr>`).join('')}</tbody></table></div>`;
}
function leadersHTML(l, n = 10) {
  watchLeague(l.id);
  const list = S.leagueStats[l.id];
  if (!list) return '<div class="loading">Loading leaders…</div>';
  const youth = l.division === 'youth', who = x => youth ? `${esc(x.name)}${x.jersey ? ` <em>#${esc(x.jersey)}</em>` : ''}` : esc(x.name);
  const rows = list.slice(0, n).map((x, i) => `<${youth ? 'div' : `button onclick="openProfile('${x.id}')"`} class="lb-row ${x.id === S.uid || x.parentUid === S.uid ? 'me' : ''}">${rankBadge(i, youth ? '' : photoOf(x.id))}<span style="min-width:0"><strong>${who(x)}${x.parentUid === S.uid ? ' · Your kid' : x.id === S.uid ? ' · You' : ''}</strong><small>${esc(x.teamName || '')} · ${x.scored || 0} pts scored · ${x.games || 0} game${x.games === 1 ? '' : 's'}</small></span><span class="pts">${(x.rp || 0).toLocaleString()}<small>${x.wins || 0}–${x.losses || 0}</small></span></${youth ? 'div' : 'button'}>`).join('');
  const note = youth ? (isStaff(l) ? '<p class="muted youth-note">Kids’ names and stats are only shown to their parents, the coaches and the organizer.</p>' : '<p class="muted youth-note">To protect kids, you only see your own kids’ stats. Coaches and the organizer see the full leaderboard.</p>') : '';
  return `<div class="lb">${rows || `<div class="empty" style="border:0">No ${youth ? 'kid' : 'player'} stats yet. They show up after the first confirmed game.</div>`}</div>${note}`;
}
function leaguePage() {
  const l = S.leagueCache[S.league];
  if (!l) return '<div class="loading">Loading…</div>';
  if (l.missing) return '<div class="empty">This season was removed.</div>';
  const org = l.organizerUid === S.uid, myIn = S.myTeams.filter(t => (l.teamIds || []).includes(t.id));
  const eligible = S.myTeams.filter(t => t.captainUid === S.uid && t.sport === l.sport && !!t.youth === (l.division === 'youth') && !(l.teamIds || []).includes(t.id));
  const pending = eligible.filter(t => S.myEntries?.[l.id + '/' + t.id]);
  const games = S.leagueGames[l.id] || [], played = games.filter(g => g.status === 'final'), upcoming = games.filter(g => g.status !== 'final' && toDate(g.when) >= startOfDay());
  const entries = org ? (S.leagueEntries[l.id] || []).filter(e => !(l.teamIds || []).includes(e.id)) : [];
  const btns = [myIn.some(t => t.captainUid === S.uid) ? `<button class="btn btn-primary btn-sm" onclick="postGame('','','${l.id}')">${ic('swords')} Schedule a ${l.type} game</button>` : '',
    eligible.length > pending.length && !(l.maxTeams && (l.teamIds || []).length >= l.maxTeams) ? `<button class="btn btn-primary btn-sm" onclick="enterLeague('${l.id}')">Enter my team${l.entryFee > 0 ? ' · ' + money(l.entryFee) : ''}</button>` : '',
    pending.length ? `<span class="pill-note">⏳ ${esc(pending.map(t => t.name).join(', '))} waiting for approval</span>` : '',
    `<button class="btn btn-ghost btn-sm" onclick="shareLeague('${l.id}')">Share</button>`].join('');
  const hint = !myIn.length && !eligible.length && !org ? `<p class="muted" style="font-size:13px;margin-top:10px">${l.division === 'youth' ? 'Coaches: create a youth team for this age group (Play → Teams), then enter it here. Parents: ask your coach to enter, then add your kid on the team page.' : 'Captains enter their team to play.'}</p>` : '';
  const tour = l.type === 'tournament', full = tour && l.maxTeams && (l.teamIds || []).length >= l.maxTeams;
  return `<button class="back-btn" style="margin-bottom:14px" onclick="go('play',{play:'${tour ? 'tours' : 'leagues'}'})">‹ Back to ${tour ? 'tournaments' : 'leagues'}</button><div class="cols two"><div style="min-width:0">
  <section class="pcard"><div class="stripe"></div><div class="label">${l.type === 'tournament' ? `${ic('trophy')} Tournament` : `${ic('today')} League`} · ${esc(divisionLabel(l))}</div><h1>${esc(l.name)}</h1><span class="tier">${leagueStatus(l)} · ${shortDate(l.start)} – ${shortDate(l.end)}</span><div class="pc-stats"><div><b>${(l.teamIds || []).length}</b><span>Teams</span></div><div><b>${played.length}</b><span>Played</span></div><div><b>${upcoming.length}</b><span>Upcoming</span></div><div><b>${esc(l.city.split(',')[0])}</b><span>City</span></div></div><div class="row">${btns}</div></section>${hint}
  ${l.division === 'adult' ? leagueInfoHTML(l, org) : ''}
  ${tour ? (org || !l.info ? tourMoneyHTML(l, org) : '') + (l.bracket?.length || org ? `<div class="sec"><h2>Bracket</h2></div>${bracketHTML(l, org)}` : '') : (l.entryFee > 0 && (org || !l.info) ? tourMoneyHTML(l, org) : '') + playoffsHTML(l, org) + scheduleHTML(l, org)}
  ${entries.length ? `<div class="sec"><h2>Teams asking to enter</h2>${full ? '<span class="label">Full</span>' : ''}</div><section class="card">${entries.map(e => `<div class="team-row">${avatar(e.teamName)}<div style="min-width:0"><strong>${esc(e.teamName)}</strong><small>Captain ${esc(e.captainName)}</small></div><span style="display:flex;gap:6px"><button class="btn btn-sm btn-primary" onclick="approveEntry('${l.id}','${e.id}')">Approve</button><button class="btn btn-sm btn-ghost" onclick="declineEntry('${l.id}','${e.id}')">Decline</button></span></div>`).join('')}</section>` : ''}
  ${!upcoming.length && !played.length ? `<section class="card getting-started"><h3>Nothing played yet</h3><p>${(l.teamIds || []).length} team${(l.teamIds || []).length === 1 ? '' : 's'} in so far. Standings, leaders and the schedule show up here once games are set.</p></section>` : `
  <div class="sec"><h2>Standings</h2></div><section class="card">${standingsHTML(l)}</section>
  <div class="sec"><h2>${l.division === 'youth' ? 'Top players' : 'Leaders'}</h2><button class="link" onclick="S.rankScope='league:${l.id}';go('play',{play:'players'})">Full rankings →</button></div>${leadersHTML(l, 10)}
  <div class="sec"><h2>Schedule</h2></div><div class="games">${upcoming.map(gameRow).join('') || `<div class="empty" style="border:0">No upcoming games yet.</div>`}</div>`}
  ${played.length ? `<div class="sec"><h2>Results</h2></div><div class="games">${played.slice().reverse().map(gameRow).join('')}</div>` : ''}
  </div><aside class="rail">${leagueSide(l)}</aside>${window.innerWidth < 960 ? `<div style="display:grid;gap:18px">${leagueSide(l)}</div>` : ''}</div>`;
}
function leagueSide(l) {
  return `<section class="card"><div class="label">About</div><p style="font-size:14px;margin-top:8px;white-space:pre-wrap">${esc(l.description || 'No details yet.')}</p><p class="muted" style="font-size:13px;margin-top:10px">Organized by ${esc(l.organizerName)}</p></section><section class="card"><div class="label">Teams · ${(l.teamIds || []).length}</div>${(l.teamIds || []).map(t => `<div class="team-row">${avatar(l.teamNames?.[t] || 'T')}<div style="min-width:0"><strong>${esc(l.teamNames?.[t] || 'Team')}</strong><small>${myTeamIds().has(t) ? 'Your team' : ''}</small></div><button class="btn btn-ghost btn-sm" onclick="openTeam('${t}')">View</button></div>`).join('') || '<p class="muted" style="font-size:13px;margin-top:8px">No teams yet.</p>'}</section>`;
}
function enterLeague(id) {
  if (needPlan()) return;
  const l = S.leagueCache[id], eligible = S.myTeams.filter(t => t.captainUid === S.uid && t.sport === l.sport && !!t.youth === (l.division === 'youth') && !(l.teamIds || []).includes(t.id) && !S.myEntries?.[id + '/' + t.id]);
  sheet(`<h2>Enter ${esc(l.name)}</h2><p class="muted">The organizer, ${esc(l.organizerName)}, approves teams.</p><form id="el"><label class="field" for="elt"><span>Team</span><select id="elt">${eligible.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></label><div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary">Ask to enter</button></div></form>`);
  $('#el').onsubmit = async e => {
    e.preventDefault(); const t = S.teamCache[$('#elt').value] || S.myTeams.find(x => x.id === $('#elt').value);
    try { await setDoc(doc(db, 'leagues', id, 'entries', t.id), { teamName: t.name, captainUid: S.uid, captainName: myName(), at: serverTimestamp() }); (S.myEntries ??= {})[id + '/' + t.id] = true; closeSheet(); render(); toast('Request sent to the organizer.') }
    catch (x) { console.error(x); toast('Couldn’t send the request.') }
  };
}
async function approveEntry(lid, teamId) {
  const l = S.leagueCache[lid], e = (S.leagueEntries[lid] || []).find(x => x.id === teamId); if (!e) return;
  if (l.maxTeams && (l.teamIds || []).length >= l.maxTeams) return toast(`It’s full: ${l.maxTeams} teams.`);
  try { await updateDoc(doc(db, 'leagues', lid), { teamIds: arrayUnion(teamId), teamNames: { ...(l.teamNames || {}), [teamId]: e.teamName }, staff: arrayUnion(e.captainUid), lastChange: teamId }); toast(e.teamName + ' is in.') }
  catch (x) { console.error(x); toast('Couldn’t approve. Try again.') }
}
async function declineEntry(lid, teamId) { try { await deleteDoc(doc(db, 'leagues', lid, 'entries', teamId)) } catch (x) { console.error(x) } }
function shareLeague(id) { const url = SITE + '/#league/' + id; (navigator.share ? navigator.share({ title: S.leagueCache[id].name, text: 'Join this on NextMatch', url }) : navigator.clipboard.writeText(url).then(() => toast('Link copied.'))).catch(() => { }) }

/* ================= Youth teams: kids added by parents, approved by coaches ================= */
const kidSubs = {};
function watchKids(tid) {
  if (kidSubs[tid]) return;
  const t = S.teamCache[tid] || S.myTeams.find(x => x.id === tid); if (!t?.youth) return;
  const q = t.members.includes(S.uid) ? collection(db, 'teams', tid, 'kids') : query(collection(db, 'teams', tid, 'kids'), where('parentUid', '==', S.uid));
  kidSubs[tid] = onSnapshot(q, snap => { S.kidsByTeam[tid] = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name)); renderSoon(); if ($('#sb')?.dataset.kind === 'game') drawGameSheet() }, fail('players'));
  subs.push(kidSubs[tid]);
}
function kidsHTML(t) {
  watchKids(t.id);
  const kids = S.kidsByTeam[t.id], coach = t.members.includes(S.uid);
  if (!kids) return '<div class="loading">Loading players…</div>';
  const rows = kids.map(k => `<div class="team-row"><span class="jersey">${esc(k.jersey || '—')}</span><div style="min-width:0"><strong>${esc(k.name)}</strong><small>${k.status === 'approved' ? 'On the roster' : 'Waiting for coach'}${coach ? ' · Parent: ' + esc(k.parentName) : ''}</small></div>${coach && k.status !== 'approved' ? `<button class="btn btn-sm btn-primary" onclick="approveKid('${t.id}','${k.id}')">Approve</button>` : coach || k.parentUid === S.uid ? `<button class="btn btn-sm btn-ghost" onclick="removeKid('${t.id}','${k.id}')">Remove</button>` : '<span></span>'}</div>`).join('');
  return `<section class="card"><div class="label">${coach ? `Players · ${kids.filter(k => k.status === 'approved').length}` : 'Your kids on this team'}</div>${rows || `<p class="muted" style="font-size:13px;margin-top:8px">${coach ? 'No players yet. Parents add their kids from this page; you approve them.' : 'None yet.'}</p>`}${coach ? '' : `<button class="btn btn-primary btn-sm" style="margin-top:12px;width:100%" onclick="addKid('${t.id}')">＋ Add my kid to this team</button>`}<p class="muted youth-note">Kids don’t have their own logins. Only their parent and the coaches can see them.</p></section>`;
}
function addKid(tid) {
  const t = S.teamCache[tid];
  sheet(`<h2>Add your kid to ${esc(t.name)}</h2><p class="muted">The coach approves them. To protect kids, we only use a first name and last initial.</p><form id="ak"><div class="two-up"><label class="field" for="akf"><span>First name</span><input id="akf" required maxlength="20" autocomplete="off"></label><label class="field" for="akl"><span>Last initial</span><input id="akl" required maxlength="1" autocomplete="off" style="text-transform:uppercase"></label></div><label class="field" for="akj"><span>Jersey number (optional)</span><input id="akj" inputmode="numeric" maxlength="3" autocomplete="off"></label><label style="display:flex;gap:10px;align-items:start;margin-top:14px;font-size:14px" for="akc"><input id="akc" type="checkbox" required style="width:auto;margin-top:4px;accent-color:var(--brand)">I’m this child’s parent or legal guardian, and I agree to them being on this team.</label><div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary">Add</button></div></form>`);
  $('#ak').onsubmit = async e => {
    e.preventDefault(); const first = $('#akf').value.trim().replace(/[^A-Za-zÀ-ÿ' -]/g, ''), last = $('#akl').value.trim().slice(0, 1).toUpperCase();
    if (first.length < 1 || !/[A-Za-z]/.test(last)) return toast('Enter a first name and last initial.');
    try { await addDoc(collection(db, 'teams', tid, 'kids'), { name: `${first[0].toUpperCase() + first.slice(1)} ${last}.`, jersey: $('#akj').value.replace(/\D/g, '').slice(0, 3), parentUid: S.uid, parentName: myName(), status: 'pending', at: serverTimestamp() }); closeSheet(); toast('Added. The coach will approve them.') }
    catch (x) { console.error(x); toast('Couldn’t add. Try again.') }
  };
}
async function approveKid(tid, kid) { try { await updateDoc(doc(db, 'teams', tid, 'kids', kid), { status: 'approved' }); toast('On the roster.') } catch (x) { console.error(x); toast('Couldn’t approve.') } }
async function removeKid(tid, kid) { try { await deleteDoc(doc(db, 'teams', tid, 'kids', kid)); toast('Removed.') } catch (x) { console.error(x); toast('Couldn’t remove.') } }

function createTeam() {
  if (needPlan()) return;
  sheet(`<h2>Create a team</h2><p class="muted">You’ll be the captain. Players ask to join and you approve them.</p><form id="ct"><label class="field" for="ctn"><span>Team name</span><input id="ctn" required minlength="2" maxlength="40" placeholder="e.g. Eastside Buckets"></label><label class="check-row" for="cty"><input id="cty" type="checkbox"> Youth team (little league): I’m the coach</label><label class="field" for="cts"><span>Sport</span><select id="cts"></select></label><label class="field" for="ctg" id="ctg-wrap" hidden><span>Age group</span><select id="ctg">${AGE_GROUPS.map(a => `<option ${a === '12U' ? 'selected' : ''}>${a}</option>`).join('')}</select></label><p class="muted" style="font-size:12px;margin-top:10px" id="ctnote">Based in ${esc(myCity())}. Up to 15 players.</p><div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary" id="ctgo">Create team</button></div></form>`);
  const fillTeam = () => { const y = $('#cty').checked; $('#cts').innerHTML = (y ? ['Football', ...SPORTS] : SPORTS).map(x => `<option value="${x}">${x === 'Football' ? 'Tackle football' : x}</option>`).join(''); $('#ctg-wrap').hidden = !y; $('#ctnote').textContent = y ? `Based in ${myCity()}. You and other adult coaches are the team; parents add their kids and you approve them.` : `Based in ${myCity()}. Up to 15 players.` };
  $('#cty').onchange = fillTeam; fillTeam();
  $('#ct').onsubmit = async e => {
    e.preventDefault(); const name = $('#ctn').value.trim().replace(/\s+/g, ' '); if (name.length < 2) return toast('Name needs at least 2 characters.');
    $('#ctgo').disabled = true;
    try { const r = await addDoc(collection(db, 'teams'), { name, sport: $('#cts').value, city: myCity(), captainUid: S.uid, members: [S.uid], rp: 0, wins: 0, losses: 0, createdAt: serverTimestamp(), ...($('#cty').checked ? { youth: true, ageGroup: $('#ctg').value } : {}) }); closeSheet(); openTeam(r.id); toast('Team created. Share it so your crew can join.') }
    catch (x) { console.error(x); toast('Couldn’t create the team. Try again.'); $('#ctgo').disabled = false }
  };
}
function openTeam(id) {
  closeSheet(); teamSubs.forEach(u => u()); teamSubs = []; teamInside = []; teamInsideId = null;
  S.team = id; S.teamMsgs = []; S.teamReqs = []; S.myReq[id] = S.myReq[id] ?? null; rememberBack('team'); S.tab = 'team'; render(); window.scrollTo(0, 0);
  teamSubs.push(onSnapshot(doc(db, 'teams', id), d => {
    if (!d.exists()) { S.teamCache[id] = { missing: true }; renderSoon(); return }
    const t = { id, ...d.data() }, isMember = t.members.includes(S.uid);
    S.teamCache[id] = t; ensureUsers(t.members);
    if (isMember && teamInsideId !== id) subscribeTeamInside(id, t);
    if (!isMember && teamInsideId === id) { teamInside.forEach(u => u()); teamInside = []; teamInsideId = null; S.teamMsgs = []; S.teamReqs = [] }
    renderSoon();
  }, fail('this team')));
  getDoc(doc(db, 'teams', id, 'requests', S.uid)).then(d => { S.myReq[id] = d.exists(); renderSoon() }).catch(() => { });
}
let teamInside = [], teamInsideId = null;
function subscribeTeamInside(id, t) {
  teamInside.forEach(u => u()); teamInside = []; teamInsideId = id;
  const chat = onSnapshot(query(collection(db, 'teams', id, 'messages'), orderBy('at', 'desc'), limit(100)), q => { S.teamMsgs = q.docs.map(d => ({ id: d.id, ...d.data() })).reverse(); renderSoon() }, fail('team chat'));
  teamSubs.push(chat); teamInside.push(chat);
  if (t.captainUid === S.uid) { const r = onSnapshot(collection(db, 'teams', id, 'requests'), q => { S.teamReqs = q.docs.map(d => ({ id: d.id, ...d.data() })); const mt = S.myTeams.find(x => x.id === id); if (mt) mt.pending = S.teamReqs.length; renderSoon() }, fail('join requests')); teamSubs.push(r); teamInside.push(r) }
}
function teamPage() {
  const t = S.teamCache[S.team];
  if (!t) return '<div class="loading">Loading team…</div>';
  if (t.missing) return '<div class="empty">This team no longer exists.</div>';
  const member = t.members.includes(S.uid), cap = t.captainUid === S.uid, req = S.myReq[t.id];
  const games = [...S.games, ...S.myGames].filter((g, i, a) => a.findIndex(x => x.id === g.id) === i && (g.homeTeamId === t.id || g.awayTeamId === t.id)).sort((a, b) => toDate(b.when) - toDate(a.when)).slice(0, 8);
  const btns = member ? `${cap ? `<button class="btn btn-primary btn-sm" onclick="postGame('','')">${ic('swords')} Post a team game</button><button class="btn btn-ghost btn-sm" onclick="renameTeam()">Rename</button>` : `<button class="btn btn-ghost btn-sm" onclick="leaveTeam()">Leave team</button>`}<button class="btn btn-ghost btn-sm" onclick="shareTeam()">Invite players</button>` : `${req ? '<button class="btn btn-ghost btn-sm" onclick="cancelRequest()">Request sent · Cancel</button>' : `<button class="btn btn-primary btn-sm" onclick="requestJoin()">${t.youth ? 'Ask to join as a coach' : 'Ask to join'}</button>`}${S.myTeams.some(m => m.sport === t.sport && m.captainUid === S.uid) ? `<button class="btn btn-ghost btn-sm" onclick="postGame('${esc(t.name).replace(/'/g, '&#39;')}','${t.id}')">${ic('swords')} Challenge</button>` : ''}<button class="btn btn-ghost btn-sm" onclick="moreMenu('team','${t.id}','${t.captainUid}')">⋯</button>`;
  return `<button class="back-btn" style="margin-bottom:14px" onclick="go('play',{play:'teams'})">‹ Back to teams</button><div class="cols two"><div style="min-width:0">
  ${teamCard(t, games, btns)}
  ${cap && S.teamReqs.length ? `<div class="sec"><h2>Join requests</h2></div><section class="card">${S.teamReqs.filter(r => ok(r.id)).map(r => `<div class="team-row">${avatar(r.name, '', photoOf(r.id))}<div style="min-width:0"><button onclick="openProfile('${r.id}')"><strong>${esc(r.name)}</strong></button><small>Wants to join</small></div><span style="display:flex;gap:6px"><button class="btn btn-sm btn-primary" onclick="approve('${r.id}')">Approve</button><button class="btn btn-sm btn-ghost" onclick="decline('${r.id}')">Decline</button></span></div>`).join('')}</section>` : ''}
  ${member ? `<div class="sec"><h2>Team chat</h2></div><section class="card team-chat"><div class="bubbles" id="teamchat" onscroll="this.dataset.user=this.scrollTop+this.clientHeight<this.scrollHeight-40?'1':''">${S.teamMsgs.filter(m => ok(m.uid)).map(m => `<div class="bubble ${m.uid === S.uid ? 'me' : ''}">${m.uid === S.uid ? '' : `<b class="who">${esc(m.name)}</b>`}${esc(m.text)}<small>${m.at ? dayLabel(toDate(m.at)) + ', ' + timeOf(toDate(m.at)) : 'Sending…'}</small></div>`).join('') || '<p class="muted" style="text-align:center;margin:auto;font-size:13px">Start the team chat. Set up your next run.</p>'}</div><form class="compose" id="tc"><input id="tci" maxlength="1000" placeholder="Message ${esc(t.name)}…" aria-label="Team message" autocomplete="off"><button class="btn btn-primary btn-sm">Send</button></form></section>` : `<div class="empty" style="margin-top:20px">Team chat is for members. ${req ? 'Your request is waiting for the captain.' : 'Ask to join to chat with the team.'}</div>`}
  </div><aside class="rail">${teamSide(t, games)}</aside>${window.innerWidth < 960 ? `<div style="display:grid;gap:18px">${teamSide(t, games)}</div>` : ''}</div>`;
}
// A team's own card, in the same metal colors and titles as player cards, from the team's points: every point
// the team has earned in team games, all-time (it stays with the team when players leave). The #1 team in its
// city for its sport is "Best in the City" (gold).
function teamCard(t, games, btns) {
  const rp = t.rp || 0, w = t.wins || 0, l = t.losses || 0, base = tierOf(rp);
  const peers = (S.teams || []).filter(x => x.city === t.city && x.sport === t.sport);
  const rank = peers.some(x => x.id === t.id) ? peers.filter(x => (x.rp || 0) > rp).length + 1 : 0;
  const tier = rank === 1 && rp > 0 ? { ...base, name: 'Best in the City', best: true } : base;
  const metal = tier.best ? 'best' : tier.name.toLowerCase().replace(/[^a-z]/g, '');
  let lvl = 0; TIERS.forEach((x, j) => { if (rp >= x[1]) lvl = j }); const nx = TIERS[lvl + 1];
  const pct = nx ? Math.round((rp - TIERS[lvl][1]) / (nx[1] - TIERS[lvl][1]) * 100) : 100;
  const upcoming = games.filter(g => g.status !== 'final' && toDate(g.when) > new Date()).length;
  return `<section class="card season metal team-metal m-${metal}"><div class="season-top"><div><div class="label">${esc(t.city)} · ${esc(t.sport)} · Team</div><h1 class="tm-name">${esc(t.name)}</h1></div><span class="tier">★ ${tier.name}</span></div>
  <div class="big">${rp.toLocaleString()}<small>team player points · all-time</small></div>
  <div class="tt">${tier.best ? `<div class="tt-best">Best in ${esc((t.city || '').split(',')[0])}: the #1 ${esc(t.sport.toLowerCase())} team in the city</div>` : ''}
  <div class="tt-ends"><span>${TIERS[lvl][0]}</span><span>${nx ? `${nx[0]} · ${nx[1].toLocaleString()}` : 'Max'}</span></div>
  <div class="tt-bar" role="progressbar" aria-valuemin="${TIERS[lvl][1]}" aria-valuemax="${nx ? nx[1] : rp}" aria-valuenow="${rp}" aria-label="Team points toward ${nx ? nx[0] : 'the top title'}"><i style="width:${pct}%"></i></div>
  <p class="tt-msg">${nx ? `<b>${(nx[1] - rp).toLocaleString()}</b> points to <b>${nx[0]}</b> <span>· ${pct}% there</span>` : '<b>Top title reached.</b> A Legend team.'}</p></div>
  <div class="kv tm-kv"><div><b>${w}–${l}</b><span>All-time record</span></div><div><b>${w + l ? Math.round(w / (w + l) * 100) + '%' : '—'}</b><span>Win rate</span></div><div><b>${rank ? '#' + rank : '—'}</b><span>City rank</span></div><div><b>${t.members.length}</b><span>Players</span></div></div>
  ${upcoming ? `<p class="tm-up">${upcoming} upcoming game${upcoming === 1 ? '' : 's'}</p>` : ''}<div class="row tm-btns">${btns}</div></section>`;
}
function teamSide(t, games) {
  const cap = t.captainUid === S.uid;
  return `${t.youth ? kidsHTML(t) : ''}<section class="card"><div class="label">${t.youth ? 'Coaches' : 'Roster'} · ${t.members.length}/15</div>${t.members.map(u => `<div class="team-row">${avatar(nameOf(u), '', photoOf(u))}<div style="min-width:0"><button onclick="openProfile('${u}')"><strong>${esc(nameOf(u))}</strong></button><small>${u === t.captainUid ? 'Captain' : 'Player'}</small></div>${cap && u !== S.uid ? `<button class="btn btn-sm btn-ghost" onclick="removeMember('${u}')">Remove</button>` : '<span></span>'}</div>`).join('')}</section><section class="card"><div class="label">Team games</div>${games.map(g => `<div class="team-row ${sportCls(g.sport)}"><span class="fmt" style="font-size:20px">${esc(g.format)}</span><div style="min-width:0"><strong>${esc(gameTitle(g))}</strong><small>${dayLabel(toDate(g.when))} · ${g.status === 'final' ? 'Final ' + g.final.home + '–' + g.final.away : esc(g.venue)}</small></div><button class="btn btn-ghost btn-sm" onclick="openGame('${g.id}')">View</button></div>`).join('') || '<p class="muted" style="font-size:13px;margin-top:8px">No team games yet.</p>'}</section>`;
}
async function requestJoin() { if (needPlan()) return; const t = S.teamCache[S.team]; try { await setDoc(doc(db, 'teams', t.id, 'requests', S.uid), { name: myName(), at: serverTimestamp() }); S.myReq[t.id] = true; render(); toast('Request sent to the captain.') } catch (e) { console.error(e); toast('Couldn’t send the request.') } }
async function cancelRequest() { const t = S.teamCache[S.team]; try { await deleteDoc(doc(db, 'teams', t.id, 'requests', S.uid)); S.myReq[t.id] = false; render() } catch (e) { console.error(e) } }
async function approve(uid) {
  const t = S.teamCache[S.team]; if (t.members.length >= 15) return toast('Teams can have up to 15 players.');
  try { const b = writeBatch(db); b.update(doc(db, 'teams', t.id), { members: arrayUnion(uid), lastChange: uid }); b.delete(doc(db, 'teams', t.id, 'requests', uid)); await b.commit(); toast(nameOf(uid) + ' joined the team.') }
  catch (e) { console.error(e); toast('Couldn’t approve. Try again.') }
}
async function decline(uid) { try { await deleteDoc(doc(db, 'teams', S.team, 'requests', uid)) } catch (e) { console.error(e) } }
function removeMember(uid) {
  sheet(`<h2>Remove ${esc(nameOf(uid))}?</h2><p class="muted">They’ll lose access to team chat. They can ask to join again later.</p><div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Keep</button><button class="btn btn-primary" id="rm">Remove</button></div>`);
  $('#rm').onclick = async () => { try { await updateDoc(doc(db, 'teams', S.team), { members: arrayRemove(uid), lastChange: uid }); closeSheet(); toast('Removed.') } catch (e) { console.error(e); toast('Couldn’t remove. Try again.') } };
}
function leaveTeam() {
  sheet(`<h2>Leave the team?</h2><p class="muted">You’ll lose access to team chat.</p><div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Stay</button><button class="btn btn-primary" id="lv">Leave</button></div>`);
  $('#lv').onclick = async () => { try { await updateDoc(doc(db, 'teams', S.team), { members: arrayRemove(S.uid) }); closeSheet(); toast('You left the team.') } catch (e) { console.error(e); toast('Couldn’t leave. Try again.') } };
}
function renameTeam() {
  const t = S.teamCache[S.team];
  sheet(`<h2>Team settings</h2><form id="rn"><label class="field" for="rnn"><span>Team name</span><input id="rnn" required minlength="2" maxlength="40" value="${esc(t.name)}"></label><div class="actions">${t.members.length === 1 ? '<button type="button" class="btn btn-ghost" id="deltm">Delete team</button>' : ''}<button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary">Save</button></div>${t.members.length > 1 ? '<p class="muted" style="font-size:12px;margin-top:10px">To delete the team, remove the other players first.</p>' : ''}</form>`);
  $('#rn').onsubmit = async e => { e.preventDefault(); try { await updateDoc(doc(db, 'teams', t.id), { name: $('#rnn').value.trim().replace(/\s+/g, ' ') }); closeSheet(); toast('Saved.') } catch (x) { console.error(x); toast('Couldn’t save.') } };
  const del = $('#deltm'); if (del) del.onclick = async () => { try { await deleteDoc(doc(db, 'teams', t.id)); closeSheet(); go('play', { play: 'teams' }); toast('Team deleted.') } catch (x) { console.error(x); toast('Couldn’t delete.') } };
}
function shareTeam() { const url = SITE + '/#team/' + S.team; (navigator.share ? navigator.share({ title: S.teamCache[S.team].name, text: 'Join my team on NextMatch', url }) : navigator.clipboard.writeText(url).then(() => toast('Invite link copied.'))).catch(() => { }) }

/* ================= Create menu, posts, workouts ================= */
const createOpts = () => [['play', 'Quick challenge', 'Challenge a player or post an open match', 'openQuickChallenge()'], ['heart', 'Friends', 'Your friends: challenge or message them', 'openFriends()'], ['camera', 'Create a post', FEATURES.uploads ? 'Photo or video from your game' : 'Photos and highlights from your game', "newPost('Highlight')"], ['users', 'Create a team', 'Roster and team chat', 'createTeam()'], ['trophy', 'Create a tournament', 'Bracket, entry fee and prize', "createLeague('tournament')"], ['today', 'Create a league', 'Cost, game days, rules, free agents', "createLeague('season')"], ['whistle', 'Post an open run', 'Open gym or run: time, address, cost', 'postRun()'], ...(FEATURES.workouts ? [['dumbbell', 'Log a workout', 'Training and fitness points', "newPost('Training')"]] : []), ['whistle', 'Practice scoreboard', 'Run the clock and score', 'startGame()'], ['trophy', 'Organizer dashboard', 'Your games, weekly games, tournaments and rec center pages', 'orgDash()']];
// Quick challenge from the ＋ menu: the same two choices as on the Today page.
function openQuickChallenge() { if (needPlan()) return; sheet(`<h2>Quick challenge</h2><p class="muted" style="margin-bottom:14px">Who are you playing?</p><div class="qc-grid">${qcOptions()}</div>`) }
// Phones: the choices pop up above the ＋ button, each in its own rounded box, and ＋ turns into ✕.
// Computers: the same choices in a panel.
function openCreate() {
  if (!canPlay() && !$('#fab')) return openPlans(isScout() && isPaid() ? 'play' : 'play');
  if (innerWidth >= 960) return sheet(`<h2>What’s the play?</h2>${createOpts().map(o => `<button class="create-opt" onclick="closeSheet();${o[3]}"><span class="ic">${ic(o[0])}</span><span><b>${o[1]}</b><small>${o[2]}</small></span><span class="muted">›</span></button>`).join('')}`);
  if ($('#fab')) return closeCreate();
  const menu = document.createElement('div'); menu.id = 'fab'; menu.className = 'fab'; menu.setAttribute('role', 'menu');
  menu.innerHTML = `<div class="fab-back" onclick="closeCreate()"></div><div class="fab-list">${createOpts().map((o, i, all) => `<button class="fab-opt" role="menuitem" style="--d:${(all.length - 1 - i) * 40}ms" onclick="closeCreate();${o[3]}"><span class="ic">${ic(o[0])}</span><b>${o[1]}</b></button>`).join('')}</div>`;
  document.body.appendChild(menu); $('.tab-create')?.classList.add('open'); $('.tab-create')?.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => menu.classList.add('in'));
}
function closeCreate() {
  const m = $('#fab'); if (!m) return; m.classList.remove('in'); $('.tab-create')?.classList.remove('open'); $('.tab-create')?.setAttribute('aria-expanded', 'false');
  setTimeout(() => m.remove(), 220);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#fab')) closeCreate() });
// Create post: a full page like Facebook and Instagram. Photos come from the in-app camera or your library.
// Without photo/video storage turned on (FEATURES.uploads), photos are shrunk and saved with the post; videos need storage.
// Result picture for posting after a game: final score, both sides with their profile pictures (or initials),
// the winner highlighted, the game mode, the place and the date. Drawn on a canvas and handed to Create post.
// Players pick a color theme and a layout under the picture in Create post; the last pick is remembered.
const loadImg = src => new Promise(ok => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src });
const CARD_THEMES = [
  { id: 'ice', name: 'Ice', bg: ['#08223a', '#0d5a92', '#3fa9f5'], lines: 'rgba(255,255,255,.07)', ink: '#fff', sub: 'rgba(255,255,255,.75)', win: ['#fff1a8', '#f0c232', '#b37d0c', '#f7d76a'], winInk: '#3a2702', chip: 'rgba(255,255,255,.14)' },
  { id: 'gold', name: 'Midnight Gold', bg: ['#050505', '#16130b', '#2b2414'], lines: 'rgba(240,194,50,.10)', ink: '#fff', sub: 'rgba(255,255,255,.65)', win: ['#fff1a8', '#f0c232', '#b37d0c', '#f7d76a'], winInk: '#2a1c00', chip: 'rgba(240,194,50,.16)' },
  { id: 'hardwood', name: 'Hardwood', bg: ['#5a2d0c', '#a65a1f', '#d99150'], lines: 'rgba(255,255,255,.10)', ink: '#fff', sub: 'rgba(255,255,255,.8)', win: ['#ffffff', '#ffe7c2', '#ffc46b', '#ffffff'], winInk: '#5a2d0c', chip: 'rgba(0,0,0,.18)' },
  { id: 'turf', name: 'Turf', bg: ['#06290f', '#0f5a24', '#2f9a48'], lines: 'rgba(255,255,255,.10)', ink: '#fff', sub: 'rgba(255,255,255,.78)', win: ['#f4ffb0', '#d7f23a', '#8fb310', '#e9ff7a'], winInk: '#1d2a00', chip: 'rgba(255,255,255,.14)' },
  { id: 'fire', name: 'Fire', bg: ['#2a0505', '#8f1414', '#ff6a2b'], lines: 'rgba(255,255,255,.08)', ink: '#fff', sub: 'rgba(255,255,255,.78)', win: ['#fff6c7', '#ffd34d', '#ff9a1f', '#ffe27a'], winInk: '#3a0d00', chip: 'rgba(0,0,0,.2)' },
  { id: 'clean', name: 'Clean White', bg: ['#ffffff', '#f2f6f9', '#e3ebf1'], lines: 'rgba(11,42,63,.06)', ink: '#0b2a3f', sub: 'rgba(11,42,63,.6)', win: ['#1a8cff', '#0d5a92', '#08223a', '#1a8cff'], winInk: '#fff', chip: 'rgba(11,42,63,.08)' },
];
const CARD_LAYOUTS = [{ id: 'split', name: 'Side by side' }, { id: 'stack', name: 'Winner on top' }, { id: 'score', name: 'Big score' }];
function cardStyle() { try { return JSON.parse(localStorage.getItem('nm-card') || '{}') } catch { return {} } }
async function makeResultCard(r, style = cardStyle()) {
  const T = CARD_THEMES.find(t => t.id === style.theme) || CARD_THEMES[0], layout = CARD_LAYOUTS.some(l => l.id === style.layout) ? style.layout : 'split';
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  try { await Promise.all(['900 100px "Big Shoulders Display"', 'italic 900 60px Figtree', '700 30px Figtree', '600 30px Figtree'].map(f => document.fonts.load(f))) } catch { }
  const flag = r.sport === 'Flag football';
  const bg = g.createLinearGradient(0, 0, W * .4, H); T.bg.forEach((col, i) => bg.addColorStop(i / (T.bg.length - 1), col));
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.save(); g.strokeStyle = T.lines; g.lineWidth = 6;
  if (flag) { for (let y = 160; y < H; y += 130) { g.beginPath(); g.moveTo(40, y); g.lineTo(W - 40, y); g.stroke() } }
  else { g.strokeRect(40, 40, W - 80, H - 80); g.beginPath(); g.arc(W / 2, H / 2, 150, 0, 7); g.stroke(); g.beginPath(); g.moveTo(40, H / 2); g.lineTo(W - 40, H / 2); g.stroke(); g.strokeRect(W / 2 - 160, 40, 320, 380); g.strokeRect(W / 2 - 160, H - 420, 320, 380) }
  g.restore();
  // Long names shrink to fit (down to about 60% size) before they get cut off with "…".
  const text = (t, x, y, font, color = T.ink, align = 'center', max = 0) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; if (max) { const m = font.match(/(\d+)px/), big = m ? +m[1] : 0; let px = big; while (g.measureText(t).width > max && px > big * .6) { px -= 2; g.font = font.replace(/\d+px/, px + 'px') } while (g.measureText(t).width > max && t.length > 3) t = t.slice(0, -2).trimEnd() + '…' } g.fillText(t, x, y) };
  const winFill = (x0, y0, x1, y1) => { const gr = g.createLinearGradient(x0, y0, x1, y1); T.win.forEach((col, i) => gr.addColorStop([0, .4, .75, 1][i], col)); return gr };
  const fade = T.id === 'clean' ? 'rgba(11,42,63,.4)' : 'rgba(255,255,255,.55)';
  // Header (same on every layout)
  text('NextMatch', 70, 120, 'italic 900 58px Figtree', T.ink, 'left');
  text('SPORTS & FITNESS', 74, 152, '700 18px Figtree', T.sub, 'left');
  const tag = `${flag ? '🏈' : '🏀'}  ${r.format} ${flag ? 'FLAG' : 'HOOPS'}`.toUpperCase(); g.font = '700 30px Figtree'; const tw = g.measureText(tag).width + 48;
  g.fillStyle = T.chip; g.beginPath(); g.roundRect(W - 70 - tw, 82, tw, 58, 29); g.fill(); text(tag, W - 70 - tw / 2, 122, '700 30px Figtree');
  const win = r.hs === r.as ? '' : r.hs > r.as ? 'h' : 'a';
  const sideOf2 = k => ({ k, ids: (k === 'h' ? r.homeIds : r.awayIds).slice(0, 3), name: k === 'h' ? r.home : r.away, score: k === 'h' ? r.hs : r.as, won: win === k, lost: !!win && win !== k });
  const AVC = ['#2f6fb3', '#7a4bc4', '#c2493d', '#1f8a70', '#c27a12', '#3d5a80'];
  // Profile pictures (or initials) for a side, centered on cx, cy.
  const faces = async (s, cx, cy, big) => {
    const items = s.ids.length ? s.ids.map(u => ({ n: nameOf(u), ph: photoOf(u) })) : [{ n: s.name, ph: '' }];
    const rad = items.length === 1 ? big : big * .72, gap = rad * 1.25, x0 = cx - (items.length - 1) * gap / 2, imgs = await Promise.all(items.map(it => loadImg(it.ph)));
    for (let i = items.length - 1; i >= 0; i--) {
      const x = x0 + i * gap; g.save(); g.beginPath(); g.arc(x, cy, rad + 8, 0, 7); g.fillStyle = s.won ? winFill(x - rad, cy - rad, x + rad, cy + rad) : T.id === 'clean' ? '#fff' : 'rgba(255,255,255,.85)'; g.fill();
      g.beginPath(); g.arc(x, cy, rad, 0, 7); g.clip();
      if (imgs[i]) { const im = imgs[i], k = Math.max(rad * 2 / im.width, rad * 2 / im.height); g.drawImage(im, x - im.width * k / 2, cy - im.height * k / 2, im.width * k, im.height * k) }
      else { g.fillStyle = AVC[[...items[i].n].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVC.length]; g.fillRect(x - rad, cy - rad, rad * 2, rad * 2); text(items[i].n.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase(), x, cy + rad * .36, `900 ${rad}px "Big Shoulders Display"`, '#fff') }
      if (s.lost) { g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - rad, cy - rad, rad * 2, rad * 2) }
      g.restore();
    }
    return rad;
  };
  const badge = (cx, y) => { g.font = '800 30px Figtree'; const lw = g.measureText('WINNER').width + 50; g.fillStyle = winFill(cx - lw / 2, 0, cx + lw / 2, 0); g.beginPath(); g.roundRect(cx - lw / 2, y, lw, 52, 26); g.fill(); text('WINNER', cx, y + 37, '800 30px Figtree', T.winInk) };
  const score = (s, x, y, size, align = 'center') => { g.font = `900 ${size}px "Big Shoulders Display"`; g.textAlign = align; g.fillStyle = s.won ? winFill(x - size / 2, y - size * .8, x + size / 2, y) : s.lost ? fade : T.ink; g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = T.id === 'clean' ? 0 : 18; g.fillText(String(s.score), x, y); g.shadowBlur = 0 };
  const H2 = sideOf2('h'), A2 = sideOf2('a');
  if (layout === 'split') {
    text('FINAL', W / 2, 300, '900 130px "Big Shoulders Display"');
    if (r.mode) text(r.mode, W / 2, 356, '600 34px Figtree', T.sub, 'center', 900);
    for (const [s, cx] of [[H2, W * .27], [A2, W * .73]]) {
      const rad = await faces(s, cx, 560, 108); if (s.won) badge(cx, 560 - rad - 66);
      text(s.name.toUpperCase(), cx, 760, '900 56px "Big Shoulders Display"', s.lost ? fade : T.ink, 'center', 440);
      score(s, cx, 1010, 250);
    }
    text('–', W / 2, 960, '900 120px "Big Shoulders Display"', fade);
  } else if (layout === 'stack') {
    // Winner on top, big; the other side underneath, smaller. A tie keeps home first.
    const [top, bot] = win === 'a' ? [A2, H2] : [H2, A2];
    text('FINAL', 70, 290, '900 110px "Big Shoulders Display"', T.ink, 'left');
    if (r.mode) text(r.mode, 70, 340, '600 32px Figtree', T.sub, 'left', 900);
    g.fillStyle = T.chip; g.beginPath(); g.roundRect(60, 400, W - 120, 330, 40); g.fill();
    await faces(top, 210, 565, 110); if (top.won) badge(210, 420);
    text(top.name.toUpperCase(), 360, 560, '900 64px "Big Shoulders Display"', T.ink, 'left', 420);
    text(top.won ? 'Wins the game' : 'Final', 360, 615, '700 30px Figtree', T.sub, 'left');
    score(top, W - 100, 650, 230, 'right');
    await faces(bot, 210, 900, 82);
    text(bot.name.toUpperCase(), 340, 910, '900 54px "Big Shoulders Display"', bot.lost ? fade : T.ink, 'left', 440);
    score(bot, W - 100, 960, 170, 'right');
  } else {
    // Big score across the middle, small pictures above each number.
    text('FINAL', W / 2, 270, '900 90px "Big Shoulders Display"');
    if (r.mode) text(r.mode, W / 2, 322, '600 32px Figtree', T.sub, 'center', 900);
    for (const [s, cx] of [[H2, W * .27], [A2, W * .73]]) { const rad = await faces(s, cx, 470, 72); if (s.won) badge(cx, 470 - rad - 62); score(s, cx, 860, 340); text(s.name.toUpperCase(), cx, 950, '900 50px "Big Shoulders Display"', s.lost ? fade : T.ink, 'center', 440) }
    text('–', W / 2, 780, '900 140px "Big Shoulders Display"', fade);
  }
  // Footer
  const when = r.when || new Date(), line = [r.venue, when.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })].filter(Boolean).join('  ·  ');
  g.fillStyle = T.id === 'clean' ? 'rgba(11,42,63,.15)' : 'rgba(255,255,255,.25)'; g.fillRect(70, 1130, W - 140, 2);
  text(line, W / 2, 1200, '600 34px Figtree', T.ink, 'center', W - 140);
  text('PLAYED ON NEXTMATCH', W / 2, 1262, '700 24px Figtree', T.sub);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .92));
  return new File([blob], 'nextmatch-final.jpg', { type: 'image/jpeg' });
}
// Post the result: from the scoreboard (practice or a real game) or from a finished game's page.
async function shareResult(r) {
  toast('Making your result picture…');
  let file = null; try { file = await makeResultCard(r) } catch (e) { console.error(e) }
  newPost('Highlight', `${r.home} ${r.hs}, ${r.away} ${r.as}${r.mode ? ' · ' + r.mode : ''}`, file, file ? r : null);
}
function shareFromSB() {
  const r = { sport: G.sport, format: G.format, mode: G.mode?.name || '', home: G.home, away: G.away, hs: G.hs, as: G.as, homeIds: G.roster?.h || [], awayIds: G.roster?.a || [], venue: G.venue === 'Practice' ? '' : G.venue, when: new Date() };
  closeSB(); shareResult(r);
}
function shareGame(id) {
  const g = getGame(id); if (!g?.final) return; closeSheet();
  shareResult({ sport: g.sport, format: g.format, mode: modeFull(g)?.name || '', home: sideName(g, 'home'), away: sideName(g, 'away'), hs: g.final.home, as: g.final.away, homeIds: g.homeTeamId ? [] : g.home || [], awayIds: g.awayTeamId ? [] : g.away || [], venue: g.venue, when: toDate(g.when) });
}
function newPost(kind = 'Highlight', prefill = '', file0 = null, result = null) {
  if (needPlan()) return;
  let media = null; // { file, url, type }
  const sport0 = (S.me.sports || ['Basketball'])[0] === 'Flag football' ? 'Flag football' : 'Basketball';
  sheet(`<form id="np" class="np"><div class="pg-top np-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><h2>${kind === 'Training' ? 'Log a workout' : 'Create post'}</h2><button class="btn btn-primary btn-sm" id="npgo">Post</button></div>
  <div class="np-who">${avatar(myName(), '', photoOf(S.uid))}<div><b>${esc(myName())}</b><span class="np-aud">Public · ${esc(myCity().split(',')[0])}</span></div></div>
  <textarea id="npc" class="np-text" maxlength="1000" placeholder="${kind === 'Training' ? 'What did you work on today?' : `What’s happening on the court, ${esc(first())}?`}">${esc(prefill)}</textarea>
  <div class="np-mention" id="np-mention" hidden></div>
  <div id="np-media"></div><div class="np-tags" id="np-tags"></div>
  <div class="pg-sec"><div class="pg-h">Topic</div><div class="bubs" id="npsp">${POST_TOPICS.map(s => `<button type="button" class="bub big ${topicCls(s)} ${s === sport0 ? 'on' : ''}" aria-pressed="${s === sport0}" data-s="${s}">${s}</button>`).join('')}</div></div>
  <p id="nperr" class="auth-err" hidden></p>
  <div class="np-add"><span>Add to your post</span><button type="button" class="np-tool" id="np-cam" aria-label="Open the camera">${ic('camera')}<small>Camera</small></button><button type="button" class="np-tool" id="np-lib" aria-label="Choose a photo or video">${ic('feed')}<small>Photo/video</small></button><button type="button" class="np-tool" id="np-tag" aria-label="Tag friends">${ic('users')}<small>Tag</small></button></div>
  </form>`, 'postgame');
  let sport = sport0;
  $('#npsp').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; sport = b.dataset.s; $('#npsp').querySelectorAll('.bub').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }) };
  const setMedia = file => {
    if (media) URL.revokeObjectURL(media.url);
    media = file ? { file, url: URL.createObjectURL(file), type: file.type || (file.name?.endsWith('.mp4') ? 'video/mp4' : '') } : null;
    const box = $('#np-media'); if (!box) return; $('#nperr').hidden = true;
    box.innerHTML = media ? `<div class="np-prev">${media.type.startsWith('video/') ? `<video src="${media.url}" controls playsinline autoplay muted loop></video>` : `<img src="${media.url}" alt="Your photo">`}<button type="button" class="np-x" aria-label="Remove">✕</button></div>${media.type.startsWith('video/') && !FEATURES.uploads ? '<p class="muted" style="font-size:13px;margin-top:8px">Videos can be posted once video storage is turned on. Photos work now.</p>' : ''}` : '';
    box.querySelector('.np-x')?.addEventListener('click', () => setMedia(null));
  };
  $('#np-cam').onclick = () => openCamera(setMedia);
  // Tag friends (up to 10). They get a notification.
  const tags = new Set(), drawTags = () => { $('#np-tags').innerHTML = [...tags].map(u => `<span class="np-tag">${avatar(nameOf(u), 'xs', photoOf(u))}${esc(nameOf(u))}<button type="button" data-untag="${u}" aria-label="Remove">✕</button></span>`).join('') };
  $('#np-tags').onclick = e => { const b = e.target.closest('[data-untag]'); if (b) { tags.delete(b.dataset.untag); drawTags() } };
  $('#np-tag').onclick = () => {
    const list = myFriends(); if (!list.length) return toast('Add friends first. Then you can tag them.');
    const box = document.createElement('div'); box.className = 'np-tagpick';
    box.innerHTML = `<div class="np-tagpick-in"><div class="np-grab"></div><div class="pg-h">Tag friends</div>${list.map(u => `<label class="np-tagrow pill-row">${avatar(nameOf(u), 'sm', photoOf(u))}<span>${esc(nameOf(u))}</span><input type="checkbox" value="${u}" ${tags.has(u) ? 'checked' : ''}></label>`).join('')}<button type="button" class="btn btn-primary" style="width:100%;margin-top:10px">Done</button></div>`;
    box.querySelector('.btn').onclick = () => { tags.clear(); box.querySelectorAll('input:checked').forEach(i => tags.size < 10 && tags.add(i.value)); box.remove(); drawTags() };
    box.onclick = e => { if (e.target === box) box.remove() };
    document.body.appendChild(box); swipeDown(box.querySelector('.np-tagpick-in'), () => box.remove());
  };
  $('#np-lib').onclick = () => pickFile('image/*,video/*', false, f => openEditor(f, setMedia));
  // Type @ to tag someone: names show right away (friends first), and narrow down as you type more letters.
  // Tapping a name writes @Name in the post and tags that player (they get a notification).
  const ta = $('#npc'), mbox = $('#np-mention');
  const atWord = () => { const m = /(^|\s)@([^\s@]{0,24})$/.exec(ta.value.slice(0, ta.selectionStart)); return m ? m[2] : null };
  const mentionList = q => {
    const seen = new Set(), out = [], add = u => { if (!u || u === S.uid || seen.has(u) || !ok(u)) return; seen.add(u); out.push(u) };
    myFriends().forEach(add); suggestedPlayers(20).forEach(x => add(x.u)); S.players.filter(p => roleOf(p) === 'player').sort((a, b) => (b.rp || 0) - (a.rp || 0)).forEach(p => add(p.id));
    const n = norm(q || ''); return out.filter(u => !n || norm(nameOf(u)).split(/\s+/).some(w => w.startsWith(n)) || norm(nameOf(u)).startsWith(n)).slice(0, 8);
  };
  const drawMention = () => {
    const q = atWord(); if (q === null) { mbox.hidden = true; return }
    const list = mentionList(q);
    mbox.hidden = !list.length;
    mbox.innerHTML = list.map(u => `<button type="button" class="pill-row np-mrow" data-m="${u}">${avatar(nameOf(u), 'sm', photoOf(u))}<span><b>${esc(nameOf(u))}</b><small>${myFriends().includes(u) ? 'Friend' : esc((S.users[u]?.city || '').split(',')[0]) || 'Player'}${tags.has(u) ? ' · Tagged' : ''}</small></span></button>`).join('');
  };
  ta.addEventListener('input', drawMention); ta.addEventListener('click', drawMention); ta.addEventListener('keyup', e => { if (e.key.startsWith('Arrow')) drawMention() });
  mbox.addEventListener('pointerdown', e => e.preventDefault()); // keep the keyboard open
  mbox.onclick = e => {
    const b = e.target.closest('[data-m]'); if (!b) return; const u = b.dataset.m, q = atWord() ?? '';
    const pos = ta.selectionStart, start = pos - q.length - 1, ins = '@' + nameOf(u) + ' ';
    ta.value = ta.value.slice(0, start) + ins + ta.value.slice(pos); ta.selectionStart = ta.selectionEnd = start + ins.length; ta.focus();
    if (tags.size < 10) tags.add(u); else toast('You can tag up to 10 people.'); drawTags(); mbox.hidden = true;
  };
  if (file0) setMedia(file0); // e.g. the result picture after a game
  // Result picture: pick a color theme and a layout right under it; it redraws on each tap.
  if (result) {
    $('#np-media').insertAdjacentHTML('afterend', '<div class="np-style" id="np-style"></div>');
    let busy = false;
    const drawPicker = () => {
      const st = cardStyle(), th = st.theme || 'ice', ly = st.layout || 'split', box = $('#np-style'); if (!box) return;
      box.hidden = !media;
      box.innerHTML = `<div class="pg-h">Picture style</div><div class="np-themes" role="radiogroup" aria-label="Color theme">${CARD_THEMES.map(t => `<button type="button" class="np-theme ${t.id === th ? 'on' : ''}" aria-pressed="${t.id === th}" data-th="${t.id}"><i style="background:linear-gradient(135deg,${t.bg.join(',')})"><em style="background:linear-gradient(135deg,${t.win.join(',')})"></em></i><span>${t.name}</span></button>`).join('')}</div>
      <div class="bubs" role="radiogroup" aria-label="Layout" style="margin-top:10px">${CARD_LAYOUTS.map(l => `<button type="button" class="bub sm ${l.id === ly ? 'on' : ''}" aria-pressed="${l.id === ly}" data-ly="${l.id}">${l.name}</button>`).join('')}</div>`;
    };
    $('#np-style').onclick = async e => {
      const b = e.target.closest('[data-th],[data-ly]'); if (!b || busy) return;
      const st = { ...cardStyle(), ...(b.dataset.th ? { theme: b.dataset.th } : { layout: b.dataset.ly }) };
      try { localStorage.setItem('nm-card', JSON.stringify(st)) } catch { }
      busy = true; drawPicker(); $('#np-style').classList.add('busy');
      try { setMedia(await makeResultCard(result, st)) } catch (x) { console.error(x) } finally { busy = false; $('#np-style')?.classList.remove('busy'); drawPicker() }
    };
    drawPicker();
    $('#np-media').addEventListener('click', e => { if (e.target.closest('.np-x')) setTimeout(drawPicker, 0) });
  }
  $('#np').onsubmit = async e => {
    e.preventDefault(); const cap = $('#npc').value.trim(), err = $('#nperr'), f = media?.file;
    const fail = t => { err.hidden = false; err.textContent = t; $('#npgo').disabled = false; $('#npgo').textContent = 'Post' };
    if (!cap && !f) return fail('Write something or add a photo first.');
    const isVideo = f && media.type.startsWith('video/');
    if (isVideo && !FEATURES.uploads) return fail('Videos can be posted once video storage is turned on. Remove the video or add a photo instead.');
    if (f && f.size > 25 * 1024 * 1024) return fail('That file is over 25 MB. Try a shorter video.');
    $('#npgo').disabled = true; $('#npgo').textContent = f ? 'Posting…' : 'Posting…';
    try {
      let mediaUrl = null, mediaType = null;
      if (f && FEATURES.uploads) {
        // Photos are shrunk first so they upload fast; videos go up as recorded. The button shows how far along it is.
        let body = f, type = media.type;
        if (!isVideo) { const bmp = await decodeImage(f); const data = await encodeImage(bmp, 1440, { quality: 0.8, limit: 2000000 }); bmp.close?.(); body = await (await fetch(data)).blob(); type = 'image/jpeg' }
        const st = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js');
        const r = st.ref(st.getStorage(fb), `posts/${S.uid}/${Date.now()}.${isVideo ? (type.includes('webm') ? 'webm' : type.includes('quicktime') ? 'mov' : 'mp4') : 'jpg'}`);
        const task = st.uploadBytesResumable(r, body, { contentType: type });
        await new Promise((ok, bad) => task.on('state_changed', snap => { const pct = Math.round(snap.bytesTransferred / Math.max(1, snap.totalBytes) * 100); if ($('#npgo')) $('#npgo').textContent = `Uploading ${pct}%` }, bad, ok));
        mediaUrl = await st.getDownloadURL(r); mediaType = type;
      }
      else if (f) { const bmp = await decodeImage(f); mediaUrl = await encodeImage(bmp, 1080, { quality: 0.72, limit: 290000 }); bmp.close?.(); mediaType = 'image/jpeg' }
      // Saved on the phone right away; the server catches up in the background.
      addDoc(collection(db, 'posts'), { ...(tags.size ? { tags: [...tags] } : {}), uid: S.uid, name: myName(), city: myCity(), kind, caption: cap || '📸', sport, art: kind === 'Training' ? 'train' : sport === 'Flag football' ? 'football' : (Math.random() < .5 ? 'ball' : 'court'), mediaUrl, mediaType, likedBy: [], createdAt: serverTimestamp() }).catch(x => { console.error(x); toast('Couldn’t post. Check your connection and try again.') });
      if (media) URL.revokeObjectURL(media.url);
      closeSheet(); go('feed', { feed: 'all' }); toast('Posted.');
    } catch (x) { console.error(x); fail('Couldn’t post. Check your connection and try again.') }
  };
}
// Opens your phone's picker. capture = true asks the phone to go straight to its own camera.
function pickFile(accept, capture, done) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept; if (capture) inp.setAttribute('capture', 'environment');
  inp.style.cssText = 'position:fixed;left:-9999px;opacity:0'; document.body.appendChild(inp);
  inp.onchange = () => { const f = inp.files[0]; inp.remove(); if (f) done(f) };
  inp.click();
}
// In-app camera like Instagram. Tap the button for a photo; hold it to record a video (up to 30 seconds).
// While holding, slide up to zoom in and down to zoom out; pinch with two fingers to zoom any time.
// Filters show live and are baked into the photo or video: the camera picture is drawn through WebGL,
// and photos and videos are taken from that drawing. It never hands off to the phone's own camera app.
const CAM_FILTERS = [
  // name, brightness, contrast, saturation, warmth, tint color, tint amount, fade, vignette
  ['Normal', 0, 1, 1, 0, [1, 1, 1], 0, 0, 0],
  ['Court', .02, 1.1, 1.15, .06, [1, .82, .58], .07, 0, .25],
  ['Ice', .03, 1.05, .85, -.07, [.72, .88, 1], .1, .04, .2],
  ['Night Game', -.05, 1.3, 1.1, -.03, [.55, .68, 1], .08, 0, .45],
  ['Highlight', .02, 1.15, 1.45, .01, [1, 1, 1], 0, 0, .15],
  ['Sunset', .02, 1.05, 1.2, .08, [1, .58, .55], .12, .02, .3],
  ['Retro', .03, .9, .75, .05, [1, .9, .7], .12, .1, .35],
  ['Turf', 0, 1.1, 1.2, -.01, [.72, 1, .72], .08, 0, .2],
  ['Black & White', 0, 1.2, 0, 0, [1, 1, 1], 0, .02, .3]
];
const camSwatch = f => `linear-gradient(135deg, rgb(${f[5].map(v => Math.round(v * 200 + 30)).join(',')}), rgb(${Math.round(120 + f[4] * 900)},${Math.round(140 * f[3] + 40)},${Math.round(170 - f[4] * 900)}))`;
function camRenderer(canvas) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false });
  if (!gl) { const g = canvas.getContext('2d'); return { draw(v, zoom, mirror) { const w = v.videoWidth, h = v.videoHeight, sw = w / zoom, sh = h / zoom; g.save(); if (mirror) { g.translate(canvas.width, 0); g.scale(-1, 1) } g.drawImage(v, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height); g.restore() }, filters: false } }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float;varying vec2 v;uniform sampler2D t;uniform float zoom,mirror,bri,con,sat,temp,tintAmt,fade,vig;uniform vec3 tint;
    void main(){vec2 uv=(v-.5)/zoom+.5;if(mirror>.5)uv.x=1.-uv.x;vec3 c=texture2D(t,uv).rgb;c+=bri;c=(c-.5)*con+.5;
    float l=dot(c,vec3(.299,.587,.114));c=mix(vec3(l),c,sat);c.r+=temp;c.b-=temp;c=mix(c,c*tint*1.15,tintAmt*2.);c=fade+c*(1.-fade);
    c*=1.-vig*smoothstep(.35,.9,distance(v,vec2(.5)));gl_FragColor=vec4(clamp(c,0.,1.),1.);}`));
  gl.linkProgram(prog); gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const U = n => gl.getUniformLocation(prog, n);
  return {
    filters: true,
    draw(v, zoom, mirror, f) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v) } catch { return }
      gl.uniform1f(U('zoom'), zoom); gl.uniform1f(U('mirror'), mirror ? 1 : 0);
      gl.uniform1f(U('bri'), f[1]); gl.uniform1f(U('con'), f[2]); gl.uniform1f(U('sat'), f[3]); gl.uniform1f(U('temp'), f[4]);
      gl.uniform3fv(U('tint'), f[5]); gl.uniform1f(U('tintAmt'), f[6]); gl.uniform1f(U('fade'), f[7]); gl.uniform1f(U('vig'), f[8]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };
}
// Review screen after the camera or a library pick, before a post or a message goes out (like Instagram's editor):
// Filters, Adjust (light and color), Crop (shape, drag/pinch to frame, rotate, flip) and Text you can drag around.
// Everything is drawn through WebGL; photos are saved from that drawing, and videos are played through it once
// and re-recorded with their sound. With no changes the original file is used as is.
// opts.action is the button word ("Send" in chats, "Done" for posts); opts.retake goes back to the camera.
const ED_RATIOS = [['Original', 0], ['Square', 1], ['4:5', 4 / 5], ['9:16', 9 / 16], ['16:9', 16 / 9]];
const ED_COLORS = ['#ffffff', '#0b2a3f', '#ffd54a', '#e5242b', '#3fa9f5', '#3ddc84', '#ff8a3d'];
const ED_ADJ = [['b', 'Brightness'], ['c', 'Contrast'], ['s', 'Saturation'], ['w', 'Warmth']];
function edRenderer(canvas) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false }); if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}'));
  // crop is in the turned-and-flipped picture (top-left origin); rot counts quarter turns clockwise.
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float;varying vec2 v;uniform sampler2D t;uniform vec4 crop;uniform float rot,flip,bri,con,sat,temp,tintAmt,fade,vig;uniform vec3 tint;
    void main(){vec2 d=vec2(crop.x+v.x*crop.z,crop.y+(1.-v.y)*crop.w);if(flip>.5)d.x=1.-d.x;vec2 s=d;
    if(rot>2.5)s=vec2(1.-d.y,d.x);else if(rot>1.5)s=1.-d;else if(rot>.5)s=vec2(d.y,1.-d.x);
    vec3 c=texture2D(t,vec2(s.x,1.-s.y)).rgb;c+=bri;c=(c-.5)*con+.5;
    float l=dot(c,vec3(.299,.587,.114));c=mix(vec3(l),c,sat);c.r+=temp;c.b-=temp;c=mix(c,c*tint*1.15,tintAmt*2.);c=fade+c*(1.-fade);
    c*=1.-vig*smoothstep(.35,.9,distance(v,vec2(.5)));gl_FragColor=vec4(clamp(c,0.,1.),1.);}`));
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null; gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const U = n => gl.getUniformLocation(prog, n);
  return {
    draw(src, c, rot, flip, f, fresh = true) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (fresh) try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src) } catch { return }
      gl.uniform4f(U('crop'), c.x, c.y, c.w, c.h); gl.uniform1f(U('rot'), rot); gl.uniform1f(U('flip'), flip ? 1 : 0);
      gl.uniform1f(U('bri'), f[1]); gl.uniform1f(U('con'), f[2]); gl.uniform1f(U('sat'), f[3]); gl.uniform1f(U('temp'), f[4]);
      gl.uniform3fv(U('tint'), f[5]); gl.uniform1f(U('tintAmt'), f[6]); gl.uniform1f(U('fade'), f[7]); gl.uniform1f(U('vig'), f[8]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };
}
async function openEditor(file, done, opts = {}) {
  const isVideo = (file.type || '').startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name || '');
  const st = { f: 0, adj: { b: 0, c: 0, s: 0, w: 0 }, ratio: 0, rot: 0, flip: false, zoom: 1, cx: .5, cy: .5 };
  const texts = []; let sel = -1, tab = 'filter', closed = false, busy = false, raf = 0, fw = 1, fh = 1, W = 1, H = 1, srcEl = null, url = null, texDirty = true, ro = null;
  const box = document.createElement('div'); box.className = 'ed'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', isVideo ? 'Edit video' : 'Edit photo');
  const tabIc = {
    filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="9" r="6"/><circle cx="15" cy="9" r="6"/><circle cx="12" cy="15" r="6"/></svg>',
    adjust: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
    crop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 2v16h16"/><path d="M2 6h16v16"/></svg>',
    text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19 8.5 5h1L15 19M5 14.5h8"/><path d="M17 11.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM19.5 11v8"/></svg>'
  };
  box.innerHTML = `<div class="ed-top"><button class="ed-x" data-a="back" aria-label="${opts.retake ? 'Retake' : 'Cancel'}">${opts.retake ? '‹' : '✕'}</button>${opts.retake ? '<span class="ed-lbl">Retake</span>' : ''}<span class="ed-sp"></span>${isVideo ? '<button class="ed-x ed-snd" data-a="snd" aria-label="Turn sound on" aria-pressed="false">🔇</button>' : ''}<button class="ed-go" data-a="go">${esc(opts.action || 'Done')} <span aria-hidden="true">→</span></button></div>
  <div class="ed-stage"><div class="ed-frame"><canvas class="ed-cv"></canvas><div class="ed-grid" hidden></div><div class="ed-texts"></div></div></div>
  <div class="ed-panel"></div>
  <nav class="ed-tabs">${[['filter', 'Filters'], ['adjust', 'Adjust'], ['crop', 'Crop'], ['text', 'Text']].map(([k, l]) => `<button class="ed-tab ${k === tab ? 'on' : ''}" data-t="${k}" aria-pressed="${k === tab}">${tabIc[k]}<span>${l}</span></button>`).join('')}</nav>
  <div class="ed-busy" hidden><div><b>Getting your video ready…</b><span>0%</span><small>Keep this screen open.</small></div></div>`;
  document.body.appendChild(box);
  const cv = box.querySelector('.ed-cv'), fr = box.querySelector('.ed-frame'), stage = box.querySelector('.ed-stage'), panel = box.querySelector('.ed-panel'), tl = box.querySelector('.ed-texts');
  const r = edRenderer(cv);
  const close = () => { closed = true; cancelAnimationFrame(raf); ro?.disconnect(); if (srcEl?.pause) { srcEl.pause(); srcEl.removeAttribute('src'); srcEl.load?.() } if (url) URL.revokeObjectURL(url); box.remove(); document.removeEventListener('keydown', onKey) };
  const finishWith = f => { close(); done(f) };
  const onKey = e => { if (e.key === 'Escape' && !busy && !e.target.closest?.('input')) back() };
  document.addEventListener('keydown', onKey);
  // Load the picture or video. If it can't be edited here, it goes through unchanged.
  try {
    if (!r) throw 0;
    if (isVideo) {
      url = URL.createObjectURL(file);
      const v = document.createElement('video'); v.className = 'ed-src'; v.playsInline = true; v.muted = true; v.loop = true; v.preload = 'auto'; v.setAttribute('playsinline', ''); v.src = url; box.appendChild(v);
      await new Promise((ok, bad) => { v.onloadeddata = ok; v.onerror = bad; setTimeout(bad, 12000) });
      W = v.videoWidth; H = v.videoHeight; if (!W || !H) throw 0; srcEl = v; v.play().catch(() => { });
    } else {
      const bmp = await decodeImage(file), k = Math.min(1, 2160 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k)); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      W = c.width; H = c.height; srcEl = c;
    }
  } catch { if (!closed) finishWith(file); return }
  if (closed) return;
  const dW = () => st.rot % 2 ? H : W, dH = () => st.rot % 2 ? W : H;
  // The kept part of the (turned and flipped) picture, as fractions of it.
  const cropRect = () => {
    const A = st.ratio || dW() / dH(); let cw = 1, ch = 1;
    if (dW() / dH() > A) cw = A * dH() / dW(); else ch = dW() / (A * dH());
    cw /= st.zoom; ch /= st.zoom;
    st.cx = Math.min(1 - cw / 2, Math.max(cw / 2, st.cx)); st.cy = Math.min(1 - ch / 2, Math.max(ch / 2, st.cy));
    return { x: st.cx - cw / 2, y: st.cy - ch / 2, w: cw, h: ch };
  };
  const dims = max => { const c = cropRect(), ow = c.w * dW(), oh = c.h * dH(), k = Math.min(1, max / Math.max(ow, oh)); return { w: Math.max(2, Math.round(ow * k / 2) * 2), h: Math.max(2, Math.round(oh * k / 2) * 2) } };
  const params = () => { const f = CAM_FILTERS[st.f], a = st.adj; return [f[0], f[1] + a.b * .25, f[2] * (1 + a.c * .5), f[3] * (1 + a.s), f[4] + a.w * .12, f[5], f[6], f[7], f[8]] };
  const untouched = () => !st.f && !st.adj.b && !st.adj.c && !st.adj.s && !st.adj.w && !st.ratio && !st.rot && !st.flip && st.zoom === 1 && !texts.some(t => t.text.trim());
  const draw = () => { if (srcEl && !closed) { r.draw(srcEl, cropRect(), st.rot, st.flip, params(), isVideo || texDirty); texDirty = false } };
  let queued = false; const redraw = () => { if (isVideo || queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw() }) };
  const drawTexts = (g, w, h) => texts.forEach(t => {
    if (!t.text.trim()) return; const px = t.size * w;
    g.save(); g.font = `800 ${px}px Figtree, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = px * .25; g.shadowOffsetY = px * .04; g.fillStyle = t.color;
    g.fillText(t.text, t.x * w, t.y * h); g.restore();
  });
  const showTexts = () => { tl.innerHTML = texts.map((t, i) => `<div class="ed-t ${i === sel ? 'sel' : ''} ${t.text.trim() ? '' : 'empty'}" data-i="${i}" style="left:${t.x * 100}%;top:${t.y * 100}%;color:${t.color};font-size:${t.size * fw}px">${esc(t.text.trim() ? t.text : 'Type below')}</div>`).join('') };
  // Fit the frame to the space between the top bar and the tools.
  const layout = () => {
    if (closed) return; const { w: ow, h: oh } = dims(1e9), sr = stage.getBoundingClientRect(), sw = Math.max(40, sr.width - 28), sh = Math.max(40, sr.height - 12);
    fw = Math.min(sw, sh * ow / oh); fh = fw * oh / ow; fr.style.width = fw + 'px'; fr.style.height = fh + 'px';
    const p = dims(isVideo ? 1080 : 1440); if (!busy && cv.width !== p.w || cv.height !== p.h) { cv.width = p.w; cv.height = p.h }
    showTexts(); draw();
  };
  ro = window.ResizeObserver ? new ResizeObserver(() => layout()) : null; ro?.observe(stage); addEventListener('resize', layout, { once: true });
  const exp = { on: false, comp: null, g: null, out: box.querySelector('.ed-busy span') };
  const loop = () => {
    if (closed) return;
    if (isVideo && srcEl.readyState >= 2) {
      draw();
      if (exp.on) { exp.g.drawImage(cv, 0, 0, exp.comp.width, exp.comp.height); drawTexts(exp.g, exp.comp.width, exp.comp.height); if (isFinite(srcEl.duration) && srcEl.duration) exp.out.textContent = Math.min(99, Math.round(srcEl.currentTime / srcEl.duration * 100)) + '%' }
    }
    raf = requestAnimationFrame(loop);
  };
  // Tool panels
  const slider = (k, l) => `<label class="ed-sl"><span>${l}</span><input type="range" min="-100" max="100" step="1" value="${Math.round(st.adj[k] * 100)}" data-adj="${k}" aria-label="${l}"><output>${Math.round(st.adj[k] * 100)}</output></label>`;
  const showPanel = () => {
    box.querySelectorAll('.ed-tab').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-pressed', b.dataset.t === tab) });
    box.querySelector('.ed-grid').hidden = tab !== 'crop';
    if (tab === 'filter') panel.innerHTML = `<div class="ed-row">${CAM_FILTERS.map((f, i) => `<button class="cam-sw ${i === st.f ? 'on' : ''}" data-f="${i}" aria-label="${f[0]} filter" aria-pressed="${i === st.f}"><i style="background:${camSwatch(f)}"></i><span>${f[0]}</span></button>`).join('')}</div>`;
    else if (tab === 'adjust') panel.innerHTML = `<div class="ed-sls">${ED_ADJ.map(([k, l]) => slider(k, l)).join('')}</div>`;
    else if (tab === 'crop') panel.innerHTML = `<div class="ed-chips">${ED_RATIOS.map(([l, v]) => `<button class="ed-chip ${st.ratio === v ? 'on' : ''}" data-r="${v}" aria-pressed="${st.ratio === v}">${l}</button>`).join('')}</div>
      <div class="ed-chips"><button class="ed-chip" data-a="rot">↻ Rotate</button><button class="ed-chip ${st.flip ? 'on' : ''}" data-a="flip" aria-pressed="${st.flip}">⇋ Flip</button><button class="ed-chip" data-a="reset">Reset</button></div>
      <p class="ed-hint">Drag the picture to move it · pinch or use the slider to zoom</p><label class="ed-sl ed-zoom"><span>Zoom</span><input type="range" min="1" max="4" step=".01" value="${st.zoom}" data-zoom aria-label="Zoom"><output>${st.zoom.toFixed(1)}×</output></label>`;
    else {
      const t = texts[sel];
      panel.innerHTML = `<div class="ed-trow"><input class="ed-in" maxlength="80" placeholder="${t ? 'Type your text…' : 'Tap “Add text”'}" value="${t ? esc(t.text) : ''}" ${t ? '' : 'disabled'} aria-label="Text"><button class="ed-chip on" data-a="addt">＋ Add text</button></div>
      ${t ? `<div class="ed-trow"><div class="ed-cols">${ED_COLORS.map(c => `<button class="ed-col ${t.color === c ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Color"></button>`).join('')}</div><button class="ed-chip" data-a="delt" aria-label="Remove text">🗑</button></div>
      <label class="ed-sl ed-zoom"><span>Size</span><input type="range" min="4" max="22" step=".5" value="${t.size * 100}" data-tsize aria-label="Text size"><output>${Math.round(t.size * 100)}</output></label>` : '<p class="ed-hint">Add words on top. Drag them to move.</p>'}`;
    }
    if (tab === 'filter') panel.querySelector('.cam-sw.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  };
  const addText = () => { texts.push({ text: '', color: '#ffffff', size: .09, x: .5, y: .35 + (texts.length % 4) * .1 }); sel = texts.length - 1; showPanel(); showTexts(); panel.querySelector('.ed-in')?.focus() };
  const setTab = t => { tab = t; if (t === 'text' && !texts.length) return addText(); if (t !== 'text') sel = -1; showPanel(); showTexts() };
  panel.addEventListener('input', e => {
    const el = e.target, out = el.parentElement.querySelector('output');
    if (el.dataset.adj) { st.adj[el.dataset.adj] = el.value / 100; out.textContent = el.value }
    else if ('zoom' in el.dataset) { st.zoom = +el.value; out.textContent = st.zoom.toFixed(1) + '×'; return layout() }
    else if ('tsize' in el.dataset && texts[sel]) { texts[sel].size = el.value / 100; out.textContent = Math.round(el.value); showTexts() }
    else if (el.classList.contains('ed-in') && texts[sel]) { texts[sel].text = el.value; showTexts() }
    redraw();
  });
  panel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.f) { st.f = +b.dataset.f; showPanel(); return redraw() }
    if (b.dataset.r !== undefined) { st.ratio = +b.dataset.r; st.zoom = 1; st.cx = st.cy = .5; showPanel(); return layout() }
    if (b.dataset.c && texts[sel]) { texts[sel].color = b.dataset.c; showPanel(); return showTexts() }
    const a = b.dataset.a;
    if (a === 'rot') { st.rot = (st.rot + 1) % 4; st.cx = st.cy = .5; layout() }
    else if (a === 'flip') { st.flip = !st.flip; showPanel(); redraw() }
    else if (a === 'reset') { Object.assign(st, { ratio: 0, rot: 0, flip: false, zoom: 1, cx: .5, cy: .5 }); showPanel(); layout() }
    else if (a === 'addt') addText();
    else if (a === 'delt') { texts.splice(sel, 1); sel = texts.length - 1; showPanel(); showTexts() }
  });
  // On the picture: drag text to move it (tap it to change it); in Crop, drag to move the picture and pinch to zoom.
  const pts = new Map(); let drag = null;
  fr.addEventListener('pointerdown', e => {
    if (busy) return; fr.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const te = e.target.closest('.ed-t');
    if (te && pts.size === 1) drag = { kind: 'text', i: +te.dataset.i, x: e.clientX, y: e.clientY, moved: 0 };
    else if (tab === 'crop' && pts.size === 1) drag = { kind: 'pan', x: e.clientX, y: e.clientY };
    else if (tab === 'crop' && pts.size === 2) { const [p, q] = [...pts.values()]; drag = { kind: 'pinch', d: Math.hypot(p.x - q.x, p.y - q.y) || 1, z: st.zoom } }
  });
  fr.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (!drag) return;
    if (drag.kind === 'text') {
      const t = texts[drag.i], dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
      t.x = Math.min(1, Math.max(0, t.x + dx / fw)); t.y = Math.min(1, Math.max(0, t.y + dy / fh));
      const el = tl.querySelector(`[data-i="${drag.i}"]`); if (el) { el.style.left = t.x * 100 + '%'; el.style.top = t.y * 100 + '%' }
    } else if (drag.kind === 'pan') {
      const c = cropRect(); st.cx -= (e.clientX - drag.x) / fw * c.w; st.cy -= (e.clientY - drag.y) / fh * c.h; drag.x = e.clientX; drag.y = e.clientY; redraw();
    } else if (drag.kind === 'pinch' && pts.size === 2) {
      const [p, q] = [...pts.values()]; st.zoom = Math.min(4, Math.max(1, drag.z * Math.hypot(p.x - q.x, p.y - q.y) / drag.d));
      const z = panel.querySelector('[data-zoom]'); if (z) { z.value = st.zoom; z.parentElement.querySelector('output').textContent = st.zoom.toFixed(1) + '×' } layout();
    }
  });
  const lift = e => {
    if (!pts.delete(e.pointerId)) return;
    if (drag?.kind === 'text' && drag.moved < 6) { sel = drag.i; tab = 'text'; showPanel(); showTexts(); panel.querySelector('.ed-in')?.focus() }
    else if (drag?.kind === 'text') { sel = drag.i; if (tab === 'text') showPanel(); showTexts() }
    if (pts.size === 1 && tab === 'crop') { const [p] = [...pts.values()]; drag = { kind: 'pan', ...p } } else if (!pts.size) drag = null;
  };
  fr.addEventListener('pointerup', lift); fr.addEventListener('pointercancel', lift);
  // Save: photos are drawn once at full size; videos are played through the edits once and recorded with their sound.
  function back() { if (busy) return; close(); opts.retake?.() }
  const finish = () => {
    if (busy) return;
    if (untouched()) return finishWith(file);
    if (!isVideo) {
      busy = true; const { w, h } = dims(2160), out = document.createElement('canvas'); out.width = w; out.height = h; cv.width = w; cv.height = h; texDirty = true; draw();
      const g = out.getContext('2d'); g.drawImage(cv, 0, 0); drawTexts(g, w, h);
      return out.toBlob(b => finishWith(b ? new File([b], 'photo.jpg', { type: 'image/jpeg' }) : file), 'image/jpeg', 0.92);
    }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { toast('This phone can’t save video edits, so the original is used.'); return finishWith(file) }
    busy = true; box.querySelector('.ed-busy').hidden = false;
    const v = srcEl; let actx = null, dest = null;
    // Sound: the video's audio is routed into the recording (and not out of the speaker) while it plays through.
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); const s = actx.createMediaElementSource(v); dest = actx.createMediaStreamDestination(); s.connect(dest); actx.resume?.() } catch { dest = null }
    v.pause(); v.loop = false; v.muted = false; try { v.currentTime = 0 } catch { }
    const { w, h } = dims(1920); cv.width = w; cv.height = h; exp.comp = document.createElement('canvas'); exp.comp.width = w; exp.comp.height = h; exp.g = exp.comp.getContext('2d');
    draw(); exp.g.drawImage(cv, 0, 0, w, h); drawTexts(exp.g, w, h);
    const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const stream = new MediaStream([...exp.comp.captureStream(30).getVideoTracks(), ...(dest ? dest.stream.getAudioTracks() : [])]);
    const chunks = [], rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 5000000 });
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.onstop = () => { exp.on = false; actx?.close?.(); const t = (rec.mimeType || type || 'video/mp4').split(';')[0], blob = new Blob(chunks, { type: t }); if (!closed) finishWith(blob.size ? new File([blob], 'video.' + (t.includes('webm') ? 'webm' : 'mp4'), { type: t }) : file) };
    const end = () => { if (rec.state === 'recording') rec.stop() };
    v.onended = end; if (isFinite(v.duration)) setTimeout(end, (v.duration + 4) * 1000);
    rec.start(); exp.on = true;
    v.play().catch(() => { v.muted = true; v.play().catch(end) });
  };
  box.addEventListener('click', e => {
    const tb = e.target.closest('.ed-tab'); if (tb && !busy) return setTab(tb.dataset.t);
    const a = e.target.closest('.ed-top [data-a]')?.dataset.a;
    if (a === 'back') back(); else if (a === 'go') finish();
    else if (a === 'snd') { srcEl.muted = !srcEl.muted; const b = box.querySelector('.ed-snd'); b.textContent = srcEl.muted ? '🔇' : '🔊'; b.setAttribute('aria-pressed', !srcEl.muted); b.setAttribute('aria-label', srcEl.muted ? 'Turn sound on' : 'Turn sound off'); srcEl.play().catch(() => { }) }
  });
  showPanel(); layout(); if (isVideo) loop();
}
async function openCamera(done, opts = {}) {
  // mic is kept separate from the picture so flipping the camera mid-video keeps the sound recording.
  let facing = 'environment', stream = null, mic = null, switching = false, rec = null, chunks = [], holdTimer = 0, startAt = 0, tick = 0, closed = false, raf = 0;
  let zoom = 1, filter = 0, flash = false, renderer = null; // starts on Normal each time, like Instagram
  const box = document.createElement('div'); box.className = 'cam'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Camera');
  box.innerHTML = `<video class="cam-src" autoplay playsinline muted></video><canvas class="cam-view"></canvas><div class="cam-flash"></div>
  <div class="cam-top"><button class="cam-btn" data-a="close" aria-label="Close camera">✕</button><span class="cam-rec" hidden>● <b>0:00</b></span><span class="cam-zoom" hidden>1.0×</span></div>
  <div class="cam-name" aria-live="polite"></div>
  <div class="cam-msg" hidden><b>Camera can’t open here</b><p></p><button class="btn btn-primary btn-sm" data-a="lib">Choose from your photos</button></div>
  <div class="cam-tray" hidden>${CAM_FILTERS.map((f, i) => `<button class="cam-sw ${i === filter ? 'on' : ''}" data-f="${i}" aria-label="${f[0]} filter"><i style="background:${camSwatch(f)}"></i><span>${f[0]}</span></button>`).join('')}</div>
  <div class="cam-bottom"><button class="cam-ico" data-a="lib" aria-label="Choose from your photos"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-5 4 4 3-3 4 4"/></svg></button><button class="cam-ico" data-a="flash" aria-label="Flash off" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M13 5.5 8.5 13h3.5l-1 5.5 4.5-7.5H12z"/></svg></button>
  <button class="cam-shutter" aria-label="Tap for a photo, hold for a video"><i></i></button>
  <button class="cam-ico" data-a="flip" aria-label="Switch camera"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 9a7.5 7.5 0 0 1 13-2.5l1.5 2"/><path d="M19.5 4.5v4h-4"/><path d="M19 15a7.5 7.5 0 0 1-13 2.5l-1.5-2"/><path d="M4.5 19.5v-4h4"/></svg></button><button class="cam-ico" data-a="fx" aria-label="Filters" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="13" r="8"/><circle cx="8.3" cy="11.5" r=".6" fill="currentColor"/><circle cx="13.7" cy="11.5" r=".6" fill="currentColor"/><path d="M8 15.5a4 4 0 0 0 6 0"/><path d="M19 2.5v4M17 4.5h4M21.5 8v2M20.5 9h2"/></svg></button></div>
  <p class="cam-hint">${opts.photoOnly ? 'Tap for a photo · double-tap to flip' : 'Tap for photo · hold for video · double-tap to flip'}</p>`;
  document.body.appendChild(box);
  const src = box.querySelector('.cam-src'), view = box.querySelector('.cam-view'), shutter = box.querySelector('.cam-shutter');
  const showName = text => { const n = box.querySelector('.cam-name'); n.textContent = text; n.classList.remove('show'); void n.offsetWidth; n.classList.add('show') };
  const setZoom = z => { zoom = Math.min(5, Math.max(1, z)); const zl = box.querySelector('.cam-zoom'); zl.hidden = zoom < 1.05 && !rec; zl.textContent = zoom.toFixed(1) + '×' };
  const setFilter = i => { filter = (i + CAM_FILTERS.length) % CAM_FILTERS.length; box.querySelectorAll('.cam-sw').forEach((b, j) => b.classList.toggle('on', j === filter)); box.querySelector(`.cam-sw[data-f="${filter}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); showName(CAM_FILTERS[filter][0]) };
  const torch = on => { const t = stream?.getVideoTracks()[0]; if (t?.getCapabilities?.().torch) t.applyConstraints({ advanced: [{ torch: on }] }).catch(() => { }); return !!t?.getCapabilities?.().torch };
  const stop = () => { cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); mic?.getTracks().forEach(t => t.stop()); stream = mic = null };
  const close = () => { closed = true; clearInterval(tick); clearTimeout(holdTimer); if (rec?.state === 'recording') rec.stop(); stop(); box.remove() };
  const loop = () => { if (closed) return; if (stream && src.videoWidth) { const w = src.videoWidth, h = src.videoHeight, k = Math.min(1, 1920 / Math.max(w, h)); if (view.width !== Math.round(w * k) && rec?.state !== 'recording') { view.width = Math.round(w * k); view.height = Math.round(h * k) } renderer.draw(src, zoom, facing === 'user', CAM_FILTERS[filter]) } raf = requestAnimationFrame(loop) };
  // (Re)starts the picture. While a video is recording, only the picture is swapped: the canvas keeps
  // its last frame until the other camera is ready, and the microphone keeps going.
  const start = async () => {
    cancelAnimationFrame(raf); stream?.getVideoTracks().forEach(t => t.stop()); stream = null;
    const recording = rec?.state === 'recording';
    if (!navigator.mediaDevices?.getUserMedia) { stream = null } else try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: !mic && !recording }) }
    catch { try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } }) } catch { stream = null } }
    if (closed) return stop();
    if (stream && !mic && stream.getAudioTracks().length) mic = new MediaStream(stream.getAudioTracks());
    if (!stream && recording) endVideo();
    if (!stream) {
      const preview = location.hostname.includes('claude') || window.self !== window.top;
      box.querySelector('.cam-msg p').textContent = preview ? 'The preview link isn’t allowed to use cameras. In the NextMatch app on your phone, this screen shows your camera.' : 'NextMatch needs permission to use your camera and microphone. Tap Allow when your phone asks, or turn it on for NextMatch in your phone’s settings (iPhone: Settings → Apps → Safari → Camera).';
      box.querySelector('.cam-msg').hidden = false; box.classList.add('no-cam'); return;
    }
    src.srcObject = stream; src.play?.().catch(() => { });
    renderer ??= camRenderer(view);
    if (!renderer.filters) box.querySelector('[data-a="fx"]').hidden = true;
    // The front camera is shown like a mirror, and photos and videos from it are saved mirrored too (as you saw them).
    if (!recording) setZoom(1); loop();
  };
  // Photo: the filtered, zoomed drawing. Front camera with flash on: the screen flashes white first.
  const flipCam = () => { if (switching || box.classList.contains('no-cam')) return; switching = true; facing = facing === 'user' ? 'environment' : 'user'; start().finally(() => { switching = false }) };
  const edit = f => { close(); openEditor(f, done, { ...opts, retake: () => openCamera(done, opts) }) };
  const photo = async () => {
    if (!stream) return;
    if (flash && facing === 'user') { box.classList.add('flashing'); await new Promise(r => setTimeout(r, 180)) }
    else if (flash) { torch(true); await new Promise(r => setTimeout(r, 350)) }
    renderer.draw(src, zoom, facing === 'user', CAM_FILTERS[filter]);
    view.toBlob(b => { box.classList.remove('flashing'); if (flash) torch(false); if (!b) return; edit(new File([b], 'photo.jpg', { type: 'image/jpeg' })) }, 'image/jpeg', 0.9);
  };
  const startVideo = () => {
    if (opts.photoOnly) return photo(); // e.g. comments take photos only
    if (!window.MediaRecorder || !view.captureStream) return toast('Video isn’t supported on this phone. Tap for a photo.');
    const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const out = new MediaStream([...view.captureStream(30).getVideoTracks(), ...(mic ? mic.getAudioTracks() : [])]);
    chunks = []; rec = new MediaRecorder(out, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 2500000 });
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.onstop = () => { if (flash) torch(false); const t = (rec.mimeType || type || 'video/mp4').split(';')[0], blob = new Blob(chunks, { type: t }); if (!closed && blob.size) edit(new File([blob], 'video.' + (t.includes('webm') ? 'webm' : 'mp4'), { type: t })) };
    if (flash && facing !== 'user') torch(true);
    rec.start(); startAt = Date.now(); box.classList.add('recording'); box.querySelector('.cam-rec').hidden = false; box.querySelector('.cam-tray').hidden = true;
    tick = setInterval(() => { const s = Math.floor((Date.now() - startAt) / 1000); box.querySelector('.cam-rec b').textContent = `0:${String(s).padStart(2, '0')}`; box.style.setProperty('--p', Math.min(1, (Date.now() - startAt) / 30000)); if (s >= 30) endVideo() }, 100);
  };
  const endVideo = () => { clearInterval(tick); box.classList.remove('recording'); box.style.setProperty('--p', 0); if (rec?.state === 'recording') rec.stop() };
  // Shutter: tap = photo, hold = video; while holding, slide up to zoom in and down to zoom out.
  let holdY = 0, holdZoom = 1;
  shutter.addEventListener('pointerdown', e => { e.preventDefault(); if (!stream) return; shutter.setPointerCapture?.(e.pointerId); holdY = e.clientY; holdZoom = zoom; holdTimer = setTimeout(() => { holdTimer = 0; startVideo() }, 300) });
  shutter.addEventListener('pointermove', e => { if (rec?.state === 'recording') setZoom(holdZoom + (holdY - e.clientY) / 120) });
  const release = () => { if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; photo() } else if (rec?.state === 'recording') endVideo() };
  shutter.addEventListener('pointerup', release); shutter.addEventListener('pointercancel', () => { if (rec?.state === 'recording') endVideo() });
  shutter.addEventListener('contextmenu', e => e.preventDefault());
  shutter.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); photo() } });
  // On the picture: pinch with two fingers to zoom; swipe left or right to change filters.
  // Double-tap anywhere on the picture to switch between the front and back camera, even while recording.
  const pts = new Map(); let pinch0 = 0, pinchZoom = 1, swipeX = null, tapAt = 0, downAt = 0, downX = 0, downY = 0;
  view.addEventListener('pointerdown', e => { pts.set(e.pointerId, e); if (pts.size === 1) { downAt = Date.now(); downX = e.clientX; downY = e.clientY } if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); pinchZoom = zoom; swipeX = null } else swipeX = e.clientX });
  view.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e); if (pts.size === 2 && pinch0) { const [a, b] = [...pts.values()]; setZoom(pinchZoom * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch0) } });
  const up = e => {
    if (pts.size === 1 && Date.now() - downAt < 300 && Math.hypot(e.clientX - downX, e.clientY - downY) < 24) { if (Date.now() - tapAt < 350) { tapAt = 0; flipCam() } else tapAt = Date.now() }
    if (pts.size === 1 && swipeX !== null && !rec && renderer?.filters) { const dx = e.clientX - swipeX; if (Math.abs(dx) > 60) setFilter(filter + (dx < 0 ? 1 : -1)) } pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; swipeX = null; if (zoom < 1.05) setZoom(1) };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  box.addEventListener('click', e => {
    const sw = e.target.closest('[data-f]'); if (sw) return setFilter(+sw.dataset.f);
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') close();
    else if (a === 'flip') flipCam()
    else if (a === 'lib') { close(); pickFile(opts.photoOnly ? 'image/*' : 'image/*,video/*', false, f => openEditor(f, done, opts)) }
    else if (a === 'fx') { const t = box.querySelector('.cam-tray'); t.hidden = !t.hidden; e.target.closest('[data-a]').setAttribute('aria-pressed', !t.hidden); if (!t.hidden) box.querySelector('.cam-sw.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }
    else if (a === 'flash') { flash = !flash; const b = e.target.closest('[data-a]'); b.classList.toggle('on', flash); b.setAttribute('aria-pressed', flash); b.setAttribute('aria-label', flash ? 'Flash on' : 'Flash off'); showName(flash ? 'Flash on' : 'Flash off') }
  });
  document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape' && document.body.contains(box)) { close(); document.removeEventListener('keydown', esc) } });
  start();
}

function doWorkout(id) {
  const w = WEEKLY.find(x => x.id === id);
  sheet(`<div class="label">Weekly challenge · +${w.fp} FP</div><h2 style="margin-top:8px">${w.t}</h2><p class="muted">${w.d}. You can complete each challenge once a week.</p><form id="wk"><label style="display:flex;gap:10px;align-items:start;margin-top:14px;font-size:14px" for="wkc"><input id="wkc" type="checkbox" required style="width:auto;margin-top:4px;accent-color:var(--brand)">I finished this challenge myself.</label><div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary">Claim +${w.fp} FP</button></div></form>`);
  $('#wk').onsubmit = async e => { e.preventDefault(); const wk = weekKey(); try { await setDoc(doc(db, 'users', S.uid, 'workouts', wk + '_' + id), { challenge: id, week: wk, fp: w.fp, at: serverTimestamp() }); closeSheet(); toast('+' + w.fp + ' fitness points.') } catch (x) { console.error(x); toast('Already claimed this week, or no connection.') } };
}

/* ================= Feed ================= */
// Post pictures: loaded in the background as soon as the posts arrive (before the Feed opens), and each one's
// shape is remembered on the phone, so the Feed opens with pictures in place and nothing jumps when they load.
const MEDIA_AR = (() => { try { return JSON.parse(localStorage.getItem('nm_ar') || '{}') } catch { return {} } })();
let arSave = 0;
function mediaSize(id, w, h) {
  if (!w || !h) return; const r = Math.round(w / h * 1000) / 1000; if (MEDIA_AR[id] === r) return; MEDIA_AR[id] = r;
  clearTimeout(arSave); arSave = setTimeout(() => { const k = Object.keys(MEDIA_AR); k.slice(0, Math.max(0, k.length - 400)).forEach(x => delete MEDIA_AR[x]); try { localStorage.setItem('nm_ar', JSON.stringify(MEDIA_AR)) } catch { } }, 500);
  document.querySelectorAll(`.media[data-ar="${id}"]:not(.sized)`).forEach(m => { m.classList.add('sized'); m.style.setProperty('--ar', r) });
}
const PRELOADED = new Map();
function preloadPosts(list) {
  list.slice(0, 30).forEach(p => {
    if (!p.mediaUrl || PRELOADED.has(p.id)) return;
    if (p.mediaType?.startsWith('video/')) { const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.onloadedmetadata = () => mediaSize(p.id, v.videoWidth, v.videoHeight); v.src = p.mediaUrl; PRELOADED.set(p.id, v) }
    else { const im = new Image(); im.decoding = 'async'; im.onload = () => { mediaSize(p.id, im.naturalWidth, im.naturalHeight); im.decode?.().catch(() => { }) }; im.src = p.mediaUrl; PRELOADED.set(p.id, im) }
  });
  if (PRELOADED.size > 80) [...PRELOADED.keys()].slice(0, PRELOADED.size - 80).forEach(k => PRELOADED.delete(k));
}
function postCard(p) {
  const l = (p.likedBy || []).includes(S.uid), when = toDate(p.createdAt), ar = MEDIA_AR[p.id];
  return `<article class="post" data-k="p${p.id}"><div class="post-head"><button onclick="openProfile('${p.uid}')">${avatar(p.name, '', photoOf(p.uid))}</button><div><button onclick="openProfile('${p.uid}')"><strong>${esc(p.name)}</strong></button>${(p.tags || []).length ? ` <span class="post-with">with ${p.tags.slice(0, 3).map(u => `<button onclick="openProfile('${u}')">${esc(nameOf(u))}</button>`).join(', ')}${p.tags.length > 3 ? ` and ${p.tags.length - 3} more` : ''}</span>` : ''}${p.shareOf ? ' <span class="post-with">shared a post</span>' : ''}<small>${ago(when)} · ${esc(p.city || '')}${p.editedAt ? ' · Edited' : ''}</small></div>${p.kind === 'Training' ? '<span class="kind">Training</span>' : p.sport === 'Lifestyle' ? '<span class="kind life">Lifestyle</span>' : ''}<button class="more" aria-label="More options" onclick="moreMenu('post','${p.id}','${p.uid}')">⋯</button></div>${p.caption || !p.shareOf ? `<p class="cap ${p.mediaUrl || p.shareOf ? '' : 'solo'}">${captionHTML(p)}</p>` : ''}${p.shareOf ? sharedOf(p) : ''}${p.mediaUrl ? `<div class="media natural${ar ? ' sized' : ''}" data-ar="${p.id}"${ar ? ` style="--ar:${ar}"` : ''}>${(p.mediaType?.startsWith('video/') ? `<div class="vid-wrap"><video class="auto-vid" src="${esc(p.mediaUrl)}#t=0.001" muted loop playsinline preload="metadata" onloadedmetadata="mediaSize('${p.id}',this.videoWidth,this.videoHeight)" onclick="vidSound(this)"></video><span class="vid-snd" aria-hidden="true">🔇</span></div>` : `<img src="${esc(p.mediaUrl)}" alt="Photo from ${esc(p.name)}" onload="mediaSize('${p.id}',this.naturalWidth,this.naturalHeight)">`)}</div>` : ''}<div class="acts"><button class="${l ? 'on' : ''}" aria-pressed="${l}" data-like="${p.id}" onclick="like('${p.id}')">${ic('heart', l)} ${(p.likedBy || []).length}</button><button onclick="openComments('${p.id}','${p.uid}')" aria-label="Comments">${ic('chat')} <span data-ccount="${p.id}">${p.comments || 0}</span></button>${p.uid !== S.uid ? `<button onclick="challengeFrom('${p.id}')">${ic('swords')} Challenge</button>` : ''}<button onclick="sharePost('${p.id}')" aria-label="Share">${ic('share')} <span data-scount="${p.id}">${p.shares || 0}</span></button></div></article>`;
}
// A player's profile posts: what they posted and what they were tagged in, newest first, no repeats.
// Copies from the feed win, since they have the latest likes.
function profilePostList(uid) {
  const m = new Map(); [...(S.profilePosts[uid] || []), ...S.posts.filter(x => x.uid === uid || (x.tags || []).includes(uid))].forEach(x => m.set(x.id, x));
  return [...m.values()].sort((a, b) => toDate(b.createdAt) - toDate(a.createdAt));
}
// Post text with each tagged player's @Name turned into a link to their profile.
function captionHTML(p) {
  let h = esc(p.caption || ''); if (!(p.tags || []).length || !h.includes('@')) return h;
  const names = p.tags.map(u => [u, esc('@' + nameOf(u))]).filter(([, n]) => n.length > 1).sort((a, b) => b[1].length - a[1].length);
  for (const [u, n] of names) h = h.split(n).join(`<button class="mention" onclick="openProfile('${u}')">${n}</button>`);
  return h;
}
const visiblePosts = list => list.filter(p => ok(p.uid) && (!p.hidden || p.uid === S.uid) && (FEATURES.workouts || p.kind !== 'Training'));
// The heart changes right away on every copy of the post (feed, reels, comments, profile), then saves.
async function like(id) {
  if (needPlan()) return;
  const copies = [...S.posts, ...Object.values(S.profilePosts).flat()].filter(x => x.id === id); if (!copies.length) return;
  const l = (copies[0].likedBy || []).includes(S.uid);
  const set = on => { copies.forEach(p => { const b = (p.likedBy || []).filter(u => u !== S.uid); p.likedBy = on ? [...b, S.uid] : b }); const n = copies[0].likedBy.length;
    document.querySelectorAll(`[data-like="${id}"]`).forEach(btn => { btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on); btn.innerHTML = `${ic('heart', on)} ${btn.dataset.label || n}`; if (on) { btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop') } }) };
  set(!l); if (navigator.vibrate && !l) navigator.vibrate(8);
  try { await updateDoc(doc(db, 'posts', id), { likedBy: l ? arrayRemove(S.uid) : arrayUnion(S.uid) }) } catch (e) { console.error(e); set(l); toast('Couldn’t save your like.') }
}
function deletePost(id) { sheet(`<h2>Delete this post?</h2><p class="muted">It will be removed for everyone.</p><div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Keep it</button><button class="btn btn-primary" id="dp">Delete</button></div>`); $('#dp').onclick = async () => { try { await deleteDoc(doc(db, 'posts', id)); closeSheet(); toast('Post deleted.') } catch (e) { console.error(e); toast('Couldn’t delete. Try again.') } } }
// Challenge the player who posted (from a post or a reel): opens the challenge page set to the post's sport.
function challengeFrom(pid) {
  if (needPlan()) return;
  const p = S.posts.find(x => x.id === pid) || Object.values(S.profilePosts || {}).flat().find(x => x.id === pid); if (!p || p.uid === S.uid) return;
  postGame(p.name, '', '', p.uid, { sport: SPORTS.includes(p.sport) ? p.sport : undefined, format: '1v1' });
}
// Share a post: the phone's share menu (or copy the link), then the post's share count goes up by one.
// Share: by default the post goes on your own profile (and into the feed) with your words on top, like
// Facebook. "Share outside NextMatch" still sends a link by text, other apps or copy.
function bumpShares(id) {
  const copies = [...S.posts, ...Object.values(S.profilePosts || {}).flat(), S.postCache?.[id]].filter(x => x && x.id === id), n = (copies[0]?.shares || 0) + 1;
  copies.forEach(x => x.shares = n); document.querySelectorAll(`[data-scount="${id}"]`).forEach(e => e.textContent = n);
  updateDoc(doc(db, 'posts', id), { shares: increment(1) }).catch(e => console.error(e));
}
function sharePost(id) {
  const p0 = findPost(id), oid = p0?.shareOf || id, o = findPost(oid) || p0; if (!o) return;
  sheet(`<h2>Share</h2><div class="sh-me">${avatar(myName(), 'sm', photoOf(S.uid))}<b>${esc(myName())}</b></div><textarea id="shc" class="sh-text" maxlength="1000" rows="3" placeholder="Say something about this… (optional)"></textarea>${sharedCard(o)}
  <div class="actions" style="flex-direction:column;align-items:stretch"><button class="btn btn-primary" id="shgo">Share to my profile</button><button class="btn btn-ghost" onclick="shareOutside('${oid}')">${ic('share')} Share outside NextMatch</button></div>`);
  $('#shgo').onclick = async () => {
    if (needPlan()) return; $('#shgo').disabled = true;
    try {
      await addDoc(collection(db, 'posts'), { uid: S.uid, name: myName(), city: myCity(), kind: 'Highlight', caption: $('#shc').value.trim(), sport: POST_TOPICS.includes(o.sport) ? o.sport : 'Lifestyle', art: o.art || 'court', mediaUrl: null, mediaType: null, shareOf: oid, sharedUid: o.uid, likedBy: [], createdAt: serverTimestamp() });
      bumpShares(oid); closeSheet(); toast('Shared to your profile.');
    } catch (x) { console.error(x); toast('Couldn’t share. Try again.'); $('#shgo').disabled = false }
  };
}
async function shareOutside(id) {
  const p = findPost(id), url = SITE + '/#post/' + id;
  try { if (navigator.share) await navigator.share({ title: 'NextMatch', text: p ? `${p.name} on NextMatch` : 'On NextMatch', url }); else { await navigator.clipboard.writeText(url); toast('Link copied.') } } catch { return }
  closeSheet(); bumpShares(id);
}
// The original post inside a share. Loads it if it isn't on the phone yet.
function sharedCard(o) {
  if (!o) return '<div class="post-share gone">This post isn’t available anymore.</div>';
  return `<div class="post-share" onclick="openPostById('${o.id}')" role="button" tabindex="0"><div class="ps-head">${avatar(o.name, 'sm', photoOf(o.uid))}<span><b>${esc(o.name)}</b><small>${ago(toDate(o.createdAt))} · ${esc(o.city || '')}</small></span></div>${o.caption ? `<p class="cap">${captionHTML(o)}</p>` : ''}${o.mediaUrl ? `<div class="media natural">${o.mediaType?.startsWith('video/') ? `<div class="vid-wrap"><video class="auto-vid" src="${esc(o.mediaUrl)}#t=0.001" muted loop playsinline preload="metadata"></video></div>` : `<img src="${esc(o.mediaUrl)}" alt="" loading="lazy" decoding="async">`}</div>` : ''}</div>`;
}
const loadingShared = new Set();
function sharedOf(p) {
  const o = findPost(p.shareOf); if (o) return sharedCard(o);
  if (!loadingShared.has(p.shareOf)) { loadingShared.add(p.shareOf); getDoc(doc(db, 'posts', p.shareOf)).then(d => { S.postCache[p.shareOf] = d.exists() ? { id: d.id, ...d.data() } : { id: d.id, gone: true }; renderSoon() }).catch(() => { }) }
  return S.postCache?.[p.shareOf]?.gone ? sharedCard(null) : '<div class="post-share"><div class="loading">Loading…</div></div>';
}
// Edit your own post: change the words or the topic (Basketball, Flag football, Lifestyle).
function editPost(id) {
  const p = findPost(id); if (!p || p.uid !== S.uid) return;
  let sport = POST_TOPICS.includes(p.sport) ? p.sport : 'Basketball';
  sheet(`<h2>Edit post</h2><form id="ep"><label class="field" for="epc"><span>What’s happening?</span><textarea id="epc" maxlength="1000" required rows="5">${esc(p.caption || '')}</textarea></label><div class="field"><span>Topic</span><div class="bubs" id="epsp">${POST_TOPICS.map(s => `<button type="button" class="bub ${topicCls(s)} ${s === sport ? 'on' : ''}" aria-pressed="${s === sport}" data-s="${s}">${s}</button>`).join('')}</div></div><div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary">Save</button></div></form>`);
  $('#epsp').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; sport = b.dataset.s; $('#epsp').querySelectorAll('.bub').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }) };
  $('#ep').onsubmit = async e => {
    e.preventDefault(); const caption = $('#epc').value.trim(); if (!caption) return toast('Write something first.');
    try { await updateDoc(doc(db, 'posts', id), { caption, sport, editedAt: serverTimestamp() }); [...S.posts, ...Object.values(S.profilePosts || {}).flat()].filter(x => x.id === id).forEach(x => Object.assign(x, { caption, sport, editedAt: new Date() })); closeSheet(); render(); toast('Post updated.') }
    catch (x) { console.error(x); toast('Couldn’t save. Try again.') }
  };
}
function share() { const url = SITE; (navigator.share ? navigator.share({ title: 'NextMatch', text: 'Find a pickup game with me on NextMatch', url }) : navigator.clipboard.writeText(url).then(() => toast('Link copied.'))).catch(() => { }) }
// Comments (posts and reels): a full page like Facebook's. The post sits on top, then the comments with
// replies under each one, thumbs up / thumbs down, a sort menu (Most relevant, Newest, Oldest), and the
// "Comment as …" bar at the bottom (words and/or a photo). A new comment shows "Posting…" until it's saved.
const CM = { pid: '', owner: '', list: [], sort: 'relevant', reply: null, image: '', open: false, expanded: new Set() };
const findPost = pid => S.posts.find(x => x.id === pid) || Object.values(S.profilePosts || {}).flat().find(x => x.id === pid) || (S.postCache?.[pid]?.gone ? null : S.postCache?.[pid]);
// From a reel (reel = true) the comments slide up as a panel over the bottom of the reel, which keeps playing
// above; drag the handle down (or tap the reel) to close it. From a post they open as a full page.
function openComments(pid, owner, reel = false) {
  commentSub?.(); Object.assign(CM, { pid, owner, list: [], reply: null, image: '', open: false, expanded: new Set() });
  const p = findPost(pid), l = p && (p.likedBy || []).includes(S.uid), blocked = S.blocked.has(owner);
  const html = `<div class="cm-page ${reel ? 'in-reel' : ''}">${reel ? '<div class="rc-grab" id="rc-grab" aria-label="Drag down to close"><i></i></div>' : `<div class="pg-top cm-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button>${p ? `<button class="cm-who" onclick="closeSheet();closeOverlay();openProfile('${p.uid}')">${avatar(p.name, 'sm', photoOf(p.uid))}<span><b>${esc(p.name)}</b><small>${ago(toDate(p.createdAt))} · ${esc(p.city || '')}</small></span></button><button class="more" aria-label="More options" onclick="moreMenu('post','${p.id}','${p.uid}')">⋯</button>` : '<h2>Comments</h2>'}</div>`}
  <div class="cm-scroll" id="cm-scroll">${reel ? '' : p ? `<p class="cap" style="margin:10px 0">${esc(p.caption)}</p>${p.mediaUrl ? `<div class="cm-media">${p.mediaType?.startsWith('video/') ? `<video src="${esc(p.mediaUrl)}#t=0.001" controls playsinline preload="metadata"></video>` : `<img src="${esc(p.mediaUrl)}" alt="">`}</div>` : ''}
    <div class="cm-counts"><span>${ic('heart', true)} ${(p.likedBy || []).length}</span><span id="cm-count">${ic('chat')} …</span></div>
    <div class="post"><div class="acts" style="padding:0"><button class="${l ? 'on' : ''}" data-like="${p.id}" data-label="Like" onclick="like('${p.id}')">${ic('heart', l)} Like</button>${p.uid !== S.uid ? `<button onclick="challengeFrom('${p.id}')">${ic('swords')} Challenge</button>` : ''}<button onclick="share()">${ic('share')} Share</button></div></div>` : ''}
    <div class="cm-sortbar"><button class="cm-sort" id="cm-sort" aria-haspopup="menu">Most relevant ▾</button><div class="cm-menu" id="cm-menu" role="menu" hidden>${[['relevant', 'Most relevant', 'Comments with the most thumbs up first.'], ['newest', 'Newest', 'The newest comments first.'], ['oldest', 'Oldest', 'In the order they were posted.']].map(([k, t, d]) => `<button role="menuitemradio" data-sort="${k}"><span><b>${t}</b><small>${d}</small></span><i></i></button>`).join('')}</div></div>
    <div id="clist"><div class="loading">Loading comments…</div></div></div>
  ${blocked ? '<p class="muted" style="padding:14px;text-align:center">You can’t comment on this post.</p>' : `<form id="cf" class="cm-bar"><div class="cm-replying" id="cm-replying" hidden></div><div class="cm-att" id="cm-att" hidden></div><div class="cm-row"><input id="cfi" maxlength="500" placeholder="Comment as ${esc(myName())}" aria-label="Write a comment" autocomplete="off" enterkeyhint="send"><button type="button" class="cm-ic" id="cm-photo" aria-label="Add a photo">${ic('camera')}</button><button class="cm-send" id="cm-send" aria-label="Post comment" disabled><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5 21 12 3 3.5l2.6 7.2L14 12l-8.4 1.3z"/></svg></button></div></form>`}</div>`;
  if (reel) {
    document.querySelector('.rc-panel')?.remove();
    const host = document.querySelector('.reels'); if (!host) return;
    const panel = document.createElement('div'); panel.className = 'rc-panel'; panel.innerHTML = `<div class="rc-shade"></div><div class="rc-sheet" role="dialog" aria-label="Comments">${html}</div>`; host.appendChild(panel);
    requestAnimationFrame(() => panel.classList.add('in'));
    panel.querySelector('.rc-shade').onclick = closeReelComments;
    // Drag the handle down to close.
    const sh = panel.querySelector('.rc-sheet'), grab = panel.querySelector('#rc-grab'); let y0 = null;
    grab.addEventListener('pointerdown', e => { y0 = e.clientY; grab.setPointerCapture?.(e.pointerId); sh.style.transition = 'none' });
    grab.addEventListener('pointermove', e => { if (y0 !== null) sh.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)` });
    const end = e => { if (y0 === null) return; const dy = e.clientY - y0; y0 = null; sh.style.transition = ''; sh.style.transform = ''; if (dy > 90) closeReelComments() };
    grab.addEventListener('pointerup', end); grab.addEventListener('pointercancel', end); swipeDown(sh, closeReelComments);
  } else sheet(html, 'postgame');
  CM.open = true;
  commentSub = onSnapshot(query(collection(db, 'posts', pid, 'comments'), orderBy('at'), limit(300)), q => { CM.list = q.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => ok(c.uid)); ensureUsers(CM.list.map(c => c.uid)); drawComments(); const n = q.size; [...S.posts, ...Object.values(S.profilePosts || {}).flat(), S.postCache?.[pid]].forEach(x => { if (x && x.id === pid) x.comments = n }); document.querySelectorAll(`[data-ccount="${pid}"]`).forEach(e => e.textContent = n) }, e => { console.error(e); const el = $('#clist'); if (el) el.innerHTML = '<p class="muted">Couldn’t load comments.</p>' });
  // Sort menu
  $('#cm-sort').onclick = e => { e.stopPropagation(); const m = $('#cm-menu'); m.hidden = !m.hidden; drawSortMenu() };
  $('#cm-menu').onclick = e => { const b = e.target.closest('[data-sort]'); if (!b) return; CM.sort = b.dataset.sort; $('#cm-menu').hidden = true; drawComments() };
  $('#cm-scroll').addEventListener('click', e => { if (!e.target.closest('.cm-sortbar')) $('#cm-menu').hidden = true });
  // Comment bar
  const f = $('#cf'); if (!f) return;
  // Tapping the comment box shows the end of the post and the start of the comments above the keyboard,
  // instead of jumping back to the top of the post.
  if (!reel) {
    const toComments = () => { const sh = $('#sb .sheet'), mark = sh?.querySelector('.cm-counts') || sh?.querySelector('.cm-sortbar'); if (!sh || !mark) return; const head = sh.querySelector('.cm-top')?.offsetHeight || 0; sh.scrollTop = Math.max(0, mark.getBoundingClientRect().top - sh.getBoundingClientRect().top + sh.scrollTop - head - 6) };
    $('#cfi').addEventListener('focus', () => { $('#sb .cm-page')?.classList.add('typing'); [0, 120, 350, 650].forEach(t => setTimeout(toComments, t)) });
    $('#cfi').addEventListener('blur', () => setTimeout(() => { if (document.activeElement?.id !== 'cfi') $('#sb .cm-page')?.classList.remove('typing') }, 200));
  }
  const sync = () => { $('#cm-send').disabled = !($('#cfi').value.trim() || CM.image) };
  $('#cfi').oninput = sync;
  $('#cm-photo').onclick = () => openCamera(async file => {
    try { const bmp = await decodeImage(file); CM.image = await encodeImage(bmp, 1080, { quality: 0.72, limit: 280000 }); bmp.close?.() } catch { return toast('That file isn’t a picture we can use.') }
    $('#cm-att').hidden = false; $('#cm-att').innerHTML = `<img src="${CM.image}" alt=""><button type="button" aria-label="Remove photo">✕</button>`; $('#cm-att button').onclick = () => { CM.image = ''; $('#cm-att').hidden = true; sync() }; sync();
  }, { action: 'Add', photoOnly: true });
  f.onsubmit = async e => {
    e.preventDefault(); if (needPlan()) return; const text = $('#cfi').value.trim(), image = CM.image; if (!text && !image) return;
    const c = { uid: S.uid, name: myName(), text, up: [], down: [], at: serverTimestamp(), ...(image ? { image } : {}), ...(CM.reply ? { parentId: CM.reply.id } : {}) };
    if (CM.reply) CM.expanded.add(CM.reply.id);
    $('#cfi').value = ''; CM.image = ''; $('#cm-att').hidden = true; setReply(null); sync();
    try { await addDoc(collection(db, 'posts', pid, 'comments'), c) } catch (x) { console.error(x); toast('Couldn’t post your comment.'); $('#cfi').value = text }
  };
}
function closeReelComments() { commentSub?.(); commentSub = null; CM.open = false; const p = document.querySelector('.rc-panel'); if (!p) return; p.classList.remove('in'); setTimeout(() => p.remove(), 240) }
function toggleReplies(cid) { CM.expanded.has(cid) ? CM.expanded.delete(cid) : CM.expanded.add(cid); drawComments() }
function drawSortMenu() { document.querySelectorAll('#cm-menu [data-sort]').forEach(b => b.classList.toggle('on', b.dataset.sort === CM.sort)) }
function setReply(c) {
  CM.reply = c; const r = $('#cm-replying'); if (!r) return;
  r.hidden = !c; if (c) { r.innerHTML = `Replying to <b>${esc(c.name)}</b> <button type="button" aria-label="Cancel reply">✕</button>`; r.querySelector('button').onclick = () => setReply(null); $('#cfi').placeholder = `Reply to ${c.name}…`; $('#cfi').focus() } else if ($('#cfi')) $('#cfi').placeholder = `Comment as ${myName()}`;
}
function drawComments() {
  const el = $('#clist'); if (!el) return;
  const when = c => c.at ? toDate(c.at).getTime() : Date.now() + 1, score = c => (c.up || []).length - (c.down || []).length;
  const tops = CM.list.filter(c => !c.parentId || !CM.list.some(x => x.id === c.parentId));
  tops.sort(CM.sort === 'newest' ? (a, b) => when(b) - when(a) : CM.sort === 'oldest' ? (a, b) => when(a) - when(b) : (a, b) => (score(b) + CM.list.filter(x => x.parentId === b.id).length) - (score(a) + CM.list.filter(x => x.parentId === a.id).length) || when(b) - when(a));
  const row = (c, reply) => { const up = (c.up || []).includes(S.uid), dn = (c.down || []).includes(S.uid), n = (c.up || []).length;
    return `<div class="cm ${reply ? 'reply' : ''}"><button class="cm-av" onclick="closeSheet();closeOverlay();openProfile('${c.uid}')">${avatar(c.name, reply ? 'xs' : 'sm', photoOf(c.uid))}</button><div class="cm-body"><div class="cm-head"><b>${esc(c.name)}</b><small>${c.at ? ago(toDate(c.at)) : ''}</small></div>${c.text ? `<p>${esc(c.text)}</p>` : ''}${c.image ? `<img class="cm-img" src="${esc(c.image)}" alt="Photo from ${esc(c.name)}" loading="lazy">` : ''}
      <div class="cm-foot">${c.at ? `<button onclick="replyTo('${c.parentId || c.id}')">Reply</button>${n ? `<span class="cm-likes">👍 ${n}</span>` : ''}${c.uid === S.uid ? `<button onclick="delComment('${CM.pid}','${c.id}')">Delete</button>` : ''}` : '<span class="cm-posting">Posting…</span>'}</div></div>
      <div class="cm-votes"><button class="${up ? 'on' : ''}" aria-pressed="${up}" aria-label="Thumbs up" onclick="voteComment('${c.id}','up')">${THUMB}</button><button class="${dn ? 'on' : ''} down" aria-pressed="${dn}" aria-label="Thumbs down" onclick="voteComment('${c.id}','down')">${THUMB}</button></div></div>` };
  // Replies stay folded under "View N replies" until tapped (yours open by themselves).
  const replies = c => { const r = CM.list.filter(x => x.parentId === c.id).sort((a, b) => when(a) - when(b)); if (!r.length) return ''; const open = CM.expanded.has(c.id);
    return open ? r.map(x => row(x, true)).join('') + `<button class="cm-more" onclick="toggleReplies('${c.id}')">⌃ Hide replies</button>` : `<button class="cm-more" onclick="toggleReplies('${c.id}')">⌄ View ${r.length} repl${r.length === 1 ? 'y' : 'ies'}</button>` };
  el.innerHTML = tops.length ? tops.map(c => row(c, false) + replies(c)).join('') + `<p class="cm-note">${CM.sort === 'relevant' ? 'Most relevant is selected, so comments with the most thumbs up show first.' : CM.sort === 'newest' ? 'Showing the newest comments first.' : 'Showing comments in the order they were posted.'}</p>` : '<p class="cm-empty">No comments yet. Be the first.</p>';
  $('#cm-sort').textContent = { relevant: 'Most relevant', newest: 'Newest', oldest: 'Oldest' }[CM.sort] + ' ▾';
  const cnt = $('#cm-count'); if (cnt) cnt.innerHTML = `${ic('chat')} ${CM.list.length} comment${CM.list.length === 1 ? '' : 's'}`;
  drawSortMenu();
}
const THUMB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 10v11H3V10zM7 10l4-7a2 2 0 0 1 3 2l-1 5h6a2 2 0 0 1 2 2.3l-1.4 7A2 2 0 0 1 17.6 21H7"/></svg>';
function replyTo(cid) { const c = CM.list.find(x => x.id === cid); if (c) { CM.expanded.add(cid); drawComments(); setReply(c) } }
// Thumbs up and thumbs down: tap again to take it back; picking one takes back the other.
async function voteComment(cid, kind) {
  const c = CM.list.find(x => x.id === cid); if (!c) return;
  const on = (c[kind] || []).includes(S.uid), other = kind === 'up' ? 'down' : 'up';
  const upd = on ? { [kind]: arrayRemove(S.uid) } : { [kind]: arrayUnion(S.uid), ...((c[other] || []).includes(S.uid) ? { [other]: arrayRemove(S.uid) } : {}) };
  c[kind] = on ? (c[kind] || []).filter(u => u !== S.uid) : [...(c[kind] || []), S.uid]; if (!on) c[other] = (c[other] || []).filter(u => u !== S.uid); drawComments();
  try { await updateDoc(doc(db, 'posts', CM.pid, 'comments', cid), upd) } catch (e) { console.error(e); toast('Couldn’t save that.') }
}
async function delComment(pid, cid) { if (!confirmTwice('delc-' + cid, 'Tap Delete again to remove your comment.')) return; try { await deleteDoc(doc(db, 'posts', pid, 'comments', cid)) } catch (e) { console.error(e) } }
// The Feed lives as a tab inside Play (inPlay), so it has no big heading of its own there.
// "For you": a mix of popular posts, people near you and your friends, newest weighted most. The order is
// worked out once and then stays put (new posts wait behind a "new posts" button) until you swipe down at the
// top of the feed or tap ↻. It also reshuffles on its own each new day.
function rankFeed(posts) {
  const seed = S.feedSeed ?? new Date().toDateString(), rnd = id => { let h = 2166136261; for (const c of seed + id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296 };
  const score = p => {
    const ageH = Math.max(0, (Date.now() - toDate(p.createdAt)) / 36e5), eng = (p.likedBy || []).length + 2 * (p.comments || 0) + 3 * (p.shares || 0);
    const who = p.uid === S.uid ? 1.3 : isFriend(p.uid) ? 2.2 : S.following.has(p.uid) ? 1.7 : (p.tags || []).includes(S.uid) ? 1.8 : p.city === myCity() ? 1.35 : 1;
    // After a refresh, the posts that were already at the top step back so you see something different.
    const seen = S.feedSeen?.has(p.id) ? .35 : 1, spread = S.feedSeed ? 1.1 : .4;
    return (1 + Math.log2(1 + eng)) * who * Math.pow(.5, ageH / 30) * seen * (1 - spread / 2 + spread * rnd(p.id));
  };
  return posts.map(p => [p.id, score(p)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
function forYou(list) {
  const day = new Date().toDateString();
  if (!S.feedOrder || (S.feedSeed === undefined && S.feedDay !== day)) { S.feedOrder = rankFeed(list); S.feedDay = day }
  const at = new Map(S.feedOrder.map((id, i) => [id, i])), mine = [], fresh = [];
  list.forEach(p => { if (!at.has(p.id)) (p.uid === S.uid ? mine : fresh).push(p) });
  return { list: [...mine, ...list.filter(p => at.has(p.id)).sort((a, b) => at.get(a.id) - at.get(b.id))], fresh: fresh.length };
}
function refreshFeed() {
  // Remember what was at the top, so the fresh mix leads with different posts.
  S.feedSeen = new Set((S.feedOrder || []).slice(0, 4));
  S.feedSeed = String(Math.random()); S.feedOrder = null; S.feedN = 12; S.feed = 'all';
  scrollTo(0, 0); S.feedLoading = true; render();
  setTimeout(() => { S.feedLoading = false; render(); toast('Feed refreshed.') }, 450);
}
// Swipe down at the top of the feed to refresh it.
(() => {
  let y0 = null, dy = 0;
  addEventListener('touchstart', e => { y0 = S.tab === 'feed' && scrollY <= 0 && !$('#sb') && e.touches.length === 1 ? e.touches[0].clientY : null; dy = 0 }, { passive: true });
  addEventListener('touchmove', e => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); const el = $('#ptr'); if (el) { el.style.height = Math.min(70, dy * .5) + 'px'; el.classList.toggle('go', dy > 110) } }, { passive: true });
  addEventListener('touchend', () => { if (y0 === null) return; const el = $('#ptr'); if (el) { el.style.height = ''; el.classList.remove('go') } if (dy > 110) refreshFeed(); y0 = null }, { passive: true });
})();
function feed(inPlay = false) {
  // Feed tabs: For you and Reels (Reels opens full screen; swiping left on the feed opens it too).
  const segs = [['all', 'For you'], ['reels', 'Reels'], ...(FEATURES.workouts ? [['training', 'Training']] : [])];
  if (S.feed === 'following') S.feed = 'all';
  let list = visiblePosts(S.posts).filter(p => S.feed === 'all' || (S.feed === 'training' ? p.kind === 'Training' : S.following.has(p.uid) || p.uid === S.uid)), fresh = 0;
  if (S.feed === 'all' && S.loaded.posts) { const r = forYou(list); list = r.list; fresh = r.fresh }
  const suggest = S.players.filter(p => p.id !== S.uid && !S.following.has(p.id) && ok(p.id)).slice(0, 5);
  return `<div class="cols two"><div class="feed-col" style="min-width:0"><div class="greet" ${inPlay ? 'style="margin:14px 0 10px"' : ''}>${inPlay ? '<span></span>' : '<h1>Feed</h1>'}<button class="btn btn-ghost btn-sm" onclick="refreshFeed()" aria-label="Refresh the feed">↻</button></div><div class="seg">${segs.map(([k, l]) => `<button class="${S.feed === k ? 'on' : ''}" onclick="${k === 'reels' ? 'openReels()' : `S.feed='${k}';render()`}">${k === 'reels' ? '▶ ' : ''}${l}</button>`).join('')}</div><div class="ptr" id="ptr" aria-hidden="true"><i></i></div>${fresh ? `<button class="feed-new" onclick="refreshFeed()">↑ ${fresh} new post${fresh === 1 ? '' : 's'} · tap to see</button>` : ''}<div class="composer">${avatar(myName(), '', photoOf(S.uid))}<button onclick="newPost('Highlight')">Share a highlight, ${esc(first())}…</button></div>${!S.loaded.posts || S.feedLoading ? '<div class="loading">Loading posts…</div><div class="loading">Loading posts…</div>' : (list.slice(0, S.feedN || 12).map(postCard).join('') + (list.length > (S.feedN || 12) ? '<div class="more-sentinel" data-more="feedN"><div class="loading">Loading more…</div></div>' : '')) || `<div class="empty">${S.feed === 'following' ? 'Follow players to fill this feed.' : 'Nothing here yet. Post the first one.'}</div>`}</div><aside class="rail"><section class="card"><div class="label">Players in ${esc(myCity())}</div>${suggest.map(p => `<div class="team-row">${avatar(p.name, '', photoOf(p.id) || p.photo)}<div style="min-width:0"><button onclick="openProfile('${p.id}')"><strong>${esc(p.name)}</strong></button><small>${esc((p.sports || []).join(' · '))}</small></div><button class="btn btn-sm btn-primary" onclick="follow('${p.id}')">Follow</button></div>`).join('') || '<p class="muted" style="font-size:13px;margin-top:8px">You’re following everyone here. Invite more friends.</p>'}<button class="btn btn-ghost btn-sm" style="margin-top:12px;width:100%" onclick="share()">Invite friends</button></section></aside></div>`;
}
// Friends: "Add friend" saves your side; the other player accepts by adding you back.
// friendState: 'friends' (both), 'requested' (you asked), 'incoming' (they asked you), or ''.
const isFriend = u => S.following.has(u) && S.followers.has(u);
const friendState = u => S.following.has(u) ? (S.followers.has(u) ? 'friends' : 'requested') : S.followers.has(u) ? 'incoming' : '';
const myFriends = () => [...S.following].filter(u => S.followers.has(u) && ok(u));
async function addFriend(uid) { try { await setDoc(doc(db, 'users', S.uid, 'following', uid), { at: serverTimestamp(), to: uid, from: S.uid }); toast(S.followers.has(uid) ? 'You’re friends now.' : 'Friend request sent.') } catch (e) { console.error(e); toast('Couldn’t send it. Try again.') } }
async function declineFriend(uid) { try { await deleteDoc(doc(db, 'users', uid, 'following', S.uid)); S.followers.delete(uid); toast('Request removed.'); renderSoon(); if ($('#notifsheet')) openNotifs(false) } catch (e) { console.error(e); toast('Couldn’t remove it.') } }
async function unfriend(uid) { if (!confirmTwice('unf-' + uid, 'Tap again to remove ' + nameOf(uid).split(' ')[0] + ' as a friend.')) return; try { await Promise.all([deleteDoc(doc(db, 'users', S.uid, 'following', uid)), deleteDoc(doc(db, 'users', uid, 'following', S.uid)).catch(() => { })]); S.followers.delete(uid); toast('Removed.'); render() } catch (e) { console.error(e); toast('Couldn’t update. Try again.') } }
async function follow(uid) { const st = friendState(uid); if (st === 'friends') return unfriend(uid); if (st === 'requested') { try { await deleteDoc(doc(db, 'users', S.uid, 'following', uid)); toast('Request canceled.') } catch (e) { console.error(e) } return } return addFriend(uid) }
// Suggested players: people who added you, people you've played with or against, teammates,
// players at a court right now, and players in your city who play your sports (online ones first).
function suggestedPlayers(max = 25) {
  const score = new Map(), why = {}, mine = S.me.sports || [];
  const add = (u, pts, reason) => { if (!u || u === S.uid || !ok(u) || ['friends', 'requested'].includes(friendState(u))) return; score.set(u, (score.get(u) || 0) + pts); why[u] ||= reason };
  [...S.followers].forEach(u => add(u, 100, 'Added you'));
  S.myTeams.forEach(t => (t.members || []).forEach(u => add(u, 40, 'On ' + t.name)));
  S.myGames.forEach(g => [...(g.home || []), ...(g.away || [])].forEach(u => add(u, 30, sideOf(g, u) === sideOf(g) ? 'Played on your side' : 'Played against you')));
  (S.here || []).filter(freshHere).forEach(h => add(h.uid, 15, 'At ' + h.placeName + ' now'));
  S.players.filter(p => roleOf(p) === 'player').forEach(p => { const both = (p.sports || []).filter(x => mine.includes(x)); add(p.id, (both.length ? 10 : 2) + (isOnline(p.id) ? 8 : 0) + Math.min(5, (p.rp || 0) / 1000), both.length ? `Plays ${both.join(' & ').toLowerCase()} in ${myCity().split(',')[0]}` : `In ${myCity().split(',')[0]}`) });
  const ids = [...score].sort((a, b) => b[1] - a[1]).slice(0, max).map(([u]) => u); ensureUsers(ids);
  return ids.map(u => ({ u, why: why[u] }));
}
// Add friend from a list: the button updates right away on the page you're on.
async function addFromList(uid, btn) {
  const was = friendState(uid); if (btn) { btn.disabled = true; btn.textContent = was === 'incoming' ? '✓ Friends' : was === 'requested' ? '＋ Add friend' : 'Requested' }
  await follow(uid); setTimeout(() => { if (btn) btn.disabled = false; if ($('#spage')) drawSearch(); window._frDraw?.() }, 400);
}
const sugRow = ({ u, why }) => { const p = S.users[u] || S.players.find(x => x.id === u) || {}, st = friendState(u);
  return `<div class="fr-row sug-row pill-row"><button class="fr-who" onclick="closeSheet();closeSearch();openProfile('${u}')"><span class="av-wrap">${avatar(nameOf(u), '', photoOf(u) || p.photo)}${isOnline(u) ? '<i class="online" aria-label="Online now"></i>' : ''}</span><span><b>${esc(nameOf(u))}</b><small>${esc(why)}${p.rp !== undefined ? ' · ' + tierOf(p.rp || 0, u).name : ''}</small></span></button><button class="btn ${st === 'incoming' ? 'btn-primary' : 'btn-ghost'} btn-sm" onclick="addFromList('${u}',this)">${st === 'incoming' ? '✓ Accept' : st === 'requested' ? 'Requested' : '＋ Add friend'}</button></div>` };
const friendBtn = uid => { const st = friendState(uid); return `<button class="btn ${st === 'incoming' ? 'btn-primary' : 'btn-ghost'} btn-sm" onclick="follow('${uid}')">${st === 'friends' ? '✓ Friends' : st === 'requested' ? 'Requested' : st === 'incoming' ? '✓ Accept friend' : '＋ Add friend'}</button>` };
// How many friends a player has (yours is live; others are counted when their profile opens).
async function loadFriendCount(uid) {
  if (uid === S.uid || uid in S.friendCount) return;
  S.friendCount[uid] = null;
  try {
    const [a, b] = await Promise.all([getDocs(collection(db, 'users', uid, 'following')), getDocs(query(collectionGroup(db, 'following'), where('to', '==', uid), limit(500)))]);
    const outgoing = new Set(a.docs.map(d => d.id)); S.friendCount[uid] = b.docs.filter(d => outgoing.has(d.ref.parent.parent.id)).length;
  } catch (e) { console.error(e); S.friendCount[uid] = 0 }
  renderSoon();
}
const friendCountOf = uid => uid === S.uid ? myFriends().length : S.friendCount[uid];

/* ================= Friends (from the ＋ menu) ================= */
// Friends = players you follow who follow you back. Each row: challenge them to a game or message them.
// Players you follow who haven't followed back are listed under them.
const FOLLOWBACK = {};
async function openFriends() {
  const ids = [...S.following].filter(u => u !== S.uid && ok(u)); ensureUsers(ids);
  const draw = () => {
    const q = norm($('#fr-q')?.value || ''), match = u => !q || norm(nameOf(u)).includes(q);
    const friends = ids.filter(u => S.followers.has(u) && match(u)).sort((a, b) => isOnline(b) - isOnline(a) || nameOf(a).localeCompare(nameOf(b)));
    const others = ids.filter(u => !S.followers.has(u) && match(u)), waiting = false;
    const row = (u, friend) => { const p = S.users[u] || {}, nm = nameOf(u).replace(/'/g, '&#39;');
      return `<div class="fr-row pill-row"><button class="fr-who" onclick="closeSheet();openProfile('${u}')"><span class="av-wrap">${avatar(nameOf(u), '', photoOf(u))}${isOnline(u) ? '<i class="online" aria-label="Online now"></i>' : ''}</span><span><b>${esc(nameOf(u))}</b><small>${isOnline(u) ? '<em class="fr-on">Active now</em> · ' : ''}${esc((p.city || '').split(',')[0])}${p.rp !== undefined ? ' · ' + tierOf(p.rp || 0, u).name : ''}</small></span></button>
      <button class="btn btn-primary btn-sm fr-ch" onclick="closeSheet();postGame('${esc(nm)}','','','${u}',{format:'1v1'})">${ic('swords')} ${friend ? 'Challenge' : 'Challenge'}</button><button class="icon-btn fr-msg" aria-label="Message ${esc(nameOf(u))}" onclick="closeSheet();openThread('${u}')">${ic('msg')}</button></div>` };
    const b = $('#fr-list'); if (!b) return;
    b.innerHTML = `<div class="pg-h">Friends · ${friends.length}</div>${friends.map(u => row(u, true)).join('') || `<p class="muted fr-empty">${waiting ? 'Checking who follows you back…' : q ? 'No friends match that name.' : 'No friends yet. Tap ＋ Add friend on a player’s profile. Once they accept, they show up here.'}</p>`}
      ${others.length ? `<div class="pg-h" style="margin-top:18px">Requests you sent · ${others.length}</div><p class="muted" style="font-size:12px;margin:-4px 0 6px">Waiting for them to accept.</p>${others.map(u => row(u, false)).join('')}` : ''}
      ${q ? '' : (sug => sug.length ? `<div class="pg-h" style="margin-top:18px;display:flex;justify-content:space-between;align-items:center">Suggested for you<button class="link" onclick="closeSheet();openSearch('players')">See all →</button></div>${sug.map(sugRow).join('')}` : '')(suggestedPlayers(6))}`;
  };
  window._frDraw = () => { if ($('#fr-list')) draw(); else window._frDraw = null };
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div><div class="label">Your people</div><h2>Friends</h2></div><button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="closeSheet();openSearch('players')">＋ Find players</button></div>
    <label class="inbox-search" style="margin-top:12px">${ic('search')}<input id="fr-q" type="search" placeholder="Search friends" autocomplete="off" aria-label="Search friends"></label><div id="fr-list"></div>`, 'postgame');
  $('#fr-q').oninput = draw; draw();
}

/* ================= Live scores ================= */
// While a player keeps the scoreboard for a real game, the score is saved on the game (at most every
// 2 seconds, only when it changes). Everyone already gets their city's games, so friends see it
// update on Today, in Play and on the game page without the app doing any extra work.
const LIVE_MS = 20 * 6e4;
const liveOf = g => g?.live && ['open', 'disputed'].includes(g.status) && Date.now() - toDate(g.live.at) < LIVE_MS ? g.live : null;
let liveT = 0, liveSent = '';
function pushLive() {
  const g = G?.id && getGame(G.id); if (!g || !sideOf(g) || !['open', 'disputed'].includes(g.status) || toDate(g.when) - Date.now() > 30 * 6e4) return;
  const h = Math.max(0, Math.min(999, Math.round(+G.hs || 0))), a = Math.max(0, Math.min(999, Math.round(+G.as || 0))), key = `${g.id}:${h}-${a}`;
  if (key === liveSent) return;
  clearTimeout(liveT); liveT = setTimeout(() => { liveSent = key; updateDoc(doc(db, 'games', g.id), { live: { h, a, by: S.uid, at: serverTimestamp() } }).catch(e => console.warn(e)) }, liveSent.startsWith(g.id + ':') ? 2000 : 0);
}
function liveBox(g) {
  const lv = liveOf(g); if (!lv) return '';
  return `<div class="live-box"><div><span class="live-tag">Live</span><small>Kept by ${esc(nameOf(lv.by))} · ${ago(toDate(lv.at))}</small></div><div class="live-score"><span>${esc(sideName(g, 'home'))}<b>${lv.h}</b></span><i>–</i><span><b>${lv.a}</b>${esc(sideName(g, 'away'))}</span></div></div>`;
}

/* ================= Rematch, game links ================= */
function rematch(id) {
  const g = getGame(id), sd = g && sideOf(g); if (!sd) return; const o = other(sd);
  const preset = { sport: g.sport, format: g.format, mode: g.mode, custom: g.custom, venue: { name: g.venue, lat: g.venueLat, lng: g.venueLng }, placeId: g.placeId };
  closeSheet();
  if (g[o + 'TeamId']) return postGame('', g[o + 'TeamId'], '', '', preset);
  const opp = g[o] || []; if (opp.length === 1) return postGame(nameOf(opp[0]), '', '', opp[0], preset);
  postGame('', '', '', '', preset);
}
// A link that opens straight to the game. Someone without the app signs up first, then lands on it.
function shareGameLink(id) {
  const g = getGame(id); if (!g) return; const w = toDate(g.when), url = SITE + '/#game/' + id;
  const text = `${g.format} ${g.sport} at ${g.venue}, ${dayLabel(w)} ${timeOf(w)}. Join me on NextMatch.`;
  (navigator.share ? navigator.share({ title: gameTitle(g), text, url }) : navigator.clipboard.writeText(text + ' ' + url).then(() => toast('Game link copied.'))).catch(() => { });
}

/* ================= Here now (check in at a court or field) ================= */
const HERE_MS = 3 * 36e5;
const freshHere = h => Date.now() - toDate(h.at) < HERE_MS && ok(h.uid);
const myHere = () => (S.here || []).find(h => h.uid === S.uid && freshHere(h));
function hereHTML(p, list) {
  list = list.filter(freshHere); const me = list.some(h => h.uid === S.uid), others = list.filter(h => h.uid !== S.uid);
  ensureUsers(others.map(h => h.uid));
  return `<div class="here-top"><div><b>${list.length ? `<i class="here-dot"></i>${list.length} here now` : 'Nobody checked in'}</b><small>${me ? 'You’re checked in. It ends by itself after 3 hours.' : 'At this court? Let friends know you’re here.'}${autoHereMode() === 'off' ? ' <button class="link" onclick="autoHereSheet()">Do it automatically</button>' : ''}</small></div>${me ? `<button class="btn btn-ghost btn-sm" onclick="checkOut('${p.id}')">I left</button>` : `<button class="btn btn-primary btn-sm" onclick="checkIn('${p.id}')">📍 I’m here</button>`}</div>${others.length ? `<div class="here-people">${others.slice(0, 8).map(h => `<button onclick="closeSheet();openProfile('${h.uid}')">${avatar(h.name, 'sm', photoOf(h.uid))}<span>${esc(h.name.split(' ')[0])}${S.following.has(h.uid) ? ' ★' : ''}</span></button>`).join('')}${others.length > 8 ? `<span class="muted">+${others.length - 8}</span>` : ''}</div>` : ''}`;
}
async function loadHere(p) {
  try { const r = await getDocs(collection(db, 'places', p.id, 'here')); const el = $('#pl-here'); if (el && $('#sb')?.dataset.place === p.id) el.innerHTML = hereHTML(p, r.docs.map(d => d.data())) } catch (e) { console.warn(e) }
}
async function checkIn(pid) {
  const p = placeById(pid); if (!p) return; const prev = myHere();
  try {
    if (prev && prev.place !== pid) await deleteDoc(doc(db, 'places', prev.place, 'here', S.uid));
    await setDoc(doc(db, 'places', pid, 'here', S.uid), { uid: S.uid, name: myName(), place: pid, placeName: p.name.slice(0, 80), city: p.city || myCity(), at: serverTimestamp() });
    toast(`Checked in at ${p.name}.`); if (navigator.vibrate) navigator.vibrate(10);
  } catch (e) { console.error(e); toast('Couldn’t check in. Try again.') }
  loadHere(p);
}
async function checkOut(pid) { try { await deleteDoc(doc(db, 'places', pid, 'here', S.uid)) } catch (e) { console.error(e) } const p = placeById(pid); if (p) loadHere(p) }
// Today: courts in your city with people on them right now, friends first.
function hereCard() {
  const by = {}; (S.here || []).filter(freshHere).forEach(h => (by[h.place] ||= { id: h.place, name: h.placeName, people: [] }).people.push(h));
  const spots = Object.values(by).map(x => ({ ...x, friends: x.people.filter(h => S.following.has(h.uid) && S.followers.has(h.uid)) })).sort((a, b) => b.friends.length - a.friends.length || b.people.length - a.people.length).slice(0, 4);
  if (!spots.length) return '';
  return `<div class="sec"><h2>At the courts now</h2></div><section class="card here-card">${spots.map(x => `<button class="here-row" onclick="openPlace('${x.id}')"><span class="here-avs">${x.people.slice(0, 3).map(h => avatar(h.name, 'sm', photoOf(h.uid))).join('')}</span><span style="min-width:0"><b>${esc(x.name)}</b><small>${x.friends.length ? esc(x.friends.slice(0, 2).map(h => h.name.split(' ')[0]).join(' and ')) + (x.people.length > x.friends.length ? ` + ${x.people.length - x.friends.length} more` : '') : `${x.people.length} ${x.people.length === 1 ? 'player' : 'players'}`} here now</small></span><i class="here-dot"></i></button>`).join('')}</section>`;
}

/* ================= Player of the week, streaks and badges ================= */
// Weeks start Monday. Points come from confirmed games (the server keeps weekRp / lastWeekRp).
function weekKeyOf(date) { const d = new Date(date); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
// Player of the week: the player in your city who earned the most player points Monday–Sunday. The server
// adds a 250-point bonus to the winner each Monday (awardPlayerOfWeek). Ties go to more points overall, then name.
const POTW_BONUS = 250;
const ordinal = n => n + ([, 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || [, 'st', 'nd', 'rd'][n % 100] || 'th');
function weekBoard(k) {
  const pts = p => p.weekKey === k ? p.weekRp || 0 : p.lastWeekKey === k ? p.lastWeekRp || 0 : 0;
  return S.players.filter(p => ok(p.id) && roleOf(p) === 'player').map(p => ({ p, n: pts(p) })).filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n || (b.p.rp || 0) - (a.p.rp || 0) || a.p.name.localeCompare(b.p.name));
}
function weekLeader() {
  const now = new Date(), l = weekBoard(weekKeyOf(new Date(now - 7 * 864e5)))[0]; if (l) return { ...l, last: true };
  const t = weekBoard(weekKeyOf(now))[0]; return t ? { ...t, last: false } : null;
}
function potwCard() {
  const now = new Date(), w = weekLeader(), race = weekBoard(weekKeyOf(now)), lead = race[0], city = esc(myCity().split(',')[0]);
  const end = new Date(now); end.setHours(24, 0, 0, 0); end.setDate(end.getDate() + (7 - (now.getDay() + 6) % 7) - 1);
  const days = Math.max(0, Math.ceil((end - now) / 864e5)), left = days <= 1 ? 'Ends tonight' : `${days} days left`;
  const mine = race.findIndex(x => x.p.id === S.uid), you = roleOf() !== 'player' ? '' : mine >= 0 ? `You’re <b>${ordinal(mine + 1)}</b> with ${race[mine].n.toLocaleString()} pts` : 'Win a game to get on the board';
  const top = w ? `<button class="potw" onclick="openProfile('${w.p.id}')"><span class="potw-av">${avatar(w.p.name, '', photoOf(w.p.id))}<i>👑</i></span><span class="potw-txt"><span class="label">${w.last ? 'Player of the week' : 'Leading this week'} · ${city}</span><b>${esc(w.p.name)}</b><small>${w.last ? `Last week · won <b>+${POTW_BONUS} pts</b>` : 'This week so far'}${(w.p.streak || 0) >= 3 ? ` · 🔥 ${w.p.streak} in a row` : ''}</small></span><span class="potw-n"><b>${w.n.toLocaleString()}</b><small>pts</small></span></button>` : '';
  return `<div class="potw-wrap ${w ? '' : 'solo'}">${top}<button class="potw-race" onclick="potwInfo()"><span class="potw-prize">+${POTW_BONUS}<small>pts</small></span><span class="potw-rt"><b>${w?.last || !w ? 'This week’s Player of the week wins +' + POTW_BONUS + ' player points' : 'Winner gets +' + POTW_BONUS + ' player points'}</b><small>${lead && w?.last ? `${esc(lead.p.id === S.uid ? 'You' : lead.p.name)} lead${lead.p.id === S.uid ? '' : 's'} with ${lead.n.toLocaleString()} · ` : ''}${you ? you + ' · ' : ''}${left}</small></span><em>›</em></button></div>`;
}
function potwInfo() {
  sheet(`<div class="label">Every week · ${esc(myCity())}</div><h2 style="margin-top:6px">👑 Player of the week</h2>
  <div class="potw-big"><b>+${POTW_BONUS}</b><span>bonus player points</span></div>
  <ol class="potw-rules"><li><b>Earn the most player points</b> in ${esc(myCity().split(',')[0])} from Monday to Sunday.</li><li>Every confirmed game counts: <b>100 points for a win</b> plus 1 for every point you score.</li><li>On Monday the winner gets <b>+${POTW_BONUS} player points</b>, a 👑 on their profile and the top spot on Today.</li><li>A new race starts every Monday. Ties go to the player with more points overall.</li></ol>
  <div class="potw-board">${weekBoard(weekKeyOf(new Date())).slice(0, 5).map((x, i) => `<button class="pill-row potw-brow ${x.p.id === S.uid ? 'me' : ''}" onclick="closeSheet();openProfile('${x.p.id}')"><span class="potw-pos">${i + 1}</span>${avatar(x.p.name, 'sm', photoOf(x.p.id))}<span><b>${esc(x.p.name)}</b></span><em>${x.n.toLocaleString()} pts</em></button>`).join('') || '<p class="muted">No games confirmed yet this week. Win one and you’re in the lead.</p>'}</div>
  ${roleOf() === 'player' ? '<button class="btn btn-primary" style="width:100%;margin-top:16px" onclick="closeSheet();postGame()">Post a game</button>' : ''}`);
}
function badgesOf(p) {
  if (roleOf(p) !== 'player') return '';
  const b = [], games = p.games || (p.wins || 0) + (p.losses || 0), wl = weekLeader();
  if (wl?.last && wl.p.id === p.id) b.push(['👑', 'Player of the week', 'gold']);
  if ((p.potwWins || 0) >= 1 && !(wl?.last && wl.p.id === p.id)) b.push(['👑', p.potwWins > 1 ? `${p.potwWins}× Player of the week` : 'Was Player of the week', 'gold']);
  if ((p.streak || 0) >= 3) b.push(['🔥', `${p.streak} wins in a row`, 'hot']);
  for (const n of [100, 50, 25, 10]) if (games >= n) { b.push(['🏅', `${n} games played`]); break }
  for (const n of [100, 50, 25, 10]) if ((p.wins || 0) >= n) { b.push(['🏆', `${n} wins`]); break }
  if ((p.bestStreak || 0) >= 5 && (p.streak || 0) < p.bestStreak) b.push(['⚡', `Best streak: ${p.bestStreak}`]);
  return b.length ? `<div class="badges">${b.map(([i, t, c]) => `<span class="badge ${c || ''}"><i>${i}</i>${t}</span>`).join('')}</div>` : '';
}

/* ================= Weather for games ================= */
// Forecast from Open-Meteo (free, no account), at most once every 3 hours per place, for games in the next 6 days.
const WX = (() => { try { const o = JSON.parse(localStorage.getItem('nm_wx') || '{}'); Object.values(o).forEach(c => c.loading = false); return o } catch { return {} } })(); // kept on the phone, so weather shows right away
const WX_ICON = c => c <= 1 ? ['☀️', 'Clear'] : c <= 3 ? ['⛅', 'Partly cloudy'] : c <= 48 ? ['🌫️', 'Foggy'] : c <= 67 || (c >= 80 && c <= 82) ? ['🌧️', 'Rain'] : c <= 77 || c === 85 || c === 86 ? ['🌨️', 'Snow'] : ['⛈️', 'Storms'];
function wxAt(g) {
  if (!WEATHER) return null;
  const when = toDate(g.when).getTime(), hrs = (when - Date.now()) / 36e5; if (hrs < -2 || hrs > 144) return null;
  const pl = g.placeId && placeById(g.placeId), lat = g.venueLat ?? pl?.lat, lng = g.venueLng ?? pl?.lng;
  const key = Number.isFinite(lat) ? `${lat.toFixed(2)},${lng.toFixed(2)}` : 'city:' + (g.city || myCity());
  const c = WX[key];
  if (!c || (!c.loading && Date.now() - c.at > 3 * 36e5)) { WX[key] = { at: Date.now(), loading: true, d: c?.d }; loadWx(key, lat, lng, g.city || myCity()) }
  const d = WX[key].d; if (!d) return null;
  const i = Math.round((when - Date.parse(d.time[0] + 'Z')) / 36e5); if (i < 0 || i >= d.time.length) return null;
  return { t: Math.round(d.temperature_2m[i]), rain: d.precipitation_probability?.[i] ?? 0, code: d.weather_code[i] };
}
async function loadWx(key, lat, lng, city) {
  try {
    let d;
    if (WEATHER === 'sample') { const t0 = new Date(); t0.setUTCMinutes(0, 0, 0); d = { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [] }; for (let i = 0; i < 168; i++) { const t = new Date(t0.getTime() + i * 36e5), h = (t.getUTCHours() + 18) % 24, rainy = Math.floor(i / 24) === 2; d.time.push(t.toISOString().slice(0, 16)); d.temperature_2m.push(52 + 16 * Math.sin((h - 9) / 24 * Math.PI * 2) * 0.5 + 8); d.precipitation_probability.push(rainy && h > 14 ? 70 : 10); d.weather_code.push(rainy && h > 14 ? 61 : h > 6 && h < 19 ? 1 : 0) } }
    else {
      if (!Number.isFinite(lat)) { const ll = ls.get('geo:' + city); if (ll) [lat, lng] = ll; else { const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&countryCode=US&name=${encodeURIComponent(city.split(',')[0])}`); const x = (await r.json()).results?.[0]; if (!x) throw 0; lat = x.latitude; lng = x.longitude; ls.set('geo:' + city, [lat, lng]) } }
      const r = await fetch(`${WEATHER}?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation_probability,weather_code&temperature_unit=fahrenheit&timezone=GMT&forecast_days=7`); d = (await r.json()).hourly; if (!d?.time) throw 0;
    }
    WX[key].d = d; try { localStorage.setItem('nm_wx', JSON.stringify(Object.fromEntries(Object.entries(WX).filter(([, c]) => c.d && Date.now() - c.at < 864e5).slice(-6).map(([k, c]) => [k, { at: c.at, d: c.d }])))) } catch { } renderSoon(); if ($('#sb')?.dataset.kind === 'game') drawGameSheet();
  } catch { } finally { if (WX[key]) WX[key].loading = false }
}
function wxLine(g, short = false) {
  const w = wxAt(g); if (!w) return '';
  const [icon, word] = WX_ICON(w.code), wet = w.rain >= 50;
  if (short) return `<span class="wx ${wet ? 'wet' : ''}">${icon} ${w.t}°${wet ? ` · ${w.rain}% rain` : ''}</span>`;
  return `<span class="wx ${wet ? 'wet' : ''}">${icon} ${w.t}°F, ${word.toLowerCase()} at game time${wet ? ` · <b>${w.rain}% chance of rain</b>. Check with your group.` : ''}</span>`;
}

/* ================= Offline ================= */
// The app's own files are saved on the phone (see firebase-messaging-sw.js), so it opens with no signal.
if ('serviceWorker' in navigator && location.protocol === 'https:' && !USE_EMULATORS) addEventListener('load', () => navigator.serviceWorker.register('/firebase-messaging-sw.js?config=' + encodeURIComponent(JSON.stringify(firebaseConfig))).catch(() => { }));
addEventListener('offline', () => { document.documentElement.classList.add('is-offline'); toast('You’re offline. Scores and messages will send when you’re back.') });
addEventListener('online', () => { document.documentElement.classList.remove('is-offline'); toast('Back online.') });
if (navigator.onLine === false) document.documentElement.classList.add('is-offline');

/* ================= Swipes: back out of any page, into Messages ================= */
// On a phone, Today, Play, Feed, Map and Profile are the main pages. Everything else (Reels, a profile,
// a game, a team, Messages, a chat, comments, Friends, Settings, any pop-up) is a page on top, and a
// swipe from left to right, starting anywhere, slides it away and takes you back where you were.
// Like Facebook, the page you're going back to sits right next to it, sliding in from the left as you drag (a copy of how you left it, kept when you opened the page on top).
// On the main pages, pulling in from the right edge slides Messages in next to the page you're on.
const SNAP = {};
function snapView() { const v = $('#view'); return v?.firstChild ? { node: v.cloneNode(true), y: scrollY, top: v.getBoundingClientRect().top + scrollY } : null }
// A page drawn just for the swipe, when there's no copy of it yet (opened from a link, say).
function buildPage(tab, opts = {}) {
  const keep = { tab: S.tab, play: S.play, feed: S.feed }; let html = '';
  try { Object.assign(S, { tab, ...opts }); html = ({ today, play, feed, map: mapPage, me: mePage, messages }[tab] || today)() } catch (e) { console.warn(e) } finally { Object.assign(S, keep) }
  const v = document.createElement('main'); v.className = 'wrap'; v.innerHTML = html;
  return { node: v, y: 0, top: ($('#view')?.getBoundingClientRect().top || 0) + scrollY };
}
function swipeLayer(snap, cls) {
  const u = document.createElement('div'); u.className = 'swipe-layer ' + cls; u.setAttribute('aria-hidden', 'true');
  const v = snap.node.cloneNode(true); v.removeAttribute('id'); v.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  v.className = 'wrap'; v.style.cssText = `transform:translateY(${snap.top - snap.y}px)`;
  if (snap.bars) { const tb = document.querySelector('.topbar'), nav = document.querySelector('.tabbar'); const bare = x => { x.removeAttribute('id'); x.querySelectorAll('[id]').forEach(e => e.removeAttribute('id')); return x }; if (tb) u.appendChild(bare(tb.cloneNode(true))); u.appendChild(v); if (nav) { const n = bare(nav.cloneNode(true)); n.querySelectorAll('.on,[aria-current]').forEach(x => { x.classList.remove('on'); x.removeAttribute('aria-current') }); u.appendChild(n) } }
  else u.appendChild(v);
  document.body.appendChild(u); return u;
}
(() => {
  let st = null;
  const NO = 'input,textarea,select,[contenteditable],.chat-swipe.open,.cal-strip,.lk-grid,.np-themes,.ed-row,.leaflet-container,.map-box,.crop-box';
  // A row that scrolls sideways (friends, filters, themes) keeps its own swipe unless you start at the edge.
  const sideScroller = el => { for (let n = el; n && n !== document.body; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true; return false };
  const topLayer = () => {
    const rc = document.querySelector('.rc-panel'); if (rc) return { el: rc, close: closeReelComments };
    const sb = $('#sb'); if (sb) return { el: sb.querySelector('.sheet'), close: sb.dataset.fs === '1' ? backToSettings : closeSheet };
    const ov = $('#overlay')?.firstElementChild; if (ov) return { el: ov, close: closeOverlay };
    if (!MAIN_TABS.has(S.tab)) return { el: $('#view'), close: goBack, page: true };
    return null;
  };
  // What shows underneath while you swipe back out of a page.
  const backSnap = () => {
    // Back from a chat: draw Messages fresh (newest chats on top) with its top and bottom bars, exactly as it will look.
    if (S.tab === 'chat') return { ...buildPage('messages'), bars: true, top: 0 };
    const b = S.backTo || { tab: 'today' };
    return SNAP.back && SNAP.backTab === b.tab ? SNAP.back : buildPage(b.tab, { ...(b.play !== undefined ? { play: b.play } : {}), ...(b.feed !== undefined ? { feed: b.feed } : {}) });
  };
  addEventListener('touchstart', e => {
    const t = e.touches[0]; st = null;
    if (e.touches.length !== 1 || innerWidth >= 960 || !S.uid || document.querySelector('.cam,.ed,#fab,.np-tagpick,.crp,#overlay > .sb')) return;
    const top = topLayer(), edge = t.clientX <= 28;
    if (top && top.el && (edge || (!e.target.closest(NO) && !sideScroller(e.target)))) st = { dir: 'back', top, x: t.clientX, y: t.clientY, t0: Date.now(), drag: false };
    // On the Feed, swiping right to left (from anywhere) slides Reels in; swiping back closes it.
    else if (!top && S.tab === 'feed' && (t.clientX >= innerWidth - 28 || (!e.target.closest(NO) && !sideScroller(e.target)))) st = { dir: 'in', reels: true, top: { el: $('#view'), close: () => { }, page: true }, x: t.clientX, y: t.clientY, t0: Date.now(), drag: false };
    // Every other main page: from the right edge, Messages.
    else if (!top && t.clientX >= innerWidth - 28) st = { dir: 'in', top: { el: $('#view'), close: () => { S.thread = null; go('messages') }, page: true }, x: t.clientX, y: t.clientY, t0: Date.now(), drag: false };
  }, { passive: true });
  // p = how far along the swipe is, from 0 (just started) to 1 (done).
  const paint = (s, px) => {
    const W = innerWidth, p = Math.min(1, px / W), el = s.top.el;
    // Like Facebook: the two pages sit side by side and move together with your finger.
    if (s.dir === 'in') { el.style.transform = `translateX(${-px}px)`; s.layer.style.transform = `translateX(${W - px}px)` }
    else if (s.layer) { el.style.transform = `translateX(${px}px)`; s.layer.style.transform = `translateX(${px - W}px)` }
    else { el.style.transform = `translateX(${px}px)`; const back = el.closest('.sheet-back'); if (back) back.style.background = `rgba(0,0,0,${0.4 * (1 - p)})` }
  };
  addEventListener('touchmove', e => {
    if (!st) return; const t = e.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
    const sign = st.dir === 'in' ? -1 : 1, d = dx * sign;
    if (!st.drag) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { st = null; return }
      if (!(d > 12 && d > Math.abs(dy) * 1.3)) return;
      st.drag = true; const el = st.top.el; el.style.transition = 'none'; el.style.willChange = 'transform';
      if (st.top.page) {
        el.classList.add('swiping');
        if (st.reels) { openReels(); st.layer = document.querySelector('#overlay .reels'); if (!st.layer) { el.classList.remove('swiping'); el.style.transition = ''; st = null; return } st.layer.style.transition = 'none' }
        else if (st.dir === 'in') { st.layer = swipeLayer(SNAP.messages ? { ...SNAP.messages, y: 0, top: el.getBoundingClientRect().top + scrollY } : buildPage('messages'), 'over') }
        else st.layer = swipeLayer(backSnap(), 'under');
      }
    }
    e.preventDefault(); st.dx = Math.max(0, d); paint(st, st.dx);
  }, { passive: false });
  const end = () => {
    const s = st; st = null; if (!s || !s.drag) return;
    const el = s.top.el, fast = s.dx / Math.max(1, Date.now() - s.t0) > 0.5, done = s.dx > innerWidth * 0.33 || (fast && s.dx > 50);
    const ease = 'transform .2s cubic-bezier(.2,.7,.3,1)';
    el.style.transition = ease; if (s.layer) s.layer.style.transition = ease;
    paint(s, done ? innerWidth : 0);
    setTimeout(() => {
      const clean = () => { el.style.transition = 'none'; el.style.transform = ''; el.style.willChange = ''; el.style.removeProperty('--dim'); el.classList.remove('swiping') };
      if (s.reels) { clean(); if (done) { s.layer.style.transition = ''; s.layer.style.transform = '' } else closeOverlay(); return }
      if (!done) { clean(); s.layer?.remove(); const back = el.closest('.sheet-back'); if (back) back.style.background = ''; return }
      // Swap to the real page in the same moment the copy finishes, so nothing flashes.
      if (s.top.page) { clean(); s.top.close(); s.layer?.remove() } else s.top.close();
    }, 200);
  };
  addEventListener('touchend', end, { passive: true }); addEventListener('touchcancel', end, { passive: true });
})();

/* ================= Reels ================= */
function openReels(start = 0) {
  const all = visiblePosts(S.posts).filter(p => !p.shareOf), withMedia = all.filter(p => p.mediaUrl), list = withMedia.length ? withMedia : all; if (!list.length) return toast('No posts yet.');
  $('#overlay').innerHTML = `<div class="reels" role="dialog" aria-label="Reels"><button class="reels-close" aria-label="Close reels" onclick="closeOverlay()">✕</button><div class="reels-stream" id="rs" tabindex="0">${list.map(p => { const l = (p.likedBy || []).includes(S.uid); return `<article class="reel">${p.mediaUrl ? (p.mediaType?.startsWith('video/') ? `<div class="vid-wrap reel-vid"><video class="auto-vid" src="${esc(p.mediaUrl)}#t=0.001" muted loop playsinline preload="metadata" onclick="vidSound(this)"></video><span class="vid-snd" aria-hidden="true">🔇</span></div>` : `<img src="${esc(p.mediaUrl)}" alt="">`) : art(p.art)}<div class="reel-txt"><button class="reel-who" onclick="closeOverlay();openProfile('${p.uid}')">${avatar(p.name, 'sm', photoOf(p.uid))}<b style="margin:0">${esc(p.name)}</b></button><b>${esc(p.caption)}</b><small>${esc(p.kind)} · ${ago(toDate(p.createdAt))}</small></div><div class="reel-acts"><button class="${l ? 'on' : ''}" aria-label="Like" data-like="${p.id}" onclick="like('${p.id}')">${ic('heart', l)} ${(p.likedBy || []).length}</button><button aria-label="Comments" onclick="openComments('${p.id}','${p.uid}',true)">${ic('chat')}Comment</button>${p.uid !== S.uid ? `<button aria-label="Challenge ${esc(p.name)}" onclick="closeOverlay();challengeFrom('${p.id}')">${ic('swords')}Challenge</button>` : ''}<button aria-label="Share" onclick="share()">${ic('share')}Share</button></div></article>` }).join('')}</div></div>`;
  const rs = $('#rs'); rs.scrollTop = start * rs.clientHeight; rs.focus(); bindAutoVideos(rs);
}
// Videos in the feed and in reels play by themselves (no sound) while they're mostly on screen, and pause
// once you scroll past. Tap a video to turn its sound on or off. After the page redraws, a video picks up where it was.
const AUTO_VID = window.IntersectionObserver ? new IntersectionObserver(es => es.forEach(e => { const v = e.target; if (!v.isConnected) return AUTO_VID.unobserve(v); if (e.isIntersecting && e.intersectionRatio >= .6) v.play().catch(() => { }); else v.pause() }), { threshold: [0, .6, 1] }) : null;
function bindAutoVideos(root, times = {}) {
  root?.querySelectorAll('video.auto-vid:not([data-av])').forEach(v => {
    v.dataset.av = '1'; v.muted = true; v.defaultMuted = true;
    if (times[v.src]) v.addEventListener('loadedmetadata', () => { try { v.currentTime = times[v.src] } catch { } }, { once: true });
    AUTO_VID ? AUTO_VID.observe(v) : v.play().catch(() => { });
  });
}
function vidSound(v) { v.muted = !v.muted; if (!v.muted) document.querySelectorAll('video.auto-vid').forEach(o => { if (o !== v) o.muted = true }); v.play().catch(() => { }); document.querySelectorAll('.vid-snd').forEach(b => { b.textContent = b.previousElementSibling?.muted === false ? '🔊' : '🔇' }) }
function closeOverlay() { if (document.querySelector('.rc-panel')) { commentSub?.(); commentSub = null } $('#overlay').innerHTML = '' }

/* ================= Notifications ================= */
// Notifications: everything in rounded pills. Friend requests sit in their own box that shows 3 at a time and
// scrolls inside itself (like the rankings box); the rest are grouped by Today, Yesterday, Last 7 days and so on.
const NF_ICON = () => ({ join: '＋', confirm: '✓', final: '★', disputed: '!', reminder: '◷', team: '⚑', challenge: ic('swords'), friend: ic('users'), friendreq: ic('users'), like: ic('heart', true), comment: ic('chat'), tag: ic('users'), tournament: ic('trophy'), share: ic('share') });
function nfGroup(d) {
  const days = Math.round((startOfDay() - startOfDay(d)) / 864e5);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'Last 7 days' : days < 30 ? 'Last 30 days' : 'Earlier';
}
function openNotifs(markRead = true) {
  const list = S.notifs, reqs = [...S.followers].filter(u => !S.following.has(u) && ok(u)); ensureUsers(reqs);
  const icons = NF_ICON();
  const reqHTML = reqs.length ? `<div class="nf-sec"><div class="pg-h">Friend requests · ${reqs.length}</div><ul class="nf-rqbox">${reqs.map(u => `<li class="pill-row nf-rq" data-k="rq${u}"><button class="nf-who" onclick="closeSheet();openProfile('${u}')">${avatar(nameOf(u), '', photoOf(u))}<span><b>${esc(nameOf(u))}</b><small>${esc((S.users[u]?.city || '').split(',')[0])}${S.users[u] ? ' · ' + tierOf(S.users[u].rp || 0, u).name : ''}</small></span></button><button class="btn btn-primary btn-sm" onclick="addFriend('${u}').then(()=>openNotifs(false))">Accept</button><button class="nf-x" aria-label="Decline ${esc(nameOf(u))}" onclick="declineFriend('${u}')">✕</button></li>`).join('')}</ul>${reqs.length > 3 ? '<p class="nf-more">Scroll the box to see all requests</p>' : ''}</div>` : '';
  const groups = []; list.forEach(n => { const g = n.at ? nfGroup(toDate(n.at)) : 'Today'; let x = groups.find(y => y.g === g); if (!x) groups.push(x = { g, items: [] }); x.items.push(n) });
  const item = n => `<button class="pill-row notif nf-pill ${n.read ? '' : 'new'}" data-k="n${n.id}" onclick="closeSheet();routeTo('${esc(n.link || '')}')"><span class="nicon">${icons[n.type] || '•'}</span><span class="nf-txt"><strong>${esc(n.title)}</strong>${n.body ? `<small>${esc(n.body)}</small>` : ''}</span><small class="when">${n.at ? ago(toDate(n.at)) : ''}</small></button>`;
  const body = `<div class="nf-top"><h2>Notifications</h2>${list.length ? '<button class="link" onclick="clearNotifs()">Clear all</button>' : ''}</div>${pushBanner()}${reqHTML}${groups.map(x => `<div class="nf-sec"><div class="pg-h">${x.g}</div><div class="nf-list">${x.items.map(item).join('')}</div></div>`).join('') || '<p class="muted" style="padding:20px 0">Nothing yet. Game reminders, score confirmations and join requests show up here.</p>'}`;
  if ($('#notifsheet')) $('#notifsheet').innerHTML = body; else sheet(`<div id="notifsheet">${body}</div>`, 'notifs');
  if (markRead) { const unread = list.filter(n => !n.read); if (unread.length) { const b = writeBatch(db); unread.forEach(n => b.update(doc(db, 'users', S.uid, 'notifications', n.id), { read: true })); b.commit().catch(e => console.error(e)) } }
}
async function clearNotifs() { const b = writeBatch(db); S.notifs.forEach(n => b.delete(doc(db, 'users', S.uid, 'notifications', n.id))); try { await b.commit() } catch (e) { console.error(e) } }
const pushSupported = () => FEATURES.pushKey && (NATIVE || ('serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window));
// 'granted' | 'denied' | 'default'. In the iPhone app this comes from iOS (checked at start, see below).
let nativePerm = 'default';
const pushPerm = () => NATIVE ? nativePerm : 'Notification' in window ? Notification.permission : 'default';
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function pushBanner() {
  if (!FEATURES.pushKey) return '';
  if (pushSupported() && pushPerm() === 'granted') return '';
  if (isIOS() && !standalone() && !NATIVE) return `<div class="push-banner">To get alerts on iPhone: tap <b>Share</b> → <b>Add to Home Screen</b>, open NextMatch from your home screen, then turn on notifications.</div>`;
  if (!pushSupported()) return '';
  if (pushPerm() === 'denied') return `<div class="push-banner">${NATIVE ? 'Notifications are off for NextMatch. Turn them on in your iPhone’s Settings → NextMatch → Notifications.' : 'Notifications are blocked for this site. Allow them in your browser’s site settings to get game reminders.'}</div>`;
  return `<div class="push-banner"><span>Get game reminders and messages on this device.</span><button class="btn btn-primary btn-sm" onclick="enablePush()">Turn on</button></div>`;
}
async function enablePush(quiet = false) {
  if (!pushSupported()) { if (!quiet) toast(isIOS() && !standalone() ? 'Add NextMatch to your Home Screen first, then try again.' : 'This browser doesn’t support notifications.'); return }
  if (NATIVE) return enableNativePush(quiet);
  try {
    if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') { if (!quiet) toast('Notifications stay off. You can change this in your browser settings.'); return }
    const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js?config=' + encodeURIComponent(JSON.stringify(firebaseConfig)));
    const m = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js');
    const messaging = m.getMessaging(fb);
    const token = await m.getToken(messaging, { vapidKey: FEATURES.pushKey, serviceWorkerRegistration: reg });
    if (!token) throw new Error('no token');
    const r = doc(db, 'users', S.uid, 'tokens', token);
    if (!(await getDoc(r)).exists()) await setDoc(r, { at: serverTimestamp(), ua: navigator.userAgent.slice(0, 200) });
    ls.set('pushToken', token);
    m.onMessage(messaging, p => toast((p.notification?.title || '') + (p.notification?.body ? ': ' + p.notification.body : '')));
    if (!quiet) { toast('Notifications are on for this device.'); if ($('#notifsheet')) openNotifs(false); renderSoon() }
  } catch (e) { console.error(e); if (!quiet) toast('Couldn’t turn on notifications. Try again later.') }
}

// iPhone app: ask iOS, get this phone's Firebase Messaging code, save it like the website does (users/{uid}/tokens).
async function saveToken(token) {
  if (!token || !S.uid) return;
  const r = doc(db, 'users', S.uid, 'tokens', token);
  if (!(await getDoc(r)).exists()) await setDoc(r, { at: serverTimestamp(), ua: (NATIVE ? 'NextMatch iOS app · ' : '') + navigator.userAgent.slice(0, 180) });
  ls.set('pushToken', token);
}
async function enableNativePush(quiet) {
  try {
    const p = await cap('FirebaseMessaging', 'requestPermissions'); nativePerm = p.receive === 'granted' ? 'granted' : p.receive === 'denied' ? 'denied' : 'default';
    if (nativePerm !== 'granted') { if (!quiet) toast('Notifications stay off. You can turn them on in your iPhone’s Settings → NextMatch.'); renderSoon(); return }
    const { token } = await cap('FirebaseMessaging', 'getToken'); if (!token) throw new Error('no token');
    await saveToken(token);
    if (!quiet) { toast('Notifications are on for this phone.'); if ($('#notifsheet')) openNotifs(false); renderSoon() }
  } catch (e) { console.error(e); if (!quiet) toast('Couldn’t turn on notifications. Try again later.') }
}
if (NATIVE) {
  cap('FirebaseMessaging', 'checkPermissions').then(p => { nativePerm = p.receive === 'granted' ? 'granted' : p.receive === 'denied' ? 'denied' : 'default'; if (nativePerm === 'granted' && S.uid) enablePush(true); renderSoon() }).catch(() => { });
  // Tapping a notification opens the game, post or chat it's about (same links as the website's #routes).
  window.Capacitor.addListener('FirebaseMessaging', 'notificationActionPerformed', e => { const l = e?.notification?.data?.link; if (l) location.hash = String(l).replace(/^.*#/, '') });
  // Widget taps open nextmatch://game/ID (or nextmatch://play).
  window.Capacitor.addListener('App', 'appUrlOpen', e => { const m = String(e?.url || '').match(/^nextmatch:\/\/(.+)$/); if (m) location.hash = m[1] });
  window.Capacitor.addListener('FirebaseMessaging', 'tokenReceived', e => saveToken(e?.token).catch(() => { }));
}

/* ================= Safety: report and block ================= */
function moreMenu(type, id, uid) {
  const mineItem = uid === S.uid, label = { post: 'post', game: 'game', team: 'team', user: 'player' }[type];
  const items = [];
  if (type === 'post' && mineItem) items.push(`<button class="create-opt" onclick="editPost('${id}')"><span class="ic">✎</span><span><b>Edit post</b><small>Change the words or the topic</small></span></button>`);
  if (type === 'post' && mineItem) items.push(`<button class="create-opt" onclick="deletePost('${id}')"><span class="ic">✕</span><span><b>Delete post</b><small>Removes it for everyone</small></span></button>`);
  if (!mineItem) {
    items.push(`<button class="create-opt" onclick="reportSheet('${type}','${id}','${uid}','this ${label}')"><span class="ic">⚑</span><span><b>Report ${label}</b><small>Only the NextMatch team sees reports</small></span></button>`);
    if (uid) items.push(S.blocked.has(uid) ? `<button class="create-opt" onclick="unblock('${uid}')"><span class="ic">↺</span><span><b>Unblock ${esc(nameOf(uid))}</b><small>See their posts and games again</small></span></button>` : `<button class="create-opt" onclick="blockSheet('${uid}')"><span class="ic">⊘</span><span><b>Block ${esc(nameOf(uid))}</b><small>Hide them and stop their messages</small></span></button>`);
  }
  ensureUsers([uid]);
  sheet(`<h2>Options</h2>${items.join('') || '<p class="muted">Nothing to do here.</p>'}<div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Close</button></div>`);
}
const REASONS = ['Harassment or hate', 'Spam or scam', 'Inappropriate content', 'Cheating or fake results', 'Unsafe at a game', 'Other'];
function reportSheet(type, id, uid, what) {
  sheet(`<h2>Report ${esc(what)}</h2><p class="muted">Reports are private. The person isn’t told who reported them.</p><form id="rp"><fieldset class="reasons"><legend class="label">What’s wrong?</legend>${REASONS.map((r, i) => `<label class="reason" for="rr${i}"><input type="radio" name="rr" id="rr${i}" value="${r}" ${i === 0 ? 'required' : ''}>${r}</label>`).join('')}</fieldset><label class="field" for="rpd"><span>Details (optional)</span><textarea id="rpd" maxlength="500" placeholder="What happened? Include dates or game details if it helps."></textarea></label>${uid && uid !== S.uid && !S.blocked.has(uid) ? `<label class="reason" for="rpb" style="margin-top:12px"><input type="checkbox" id="rpb">Also block ${esc(nameOf(uid))}</label>` : ''}<p class="muted" style="font-size:12px;margin-top:10px">If someone is in danger, call 911.</p><div class="actions"><button type="button" class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary" id="rpgo">Send report</button></div></form>`);
  $('#rp').onsubmit = async e => {
    e.preventDefault(); const reason = document.querySelector('input[name=rr]:checked')?.value; if (!reason) return toast('Pick a reason.');
    $('#rpgo').disabled = true;
    try { await addDoc(collection(db, 'reports'), { by: S.uid, targetType: type, targetId: String(id).slice(0, 200), targetUid: uid || '', reason, details: $('#rpd').value.trim().slice(0, 500), at: serverTimestamp() }); if ($('#rpb')?.checked) await block(uid, true); closeSheet(); toast('Thanks. Your report was sent.') }
    catch (x) { console.error(x); toast('Couldn’t send the report. Try again.'); $('#rpgo').disabled = false }
  };
}
function blockSheet(uid) {
  sheet(`<h2>Block ${esc(nameOf(uid))}?</h2><p class="muted">You won’t see their posts, games, comments or messages, and they can’t message you or comment on your posts. They aren’t told.</p><div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Cancel</button><button class="btn btn-primary" id="bk">Block</button></div>`);
  $('#bk').onclick = () => block(uid);
}
async function block(uid, quiet = false) {
  try { await setDoc(doc(db, 'users', S.uid, 'blocked', uid), { at: serverTimestamp() }); if (S.following.has(uid)) await deleteDoc(doc(db, 'users', S.uid, 'following', uid)); if (!quiet) { closeSheet(); toast('Blocked.'); if (S.tab === 'profile' || S.tab === 'messages') go('today') } }
  catch (e) { console.error(e); toast('Couldn’t block. Try again.') }
}
async function unblock(uid) { try { await deleteDoc(doc(db, 'users', S.uid, 'blocked', uid)); closeSheet(); toast('Unblocked.') } catch (e) { console.error(e) } }

/* ================= Me and other players ================= */
function resultRow(g) { const sd = sideOf(g), f = g.final, won = f.winner === sd; return `<button class="result" style="width:100%;text-align:left" onclick="openGame('${g.id}')"><span class="wl ${f.winner ? (won ? 'w' : 'l') : 'l'}">${f.winner ? (won ? 'W' : 'L') : 'D'}</span><div style="min-width:0"><strong>${f[sd]}–${f[other(sd)]} vs ${esc(sideName(g, other(sd)))}</strong><small>${esc(g.format)} · You scored ${scoredBy(g, S.uid, sd)} · +${earnedBy(g, S.uid, sd)} pts</small></div><span class="mono muted" style="font-size:12px">${toDate(g.when).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span></button>` }
/* ================= Profiles (yours on Me, and other players'), laid out like a Facebook profile ================= */
// Cover banner, big round picture, name and stats, buttons, then tabs: Posts (details + posts), About, Games, Teams.
function pfTab(t) { S.pfTab = t; render() }
const joinedText = p => p.createdAt ? 'Joined ' + toDate(p.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : '';
function pfRank(p) { const inCity = S.players.some(x => x.id === p.id); return inCity ? '#' + (S.players.filter(x => (x.rp || 0) > (p.rp || 0)).length + 1) : '' }
function pfTeams(p, me) { return me ? S.myTeams : S.teams.filter(t => t.members.includes(p.id)) }
// Cover photos live in their own collection and load only when a profile opens.
function coverOf(uid) {
  if (uid === S.uid && S.coverPreview) return S.coverPreview;
  if (!(uid in S.covers)) { S.covers[uid] = null; getDoc(doc(db, 'covers', uid)).then(d => { S.covers[uid] = d.exists() && !d.data().hidden ? d.data().data : ''; renderSoon() }).catch(() => { S.covers[uid] = '' }) }
  return S.covers[uid] || '';
}
const heightText = h => h ? `${Math.floor(h / 12)}′${h % 12}″` : '';
const COURT_ART = '<svg viewBox="0 0 400 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="2" opacity=".22"><circle cx="200" cy="80" r="42"/><line x1="200" y1="0" x2="200" y2="160"/><rect x="0" y="40" width="70" height="80"/><rect x="330" y="40" width="70" height="80"/><path d="M0 18h40a90 90 0 0 1 0 124H0M400 18h-40a90 90 0 0 0 0 124h40"/></g></svg>';
function pfHeader(p, me, buttons) {
  const rp = p.rp || 0, rank = pfRank(p), teams = pfTeams(p, me), cover = coverOf(p.id), photo = photoOf(p.id);
  return `<section class="pf-head"><div class="pf-cover ${sportCls((p.sports || [])[0])} ${cover ? 'has-img' : ''}">${cover ? `<img src="${esc(cover)}" alt="${esc(p.name)}’s cover photo">` : COURT_ART}<span class="pf-tier">${isScout(p) ? '◎ Scout' : roleOf(p) === 'viewer' ? 'Fan' : '★ ' + tierOf(rp, p.id).name}</span>${me ? `<button class="pf-edit-cover" onclick="changePhoto('cover')">${ic('camera')}<span>${cover ? 'Edit cover photo' : 'Add cover photo'}</span></button>` : ''}</div>
  <div class="pf-id"><div class="pf-pic-wrap">${avatar(p.name, 'pf-pic', photo)}${me ? `<button class="pf-pic-btn" aria-label="${photo ? 'Change' : 'Add'} profile picture" onclick="changePhoto('photo')">${ic('camera')}</button>` : ''}</div><h1>${esc(p.name)}</h1>
  ${p.bio ? `<p class="pf-bio">${esc(p.bio)}</p>` : me ? `<button class="link pf-bio-add" onclick="editMe()">＋ Add a bio</button>` : ''}
  ${(fc => `<div class="pf-statbox"><div><b>${rp.toLocaleString()}</b><span>Points</span></div><div><b>${p.wins || 0}–${p.losses || 0}</b><span>Record</span></div><div><b>${rank || '—'}</b><span>${esc((p.city || '').split(',')[0]) || 'City'} rank</span></div>${me ? `<button onclick="openFriends()"><b>${fc ?? 0}</b><span>Friends</span></button>` : `<div><b>${fc ?? '–'}</b><span>Friends</span></div>`}</div>`)((me || loadFriendCount(p.id), friendCountOf(p.id)))}${badgesOf(p)}${ticketsOf({ ...p, id: p.id || S.profile })}
  <p class="pf-sub">${[p.position, p.showSchool === false ? '' : p.schoolName, heightText(p.heightIn), p.weightLb ? p.weightLb + ' lb' : ''].filter(Boolean).map(esc).join(' · ') || `${esc(p.city || '')} · ${esc((p.sports || []).join(' · '))}`}</p>
  <div class="pf-btns">${buttons}</div></div>
  <div class="pf-tabs" role="tablist">${[['posts', 'Posts'], ['about', 'About'], ['games', 'Games'], ['teams', 'Teams']].map(([k, l]) => `<button role="tab" aria-selected="${S.pfTab === k}" class="${S.pfTab === k ? 'on' : ''}" onclick="pfTab('${k}')">${l}</button>`).join('')}</div></section>`;
}
// Change your profile picture or cover photo: it shows right away and saves in the background.
// Crop screen for profile pictures (round) and cover photos (wide, the same shape as on the profile):
// drag to move the picture inside the frame, pinch or use the slider to zoom. Resolves to a canvas, or null.
function cropPhoto(file, { ratio = 1, round = false, title = 'Crop' } = {}) {
  return new Promise(async resolve => {
    let bmp; try { bmp = await decodeImage(file) } catch { return resolve(undefined) }
    const k0 = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), src = document.createElement('canvas');
    src.width = Math.max(1, Math.round(bmp.width * k0)); src.height = Math.max(1, Math.round(bmp.height * k0)); src.getContext('2d').drawImage(bmp, 0, 0, src.width, src.height); bmp.close?.();
    const W = src.width, H = src.height;
    const box = document.createElement('div'); box.className = 'ed crp'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', title);
    box.innerHTML = `<div class="ed-top"><button class="ed-x" data-a="x" aria-label="Cancel">✕</button><span class="ed-lbl">${esc(title)}</span><span class="ed-sp"></span><button class="ed-go" data-a="ok">Save</button></div>
    <div class="crp-stage"><div class="crp-frame ${round ? 'round' : ''}"></div></div>
    <div class="ed-panel"><p class="ed-hint">Drag to move · pinch or slide to zoom</p><label class="ed-sl ed-zoom"><span>Zoom</span><input type="range" min="1" max="4" step=".01" value="1" aria-label="Zoom"><output>1.0×</output></label></div>`;
    document.body.appendChild(box);
    const stage = box.querySelector('.crp-stage'), frame = box.querySelector('.crp-frame'), zin = box.querySelector('input'), zout = box.querySelector('output');
    src.className = 'crp-img'; stage.prepend(src);
    let fw = 1, fh = 1, fx = 0, fy = 0, z = 1, cx = W / 2, cy = H / 2; // cx, cy: picture point at the frame's center
    const base = () => Math.max(fw / W, fh / H); // scale where the picture just covers the frame
    const clamp = () => { const s = base() * z, hw = fw / 2 / s, hh = fh / 2 / s; cx = Math.min(W - hw, Math.max(hw, cx)); cy = Math.min(H - hh, Math.max(hh, cy)) };
    const place = () => { clamp(); const s = base() * z; src.style.width = W * s + 'px'; src.style.height = H * s + 'px'; src.style.transform = `translate(${fx + fw / 2 - cx * s}px,${fy + fh / 2 - cy * s}px)`; zin.value = z; zout.textContent = z.toFixed(1) + '×' };
    const layout = () => { const r = stage.getBoundingClientRect(), mw = r.width - 32, mh = r.height - 32; fw = Math.min(mw, mh * ratio); fh = fw / ratio; fx = (r.width - fw) / 2; fy = (r.height - fh) / 2; Object.assign(frame.style, { left: fx + 'px', top: fy + 'px', width: fw + 'px', height: fh + 'px' }); place() };
    const ro = window.ResizeObserver ? new ResizeObserver(layout) : null; ro?.observe(stage);
    const pts = new Map(); let last = null, pinch = null;
    stage.addEventListener('pointerdown', e => { stage.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); last = { x: e.clientX, y: e.clientY }; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z } } });
    stage.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; z = Math.min(4, Math.max(1, pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)) }
      else if (pts.size === 1 && last) { const s = base() * z; cx -= (e.clientX - last.x) / s; cy -= (e.clientY - last.y) / s; last = { x: e.clientX, y: e.clientY } }
      place();
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; const p = [...pts.values()][0]; last = p ? { ...p } : null };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    zin.oninput = () => { z = +zin.value; place() };
    const end = out => { ro?.disconnect(); box.remove(); document.removeEventListener('keydown', key); resolve(out) };
    const key = e => { if (e.key === 'Escape') end(null) }; document.addEventListener('keydown', key);
    box.querySelector('[data-a="x"]').onclick = () => end(null);
    box.querySelector('[data-a="ok"]').onclick = () => {
      clamp(); const s = base() * z, sw = fw / s, sh = fh / s, out = document.createElement('canvas'), ow = Math.round(Math.min(sw, round ? 512 : 1600)), oh = Math.round(ow / ratio);
      out.width = ow; out.height = oh; out.getContext('2d').drawImage(src, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, ow, oh); end(out);
    };
    layout();
  });
}
function changePhoto(kind) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.style.cssText = 'position:fixed;left:-9999px;opacity:0'; document.body.appendChild(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove(); if (!f) return;
    // First you crop it to the frame: round for the profile picture, wide for the cover.
    const cut = await cropPhoto(f, kind === 'cover' ? { ratio: COVER_RATIO, title: 'Crop cover photo' } : { ratio: 1, round: true, title: 'Crop profile picture' });
    if (cut === undefined) return toast('That file isn’t a picture we can use.');
    if (!cut) return;
    const blob = await new Promise(r => cut.toBlob(r, 'image/jpeg', 0.9)); if (!blob) return toast('Couldn’t use that picture.');
    const local = URL.createObjectURL(blob);
    if (kind === 'cover') S.coverPreview = local; else S.mePhotoPreview = local;
    render();
    // If Edit profile is open, show the new picture there too without losing what you've typed.
    if ($('#em')) { if (kind === 'cover') $('.em-cover').innerHTML = `<img src="${local}" alt="">`; else $('.em-pic').outerHTML = avatar(myName(), 'pf-pic em-pic', local) }
    try {
      const data = kind === 'cover' ? await encodeImage(cut, 1400, { limit: 590000 }) : await encodeImage(cut, 256, { quality: 0.78, limit: 39000 });
      const save = kind === 'cover' ? setDoc(doc(db, 'covers', S.uid), { data, at: serverTimestamp() }) : updateDoc(doc(db, 'users', S.uid), { photo: data });
      if (kind === 'cover') S.covers[S.uid] = data;
      save.then(() => { toast(kind === 'cover' ? 'Cover photo saved.' : 'Profile picture saved.'); if (kind === 'cover') S.coverPreview = null; else S.mePhotoPreview = null; URL.revokeObjectURL(local); renderSoon() })
        .catch(e => { console.error(e); toast('Couldn’t save the picture. Check your connection.'); if (kind === 'cover') { S.coverPreview = null; delete S.covers[S.uid] } else S.mePhotoPreview = null; renderSoon() });
    } catch (e) { console.error(e); toast('That file isn’t a picture we can use.'); S.coverPreview = S.mePhotoPreview = null; render() }
  };
  inp.click();
}
async function removePhoto(kind) {
  try { if (kind === 'cover') { await deleteDoc(doc(db, 'covers', S.uid)); S.covers[S.uid] = '' } else await updateDoc(doc(db, 'users', S.uid), { photo: '' }); closeSheet(); toast(kind === 'cover' ? 'Cover photo removed.' : 'Profile picture removed.'); render() } catch (e) { console.error(e); toast('Couldn’t remove it. Try again.') }
}
function pfDetails(p, me, extra = '') {
  const teams = pfTeams(p, me), rank = pfRank(p), row = (icon, html) => `<div class="pf-row"><span class="pf-ic">${icon}</span><span>${html}</span></div>`;
  return `<section class="card pf-card"><div class="pf-card-top"><h2>Details</h2>${me ? '<button class="link" onclick="editMe()">Edit details</button>' : ''}</div>
  ${row('⌖', `Plays in <b>${esc(p.city || '—')}</b>`)}
  ${row(ic('play'), `Plays <b>${esc((p.sports || []).join(' and ') || '—')}</b>`)}
  ${p.showSchool === false ? (me ? row('⌂', '<span class="muted">School hidden from your profile</span>') : '') : p.schoolName ? row('⌂', `${p.school === 'In school' ? 'Goes to' : 'Plays for'} <b>${esc(p.schoolName)}</b>`) : ''}
  ${p.position ? row('◎', `Plays <b>${esc(p.position)}</b>`) : ''}
  ${p.heightIn || p.weightLb ? row('↕', [p.heightIn ? `<b>${heightText(p.heightIn)}</b> tall` : '', p.weightLb ? `<b>${p.weightLb} lb</b>` : ''].filter(Boolean).join(' · ')) : ''}
  ${row('★', `<b>${tierOf(p.rp || 0, p.id).name}</b> · ${(p.rp || 0).toLocaleString()} player points${rank ? ` · ${rank} in the city` : ''}`)}
  ${teams.length ? row(ic('users'), `On ${teams.map(t => `<button class="link" onclick="openTeam('${t.id}')">${esc(t.name)}</button>`).join(', ')}`) : ''}
  ${joinedText(p) ? row(ic('today'), joinedText(p)) : ''}${extra}</section>`;
}
function pfStats(p) {
  return `<section class="card pf-card"><h2>Stats</h2><div class="pf-grid"><div><b>${(p.rp || 0).toLocaleString()}</b><span>Player points</span></div><div><b>${p.wins || 0}–${p.losses || 0}</b><span>Record</span></div><div><b>${(p.scored || 0).toLocaleString()}</b><span>Points scored</span></div><div><b>${(p.seasonKey === SEASON.key ? p.seasonRp || 0 : 0).toLocaleString()}</b><span>${SEASON.label.split(' ')[0]} season pts</span></div></div></section>`;
}
const pfTeamList = (teams, me) => `<section class="card pf-card"><h2>Teams</h2>${teams.map(t => `<div class="team-row ${sportCls(t.sport)}">${avatar(t.name)}<div style="min-width:0"><strong>${esc(t.name)}</strong><small>${esc(t.sport)} · ${t.captainUid === (me ? S.uid : '') ? 'Captain · ' : ''}${t.members.length} players</small></div><button class="btn btn-ghost btn-sm" onclick="openTeam('${t.id}')">Open</button></div>`).join('') || '<p class="muted" style="font-size:13px;margin-top:8px">Not on a team yet.</p>'}${me ? `<button class="btn btn-ghost btn-sm" style="width:100%;margin-top:10px" onclick="go('play',{play:'teams'})">Find or create a team</button>` : ''}</section>`;

function mePage() {
  if (S.pfFor !== S.uid) { S.pfFor = S.uid; S.pfTab = 'posts' }
  const me = { ...S.me, id: S.uid }, tab = S.pfTab || 'posts';
  const myPosts = visiblePosts(S.posts.filter(p => p.uid === S.uid)), upcoming = S.myGames.filter(g => g.status === 'open' && toDate(g.when) >= startOfDay()).sort((a, b) => toDate(a.when) - toDate(b.when)), done = S.myGames.filter(g => g.status === 'final');
  const head = pfHeader(me, true, `<button class="btn btn-primary btn-sm pf-main" onclick="editMe()">✎ Edit profile</button><button class="btn btn-ghost btn-sm" onclick="share()">Invite friends</button><button class="btn btn-ghost btn-sm" aria-label="Settings" onclick="openSettings()">${ic('settings')}</button>`);
  let body;
  if (tab === 'about') body = pfDetails(me, true) + pfStats(me) + myKidsCard() + `<section class="card pf-card"><h2>Settings</h2>${settingsRows()}</section>`;
  else if (tab === 'games') body = `<div class="sec"><h2>Upcoming</h2></div><div class="games">${upcoming.map(gameRow).join('') || '<div class="empty">You haven’t joined any upcoming games.</div>'}</div><div class="sec"><h2>Results</h2></div><section class="card">${done.map(resultRow).join('') || '<p class="muted" style="font-size:13px">Confirmed results show up here.</p>'}</section>`;
  else if (tab === 'teams') body = pfTeamList(S.myTeams, true) + myKidsCard();
  else body = pfDetails(me, true) + `<button class="card pf-compose" onclick="newPost('Highlight')">${avatar(me.name, '', photoOf(S.uid))}<span>How did your last run go?</span>${ic('camera')}</button><div class="sec"><h2>Posts</h2></div>${myPosts.map(postCard).join('') || '<div class="empty">Share your first highlight.</div>'}`;
  return `<div class="pf">${head}<div class="pf-body">${body}</div></div>`;
}
const teamLoads = new Set();
function teamName(tid) { const t = S.teamCache[tid] || S.myTeams.find(x => x.id === tid); if (!t && !teamLoads.has(tid)) { teamLoads.add(tid); getDoc(doc(db, 'teams', tid)).then(d => { if (d.exists()) { S.teamCache[tid] = { id: tid, ...d.data() }; renderSoon() } }).catch(() => { }) } return t?.name || 'Team' }
function myKidsCard() {
  if (!S.myKids.length) return '';
  return `<section class="card"><div class="label">My kids</div>${S.myKids.map(k => `<div class="team-row"><span class="jersey">${esc(k.jersey || '—')}</span><div style="min-width:0"><strong>${esc(k.name)}</strong><small>${esc(teamName(k.teamId))} · ${k.status === 'approved' ? 'On the roster' : 'Waiting for coach'}</small></div><button class="btn btn-ghost btn-sm" onclick="openTeam('${k.teamId}')">Team</button></div>`).join('')}<p class="muted youth-note">Their season points show in each season’s leaders, visible to you and their coaches.</p></section>`;
}
// Shared by the Settings card on the Me page and the ⚙ button at the top right.
function settingsRows() {
  const legal = `<div class="setrow"><div><strong>Privacy and terms</strong><small><a class="link" href="${SITE}/privacy.html" target="_blank" rel="noopener">Privacy Policy</a> · <a class="link" href="${SITE}/terms.html" target="_blank" rel="noopener">Terms of Use</a></small></div></div>`;
  const pushOn = pushSupported() && pushPerm() === 'granted' && ls.get('pushToken', '');
  return `<div class="setrow" style="margin-top:6px"><div><strong>Signed in as</strong><small>${esc(auth.currentUser?.email || 'Google or Apple account')}</small></div></div>${FEATURES.pushKey ? `<div class="setrow"><div><strong>Notifications on this device</strong><small>${pushOn ? 'On: reminders, scores and messages' : 'Game reminders, scores and messages'}</small></div>${pushOn ? '<span class="label">On</span>' : '<button class="btn btn-ghost btn-sm" onclick="enablePush()">Turn on</button>'}</div>` : ''}<div class="setrow"><div><strong>Blocked players</strong><small>${S.blocked.size ? [...S.blocked].map(u => esc(nameOf(u))).join(', ') : 'No one'}</small></div>${S.blocked.size ? '<button class="btn btn-ghost btn-sm" onclick="manageBlocked()">Manage</button>' : ''}</div><div class="setrow"><div><strong>Sign out</strong><small>You can sign back in any time</small></div><button class="btn btn-ghost btn-sm" onclick="doSignOut()">Sign out</button></div><div class="setrow"><div><strong class="danger-txt">Delete account</strong><small>Removes your profile and posts for good</small></div><button class="btn btn-ghost btn-sm danger-btn" onclick="deleteAccountSheet()">Delete</button></div>${legal}`;
}
function openSettings(opts = {}) {
  sheet(`<h2>Settings</h2><div style="margin-top:10px"><div class="setrow"><div><strong>Profile</strong><small>${esc(S.me.name)} · ${esc((S.me.sports || []).join(' · '))}</small></div><button class="btn btn-ghost btn-sm" onclick="editMe()">Edit</button></div><div class="setrow"><div><strong>Account type</strong><small>${S.me?.comp ? 'Free forever (a gift from NextMatch)' : myPlan() === 'organizer' ? `Organizer plan (half price while you run ${ORG_GAMES} games a month)${S.me?.orgShort ? ' · ran fewer last month' : ''}` : PLANS[roleOf()].name}${S.paywall ? (isPaid() ? ` · active until ${paidUntil().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : roleOf() === 'viewer' ? ' · free' : ' · not active yet') : ''}</small></div><button class="btn btn-ghost btn-sm" onclick="openPlans()">Plans</button></div><div class="setrow"><div><strong>Invite players</strong><small>${Math.min(S.me.invites || 0, INVITE_GOAL)} of ${INVITE_GOAL} paid · get 6 months free</small></div><button class="btn btn-ghost btn-sm" onclick="openInvite()">Invite</button></div>${isScout() ? `<div class="setrow"><div><strong>Watch list</strong><small>Players you’re scouting</small></div><button class="btn btn-ghost btn-sm" onclick="openWatchlist()">Open</button></div>` : ''}<div class="setrow"><div><strong>Widgets</strong><small>Your next game and open games on your home and lock screen</small></div><button class="btn btn-ghost btn-sm" onclick="openWidgetsHelp()">See how</button></div><div class="setrow"><div><strong>Notifications</strong><small>${notifSummary()}</small></div><button class="btn btn-ghost btn-sm" onclick="openNotifSettings()">Change</button></div><div class="setrow"><div><strong>App theme</strong><small>${esc((LOOKS.find(x => x.id === currentLook()) || LOOKS[0]).name)} · ${LOOKS.length} looks to pick from</small></div><button class="btn btn-ghost btn-sm" onclick="openThemes()">Change</button></div><div class="setrow"><div><strong>Maps app</strong><small>${{ auto: `Automatic (${appleDevice() ? 'Apple Maps on this phone' : 'Google Maps on this phone'})`, apple: 'Apple Maps', google: 'Google Maps' }[mapsApp()]}</small></div><button class="btn btn-ghost btn-sm" onclick="mapsAppSheet()">Change</button></div><div class="setrow"><div><strong>Court check-in</strong><small>${{ auto: 'Automatic: checks you in and out at courts', ask: 'Asks when you’re at a court', off: 'Off: only when you tap I’m here' }[autoHereMode()]}</small></div><button class="btn btn-ghost btn-sm" onclick="autoHereSheet()">Change</button></div><div class="setrow"><div><strong>Your city</strong><small>${esc(myCity())}: the games, teams and rankings you see</small></div><button class="btn btn-ghost btn-sm" onclick="openCityPicker()">Change</button></div>${S.admin ? `<div class="setrow"><div><strong>Tournament lists</strong><small>Owner only: who claimed a spot and who’s working toward one</small></div><button class="btn btn-ghost btn-sm" onclick="pgAdmin()">Open</button></div><div class="setrow"><div><strong>Organizer requests</strong><small>Owner only: people asking for an organizer code</small></div><button class="btn btn-ghost btn-sm" onclick="orgRequests()">Open</button></div><div class="setrow"><div><strong>Free forever</strong><small>Owner only: people who never pay</small></div><button class="btn btn-ghost btn-sm" onclick="compAdmin()">Open</button></div>` : ''}${settingsRows()}</div><div class="actions"><button class="btn btn-primary" onclick="closeSheet()">Done</button></div>`, 'settings', opts);
}
function manageBlocked() { ensureUsers([...S.blocked]); sheet(`<h2>Blocked players</h2>${[...S.blocked].map(u => `<div class="team-row">${avatar(nameOf(u), '', photoOf(u))}<div><strong>${esc(nameOf(u))}</strong></div><button class="btn btn-ghost btn-sm" onclick="unblock('${u}')">Unblock</button></div>`).join('') || '<p class="muted">No one.</p>'}<div class="actions"><button class="btn btn-ghost" onclick="closeSheet()">Done</button></div>`) }
const POSITIONS = { Basketball: ['Point guard', 'Shooting guard', 'Small forward', 'Power forward', 'Center'], 'Flag football': ['Quarterback', 'Wide receiver', 'Running back', 'Center', 'Rusher', 'Linebacker', 'Cornerback', 'Safety'] };
// Edit profile: pictures, bio, and details, as its own page with bubble choices (like Post a game).
function editMe() {
  const me = S.me, sp = new Set(me.sports || []), pos = new Set((me.position || '').split(', ').filter(Boolean)), h = me.heightIn || 0, cover = coverOf(S.uid), photo = photoOf(S.uid);
  const posBubs = () => [...new Set([...SPORTS].filter(s => sp.has(s)).flatMap(s => POSITIONS[s] || []))].map(x => `<button type="button" class="bub sm ${pos.has(x) ? 'on' : ''}" aria-pressed="${pos.has(x)}" data-pos="${x}">${x}</button>`).join('') || '<p class="muted" style="font-size:13px">Pick a sport first.</p>';
  sheet(`<div class="pg-top"><button type="button" class="sp-back" aria-label="Back" onclick="closeSheet()">‹</button><div style="min-width:0"><div class="label">Your profile</div><h2>Edit profile</h2></div></div>
  <form id="em">
  <div class="pg-sec"><div class="pg-h">Profile picture</div><div class="em-media">${avatar(me.name, 'pf-pic em-pic', photo)}<div class="em-media-btns"><button type="button" class="btn btn-ghost btn-sm" onclick="changePhoto('photo')">${ic('camera')} ${photo ? 'Change' : 'Add'} picture</button>${me.photo ? '<button type="button" class="link" onclick="removePhoto(\'photo\')">Remove</button>' : ''}</div></div></div>
  <div class="pg-sec"><div class="pg-h">Cover photo</div><div class="em-cover ${sportCls((me.sports || [])[0])}">${cover ? `<img src="${esc(cover)}" alt="">` : COURT_ART}</div><div class="em-media-btns" style="margin-top:8px"><button type="button" class="btn btn-ghost btn-sm" onclick="changePhoto('cover')">${ic('camera')} ${cover ? 'Change' : 'Add'} cover photo</button>${cover ? '<button type="button" class="link" onclick="removePhoto(\'cover\')">Remove</button>' : ''}</div></div>
  <div class="pg-sec"><label class="pg-h" for="embio">Bio</label><textarea id="embio" maxlength="200" rows="3" placeholder="Tell players about your game, like “Lefty guard, always down for a run.”">${esc(me.bio || '')}</textarea><p class="muted em-count" id="embio-n">${(me.bio || '').length}/200</p></div>
  <div class="pg-sec"><label class="pg-h" for="emn">Player name</label><input id="emn" required minlength="2" maxlength="40" value="${esc(me.name)}"></div>
  <div class="pg-sec"><label class="pg-h" for="emc">City</label>${cityField('emc', myCity())}</div>
  <div class="pg-sec"><div class="pg-h">Sports</div><div class="bubs" id="emsp">${SPORTS.map(s => `<button type="button" class="bub big ${sportCls(s)} ${sp.has(s) ? 'on' : ''}" aria-pressed="${sp.has(s)}" data-s="${s}">${s}</button>`).join('')}</div></div>
  <div class="pg-sec"><div class="pg-h">Position <span class="muted" style="font-weight:500">(up to 2)</span></div><div class="bubs" id="empos">${posBubs()}</div></div>
  <div class="pg-sec"><div class="bubs" id="emsc" hidden>${SCHOOL.map(x => `<button type="button" class="bub ${me.school === x ? 'on' : ''}" aria-pressed="${me.school === x}" data-v="${x}">${x}</button>`).join('')}</div>
  <label class="pg-h" for="emsn">School or team you play for <span class="muted" style="font-weight:500">(optional)</span></label><input id="emsn" maxlength="60" placeholder="Like “Austin High” or “UT Rec League”" value="${esc(me.schoolName || '')}"><label class="em-toggle" for="emss"><input type="checkbox" id="emss" ${me.showSchool === false ? '' : 'checked'}><span>Show my school on my profile</span></label></div>
  <div class="pg-sec"><div class="pg-h">Height and weight <span class="muted" style="font-weight:500">(optional)</span></div><div class="em-hw"><select id="emft" aria-label="Height, feet"><option value="">— ft</option>${[4, 5, 6, 7].map(f => `<option value="${f}" ${h && Math.floor(h / 12) === f ? 'selected' : ''}>${f} ft</option>`).join('')}</select><select id="emin" aria-label="Height, inches"><option value="">— in</option>${[...Array(12).keys()].map(i => `<option value="${i}" ${h && h % 12 === i ? 'selected' : ''}>${i} in</option>`).join('')}</select><label class="em-lb"><input id="emlb" type="number" inputmode="numeric" min="60" max="450" placeholder="Weight" value="${me.weightLb || ''}" aria-label="Weight in pounds"><span>lb</span></label></div></div>
  <p class="muted" style="font-size:12px;margin-top:16px">Posts you already made keep the name you used then.</p>
  <div class="pg-foot"><div class="pg-sum"><b>${esc(me.name)}</b><span>Changes show on your profile right away</span></div><button class="btn btn-primary" id="emgo">Save</button></div></form>`, 'postgame');
  bindCityField('emc');
  let school = me.school || '';
  $('#embio').oninput = () => { $('#embio-n').textContent = $('#embio').value.length + '/200' };
  $('#emsp').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; sp.has(b.dataset.s) ? sp.delete(b.dataset.s) : sp.add(b.dataset.s); b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); const allowed = new Set([...sp].flatMap(s => POSITIONS[s] || [])); [...pos].forEach(x => { if (!allowed.has(x)) pos.delete(x) }); $('#empos').innerHTML = posBubs() };
  $('#empos').onclick = e => { const b = e.target.closest('[data-pos]'); if (!b) return; const x = b.dataset.pos; if (pos.has(x)) pos.delete(x); else { if (pos.size >= 2) return toast('Pick up to 2 positions.'); pos.add(x) } $('#empos').innerHTML = posBubs() };
  $('#emsc').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; school = b.dataset.v; $('#emsc').querySelectorAll('.bub').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }) };
  $('#em').onsubmit = async e => {
    e.preventDefault(); const name = $('#emn').value.trim().replace(/\s+/g, ' '); if (name.length < 2) return toast('Name needs at least 2 characters.');
    const city = await cityName($('#emc').value).catch(() => null); if (!city) return toast('Pick your city from the list. Add the state if needed, like “Springfield, IL”.');
    const ft = $('#emft').value, inch = $('#emin').value, lb = $('#emlb').value.trim();
    const heightIn = ft ? +ft * 12 + (+inch || 0) : null, weightLb = lb ? Math.round(+lb) : null;
    if (heightIn !== null && (heightIn < 48 || heightIn > 96)) return toast('Height must be between 4′0″ and 8′0″.');
    if (weightLb !== null && !(weightLb >= 60 && weightLb <= 450)) return toast('Weight must be between 60 and 450 lb.');
    const update = { name, city, sports: sp.size ? [...SPORTS].filter(s => sp.has(s)) : ['Basketball'], bio: $('#embio').value.trim().slice(0, 200), schoolName: $('#emsn').value.trim().slice(0, 60), position: [...pos].join(', '), heightIn, weightLb };
    if (SCHOOL.includes(school)) update.school = school;
    update.showSchool = $('#emss').checked;
    // Saved on the phone at once; the server catches up in the background.
    updateDoc(doc(db, 'users', S.uid), update).catch(x => { console.error(x); toast('Couldn’t save your profile. Check your connection.') });
    closeSheet(); toast('Profile saved.');
  };
}
// iPhone widgets (Next game, Open games): hand the native widget its key and the latest data, when it changes.
let WIDGET_LAST = '', WIDGET_T = 0;
function widgetSync() {
  if (!NATIVE || !S.uid || !S.me) return;
  clearTimeout(WIDGET_T); WIDGET_T = setTimeout(async () => {
    const now = Date.now(), spots = g => Math.max(0, size(g) * 2 - (g.players || []).length);
    const shape = g => ({ id: g.id, format: g.format, sport: g.sport, venue: g.venue, when: toDate(g.when).toISOString(), spots: spots(g) });
    const next = S.myGames.filter(g => g.status === 'open' && toDate(g.when) > now).sort((a, b) => toDate(a.when) - toDate(b.when))[0];
    const open = S.games.filter(g => g.status === 'open' && !g.leagueId && !g.challengedUid && toDate(g.when) > now && !(g.players || []).includes(S.uid) && spots(g) > 0).sort((a, b) => toDate(a.when) - toDate(b.when)).slice(0, 3);
    const data = { name: S.me.name, rp: S.me.rp || 0, tier: tierOf(S.me.rp || 0, S.uid).name, city: myCity(), next: next ? shape(next) : null, open: open.map(shape) };
    const json = JSON.stringify(data); if (json === WIDGET_LAST) return;
    try {
      let token = ls.get('wt_' + S.uid, '');
      if (!token) { token = (await httpsCallable(fns, 'widgetToken')({})).data?.token || ''; if (token) ls.set('wt_' + S.uid, token) }
      await cap('NMWidget', 'set', { token, data }); WIDGET_LAST = json;
    } catch (e) { console.warn('widget', e?.message || e) }
  }, 2500);
}
async function doSignOut() {
  closeSheet(); S.tab = 'today';
  const t = ls.get('pushToken', ''); if (t) { try { await deleteDoc(doc(db, 'users', S.uid, 'tokens', t)) } catch { } ls.set('pushToken', '') }
  signOut(auth); if (NATIVE) { cap('FirebaseAuthentication', 'signOut').catch(() => { }); cap('NMWidget', 'clear').catch(() => { }); WIDGET_LAST = '' }
}
async function openProfile(uid) {
  closeSheet(); if (uid === S.uid) return go('me');
  S.profile = uid; go('profile');
  await loadUser(uid);
  // Their own posts plus posts they were tagged in (those show on their profile too, like Facebook).
  if (!S.profilePosts[uid]) {
    const get = (f, op, v) => getDocs(query(collection(db, 'posts'), where(f, op, v), orderBy('createdAt', 'desc'), limit(30))).then(q => q.docs.map(d => ({ id: d.id, ...d.data() })));
    try { const [own, tagged] = await Promise.all([get('uid', '==', uid), get('tags', 'array-contains', uid).catch(e => { console.error(e); return [] })]); S.profilePosts[uid] = [...own, ...tagged] }
    catch (e) { fail('their posts')(e); S.profilePosts[uid] = [] }
  }
  if (S.tab === 'profile' && S.profile === uid) render();
}
function profilePage() {
  const uid = S.profile, p = S.users[uid];
  if (!p) return '<div class="loading">Loading player…</div>';
  if (S.blocked.has(uid)) return `<button class="back-btn" style="margin-bottom:14px" onclick="go('play')">‹ Back to Play</button><div class="empty">You blocked ${esc(p.name)}.<br><button class="btn btn-ghost btn-sm" style="margin-top:12px" onclick="unblock('${uid}')">Unblock</button></div>`;
  if (S.pfFor !== uid) { S.pfFor = uid; S.pfTab = 'posts' }
  const tab = S.pfTab || 'posts', f = S.following.has(uid), theirs = visiblePosts(profilePostList(uid));
  const games = S.games.filter(g => g.players.includes(uid) && g.status === 'open' && toDate(g.when) >= startOfDay());
  const h2h = S.myGames.filter(g => g.status === 'final' && sideOf(g) && sideOf(g, uid) && sideOf(g) !== sideOf(g, uid));
  const w = h2h.filter(g => g.final.winner === sideOf(g)).length, l = h2h.filter(g => g.final.winner && g.final.winner !== sideOf(g)).length, first = esc(p.name.split(' ')[0]);
  const h2hRow = `<div class="pf-row"><span class="pf-ic">${ic('swords')}</span><span>${h2h.length ? `You’re <b>${w}–${l}</b> against ${first}` : `You haven’t played ${first} yet`}</span></div>`;
  const head = pfHeader({ ...p, id: uid }, false, `<button class="btn btn-primary btn-sm pf-main" onclick="postGame('${esc(p.name).replace(/'/g, '&#39;')}','','','${uid}')">${ic('swords')} Challenge</button>${friendBtn(uid)}${isScout() ? `<button class="btn btn-ghost btn-sm" onclick="toggleWatch('${uid}')">${WATCH.ids?.has(uid) ? '★ Watching' : '☆ Watch'}</button>` : ''}<button class="btn btn-ghost btn-sm" aria-label="Message" onclick="openThread('${uid}')">${ic('msg')}<span class="pf-wide">Message</span></button><button class="btn btn-ghost btn-sm" aria-label="More options" onclick="moreMenu('user','${uid}','${uid}')">⋯</button>`);
  const upcoming = `<div class="games">${games.map(gameRow).join('') || '<div class="empty">No upcoming games in your city.</div>'}</div>`;
  let body;
  if (tab === 'about') { body = pfDetails({ ...p, id: uid }, false, h2hRow) + pfStats(p) + '<div id="scout-rep"></div>'; setTimeout(() => scoutReport(uid), 0) }
  else if (tab === 'games') body = `<div class="sec"><h2>Upcoming</h2></div>${upcoming}<div class="sec"><h2>Head to head</h2></div><section class="card">${h2h.map(resultRow).join('') || `<p class="muted" style="font-size:13px">No confirmed games against ${first} yet.</p>`}</section>`;
  else if (tab === 'teams') body = pfTeamList(pfTeams({ id: uid }, false), false);
  else body = pfDetails({ ...p, id: uid }, false, h2hRow) + `<div class="sec"><h2>Posts</h2></div>${theirs.map(postCard).join('') || '<div class="empty">No posts yet.</div>'}`;
  return `<button class="back-btn" style="margin-bottom:12px" onclick="go('play')">‹ Back</button><div class="pf">${head}<div class="pf-body">${body}</div></div>`;
}

/* ================= Messages ================= */
const convoId = o => [S.uid, o].sort().join('_');
const otherOf = c => c.members.find(m => m !== S.uid);
const isUnread = c => c.lastUid && c.lastUid !== S.uid && toDate(c.updatedAt) > new Date(ls.get('seen_' + c.id, 0));
/* ================= Messages, like Instagram ================= */
// Inbox: your name (or a team you captain) with a ▾ switcher, ✎ new message (search players or teams),
// a row of friends and teammates with green dots when they're on the app, and three tabs:
// Messages (one-to-one chats and chats with teams), Team messages, Tournament messages (a group chat per tournament).
// Swipe a chat left for Pin / Mute / Delete. Tapping a chat opens it as its own page.
const pinnedChats = () => S.me?.pinnedChats || [], mutedChats = () => S.me?.mutedChats || [], hiddenChats = () => S.me?.hiddenChats || {};
const chatShown = c => !(hiddenChats()[c.id] && toDate(c.updatedAt).getTime() <= hiddenChats()[c.id]);
const isOnline = u => { const t = (u === S.uid ? S.me : S.users[u])?.lastActive; return !!t && Date.now() - toDate(t).getTime() < 150000 };
const activeText = u => { const t = S.users[u]?.lastActive; if (!t) return ''; return isOnline(u) ? 'Active now' : 'Active ' + ago(toDate(t)) + ' ago' };
const isRequest = c => { const x = otherOf(c); return S.users[x]?.role !== 'scout' && !S.following.has(x) && !S.myTeams.some(t => t.members.includes(x)) && c.lastUid !== S.uid && !pinnedChats().includes(c.id) };
const captainTeams = () => S.myTeams.filter(t => t.captainUid === S.uid);
const tinUnread = c => c.lastUid && c.lastUid !== S.uid && toDate(c.updatedAt) > new Date(ls.get('seen_' + c.id, 0));
// One chat row. kind: 'dm' (a player) or 'tin' (a chat between a player and a team).
function chatRow(c, kind) {
  const pinned = pinnedChats().includes(c.id), muted = mutedChats().includes(c.id);
  let name, photo = '', online = false, unread, openKey, camFor = '';
  if (kind === 'dm') { const x = otherOf(c); name = c.names?.[x] || 'Player'; photo = photoOf(x); online = isOnline(x); unread = isUnread(c); openKey = `dm:${x}`; camFor = x }
  else { const asTeam = S.inboxAs === c.teamId; name = asTeam ? c.name : c.teamName; photo = asTeam ? photoOf(c.uid) : ''; online = asTeam && isOnline(c.uid); unread = tinUnread(c); openKey = `tin:${c.id}` }
  const preview = unread && c.lastUid !== S.uid ? (c.last || 'New message') : (c.lastUid === S.uid ? 'You: ' : '') + (c.last || '');
  const open = S.swipeOpen === c.id;
  return `<div class="chat-swipe ${open ? 'open' : ''}" data-cid="${c.id}"><div class="chat-acts"><button data-act="pin">${pinned ? 'Unpin' : 'Pin'}</button><button data-act="mute">${muted ? 'Unmute' : 'Mute'}</button><button data-act="del">Delete</button></div>
  <div class="chat-row ${unread ? 'unread' : ''}" role="button" tabindex="0" data-open="${openKey}" ${open ? 'style="transform:translateX(-216px)"' : ''}><span class="av-wrap">${avatar(name, 'chat-av', photo)}${online ? '<i class="online" aria-label="Online now"></i>' : ''}</span><span class="chat-txt"><b>${esc(name)}${kind === 'tin' && !S.inboxAs ? ' <em class="chat-tag">Team</em>' : ''}${pinned ? ` <i class="chat-pin" aria-label="Pinned">${ic('pin')}</i>` : ''}${muted ? ` <i class="chat-pin" aria-label="Muted">${ic('mute')}</i>` : ''}</b><small><span>${esc(preview)}</span></small></span><span class="chat-when ${unread ? 'new' : ''}">${chatDate(c.updatedAt)}</span>${unread ? '<span class="chat-dot" aria-label="Unread"></span>' : ''}<button class="chat-more" data-more aria-label="Options">⋯</button></div></div>`;
}
const sortChats = list => { const pins = pinnedChats(); return list.sort((a, b) => (pins.includes(b.id) - pins.includes(a.id)) || (pins.indexOf(a.id) - pins.indexOf(b.id)) || (toDate(b.updatedAt) - toDate(a.updatedAt))) };
const groupRow = (open, name, sub, art = '') => `<div class="chat-row" role="button" tabindex="0" data-open="${open}">${art || avatar(name, 'chat-av')}<span class="chat-txt"><b>${esc(name)}</b><small><span>${esc(sub)}</span></small></span><em class="muted chat-go">›</em></div>`;
// Messenger-style inbox: "Chats" with a switch between you and the teams you captain (the picture ▾ at the
// top right), a search bar, the people row, and pills: Inbox, Unread, Teams, Tournaments (and Requests).
function chatDate(t) {
  if (!t) return 'now'; const d = toDate(t), days = (startOfDay() - startOfDay(d)) / 864e5;
  return days < 1 ? timeOf(d) : days < 7 ? d.toLocaleDateString('en-US', { weekday: 'short' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
function messages() {
  const as = S.inboxAs && captainTeams().find(t => t.id === S.inboxAs);
  if (S.inboxAs && !as) S.inboxAs = null;
  const tab = S.inboxTab && S.inboxTab !== 'messages' ? S.inboxTab : 'inbox', meName = myName(), q = norm(S.chatQ || '');
  const people = [...new Set([...S.following, ...S.myTeams.flatMap(t => t.members)])].filter(u => u !== S.uid && ok(u)).sort((a, b) => isOnline(b) - isOnline(a)).slice(0, 24);
  ensureUsers(people);
  const match = name => !q || norm(name).includes(q);
  const dmName = c => c._k === 'dm' ? c.names?.[otherOf(c)] || 'Player' : (S.inboxAs === c.teamId ? c.name : c.teamName);
  const reqs = S.convos.filter(c => ok(otherOf(c)) && chatShown(c) && isRequest(c));
  const empty = t => `<div class="empty" style="border:0">${t}</div>`;
  let rows;
  if (as) rows = sortChats((S.teamInbox[as.id] || []).filter(chatShown).filter(c => match(c.name))).map(c => chatRow(c, 'tin')).join('') || empty(q ? 'No chats match that name.' : `No messages to ${esc(as.name)} yet. When a player messages your team, it shows up here.`);
  else if (tab === 'teams') rows = S.myTeams.filter(t => match(t.name)).map(t => groupRow(`team:${t.id}`, t.name, `${t.sport} · ${t.members.length} member${t.members.length === 1 ? '' : 's'}`)).join('') || empty(q ? 'No team chats match that name.' : 'You’re not on a team yet. Your team chats show up here.');
  else if (tab === 'tours') { const tours = myLeagues().filter(l => l.type === 'tournament' && match(l.name)); rows = tours.map(l => groupRow(`tour:${l.id}`, l.name, `${(l.teamIds || []).length} teams · ${leagueStatus(l)}`, `<span class="avatar chat-av tour-av">${ic('trophy')}</span>`)).join('') || empty(q ? 'No tournament chats match that name.' : 'When you’re in a tournament, its group chat with everyone in it shows up here.') }
  else if (tab === 'requests') rows = reqs.filter(c => match(c.names?.[otherOf(c)] || '')).map(c => chatRow(c, 'dm')).join('') || empty('No message requests.');
  else {
    let list = [...S.convos.filter(c => ok(otherOf(c)) && chatShown(c) && !isRequest(c)).map(c => ({ ...c, _k: 'dm' })), ...S.tinbox.filter(chatShown).map(c => ({ ...c, _k: 'tin' }))].filter(c => match(dmName(c)));
    if (tab === 'unread') list = list.filter(c => c._k === 'dm' ? isUnread(c) : tinUnread(c));
    rows = sortChats(list).map(c => chatRow(c, c._k)).join('') || empty(q ? 'No chats match that name.' : tab === 'unread' ? 'You’re all caught up.' : 'No messages yet. Tap ✎ to start a chat with a player or a team.');
  }
  const pills = [['inbox', 'Inbox'], ['unread', 'Unread'], ['teams', 'Teams'], ['tours', 'Tournaments'], ...(reqs.length ? [['requests', `Requests ${reqs.length}`]] : [])];
  return `<div class="inbox-page"><div class="inbox-top"><div><h1 class="inbox-title">Chats</h1>${as ? `<small class="inbox-as">Messaging as <b>${esc(as.name)}</b></small>` : ''}</div>
  <div class="inbox-tools"><div class="inbox-who-wrap"><button class="inbox-who" onclick="toggleInboxWho()" aria-haspopup="menu" aria-expanded="false" aria-label="Switch between your messages and your team’s">${as ? avatar(as.name, 'sm') : avatar(meName, 'sm', photoOf(S.uid))}<span aria-hidden="true">▾</span></button><div class="inbox-menu" id="inbox-menu" role="menu" hidden><p class="inbox-menu-h">Message as</p><button role="menuitem" class="${!as ? 'on' : ''}" onclick="switchInbox('')">${avatar(meName, 'sm', photoOf(S.uid))}<span><b>${esc(meName)}</b><small>Your player profile</small></span>${!as ? '<em>✓</em>' : ''}</button>${captainTeams().map(t => `<button role="menuitem" class="${as?.id === t.id ? 'on' : ''}" onclick="switchInbox('${t.id}')">${avatar(t.name, 'sm')}<span><b>${esc(t.name)}</b><small>Team profile · you’re captain</small></span>${as?.id === t.id ? '<em>✓</em>' : ''}</button>`).join('')}${captainTeams().length ? '' : '<p class="muted" style="font-size:12px;padding:8px 12px">Team captains can switch to their team’s profile here to answer messages sent to the team.</p>'}</div></div>
  <button class="icon-btn" aria-label="New message" onclick="openSearch('all','message')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/><path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/></svg></button></div></div>
  <label class="inbox-search">${ic('search')}<input id="chatq" type="search" placeholder="Search" aria-label="Search chats" value="${esc(S.chatQ || '')}" oninput="S.chatQ=this.value;render()" autocomplete="off"></label>
  ${!as && people.length && !q ? `<div class="people-row">${people.map(u => `<button class="person" onclick="openThread('${u}')"><span class="av-wrap">${avatar(nameOf(u), 'person-av', photoOf(u))}${isOnline(u) ? '<i class="online" aria-label="Online now"></i>' : ''}</span><span>${esc(nameOf(u).split(' ')[0])}</span></button>`).join('')}</div>` : ''}
  ${as ? '' : `<div class="inbox-tabs" role="tablist">${pills.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" onclick="S.inboxTab='${k}';render()">${l}</button>`).join('')}</div>`}
  <div class="chat-list" id="chatlist">${rows}</div></div>`;
}
function toggleInboxWho() { const m = $('#inbox-menu'); if (!m) return; m.hidden = !m.hidden; $('.inbox-who')?.setAttribute('aria-expanded', !m.hidden) }
// Captains: switch the inbox to a team's messages (chats people started with the team).
let tinSub = null;
function switchInbox(tid) {
  tinSub?.(); tinSub = null; S.inboxAs = tid || null;
  if (tid) tinSub = onSnapshot(query(collection(db, 'teamInbox'), where('teamId', '==', tid), limit(100)), q => { S.teamInbox[tid] = q.docs.map(d => ({ id: d.id, ...d.data() })); q.docs.forEach(d => ensureUsers([d.data().uid])); renderSoon() }, fail('team messages'));
  render();
}
async function chatSetting(cid, act) {
  const upd = {};
  if (act === 'pin') { const p = pinnedChats(); upd.pinnedChats = p.includes(cid) ? p.filter(x => x !== cid) : [cid, ...p].slice(0, 20) }
  if (act === 'mute') { const m = mutedChats(); upd.mutedChats = m.includes(cid) ? m.filter(x => x !== cid) : [...m, cid].slice(-100) }
  if (act === 'del') { upd.hiddenChats = { ...hiddenChats(), [cid]: Date.now() }; upd.pinnedChats = pinnedChats().filter(x => x !== cid) }
  updateDoc(doc(db, 'users', S.uid), upd).catch(e => { console.error(e); toast('Couldn’t save. Try again.') });
  toast(act === 'del' ? 'Chat deleted. It comes back if they message you again.' : act === 'pin' ? (upd.pinnedChats.includes(cid) ? 'Pinned to the top.' : 'Unpinned.') : (upd.mutedChats.includes(cid) ? 'Muted. No alerts from this chat.' : 'Unmuted.'));
}
// Green dots stay current: while Messages is open, the people shown are watched live.
const presenceSubs = {};
function watchPresence(ids) {
  ids.forEach(u => { if (presenceSubs[u]) return; presenceSubs[u] = onSnapshot(doc(db, 'users', u), d => { if (d.exists()) { S.users[u] = { id: u, ...d.data() }; renderSoon() } }, () => { }) });
  Object.keys(presenceSubs).forEach(u => { if (!ids.includes(u)) { presenceSubs[u](); delete presenceSubs[u] } });
}
// Swipe a chat left to show Pin / Mute / Delete; tap to open it. On a computer, ⋯ opens the same options.
function bindInbox() {
  const people = [...document.querySelectorAll('.people-row .person')].map(b => b.getAttribute('onclick').match(/'([^']+)'/)?.[1]).filter(Boolean);
  const chatUsers = [...document.querySelectorAll('[data-open^="dm:"]')].map(r => r.dataset.open.slice(3));
  watchPresence([...new Set([...people, ...chatUsers])].slice(0, 30));
  document.addEventListener('click', e => { const m = $('#inbox-menu'); if (m && !m.hidden && !e.target.closest('.inbox-who-wrap')) { m.hidden = true; $('.inbox-who')?.setAttribute('aria-expanded', 'false') } }, { once: true });
  document.querySelectorAll('.chat-list').forEach(list => {
    if (list.dataset.bound) return; list.dataset.bound = '1';
    let drag = null;
    const close = except => { if (!except) S.swipeOpen = null; document.querySelectorAll('.chat-swipe.open').forEach(s => { if (s !== except) { s.classList.remove('open'); s.querySelector('.chat-row').style.transform = '' } }) };
    list.addEventListener('pointerdown', e => { const row = e.target.closest('.chat-swipe .chat-row'); if (!row || e.target.closest('button')) return; drag = { row, sw: row.parentElement, x: e.clientX, y: e.clientY, base: row.parentElement.classList.contains('open') ? -216 : 0, moved: false } });
    list.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) { drag.moved = true; drag.row.setPointerCapture?.(e.pointerId); close(drag.sw) } if (drag.moved) { drag.row.style.transition = 'none'; drag.row.style.transform = `translateX(${Math.max(-260, Math.min(0, drag.base + dx))}px)` } });
    const end = e => { if (!drag) return; const d = drag; drag = null; d.row.style.transition = ''; if (!d.moved) return; const open = d.base + (e.clientX - d.x) < -90; d.sw.classList.toggle('open', open); S.swipeOpen = open ? d.sw.dataset.cid : null; d.row.style.transform = open ? 'translateX(-216px)' : ''; d.row.dataset.justDragged = '1'; setTimeout(() => delete d.row.dataset.justDragged, 50) };
    list.addEventListener('pointerup', end); list.addEventListener('pointercancel', end);
    list.addEventListener('click', e => {
      const sw = e.target.closest('.chat-swipe'), act = e.target.closest('[data-act]');
      if (act && sw) { close(); return chatSetting(sw.dataset.cid, act.dataset.act) }
      const cam = e.target.closest('[data-cam]'); if (cam) return openCamera(f => openThread(cam.dataset.cam).then(() => sendMedia(f)), { action: 'Send' });
      if (e.target.closest('[data-more]') && sw) { const open = !sw.classList.contains('open'); close(); sw.classList.toggle('open', open); S.swipeOpen = open ? sw.dataset.cid : null; sw.querySelector('.chat-row').style.transform = open ? 'translateX(-216px)' : ''; return }
      const row = e.target.closest('[data-open]'); if (!row || row.dataset.justDragged) return;
      if (sw?.classList.contains('open')) { close(); return }
      openChatFrom(row.dataset.open);
    });
    list.addEventListener('keydown', e => { const row = e.target.closest('[data-open]'); if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openChatFrom(row.dataset.open) } });
  });
}
function openChatFrom(key) {
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (kind === 'dm') return openThread(id);
  if (kind === 'team') return openChat({ kind: 'team', id });
  if (kind === 'tour') return openChat({ kind: 'tour', id });
  if (kind === 'tin') return openChat({ kind: 'tin', id });
}

/* ---------- A chat as its own page (one-to-one, team, tournament, or a chat with a team) ---------- */
function chatSpec(c) {
  if (c.kind === 'dm') return { path: ['conversations', c.id, 'messages'], title: S.users[c.other]?.name || 'Player', photo: photoOf(c.other), sub: activeText(c.other) || S.users[c.other]?.city || '', group: false, video: true, profile: c.other };
  if (c.kind === 'team') { const t = S.teamCache[c.id] || S.myTeams.find(x => x.id === c.id); return { path: ['teams', c.id, 'messages'], title: t?.name || 'Team', sub: `Team chat · ${t?.members?.length || 0} members`, group: true, team: c.id } }
  if (c.kind === 'tour') { const l = S.leagueCache[c.id] || myLeagues().find(x => x.id === c.id); return { path: ['leagues', c.id, 'messages'], title: l?.name || 'Tournament', sub: `Tournament chat · ${(l?.teamIds || []).length} teams`, group: true, icon: '🏆', league: c.id } }
  const d = S.tinbox.find(x => x.id === c.id) || Object.values(S.teamInbox).flat().find(x => x.id === c.id) || c.meta || {}, asTeam = !!c.asTeam || (d.teamId && captainTeams().some(t => t.id === d.teamId) && d.uid !== S.uid);
  return { path: ['teamInbox', c.id, 'messages'], title: asTeam ? (d.name || 'Player') : (d.teamName || 'Team'), photo: asTeam ? photoOf(d.uid) : '', sub: asTeam ? `Messaging as ${d.teamName}` : 'Messages go to the team captain', group: false, asTeam, meta: d };
}
async function openThread(o) { await loadUser(o); return openChat({ kind: 'dm', id: convoId(o), other: o }) }
async function openChat(c) {
  closeSheet(); $('#spage') && closeSearch();
  threadSub?.(); S.chat = c; S.msgs = []; ls.set('seen_' + c.id, Date.now());
  if (c.kind === 'dm') S.thread = { id: c.id, other: c.other };
  const sp = chatSpec(c);
  threadSub = onSnapshot(query(collection(db, ...sp.path), orderBy('at'), limit(200)), q => { S.msgs = q.docs.map(d => d.data()); ls.set('seen_' + c.id, Date.now()); if (sp.group) ensureUsers([...new Set(S.msgs.map(m => m.uid))]); renderSoon() }, fail('this conversation'));
  S.tab = 'chat'; render(); window.scrollTo(0, 0);
}
function chatPage() {
  const c = S.chat; if (!c) return messages();
  const sp = chatSpec(c), blocked = c.kind === 'dm' && S.blocked.has(c.other);
  let prev = '';
  const bubbles = S.msgs.map(m => { const mine = m.uid === S.uid, showName = sp.group && !mine && m.uid !== prev; prev = m.uid; return `${showName ? `<div class="bubble-name">${esc(m.name || nameOf(m.uid))}</div>` : ''}<div class="bubble ${mine ? 'me' : ''} ${m.image || m.video ? 'media' : ''}">${bubbleBody(m)}<small>${m.sending ? 'Sending…' : m.at ? timeOf(toDate(m.at)) : 'Sending…'}</small></div>` }).join('');
  const head = sp.icon ? `<span class="avatar sm tour-av">${sp.icon}</span>` : `<span class="av-wrap">${avatar(sp.title, 'sm', sp.photo || '')}${c.kind === 'dm' && isOnline(c.other) ? '<i class="online" aria-label="Online now"></i>' : ''}</span>`;
  return `<div class="chat-page"><div class="chat-head"><button class="sp-back" aria-label="Back to messages" onclick="go('messages')">‹</button>${head}<button class="chat-who" ${sp.profile ? `onclick="openProfile('${sp.profile}')"` : sp.team ? `onclick="openTeam('${sp.team}')"` : sp.league ? `onclick="openLeague('${sp.league}')"` : ''}><b>${esc(sp.title)}</b><small class="${sp.sub === 'Active now' ? 'on' : ''}">${esc(sp.sub)}</small></button>${c.kind === 'dm' ? `<button class="more" aria-label="More options" onclick="moreMenu('user','${c.other}','${c.other}')">⋯</button>` : ''}</div>
  <div class="bubbles chat-bubbles" id="bubbles">${bubbles || `<p class="muted chat-empty">${sp.group ? 'Say hi to everyone.' : 'Say hi and set up a game.'}</p>`}</div>
  ${blocked ? '<p class="muted" style="padding:14px;text-align:center">You blocked this player.</p>' : `<form class="compose chat-compose" id="mc"><button type="button" class="compose-cam" aria-label="Camera" onclick="openCamera(sendMedia,{action:'Send'})">${ic('camera')}</button><button type="button" class="compose-cam" aria-label="Send a photo${sp.video ? ' or video' : ''} from your phone" onclick="pickFile('${sp.video ? 'image/*,video/*' : 'image/*'}',false,f=>openEditor(f,sendMedia,{action:'Send'}))"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-5 4 4 3-3 4 4"/></svg></button><input id="mci" maxlength="1000" placeholder="Aa" aria-label="Message" autocomplete="off" oninput="this.form.classList.toggle('typing',!!this.value.trim())"><button class="chat-send" aria-label="Send"><span class="cs-like" aria-hidden="true">👍</span><svg class="cs-go" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 20.5 21 12 3 3.5l2.6 7.2L14 12l-8.4 1.3z"/></svg></button></form>`}</div>`;
}
// Sending text, photos and videos to whichever chat is open.
async function sendChat(m, lastText) {
  const c = S.chat, sp = chatSpec(c);
  if (c.kind === 'dm') { await setDoc(doc(db, 'conversations', c.id), { members: c.id.split('_'), names: { [S.uid]: myName(), [c.other]: S.users[c.other]?.name || 'Player' }, last: lastText, lastUid: S.uid, updatedAt: serverTimestamp() }, { merge: true }); return addDoc(collection(db, 'conversations', c.id, 'messages'), m) }
  if (c.kind === 'tin') {
    const d = sp.meta, name = sp.asTeam ? d.teamName : myName();
    await setDoc(doc(db, 'teamInbox', c.id), { teamId: d.teamId, uid: d.uid, teamName: d.teamName, name: d.name, last: lastText, lastUid: S.uid, updatedAt: serverTimestamp() }, { merge: true });
    return addDoc(collection(db, 'teamInbox', c.id, 'messages'), { ...m, name: name.slice(0, 40) });
  }
  return addDoc(collection(db, ...sp.path), { ...m, name: myName() });
}
async function sendMedia(f) {
  if (needPlan('message')) return;
  const c = S.chat; if (!c || !f) return;
  const isVideo = (f.type || '').startsWith('video/');
  if (isVideo && (c.kind !== 'dm' || !FEATURES.uploads)) return toast(c.kind !== 'dm' ? 'Group and team chats take photos. Send videos in a one-to-one chat or a post.' : 'Videos need video storage turned on. Photos work now.');
  if (f.size > 25 * 1024 * 1024) return toast('That file is over 25 MB. Try a shorter video.');
  const tempUrl = URL.createObjectURL(f);
  S.msgs = [...S.msgs, { uid: S.uid, text: '', [isVideo ? 'video' : 'image']: tempUrl, sending: true }]; render();
  try {
    const m = { uid: S.uid, at: serverTimestamp() };
    if (isVideo) { const st = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js'); const r = st.ref(st.getStorage(fb), `posts/${S.uid}/dm_${Date.now()}.${f.type.includes('webm') ? 'webm' : 'mp4'}`); await st.uploadBytes(r, f, { contentType: f.type }); m.video = await st.getDownloadURL(r) }
    else { const bmp = await decodeImage(f); m.image = await encodeImage(bmp, 1080, { quality: 0.72, limit: 290000 }); bmp.close?.() }
    await sendChat(m, isVideo ? '🎥 Video' : '📷 Photo');
  } catch (x) { console.error(x); toast(x?.code === 'permission-denied' ? 'This chat isn’t accepting messages from you.' : 'Couldn’t send. Try again.'); S.msgs = S.msgs.filter(m => m[isVideo ? 'video' : 'image'] !== tempUrl); render() }
  finally { setTimeout(() => URL.revokeObjectURL(tempUrl), 30000) }
}
// Message a team (from ✎ search): opens your chat with that team, or your own team's chat if you're on it.
function messageTeam(tid) {
  const t = S.teamCache[tid] || S.teams.find(x => x.id === tid); if (!t) return;
  if (t.members?.includes(S.uid)) return openChat({ kind: 'team', id: tid });
  const id = tid + '_' + S.uid;
  openChat({ kind: 'tin', id, meta: S.tinbox.find(x => x.id === id) || { teamId: tid, uid: S.uid, teamName: t.name, name: myName() } });
}
const bubbleBody = m => (m.image ? `<img class="bubble-img" src="${esc(m.image)}" alt="Photo" loading="lazy">` : '') + (m.video ? `<div class="vid-wrap bubble-vid"><video class="bubble-img auto-vid" src="${esc(m.video)}#t=0.001" muted loop playsinline preload="metadata" onclick="vidSound(this)"></video><span class="vid-snd" aria-hidden="true">🔇</span></div>` : '') + (m.text ? esc(m.text) : '');
// "On the app now": your player record notes when you last had the app open (every minute while it's on screen).
let presenceTimer = 0;
function startPresence() {
  if (presenceTimer) return;
  const beat = () => { if (document.visibilityState === 'visible' && S.uid) updateDoc(doc(db, 'users', S.uid), { lastActive: serverTimestamp() }).catch(() => { }) };
  beat(); presenceTimer = setInterval(beat, 60000); document.addEventListener('visibilitychange', beat);
  courtCheck(); setInterval(courtCheck, 4 * 6e4); document.addEventListener('visibilitychange', () => courtCheck());
}

/* ================= Check in at courts by location ================= */
// While the app is open (iPhone doesn't let a web app use location once it's closed), the phone's location
// can check you in at a court you're standing at, or ask first, and check you out once you've left.
// Only the court's name is shared, never where you are. The choice is kept on this phone.
const autoHereMode = () => ls.get('autoHere', 'off');
const NEAR_M = 120, LEFT_M = 350;
function metersBetween(a, b, c, d) { const r = x => x * Math.PI / 180, dl = r(c - a), dg = r(d - b), h = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dg / 2) ** 2; return 12742e3 * Math.asin(Math.sqrt(h)) }
let courtBusy = false;
async function courtCheck(force = false) {
  const mode = autoHereMode(), here0 = myHere();
  // With Off, location is only used to check you out of a court you checked into yourself (never to check in).
  if ((mode === 'off' && (!here0 || force)) || !S.uid || !navigator.geolocation || courtBusy || document.visibilityState !== 'visible') return;
  // Never pop up the phone's location question by itself; only once you've turned this on in Settings.
  if (!force && NATIVE) { try { if ((await cap('Geolocation', 'checkPermissions')).location !== 'granted') return } catch { return } }
  else if (!force && navigator.permissions) { try { if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return } catch { } }
  courtBusy = true;
  try {
    const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 15000 }));
    const { latitude: lat, longitude: lng, accuracy } = pos.coords; if (accuracy > 250) return;
    const near = S.places.filter(p => !p.hidden && Number.isFinite(p.lat)).map(p => ({ p, m: metersBetween(lat, lng, p.lat, p.lng) })).sort((a, b) => a.m - b.m)[0];
    const here = myHere(), at = here && placeById(here.place);
    // Left the court you were checked in at.
    if (here && at && Number.isFinite(at.lat) && metersBetween(lat, lng, at.lat, at.lng) > LEFT_M + accuracy) { await checkOut(here.place); toast(`You left ${at.name}, so you’re checked out.`); return }
    if (mode === 'off') return;
    if (!near || near.m > NEAR_M + Math.min(accuracy, 100)) return;
    const p = near.p;
    if (here?.place === p.id) { if (Date.now() - toDate(here.at) > 36e5) await setDoc(doc(db, 'places', p.id, 'here', S.uid), { uid: S.uid, name: myName(), place: p.id, placeName: p.name.slice(0, 80), city: p.city || myCity(), at: serverTimestamp() }); return }
    if (mode === 'auto') { await checkIn(p.id); return }
    if (ls.get('hereAsked:' + p.id, 0) > Date.now() - 3 * 36e5) return;
    ls.set('hereAsked:' + p.id, Date.now()); askCheckIn(p);
  } catch (e) { if (force && e?.code === 1) toast('Location is off for NextMatch. Turn it on in your phone’s settings to use this.') } finally { courtBusy = false }
}
function askCheckIn(p) {
  document.querySelector('.here-ask')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="here-ask" role="dialog" aria-label="Check in"><span>📍</span><div><b>You’re at ${esc(p.name)}</b><small>Let friends know you’re here?</small></div><button class="btn btn-primary btn-sm" onclick="this.closest('.here-ask').remove();checkIn('${p.id}')">Check in</button><button class="here-x" aria-label="Not now" onclick="this.closest('.here-ask').remove()">✕</button></div>`);
  setTimeout(() => document.querySelector('.here-ask')?.remove(), 30000);
}
function autoHereSheet() {
  const m = autoHereMode(), opt = (k, t, d) => `<button class="ah-opt ${m === k ? 'on' : ''}" aria-pressed="${m === k}" onclick="setAutoHere('${k}')"><b>${t}</b><small>${d}</small></button>`;
  sheet(`<h2>Court check-in</h2><p class="muted" style="font-size:14px;margin:6px 0 14px">Uses your phone’s location while NextMatch is open. Friends only see the court’s name, never where you are. Check-ins end by themselves after 3 hours.</p>
  <div style="display:grid;gap:10px">${opt('auto', 'Automatic', 'Checks you in when you get to a court, and out when you leave.')}${opt('ask', 'Ask me', 'Asks “Check in?” when you’re at a court. Checks you out when you leave.')}${opt('off', 'Off', 'Only when you tap “I’m here” on a court. If NextMatch can use your location, it still checks you out when you leave.')}</div>
<div class="actions"><button class="btn btn-ghost" onclick="openSettings()">Done</button></div>`);
}
function setAutoHere(k) { ls.set('autoHere', k); autoHereSheet(); if (k !== 'off') courtCheck(true) }
document.addEventListener('submit', async e => {
  if (e.target.id === 'mc') {
    if (needPlan('message')) { e.preventDefault(); return }
    e.preventDefault(); const input = $('#mci'), text = input.value.trim() || '👍'; if (!S.chat) return; e.target.classList.remove('typing');
    input.value = '';
    try { await sendChat({ uid: S.uid, text, at: serverTimestamp() }, text.slice(0, 120)) }
    catch (x) { console.error(x); input.value = text; toast(x?.code === 'permission-denied' ? 'This chat isn’t accepting messages from you.' : 'Message not sent. Try again.') }
  }
  if (e.target.id === 'tc') {
    e.preventDefault(); const input = $('#tci'), text = input.value.trim(); if (!text) return;
    input.value = ''; const b = $('#teamchat'); if (b) b.dataset.user = '';
    try { await addDoc(collection(db, 'teams', S.team, 'messages'), { uid: S.uid, name: myName(), text, at: serverTimestamp() }) }
    catch (x) { console.error(x); input.value = text; toast('Message not sent. Try again.') }
  }
});

/* ================= Scoreboard (runs on this device) ================= */
let G = null, T = null;
// Practice scoreboard: first pick the sport, how many players and the game mode (with its rules), then play.
const PRAC = { sport: '', format: '', mode: '' };
function practiceSetup() {
  closeSheet(); clearInterval(T);
  const sp = PRAC.sport || ((S.me.sports || []).find(x => SPORTS.includes(x)) || 'Basketball'); PRAC.sport = sp;
  if (!FORMATS[sp].includes(PRAC.format)) PRAC.format = sp === 'Basketball' ? '1v1' : '5v5';
  const list = modesFor(sp, PRAC.format).filter(x => x.id !== 'bown'); if (!list.some(m => m.id === PRAC.mode)) PRAC.mode = defaultMode(sp, PRAC.format)?.id || '';
  const m = modeById(PRAC.mode), bub = (k, v, label, on) => `<button class="bub ${on ? 'on' : ''}" aria-pressed="${on}" onclick="practicePick('${k}','${v}')">${label}</button>`;
  G = null;
  $('#overlay').innerHTML = `<div class="sb" role="dialog" aria-label="Practice scoreboard"><div class="sb-in"><div class="sb-top"><button class="sb-x" aria-label="Close" onclick="closeSB()">✕</button><div class="sb-steps"></div><span class="label">Practice</span></div>
  <h2 class="sb-h">Practice scoreboard</h2><p class="sb-note" style="margin-top:4px">Try any game mode. Nothing is saved.</p>
  <div class="sb-pick-sec"><div class="label">Sport</div><div class="bubs">${SPORTS.map(x => bub('sport', x, x, x === sp)).join('')}</div></div>
  <div class="sb-pick-sec"><div class="label">Players</div><div class="bubs">${FORMATS[sp].map(f => bub('format', f, f, f === PRAC.format)).join('')}</div></div>
  <div class="sb-pick-sec"><div class="label">Game mode · ${list.length} for ${PRAC.format}</div><div class="bubs">${list.map(x => bub('mode', x.id, esc(x.name), x.id === PRAC.mode)).join('')}</div></div>
  ${m ? `<div class="sb-box sb-rules"><div class="label">Rules · ${esc(m.name)}</div>${rulesHTML(m)}</div>` : ''}
  <div class="sb-ctl"><button class="sb-btn go" ${m ? '' : 'disabled'} onclick="practiceStart()">▶ Start ${esc(PRAC.format)}${m ? ' · ' + esc(m.name) : ''}</button></div></div></div>`;
}
function practicePick(k, v) { PRAC[k] = v; if (k === 'sport') PRAC.format = ''; practiceSetup() }
function practiceStart() { startGame('', { sport: PRAC.sport, format: PRAC.format, mode: PRAC.mode }) }
function startGame(id, practice = null) {
  if (!id && !practice) return practiceSetup();
  closeSheet(); const g = id && getGame(id);
  G = g ? { id: g.id, home: sideName(g, 'home'), away: sideName(g, 'away'), sport: g.sport, format: g.format, venue: g.venue, roster: { h: [...g.home], a: [...g.away] } } : { home: 'Home', away: 'Away', sport: practice.sport, format: practice.format, venue: 'Practice', roster: null };
  // The game mode sets the score buttons, the clock (if any) and the winning score.
  const m = g ? modeOf(g) : (modeById(practice.mode) || defaultMode(G.sport, G.format) || modeOf(G)), c = m.clock;
  Object.assign(G, { mode: m, pp: {}, pick: null, stage: 1, hs: 0, as: 0, per: 1, maxPer: c ? c.n : 1, perLen: c ? c.len : 0, rem: c ? c.len : 0, run: false, t0: 0, base: 0, log: [], hist: [] });
  logIt('Scoreboard opened.'); drawSB();
}
const secs = () => !G ? 0 : G.run ? Math.max(0, G.base - Math.floor((Date.now() - G.t0) / 1000)) : G.rem;
const clk = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
function logIt(t) { G.log.unshift([G.mode?.clock ? G.mode.clock.unit[0] + (G.mode.clock.n > 1 ? G.per : '') + ' ' + clk(secs()) : new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), t]) }
function drawSB() {
  if (!G) { closeOverlay(); return }
  pushLive();
  const g = G, s = secs(), inc = g.mode.inc, timed = !!g.mode.clock, word = g.mode.letters, unit = g.mode.clock?.unit || '', other = k => k === 'h' ? 'a' : 'h', game = g.id && getGame(g.id), canReport = game && sideOf(game) && ['open', 'disputed'].includes(game.status) && canScore(game) && game.home.length && game.away.length;
  let body;
  if (g.stage < 3) body = `<div class="sb-meta"><span class="label">${g.stage === 2 ? 'Final' : !timed ? '● Live' : g.run ? '● Live' : 'Clock stopped'}${timed ? ` · ${unit}${g.maxPer > 1 ? ' ' + g.per : ''}` : ''}${g.mode.name ? ' · ' + esc(g.mode.name) : ''}</span>${word ? `<span class="sb-to">Spell ${word.split('').join('-')} and you lose</span>` : g.mode.to ? `<span class="sb-to">First to ${g.mode.to}${g.mode.by > 1 ? ', win by ' + g.mode.by : ''}</span>` : ''}</div>${timed ? `<div class="led ${g.run ? '' : 'paused'}" id="led">${clk(s)}</div>${g.maxPer > 1 ? `<div class="sb-period">${Array.from({ length: g.maxPer }, (_, i) => `<i class="${i < g.per ? 'on' : ''}"></i>`).join('')}</div>` : ''}` : ''}<div class="sides">${['h', 'a'].map(k => { const sc = g[k + 's'], ot = g[(k === 'h' ? 'a' : 'h') + 's'], nm = k === 'h' ? g.home : g.away; return `<div class="side ${sc > ot ? 'lead' : ''}"><div class="nm">${esc(nm)}</div><div class="tag">${k === 'h' ? 'HOME' : 'AWAY'}</div><div class="pts ${word ? 'letters' : ''}">${word ? (word.slice(0, ot) || '—') : sc}</div>${g.roster && g.roster[k].length ? `<div class="sb-who">${g.roster[k].map(u => `<span>${esc(nameOf(u).split(' ')[0])} <b>${g.pp[u] || 0}</b></span>`).join('')}</div>` : ''}${g.stage === 1 ? `<div class="add">${word ? `<button class="letter" aria-label="Give ${esc(nm)} a letter" onclick="addPts('${other(k)}',1)">+ Letter</button>` : inc.map(n => `<button ${g.run || !timed ? '' : 'disabled'} aria-label="Add ${n} for ${esc(nm)}" onclick="addPts('${k}',${n})">+${n}</button>`).join('')}</div>` : ''}</div>` }).join('')}</div>${g.pick ? `<div class="sb-pick" role="dialog" aria-label="Who scored"><p>Who scored <b>+${g.pick.n}</b> for ${esc(g.pick.k === 'h' ? g.home : g.away)}?</p><div>${g.roster[g.pick.k].map(u => `<button class="sb-btn go" onclick="pickScorer('${u}')">${esc(nameOf(u))}</button>`).join('')}</div><button class="sb-btn" onclick="cancelPick()">Cancel</button></div>` : ''}${g.stage === 1 && VOICE.on ? `<div class="sb-voice" aria-live="polite"><span class="sb-mic"></span><div><b>Listening</b><small>${VOICE.heard ? '“' + esc(VOICE.heard) + '”' : `Say “2 for ${esc((g.roster?.h?.[0] ? nameOf(g.roster.h[0]) : g.home).split(' ')[0])}”, “3 for ${esc(g.away)}” or “undo”`}</small></div></div>` : ''}${g.stage === 1 ? `${timed && !g.run && s > 0 ? '<p class="sb-note">Start the clock to score.</p>' : ''}${timed && s === 0 ? `<p class="sb-note" style="color:var(--sb-led)">${g.maxPer > 1 ? 'Period over. Move to the next one or finish.' : 'Time’s up. Finish the game.'}</p>` : ''}<div class="sb-ctl">${timed ? `<button class="sb-btn go" ${!g.run && s === 0 ? 'disabled' : ''} onclick="clockToggle()">${g.run ? '❚❚ Stop clock' : '▶ Start clock'}</button>${g.maxPer > 1 ? `<button class="sb-btn" ${g.per >= g.maxPer ? 'disabled' : ''} onclick="nextPer()">Next ${unit.toLowerCase()}</button>` : ''}` : ''}${word ? '' : `<button class="sb-btn ${VOICE.on ? 'go' : ''}" aria-pressed="${VOICE.on}" onclick="voiceToggle()">🎙 ${VOICE.on ? 'Voice on' : 'Voice'}</button>`}<button class="sb-btn" ${g.hist.length ? '' : 'disabled'} onclick="undoPts()">Undo</button><button class="sb-btn" onclick="finish()">Finish →</button>${g.id ? '' : '<button class="sb-btn" onclick="practiceSetup()">Change game</button>'}</div>` : `<div class="sb-box" style="margin-top:18px">Final: <b>${g.hs}–${g.as}</b>. ${canReport ? 'Submit it so the other side can confirm and points get awarded.' : game ? 'You can report the score from the game page once the game has started and both sides have players.' : 'Practice score. Nothing is saved.'}</div><div class="sb-ctl"><button class="sb-btn" onclick="reopenSB()">Fix the score</button>${canReport ? `<button class="sb-btn go" onclick="submitFromSB()">Submit ${g.hs}–${g.as} as final</button>` : ''}<button class="sb-btn ${canReport ? '' : 'go'}" onclick="shareFromSB()">Post the result</button>${g.id ? '' : '<button class="sb-btn" onclick="practiceStart()">Play again</button><button class="sb-btn" onclick="practiceSetup()">Change game</button>'}<button class="sb-btn" onclick="closeSB()">Done</button></div>`}`;
  $('#overlay').innerHTML = `<div class="sb" role="dialog" aria-label="Scoreboard"><div class="sb-in"><div class="sb-top"><button class="sb-x" aria-label="Close scoreboard" onclick="closeSB()">✕</button><div class="sb-steps"></div><span class="label" style="min-width:40px;text-align:right">${esc(g.format)}</span></div>${body}${g.log.length ? `<details class="sb-log"><summary>Game log · ${g.log.length}</summary>${g.log.slice(0, 12).map(l => `<div><small>${l[0]}</small><span>${esc(l[1])}</span></div>`).join('')}</details>` : ''}<p class="sb-note">${g.id ? esc(g.venue) + '. The live score stays on this device until you submit it.' : 'Practice mode. Nothing is saved.'}</p></div></div>`;
}
async function submitFromSB() { const id = G.id, h = G.hs, a = G.as, pp = G.roster ? { ...G.pp } : null; closeSB(); await reportScore(id, h, a, pp); openGame(id) }
function pickScorer(uid) { const p = G.pick; G.pick = null; if (p) score(p.k, p.n, uid) }
function cancelPick() { G.pick = null; drawSB() }
function clockToggle() { if (G.run) { G.rem = secs(); G.run = false; clearInterval(T); logIt('Clock stopped.') } else { if (G.rem <= 0) return; G.base = G.rem; G.t0 = Date.now(); G.run = true; logIt('Clock started.'); T = setInterval(() => { const s = secs(), el = $('#led'); if (el) el.textContent = clk(s); if (s === 0) { G.rem = 0; G.run = false; clearInterval(T); logIt('End of period.'); drawSB() } }, 250) } drawSB() }
// In a real game each point goes to a player: ask who scored when a side has more than one.
function addPts(k, n) {
  if (!G.run && G.mode.clock) return;
  if (G.mode.letters) return score(k, n, null);
  const r = G.roster?.[k] || [];
  if (r.length > 1) { G.pick = { k, n }; drawSB(); return }
  score(k, n, r[0] || null);
}
function score(k, n, uid) {
  G[k + 's'] += n; if (uid) G.pp[uid] = (G.pp[uid] || 0) + n;
  G.hist.push([k, n, uid]); logIt(G.mode.letters ? 'Letter for ' + (k === 'h' ? G.away : G.home) : (uid ? nameOf(uid) : k === 'h' ? G.home : G.away) + ' +' + n);
  // Game over when someone reaches the winning score (by enough), or spells the word.
  const hi = Math.max(G.hs, G.as), lo = Math.min(G.hs, G.as), m = G.mode;
  if (m.letters ? hi >= m.letters.length : m.to && hi >= m.to && hi - lo >= (m.by || 1)) { pauseQ(); G.stage = 2; const w = G.hs > G.as ? G.home : G.away; logIt(w + ' wins.'); toast(w + ' wins!') }
  drawSB();
}
function undoPts() { const l = G.hist.pop(); if (!l) return; G[l[0] + 's'] -= l[1]; if (l[2]) G.pp[l[2]] -= l[1]; logIt('Undo −' + l[1] + (l[2] ? ' ' + nameOf(l[2]) : '')); drawSB() }
function pauseQ() { if (G?.run) { G.rem = secs(); G.run = false; clearInterval(T) } }
function nextPer() { pauseQ(); G.per++; G.rem = G.perLen; logIt('New period.'); drawSB() }
function finish() { voiceOff(); pauseQ(); G.stage = 2; logIt('Final ' + G.hs + '–' + G.as + '.'); drawSB() }
function reopenSB() { G.stage = 1; logIt('Reopened.'); drawSB() }
function closeSB() { voiceOff(); pauseQ(); G = null; closeOverlay() }

/* ----- Voice scoring: say "2 for Brennon", "three for home", "undo" and the scoreboard updates and says it back ----- */
// The iPhone app uses Apple's speech recognition (native plugin); Safari and Chrome use the browser's own.
const VOICE = { on: false, heard: '', rec: null, t: 0, busy: false, wait: 0 };
const WEB_SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const voiceOk = () => NATIVE || !!WEB_SR();
const NUMW = { one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, tree: 3, free: 3 };
function lev(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length] }
const near = (w, n) => w === n || (n.length > 3 && w.length > 2 && lev(w, n) <= (n.length > 6 ? 2 : 1)) || (n.length > 3 && w[0] === n[0] && w.replace(/[aeiouy]/g, '') === n.replace(/[aeiouy]/g, ''));
// Turn what was heard into { undo } or { k: 'h'|'a', n, uid }. Returns { ask } when something is missing.
function parseCall(text, g = G) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  if (/ (undo|take (that|it) back|scratch that|my bad|never mind|nevermind) /.test(t)) return { undo: true };
  const words = t.trim().split(' ');
  let n = 0;
  if (/ (and one|and 1|free throw|foul shot) /.test(t)) n = 1;
  if (!n) for (let i = 0; i < words.length; i++) { const w = words[i], nx = words[i + 1] || ''; if (/^[1-3]$/.test(w)) { n = +w; break } if (/^[1-3](pt|pts|pointer|s)?$/.test(w)) { n = +w[0]; break } if (NUMW[w] && (!['to', 'too', 'won', 'free', 'tree'].includes(w) || /^(point|points|pointer|pt|pts|for)$/.test(nx))) { n = NUMW[w]; break } }
  if (!n && / (three pointer|trey|triple|from deep|downtown) /.test(t)) n = 3;
  if (!n && / (bucket|layup|lay up|dunk|jumper) /.test(t)) n = 2;
  // Who: a player on either roster (first, last or full name, close spellings count), the team names, home/away, or "me".
  const rest = words.filter(w => !/^(point|points|pointer|pts|pt|for|to|the|a|and|by|from|one|two|three|[0-9]+|plus|add|give|score|bucket|layup|dunk|jumper|shot|made|that|it|is|was)$/.test(w));
  let hit = null;
  const cands = [];
  ['h', 'a'].forEach(k => (g.roster?.[k] || []).forEach(u => { const nm = nameOf(u).toLowerCase().replace(/[^a-z ]/g, '').split(' ').filter(Boolean); cands.push({ k, uid: u, parts: nm }) }));
  for (const c of cands) { if (rest.some(w => c.parts.some(p => near(w, p)))) { if (hit && hit.uid !== c.uid) { const exact = cands.filter(x => rest.some(w => x.parts.includes(w))); if (exact.length === 1) hit = exact[0]; else return { ask: 'Which player? Two names sound alike.', n } } else hit = c } }
  if (!hit && rest.some(w => w === 'me' || w === 'i' || w === 'mine')) { const k = ['h', 'a'].find(k => (g.roster?.[k] || []).includes(S.uid)); if (k) hit = { k, uid: S.uid } }
  if (!hit) { const team = (k, name) => { const p = String(name || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').filter(w => w.length > 2 && !/^(team|the|and|vs)$/.test(w)); return (k === 'h' ? / home /.test(t) : / (away|visitors?) /.test(t)) || (p.length && p.some(x => rest.some(w => near(w, x)))) };
    const kh = team('h', g.home), ka = team('a', g.away); if (kh !== ka) { const k = kh ? 'h' : 'a', r = g.roster?.[k] || []; hit = { k, uid: r.length === 1 ? r[0] : null } } }
  if (!n && !hit) return { ask: '' };
  if (!n) return hit ? { ask: 'How many points?', k: hit.k, uid: hit.uid || null } : { ask: 'How many points?' };
  if (!hit) return { ask: 'Who scored?', n };
  if (!g.mode.inc.includes(n)) return { ask: `This game counts ${g.mode.inc.join(' and ')}.` };
  return { k: hit.k, n, uid: hit.uid || null };
}
function say(t) {
  if (NATIVE) { if (t) cap('NMVoice', 'say', { text: t }).catch(() => { }); return }
  try { if (!window.speechSynthesis || !t) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.rate = 1.05; u.lang = 'en-US';
    // The browser would hear the phone talking, so it stops listening until it's done.
    VOICE.busy = true; const done = () => { if (!VOICE.busy) return; VOICE.busy = false; voiceListen() }; u.onend = done; u.onerror = done; try { VOICE.rec?.abort() } catch (e) { } speechSynthesis.speak(u); setTimeout(() => VOICE.busy && done(), 6000) } catch (e) { VOICE.busy = false }
}
// What to do with a phrase once it's heard.
function voiceHeard(text) {
  if (!G || !text) return; VOICE.heard = text;
  if (G.stage !== 1) { drawSB(); return }
  // Answering "Who scored?" with just a name.
  const low = ' ' + String(text).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ') + ' ';
  // Clock by voice: "start the clock", "stop the clock", "timeout".
  if (G.mode.clock && / (start|restart|resume|run) (the )?clock | clock (on|start) /.test(low)) { if (!G.run) clockToggle(); say('Clock started.'); return }
  if (G.mode.clock && / (stop|pause|hold) (the )?clock | time ?out /.test(low)) { if (G.run) clockToggle(); say('Clock stopped.'); return }
  // A new call with points in it ("2 for away") replaces an open "Who scored?" question.
  if (G.pick) { const full = parseCall(text); if (full.undo || full.n) { G.pick = null } }
  if (G.pick) { const c = parseCall(`${G.pick.n} for ${text}`); if (c.uid && c.k === G.pick.k) { const n = G.pick.n; pickScorer(c.uid); say(`${n} for ${nameOf(c.uid).split(' ')[0]}. ${G.hs} to ${G.as}.`) } else if (/ (cancel|never ?mind) /.test(' ' + text.toLowerCase() + ' ')) cancelPick(); else say(`Say the name of who scored for ${G.pick.k === 'h' ? G.home : G.away}, or say cancel.`); return }
  let c = parseCall(text);
  if (c.ask === 'How many points?' && c.k && VOICE.pend) c = parseCall(`${VOICE.pend} ${text}`);
  VOICE.pend = c.ask === 'Who scored?' ? c.n : 0;
  if (c.k && !c.uid && (G.roster?.[c.k] || []).length > 1) { G.pick = { k: c.k, n: c.n }; drawSB(); say(`Who scored for ${c.k === 'h' ? G.home : G.away}?`); return }
  if (c.undo) { const l = G.hist[G.hist.length - 1]; if (!l) { say('Nothing to undo.'); drawSB(); return } undoPts(); say(`Took back ${l[1]}. ${G.hs} to ${G.as}.`); return }
  if (c.ask !== undefined) { if (c.ask) { VOICE.heard = text + ' — ' + c.ask; say(c.ask) } drawSB(); return }
  if (G.mode.clock && !G.run) { say('Start the clock first.'); drawSB(); return }
  const who = c.uid ? nameOf(c.uid).split(' ')[0] : c.k === 'h' ? G.home : G.away;
  score(c.k, c.n, c.uid);
  if (navigator.vibrate) navigator.vibrate(30);
  say(G.stage === 2 ? `${c.n} for ${who}. ${G.hs > G.as ? G.home : G.away} wins, ${Math.max(G.hs, G.as)} to ${Math.min(G.hs, G.as)}.` : `${c.n} for ${who}. ${G.hs} to ${G.as}.`);
}
function voiceListen() {
  if (!VOICE.on || VOICE.busy || NATIVE) return;
  try { VOICE.rec?.start() } catch (e) { }
}
async function voiceOn() {
  if (!voiceOk()) return toast('Voice scoring works in the NextMatch iPhone app, Safari and Chrome.');
  if (NATIVE) {
    // The app's own listener (NMVoice in WidgetPlugin.swift): it keeps the microphone open and sends each phrase.
    if (!VOICE.wired) { VOICE.wired = true; window.Capacitor.addListener('NMVoice', 'heard', d => { if (VOICE.on && d?.text) voiceHeard(d.text) });
      window.Capacitor.addListener('NMVoice', 'state', d => { if (VOICE.on && d?.status === 'error') { VOICE.heard = 'Microphone trouble: ' + (d.message || '') + '. Trying again…'; G && drawSB() } }) }
    try { await cap('NMVoice', 'start') } catch (e) {
      const m = String(e?.message || e);
      if (/speech-denied|mic-denied/.test(m)) return toast('Turn on Microphone and Speech Recognition for NextMatch in iPhone Settings → Apps → NextMatch.');
      if (/not implemented|UNIMPLEMENTED|not available/i.test(m)) return toast('Voice scoring needs the newest NextMatch app. Update it in TestFlight or the App Store.');
      return toast('The microphone is busy. Close other apps using it and try again.');
    }
  } else {
    const rec = new (WEB_SR())(); rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = false;
    rec.onresult = e => { if (VOICE.busy) return; const r = e.results[e.results.length - 1]; if (r.isFinal) voiceHeard(r[0].transcript) };
    rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { VOICE.on = false; toast('Allow the microphone to use voice scoring.'); G && drawSB() } };
    rec.onend = () => { if (VOICE.on && !VOICE.busy) setTimeout(() => { try { rec.start() } catch (e) { } }, 250) };
    VOICE.rec = rec;
  }
  VOICE.on = true; VOICE.heard = ''; voiceListen(); drawSB();
  say('Voice scoring on. Say two for, and a name.');
}
function voiceOff() { if (!VOICE.on) return; VOICE.on = false; VOICE.heard = ''; clearTimeout(VOICE.t); try { VOICE.rec?.stop() } catch (e) { } VOICE.rec = null; if (NATIVE) cap('NMVoice', 'stop').catch(() => { }); else try { speechSynthesis.cancel() } catch (e) { } }
function voiceToggle() { VOICE.on ? (voiceOff(), drawSB()) : voiceOn() }
document.addEventListener('visibilitychange', () => { if (document.hidden) voiceOff() });

/* ================= Header and startup ================= */
$('#btn-msg').onclick = () => { S.thread = null; go('messages') };
$('#btn-bell').onclick = () => openNotifs();
// Phones: the bottom bar slides away when you scroll down and slides back when you scroll up.
// Checked once per screen frame so scrolling stays smooth.
const BAR = { lastY: scrollY, ticking: false };
function showBar() { $('#tabbar').classList.remove('hide'); BAR.lastY = scrollY }
addEventListener('scroll', () => {
  if (BAR.ticking) return; BAR.ticking = true;
  requestAnimationFrame(() => {
    BAR.ticking = false;
    const bar = $('#tabbar'), y = Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));
    if (innerWidth >= 960 || y < 60) { bar.classList.remove('hide'); BAR.lastY = y; return }
    if (y > BAR.lastY + 10) { bar.classList.add('hide'); BAR.lastY = y } else if (y < BAR.lastY - 10) { bar.classList.remove('hide'); BAR.lastY = y }
  });
}, { passive: true });
$('#btn-search').innerHTML = ic('search') + '<span>Search courts, players, teams</span>';
$('#btn-search').onclick = () => openSearch();
$('#btn-me').onclick = () => go('me');
$('#citybtn').onclick = () => openCityPicker();
let wide = window.innerWidth >= 960; window.addEventListener('resize', () => { if (wide !== (window.innerWidth >= 960)) { wide = !wide; render() } });

// Inline onclick handlers in the templates call these.
Object.assign(window, { voiceToggle, voiceHeard, editLeagueDetails, joinAgent, leaveAgent, removeAgent, spotsOpen, openRun, postRun, runGoing, shareRun, deleteRun, copyText, openNotifSettings, toggleFavPlace, addToWallet, openWidgetsHelp, bracketScore, setSchedule, playoffSheet, startPlayoffs, mediaSize, mapsAppSheet, setMapsApp, potwInfo, pgCelebrate, pgClaim, pgUnclaim, pgChoose, pgAdmin, pgAdminCopy, refreshFeed, sharePost, shareOutside, editPost, openPostById, acceptWithBall, toggleBall, autoHereSheet, setAutoHere, addFromList, rematch, shareGameLink, checkIn, checkOut, deleteAccountSheet, openPlans, subscribe, restorePurchases, redeemCode, manageSub, compAdmin, organizerApply, orgRequests, orgDash, seriesMenu, seriesSet, seriesDelete, openCenter, followCenter, setCenterOfficial, editCenter, centerStaff, centerStaffSet, orgScore, setRole, openInvite, shareInvite, toggleWatch, openWatchlist, addFriend, declineFriend, unfriend, openFriends, openThemes, applyLook, toggleReplies, closeReelComments, replyTo, voteComment, challengeFrom, makeResultCard, CARD_THEMES, vidSound, shareFromSB, shareGame, openEditor, confirmPlace, practiceSetup, practicePick, practiceStart, toggleInboxWho, switchInbox, openChat, messageTeam, sendMedia, openQuickChallenge, openCamera, changePhoto, removePhoto, setBracket, pickWinner, togglePaid, togglePrizePaid, mapFilter, openPlace, addPlace, placeMenu, photoMenu, deletePhoto, deletePlace, pfTab, closeCreate, openSettings, backToSettings, openCityPicker, openSearch, closeSearch, pickPlayer, pickTeam, pickPlace, pickRecent, removeRecent, clearRecents, SEARCH, acceptChallenge, declineChallenge, createLeague, openLeague, enterLeague, approveEntry, declineEntry, shareLeague, addKid, approveKid, removeKid, go, render, S, routeTo, setCity, pickScorer, cancelPick, openCreate, openGame, joinGame, leaveGame, cancelGame, postGame, respond, newPost, doWorkout, like, deletePost, share, openComments, delComment, follow, openReels, closeOverlay, editMe, doSignOut, openProfile, openThread, startGame, clockToggle, addPts, undoPts, nextPer, finish, closeSB, reopenSB, submitFromSB, closeSheet, interest, createTeam, openTeam, requestJoin, cancelRequest, approve, decline, removeMember, leaveTeam, renameTeam, shareTeam, openNotifs, clearNotifs, enablePush, moreMenu, reportSheet, blockSheet, unblock, manageBlocked });
