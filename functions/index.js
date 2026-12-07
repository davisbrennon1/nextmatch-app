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

setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

exports.gameCreated = onDocumentCreated('games/{gid}', ev => lib.onGameCreated(ev.data.data(), ev.data.ref));

exports.gameUpdated = onDocumentUpdated('games/{gid}', ev =>
  lib.onGameUpdated(ev.data.before.data(), ev.data.after.data(), ev.data.after.ref));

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
exports.leagueUpdated = onDocumentUpdated('leagues/{lid}', ev => lib.onLeagueUpdated(ev.params.lid, ev.data.before.data(), ev.data.after.data()));
exports.kidAdded = onDocumentCreated('teams/{tid}/kids/{kidId}', ev => lib.onKidAdded(ev.params.tid, ev.params.kidId, ev.data.data()));

exports.payment = onDocumentCreated('payments/{pid}', ev => lib.onPayment(ev.params.pid, ev.data.data()));
exports.userCreated = onDocumentCreated('users/{uid}', ev => lib.onUserCreated(ev.params.uid, ev.data.data()));
exports.followCreated = onDocumentCreated('users/{uid}/following/{other}', ev => lib.onFollowCreated(ev.params.uid, ev.params.other));
exports.postCreated = onDocumentCreated('posts/{pid}', ev => lib.onPostCreated(ev.params.pid, ev.data.data()));
exports.postUpdated = onDocumentUpdated('posts/{pid}', ev => lib.onPostUpdated(ev.params.pid, ev.data.before.data(), ev.data.after.data()));
exports.commentCreated = onDocumentCreated('posts/{pid}/comments/{cid}', ev => lib.onComment(ev.params.pid, ev.data.data()));
exports.commentDeleted = onDocumentDeleted('posts/{pid}/comments/{cid}', ev => lib.onCommentDeleted(ev.params.pid));
exports.leagueCreated = onDocumentCreated('leagues/{lid}', ev => lib.onLeagueCreated(ev.params.lid, ev.data.data()));
exports.pgClaim = onDocumentCreated('pgEntries/{eid}/claims/{uid}', ev => lib.onPgClaim(ev.params.eid, ev.params.uid));
exports.reportFiled = onDocumentCreated('reports/{rid}', ev => lib.onReport(ev.data.data()));

exports.gameReminders = onSchedule({ schedule: 'every 15 minutes', timeZone: 'America/Chicago' }, async () => {
  // The first run after an update also sorts past games into points by sport (only once).
  await lib.backfillSportStats().catch(e => console.error('sport stats', e));
  // Also once: comment counts for recent posts.
  await lib.backfillCommentCounts().catch(e => console.error('comment counts', e));
  // Launch courts for new cities (Dallas first), placed once on the Map.
  await launch.seedLaunchPlaces().catch(e => console.error('launch places', e));
  // Once a week (first run after Monday starts): 250 bonus points for each city's Player of the week.
  await lib.awardPlayerOfWeek().catch(e => console.error('player of the week', e));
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
