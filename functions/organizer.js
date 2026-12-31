// Organizer tools: weekly repeating games and rec center pages.
//
// - Repeating games (series/{id}): "every Tuesday at 6 PM" in Texas time. The 15-minute job posts each week's
//   game once it is less than a week away (so players always see the next one), one game per week, and records
//   lastWhen on the series. The first game is posted by the app when the series is made (firstWhen).
// - Rec centers (centers/{id}): followers is a count kept here; "Official" is set only by the NextMatch owner.
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

const db = () => getFirestore();
const TZ = 'America/Chicago';
const WEEK = 7 * 864e5;

// The Texas wall-clock parts of a moment.
function tzParts(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
    .formatToParts(date).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
// The moment when Texas clocks show y-m-d h:mi (handles daylight saving time).
function tzDate(y, m, d, h, mi) {
  let t = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 2; i++) { const p = tzParts(new Date(t)); t -= Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Date.UTC(y, m - 1, d, h, mi) }
  return new Date(t);
}
// The first time this series meets strictly after `after`.
function nextMeeting(s, after) {
  const p = tzParts(after);
  for (let i = 0; i <= 7; i++) {
    const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i)), when = tzDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), s.hour, s.minute);
    if (tzParts(when).wd === s.day && when > after) return when;
  }
  return null;
}
const dayId = d => { const p = tzParts(d); return `${p.y}${String(p.m).padStart(2, '0')}${String(p.d).padStart(2, '0')}` };

// The game a series posts for one meeting (the same fields the app writes for a posted game).
function gameFor(sid, s, when) {
  const g = {
    hostUid: s.hostUid, hostName: s.hostName, sport: s.sport, format: s.format, need: s.need, venue: s.venue, city: s.city,
    when: Timestamp.fromDate(when), home: s.organized ? [] : [s.hostUid], away: [], players: s.organized ? [] : [s.hostUid], balls: [],
    status: 'open', seriesId: sid, createdAt: FieldValue.serverTimestamp(),
  };
  if (s.organized) g.organized = true;
  for (const k of ['mode', 'custom', 'venueLat', 'venueLng', 'placeId', 'centerId', 'centerName']) if (s[k] !== undefined) g[k] = s[k];
  return g;
}

// Run by the 15-minute job: post every active series' next game once it's less than a week away.
async function postSeriesGames(now = new Date(), onPosted = null) {
  const paywall = (await db().doc('config/app').get()).data()?.paywall === true;
  const list = await db().collection('series').where('active', '==', true).get();
  let posted = 0;
  for (const d of list.docs) {
    const s = d.data();
    const from = new Date(Math.max(s.lastWhen?.toMillis?.() || 0, s.firstWhen?.toMillis?.() || 0, now.getTime() - 1));
    const when = nextMeeting(s, from);
    if (!when || when - now > WEEK) continue;
    // With plans on, the person who set it up needs an active plan for it to keep posting.
    // An account that's gone posts nothing.
    const u = (await db().doc(`users/${s.hostUid}`).get()).data(); if (!u) continue;
    if (paywall && !(u.paidUntil?.toMillis?.() > now.getTime())) continue;
    const ref = db().doc(`games/${d.id}_${dayId(when)}`);
    try { const g = gameFor(d.id, s, when); await ref.create(g); posted++; if (onPosted) await onPosted(d.id, ref.id, g).catch(e => console.error('weekly game alert', e)) } catch (e) { if (e.code !== 6) throw e } // 6 = already posted
    await d.ref.update({ lastWhen: Timestamp.fromDate(when) });
  }
  return posted;
}

// Followers count on a rec center page.
async function onCenterFan(cid, delta) {
  const ref = db().doc(`centers/${cid}`);
  if ((await ref.get()).exists) await ref.update({ followers: FieldValue.increment(delta) });
}
// The NextMatch owner marks a rec center Official (or takes it off).
async function setOfficial(cid, on) {
  const ref = db().doc(`centers/${cid}`);
  if (!(await ref.get()).exists) throw new Error('That rec center page is gone.');
  await ref.update({ official: !!on });
  return { ok: true };
}

module.exports = { tzParts, tzDate, nextMeeting, gameFor, postSeriesGames, onCenterFan, setOfficial };
