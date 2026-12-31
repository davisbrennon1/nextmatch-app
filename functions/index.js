// Connects the logic in lib.js to database events and a 15-minute timer.
// Deploy with: firebase deploy --only functions
const { onDocumentUpdated, onDocumentCreated, onDocumentDeleted } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const { initializeApp } = require('firebase-admin/app');
initializeApp();
const lib = require('./lib');
const venues = require('./venues');
const launch = require('./launch');
const iap = require('./iap');
const org = require('./organizer');
const alerts = require('./alerts');
const wallet = require('./wallet');
const widget = require('./widget');
const { onRequest } = require('firebase-functions/v2/https');

setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

exports.gameCreated = onDocumentCreated('games/{gid}', async ev => {
  await lib.onGameCreated(ev.data.data(), ev.data.ref);
  // Open games: city players, friends, team, rec center followers.
  await alerts.onGameCreated(ev.params.gid, ev.data.data()).catch(e => console.error('open game alert', e));
  await wallet.touch(ev.data.data().players || []).catch(e => console.error('wallet', e));
});
exports.gameDeleted = onDocumentDeleted('games/{gid}', ev => alerts.onGameDeleted(ev.params.gid, ev.data.data()));
exports.runCreated = onDocumentCreated('runs/{rid}', ev => alerts.onRunCreated(ev.params.rid, ev.data.data()));
exports.runUpdated = onDocumentUpdated('runs/{rid}', ev => alerts.onRunUpdated(ev.params.rid, ev.data.before.data(), ev.data.after.data()));
exports.runDeleted = onDocumentDeleted('runs/{rid}', ev => alerts.onRunDeleted(ev.params.rid, ev.data.data()));
exports.placeCreated = onDocumentCreated('places/{pid}', ev => alerts.onPlaceCreated(ev.params.pid, ev.data.data()));
exports.checkIn = onDocumentCreated('places/{pid}/here/{uid}', ev => alerts.onCheckIn(ev.params.pid, ev.params.uid));

exports.gameUpdated = onDocumentUpdated('games/{gid}', async ev => {
  await lib.onGameUpdated(ev.data.before.data(), ev.data.after.data(), ev.data.after.ref);
  await alerts.onGameUpdated(ev.params.gid, ev.data.before.data(), ev.data.after.data()).catch(e => console.error('game alerts', e));
  // Apple Wallet cards: next game changed (joined or left) or points changed (final score).
  const b = ev.data.before.data(), a = ev.data.after.data(), was = new Set(b.players || []), now = new Set(a.players || []);
  const changed = a.status === 'final' && b.status !== 'final' ? [...now] : [...now, ...was].filter(u => was.has(u) !== now.has(u) || b.when?.toMillis?.() !== a.when?.toMillis?.());
  if (changed.length) await wallet.touch(changed).catch(e => console.error('wallet', e));
});

exports.directMessage = onDocumentCreated('conversations/{cid}/messages/{mid}', ev =>
  lib.onDirectMessage(ev.params.cid, ev.data.data()));

exports.teamMessage = onDocumentCreated('teams/{tid}/messages/{mid}', ev =>
  lib.onTeamMessage(ev.params.tid, ev.data.data()));

exports.teamRequest = onDocumentCreated('teams/{tid}/requests/{uid}', ev =>
  lib.onTeamRequest(ev.params.tid, ev.params.uid, ev.data.data()));

exports.leagueEntry = onDocumentCreated('leagues/{lid}/entries/{teamId}', ev => lib.onLeagueEntry(ev.params.lid, ev.params.teamId, ev.data.data()));
exports.teamUpdated = onDocumentUpdated('teams/{tid}', ev => lib.onTeamUpdated(ev.params.tid, ev.data.before.data(), ev.data.after.data()));
exports.leagueMessage = onDocumentCreated('leagues/{lid}/messages/{mid}', ev => lib.onLeagueMessage(ev.params.lid, ev.data.data()));
exports.teamInboxMessage = onDocumentCreated('teamInbox/{cid}/messages/{mid}', ev => lib.onTeamInboxMessage(ev.params.cid, ev.data.data()));
exports.leagueUpdated = onDocumentUpdated('leagues/{lid}', async ev => {
  await lib.onLeagueUpdated(ev.params.lid, ev.data.before.data(), ev.data.after.data());
  await alerts.onLeagueUpdated(ev.params.lid, ev.data.before.data(), ev.data.after.data()).catch(e => console.error('league alerts', e));
});
exports.kidAdded = onDocumentCreated('teams/{tid}/kids/{kidId}', ev => lib.onKidAdded(ev.params.tid, ev.params.kidId, ev.data.data()));

exports.payment = onDocumentCreated('payments/{pid}', ev => lib.onPayment(ev.params.pid, ev.data.data()));
exports.userCreated = onDocumentCreated('users/{uid}', async ev => {
  const email = await require('firebase-admin/auth').getAuth().getUser(ev.params.uid).then(u => u.email).catch(() => '');
  await iap.compOnSignUp(ev.params.uid, email).catch(e => console.error('free forever', e));
  await iap.launchFreeForNewUser(ev.params.uid, lib.notify).catch(e => console.error('launch month', e)); return lib.onUserCreated(ev.params.uid, ev.data.data()) });
exports.followCreated = onDocumentCreated('users/{uid}/following/{other}', ev => lib.onFollowCreated(ev.params.uid, ev.params.other));
exports.postCreated = onDocumentCreated('posts/{pid}', ev => lib.onPostCreated(ev.params.pid, ev.data.data()));
exports.postUpdated = onDocumentUpdated('posts/{pid}', async ev => {
  await lib.onPostUpdated(ev.params.pid, ev.data.before.data(), ev.data.after.data());
  await alerts.onPostLikes(ev.params.pid, ev.data.before.data(), ev.data.after.data()).catch(e => console.error('like alerts', e));
});
exports.commentCreated = onDocumentCreated('posts/{pid}/comments/{cid}', ev => lib.onComment(ev.params.pid, ev.data.data()));
exports.commentDeleted = onDocumentDeleted('posts/{pid}/comments/{cid}', ev => lib.onCommentDeleted(ev.params.pid));
exports.leagueAgent = onDocumentCreated('leagues/{lid}/agents/{uid}', async ev => {
  const l = (await require('firebase-admin/firestore').getFirestore().doc(`leagues/${ev.params.lid}`).get()).data(), a = ev.data.data();
  if (l) await lib.notify([l.organizerUid], { type: 'signup', title: `New free agent for ${l.name}`, body: `${a.name} wants to be placed on a team.`, link: `league/${ev.params.lid}` });
});
exports.leagueCreated = onDocumentCreated('leagues/{lid}', ev => lib.onLeagueCreated(ev.params.lid, ev.data.data()));
exports.pgClaim = onDocumentCreated('pgEntries/{eid}/claims/{uid}', ev => lib.onPgClaim(ev.params.eid, ev.params.uid));
exports.centerFan = onDocumentCreated('centers/{cid}/fans/{uid}', ev => org.onCenterFan(ev.params.cid, 1));
exports.centerUnfan = onDocumentDeleted('centers/{cid}/fans/{uid}', ev => org.onCenterFan(ev.params.cid, -1));
exports.reportFiled = onDocumentCreated('reports/{rid}', ev => lib.onReport(ev.data.data()));

exports.gameReminders = onSchedule({ schedule: 'every 15 minutes', timeZone: 'America/Chicago' }, async () => {
  // The first run after an update also sorts past games into points by sport (only once).
  await lib.backfillSportStats().catch(e => console.error('sport stats', e));
  // Also once: comment counts for recent posts.
  await lib.backfillCommentCounts().catch(e => console.error('comment counts', e));
  // Launch courts for new cities (Dallas first), placed once on the Map.
  await launch.seedLaunchPlaces().catch(e => console.error('launch places', e));
  // Once the paywall is on: the first 150 accounts get their first month free (earlier sign-ups, oldest first).
  await iap.launchFreeBackfill(lib.notify).catch(e => console.error('launch month', e));
  // Once a month: organizers on the organizer plan need 8 games a month.
  await iap.organizerCheck(lib.notify).catch(e => console.error('organizer check', e));
  // Repeating games: post each one's next game once it's less than a week away.
  await org.postSeriesGames(new Date(), alerts.onSeriesPosted).catch(e => console.error('repeating games', e));
  // Once a week (first run after Monday starts): 250 bonus points for each city's Player of the week.
  await lib.awardPlayerOfWeek().catch(e => console.error('player of the week', e));
  // Games that need players, the day before (ball, weather), rankings, the weekly recap.
  await alerts.runJobs().catch(e => console.error('alerts', e));
  return lib.sendReminders();
});

// Delete account (Settings → Delete account): removes the player's data, then their sign-in.
exports.deleteAccount = onCall({ timeoutSeconds: 120 }, async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  await lib.deleteAccountData(req.auth.uid);
  await require('firebase-admin/auth').getAuth().deleteUser(req.auth.uid).catch(e => { if (e.code !== 'auth/user-not-found') throw e });
  return { ok: true };
});

// Courts, fields and parks near a city, for the "Where" box when posting a game.
exports.venues = onCall({ timeoutSeconds: 60, memory: '512MiB' }, async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const city = String(req.data?.city || '').slice(0, 60);
  try { return await venues.getVenues(city) }
  catch (e) {
    if (e.code === 'invalid-argument') throw new HttpsError('invalid-argument', 'Unknown city.');
    console.error('venues', city, e);
    throw new HttpsError('unavailable', 'Couldn’t load places right now.');
  }
});

// App Store subscriptions (see iap.js). The app asks for its account id before buying, then sends the purchase.
exports.iapToken = onCall(async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  return { token: await iap.iapToken(req.auth.uid) };
});
exports.iapVerify = onCall(async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const jws = req.data?.jws; if (typeof jws !== 'string' || jws.length > 20000) throw new HttpsError('invalid-argument', 'No purchase to check.');
  try { const r = await iap.iapVerify(req.auth.uid, jws); return { plan: r?.plan || null, until: r?.until || null } }
  catch (e) { throw new HttpsError('failed-precondition', e.message) }
});
// Apple's renewal, refund and cancellation messages (App Store Server Notifications V2).
exports.appStoreNotify = onRequest(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('POST only');
  try { const r = await iap.appStoreNotify(req.body); console.log('App Store', JSON.stringify(r || {})); res.status(200).send('ok') }
  catch (e) { console.error('App Store message', e); res.status(400).send('not accepted') }
});

// Free forever list (Settings → Free forever, owner only).
const adminAuth = () => require('firebase-admin/auth').getAuth();
// Apple Wallet: the pass web service and the "Add to Apple Wallet" link.
exports.wallet = onRequest({ timeoutSeconds: 60 }, (req, res) => wallet.handle(req, res, lib.PG_EVENTS));
exports.walletLink = onCall(async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const kind = String(req.data?.kind || 'card');
  if (kind !== 'card' && !lib.PG_EVENTS[kind]) throw new HttpsError('invalid-argument', 'Unknown pass.');
  const { getFirestore } = require('firebase-admin/firestore');
  if (kind !== 'card' && !(await getFirestore().doc(`pgEntries/${kind}/claims/${req.auth.uid}`).get()).exists) throw new HttpsError('failed-precondition', 'Claim your spot first.');
  const url = await wallet.linkFor(req.auth.uid, kind);
  return url ? { url } : { setup: false };
});
// iPhone widgets: a private key for the signed-in player, and the widget's data.
exports.widgetToken = onCall(async req => { if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.'); return { token: await widget.tokenFor(req.auth.uid) } });
exports.widget = onRequest({ timeoutSeconds: 30 }, (req, res) => widget.handle(req, res));
exports.compGrant = onCall(async req => {
  if (!req.auth || !(await iap.isAdmin(req.auth.uid, req.auth.token?.email))) throw new HttpsError('permission-denied', 'Only the owner can do this.');
  try { return await iap.compSet(req.data?.email, req.data?.on !== false, async e => (await adminAuth().getUserByEmail(e)).uid) }
  catch (e) { throw new HttpsError('invalid-argument', e.message) }
});
exports.compList = onCall(async req => {
  if (!req.auth || !(await iap.isAdmin(req.auth.uid, req.auth.token?.email))) throw new HttpsError('permission-denied', 'Only the owner can do this.');
  const { getFirestore } = require('firebase-admin/firestore');
  return { people: await iap.compList(async e => { const u = await adminAuth().getUserByEmail(e); const d = (await getFirestore().doc(`users/${u.uid}`).get()).data(); return { name: d?.name || '', signedUp: !!d } }) };
});

// The NextMatch owner marks a rec center page Official.
exports.centerOfficial = onCall(async req => {
  if (!req.auth || !(await iap.isAdmin(req.auth.uid, req.auth.token?.email))) throw new HttpsError('permission-denied', 'Only the owner can do this.');
  try { return await org.setOfficial(String(req.data?.id || ''), req.data?.on !== false) } catch (e) { throw new HttpsError('not-found', e.message) }
});
