// App Store subscriptions, the launch free month and organizer pricing.
//
// - The app buys a plan with Apple (StoreKit) and sends the signed purchase here (iapVerify). Apple also tells
//   the server about renewals, refunds and cancellations (appStoreNotify, the URL set in App Store Connect).
//   Both are checked against Apple's root certificate, so nobody can fake a purchase. A purchase sets
//   paidUntil to the end of the paid month (through a payments/{id} document, so invites count as before).
// - Launch: the first LAUNCH_FREE_MAX player or scout accounts get LAUNCH_FREE_DAYS free once the paywall is on.
// - Organizers: the organizer plan (half price, 3 months free through an Apple offer code) only unlocks playing
//   while they run ORG_GAMES games a month. One short month: a warning. Two in a row: they're asked to switch to
//   the regular player plan, and after ORG_GRACE_DAYS more days the organizer plan stops unlocking playing.
const crypto = require('crypto');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

const db = () => getFirestore();
const BUNDLE = 'com.nextmatch.sports';
const PRODUCTS = {
  'com.nextmatch.sports.player.monthly': 'player',
  'com.nextmatch.sports.scout.monthly': 'scout',
  'com.nextmatch.sports.organizer.monthly': 'organizer',
};
const ROLE_OF_PLAN = { player: 'player', scout: 'scout', organizer: 'player' };
const LAUNCH_FREE_MAX = 150, LAUNCH_FREE_DAYS = 30;
const ORG_GAMES = 8, ORG_GRACE_DAYS = 30;
// SHA-256 fingerprint of Apple Root CA - G3 (https://www.apple.com/certificateauthority/).
const APPLE_ROOT_G3 = '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79';

// ───────── Apple's signed data (JWS) ─────────
const b64 = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function verifyJWS(token, rootFingerprint = APPLE_ROOT_G3) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('not a signed Apple message');
  const head = JSON.parse(b64(parts[0]).toString('utf8'));
  if (head.alg !== 'ES256' || !Array.isArray(head.x5c) || head.x5c.length < 2) throw new Error('unexpected signature');
  const certs = head.x5c.map(c => new crypto.X509Certificate(Buffer.from(c, 'base64')));
  const now = new Date();
  for (let i = 0; i < certs.length; i++) {
    const c = certs[i];
    if (!(new Date(c.validFrom) <= now && now <= new Date(c.validTo))) throw new Error('certificate out of date');
    if (i < certs.length - 1 && !(c.checkIssued(certs[i + 1]) && c.verify(certs[i + 1].publicKey))) throw new Error('certificate chain broken');
  }
  if (certs[certs.length - 1].fingerprint256 !== rootFingerprint) throw new Error('not signed by Apple');
  const ok = crypto.verify('sha256', Buffer.from(parts[0] + '.' + parts[1]), { key: certs[0].publicKey, dsaEncoding: 'ieee-p1363' }, b64(parts[2]));
  if (!ok) throw new Error('bad signature');
  return JSON.parse(b64(parts[1]).toString('utf8'));
}

// The account id Apple stores with each purchase (a UUID made from the user id), so renewals find the right player.
function tokenFor(uid) {
  const h = crypto.createHash('sha256').update('nextmatch:' + uid).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${(8 | (parseInt(h[16], 16) & 3)).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
async function iapToken(uid) {
  const t = tokenFor(uid);
  await db().doc(`iapAccounts/${t}`).set({ uid }, { merge: true });
  return t;
}

// Applies one checked transaction to a user. Returns { plan, until } or throws with a reason a player can read.
async function applyTransaction(tx, { uid = null, verifyFp } = {}) {
  if (tx.bundleId !== BUNDLE) throw new Error('This purchase is for a different app.');
  const plan = PRODUCTS[tx.productId]; if (!plan) throw new Error('Unknown plan.');
  const orig = String(tx.originalTransactionId || tx.transactionId);
  const map = db().doc(`iap/${orig}`), known = (await map.get()).data();
  let owner = known?.uid || null;
  if (!owner && tx.appAccountToken) owner = (await db().doc(`iapAccounts/${tx.appAccountToken}`).get()).data()?.uid || null;
  if (!owner) owner = uid;
  if (!owner) return null; // Apple told us about a purchase we can't match yet; the app sends it when it opens.
  if (uid && owner !== uid) throw new Error('This App Store subscription belongs to another NextMatch account.');
  if (uid && tx.appAccountToken && tx.appAccountToken !== tokenFor(uid) && !known) throw new Error('This App Store subscription belongs to another NextMatch account.');
  const until = Number(tx.expiresDate) || 0, revoked = !!tx.revocationDate;
  await map.set({ uid: owner, productId: tx.productId, plan, until: Timestamp.fromMillis(until), env: tx.environment || '', revoked, at: FieldValue.serverTimestamp() }, { merge: true });
  const uref = db().doc(`users/${owner}`), u = (await uref.get()).data(); if (!u) return null;
  if (revoked) {
    // Refunded: the paid time ends now (time from invites or the launch month is kept by the owner's console).
    if (u.paidSource === 'appstore' && !u.comp) await uref.update({ paidUntil: Timestamp.now() });
    return { uid: owner, plan, until: Date.now(), revoked: true };
  }
  // Organizer plan after the grace period: no longer unlocks playing.
  const cap = plan === 'organizer' && u.orgUntil ? u.orgUntil.toMillis() : Infinity;
  const end = Math.min(until, cap);
  const upd = { paidPlan: plan, iapProduct: tx.productId, iapRenews: tx.autoRenew !== false };
  if (ROLE_OF_PLAN[plan] !== (u.role || 'player')) upd.role = ROLE_OF_PLAN[plan];
  if (plan === 'organizer' && !u.orgSince) upd.orgSince = Timestamp.now();
  if (plan !== 'organizer' && (u.orgUntil || u.orgShort)) Object.assign(upd, { orgShort: 0, orgUntil: FieldValue.delete() });
  await uref.update(upd);
  if (end > Date.now()) {
    // One payments document per Apple transaction: onPayment extends paidUntil and counts invites, once.
    const pref = db().doc(`payments/iap_${tx.transactionId}`);
    if (!(await pref.get()).exists) await pref.set({ uid: owner, until: Timestamp.fromMillis(end), source: 'appstore', plan, at: FieldValue.serverTimestamp() });
  }
  return { uid: owner, plan, until: end };
}

// From the app: { jws } (a purchase, a restore, or a renewal seen on the phone).
async function iapVerify(uid, jws) {
  let tx;
  try { tx = verifyJWS(jws) } catch (e) { throw new Error('Couldn’t check this purchase with Apple.') }
  return applyTransaction(tx, { uid });
}

// From Apple (App Store Server Notifications V2): { signedPayload }.
async function appStoreNotify(body) {
  const n = verifyJWS(body?.signedPayload);
  const data = n.data || {};
  if (data.bundleId && data.bundleId !== BUNDLE) return { ignored: 'other app' };
  if (!data.signedTransactionInfo) return { ignored: n.notificationType };
  const tx = verifyJWS(data.signedTransactionInfo);
  const renewal = data.signedRenewalInfo ? verifyJWS(data.signedRenewalInfo) : {};
  const t = n.notificationType;
  if (['SUBSCRIBED', 'DID_RENEW', 'OFFER_REDEEMED', 'DID_CHANGE_RENEWAL_PREF', 'DID_CHANGE_RENEWAL_STATUS', 'RENEWAL_EXTENDED', 'REFUND_REVERSED'].includes(t)) {
    return applyTransaction({ ...tx, autoRenew: renewal.autoRenewStatus !== 0 });
  }
  if (['REFUND', 'REVOKE'].includes(t)) return applyTransaction({ ...tx, revocationDate: tx.revocationDate || Date.now() });
  if (t === 'DID_FAIL_TO_RENEW' && renewal.gracePeriodExpiresDate) return applyTransaction({ ...tx, expiresDate: renewal.gracePeriodExpiresDate });
  return { ignored: t };
}

// ───────── First 150 sign-ups: a month free ─────────
async function paywallOn() { return (await db().doc('config/app').get()).data()?.paywall === true }
async function grantLaunchFree(uid, notify) {
  const cref = db().doc('config/launchFree'), uref = db().doc(`users/${uid}`);
  const n = await db().runTransaction(async t => {
    const [c, u] = [(await t.get(cref)).data() || {}, (await t.get(uref)).data()];
    if (!u || u.launchFree || u.comp || !['player', 'scout'].includes(u.role || 'player')) return 0;
    const count = c.count || 0; if (count >= LAUNCH_FREE_MAX) return 0;
    const base = Math.max(Date.now(), u.paidUntil ? u.paidUntil.toMillis() : 0);
    t.set(cref, { count: count + 1 }, { merge: true });
    t.update(uref, { launchFree: count + 1, paidUntil: Timestamp.fromMillis(base + LAUNCH_FREE_DAYS * 864e5), paidSource: u.paidSource === 'appstore' ? 'appstore' : 'launch' });
    return count + 1;
  });
  if (n && notify) await notify([uid], { type: 'friend', title: 'Your first month is free', body: `You're one of the first ${LAUNCH_FREE_MAX} on NextMatch, so your first month is on us. Enjoy!`, link: 'today' });
  return n;
}
// When the paywall is on: new sign-ups right away, and everyone who signed up earlier (oldest first) once.
async function launchFreeForNewUser(uid, notify) { if (await paywallOn()) await grantLaunchFree(uid, notify) }
async function launchFreeBackfill(notify) {
  if (!(await paywallOn())) return 0;
  const c = (await db().doc('config/launchFree').get()).data() || {};
  if (c.backfilled || (c.count || 0) >= LAUNCH_FREE_MAX) return 0;
  const users = await db().collection('users').orderBy('createdAt').limit(LAUNCH_FREE_MAX + 100).get();
  let given = 0;
  for (const d of users.docs) { if (await grantLaunchFree(d.id, notify)) given++; if (((await db().doc('config/launchFree').get()).data()?.count || 0) >= LAUNCH_FREE_MAX) break }
  await db().doc('config/launchFree').set({ backfilled: true }, { merge: true });
  return given;
}

// ───────── Organizer plan: 8 games a month ─────────
const monthKey = (d = new Date()) => new Date(d.toLocaleString('en-US', { timeZone: 'America/Chicago' })).toISOString().slice(0, 7);
function monthRange(key) { const [y, m] = key.split('-').map(Number); return [Date.UTC(y, m - 1, 1, 6), Date.UTC(y, m, 1, 6)] } // Chicago midnight (CST)
async function gamesOrganized(uid, key) {
  const [from, to] = monthRange(key), inMonth = g => { const t = g.finalAt?.toMillis?.() || 0; return g.status === 'final' && t >= from && t < to };
  const ids = new Set();
  (await db().collection('games').where('hostUid', '==', uid).get()).docs.forEach(d => inMonth(d.data()) && ids.add(d.id));
  const leagues = await db().collection('leagues').where('organizerUid', '==', uid).get();
  for (const l of leagues.docs) (await db().collection('games').where('leagueId', '==', l.id).get()).docs.forEach(d => inMonth(d.data()) && ids.add(d.id));
  return ids.size;
}
// Run by the 15-minute job; does its work once per month, for the month that just ended.
async function organizerCheck(notify, now = new Date()) {
  const [y, m] = monthKey(now).split('-').map(Number), last = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const mref = db().doc('config/organizerCheck');
  if ((await mref.get()).data()?.month === last) return 0;
  await mref.set({ month: last, at: FieldValue.serverTimestamp() });
  const orgs = await db().collection('users').where('paidPlan', '==', 'organizer').get();
  let n = 0;
  for (const d of orgs.docs) {
    const u = d.data(); if (u.comp) continue;
    if (u.orgSince && monthKey(u.orgSince.toDate()) >= last) continue; // their first (partial) month doesn't count
    const games = await gamesOrganized(d.id, last), short = games < ORG_GAMES;
    if (!short) { if (u.orgShort || u.orgUntil) await d.ref.update({ orgShort: 0, orgUntil: FieldValue.delete() }); continue }
    const times = (u.orgShort || 0) + 1; n++;
    if (times === 1) {
      await d.ref.update({ orgShort: 1, orgGames: games });
      await notify([d.id], { type: 'friend', title: 'Keep your organizer price', body: `You ran ${games} of ${ORG_GAMES} games last month. Run ${ORG_GAMES} this month to keep 50% off.`, link: 'play' });
    } else if (!u.orgUntil) {
      const until = Date.now() + ORG_GRACE_DAYS * 864e5;
      await d.ref.update({ orgShort: times, orgGames: games, orgUntil: Timestamp.fromMillis(until), ...(u.paidUntil && u.paidUntil.toMillis() > until ? { paidUntil: Timestamp.fromMillis(until) } : {}) });
      await notify([d.id], { type: 'friend', title: 'Switch to the player plan', body: `You ran fewer than ${ORG_GAMES} games two months in a row. Your organizer price ends in ${ORG_GRACE_DAYS} days: open Settings → Your plan to switch.`, link: 'settings' });
    }
  }
  return n;
}

// ───────── Free forever (the owner's gift list) ─────────
// The owner adds an email in Settings → Free forever (owner only). The list lives in comp/list (no app can read it);
// people already signed up are unlocked right away, the rest when they sign up. Taking someone off ends it now.
const FOREVER = Timestamp.fromMillis(Date.UTC(2100, 0, 1));
const normEmail = e => String(e || '').trim().toLowerCase();
async function isAdmin(uid, email) {
  const adm = ((await db().doc('config/app').get()).data()?.admins || []).map(x => String(x).toLowerCase());
  return adm.includes(String(uid).toLowerCase()) || (!!email && adm.includes(normEmail(email)));
}
async function applyComp(uid, on) {
  const ref = db().doc(`users/${uid}`), u = (await ref.get()).data(); if (!u) return false;
  if (on) await ref.update({ comp: true, paidUntil: FOREVER, paidSource: 'comp' });
  else if (u.comp) await ref.update({ comp: false, paidUntil: Timestamp.now(), paidSource: 'comp-ended' });
  return true;
}
async function compSet(email, on, findUid) {
  const e = normEmail(email); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('That doesn’t look like an email address.');
  const ref = db().doc('comp/list');
  await ref.set({ emails: on ? FieldValue.arrayUnion(e) : FieldValue.arrayRemove(e) }, { merge: true });
  const uid = await findUid(e).catch(() => null);
  const done = uid ? await applyComp(uid, on) : false;
  return { email: e, signedUp: done };
}
async function compList(nameOf) {
  const emails = ((await db().doc('comp/list').get()).data()?.emails || []).sort();
  return Promise.all(emails.map(async e => ({ email: e, ...(await nameOf(e).catch(() => ({}))) })));
}
async function compOnSignUp(uid, email) {
  const e = normEmail(email); if (!e) return false;
  const list = (await db().doc('comp/list').get()).data()?.emails || [];
  return list.includes(e) ? applyComp(uid, true) : false;
}

module.exports = { isAdmin, applyComp, compSet, compList, compOnSignUp,  verifyJWS, tokenFor, iapToken, iapVerify, appStoreNotify, applyTransaction, grantLaunchFree, launchFreeForNewUser, launchFreeBackfill, organizerCheck, gamesOrganized, monthKey, PRODUCTS, LAUNCH_FREE_MAX, LAUNCH_FREE_DAYS, ORG_GAMES, ORG_GRACE_DAYS, APPLE_ROOT_G3 };
