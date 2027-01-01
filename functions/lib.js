// Server-side logic for NextMatch. index.js wires these to database events and a timer.
// Runs with full database access, so it does the things players must not do themselves:
// award player points, write notifications, send push messages, hide reported posts.
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

const db = () => getFirestore();
const SITE = () => process.env.SITE_URL || `https://${process.env.GCLOUD_PROJECT}.web.app`;
const TZ = 'America/Chicago';
// Player points: 100 for a win, plus 1 bonus point for every point your side scored.
const WIN_POINTS = 100;
const earnedFor = (score, won) => (won ? WIN_POINTS : 0) + Math.max(0, score | 0);

// Works out each player's points from a confirmed score. If the report lists every player's
// points and they add up to their side's score, each player gets their own points. Otherwise
// (older reports) everyone on a side gets the side's score.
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
const BAD_TOKEN = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'];

async function nameOf(uid) {
  const d = await db().doc(`users/${uid}`).get();
  return d.exists ? d.data().name : 'A player';
}
// "Eastside Buckets" for team games; "Chris Evans" or "Chris Evans +2" for pickup games.
async function sideLabel(g, side) {
  if (g[side + 'TeamName']) return g[side + 'TeamName'];
  const ids = g[side] || [];
  if (!ids.length) return side === 'home' ? g.hostName : 'Challengers';
  const n = await nameOf(ids[0]);
  return ids.length > 1 ? `${n} +${ids.length - 1}` : n;
}
// Seasons follow the calendar: Winter (Dec–Feb), Spring (Mar–May), Summer (Jun–Aug), Fall (Sep–Nov).
// The Monday that starts the week (Texas time), like "2026-11-30". Player of the week uses it.
function weekKey(date) {
  const d = new Date(date.toLocaleString('en-US', { timeZone: TZ })); d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Points by sport: sp.b = basketball, sp.f = flag football ({ rp, w, l }); ssp is the same for this season only.
const SPK = { Basketball: 'b', 'Flag football': 'f' };
function sportStats(d, sport, earned, won, lost, season) {
  const k = SPK[sport]; if (!k) return {};
  const add = x => ({ rp: (x?.rp || 0) + earned, w: (x?.w || 0) + (won ? 1 : 0), l: (x?.l || 0) + (lost ? 1 : 0) });
  const ssp = d.ssp?.key === season ? { ...d.ssp } : { key: season };
  ssp[k] = add(ssp[k]);
  return { sp: { ...(d.sp || {}), [k]: add(d.sp?.[k]) }, ssp };
}
// One time, after this update: works out everyone's points by sport from their finished games.
async function backfillSportStats() {
  const flag = db().doc('config/migrations');
  if ((await flag.get()).data()?.sportStats) return 0;
  const season = seasonKey(new Date()), per = {};
  const games = await db().collection('games').where('status', '==', 'final').get();
  games.forEach(snap => {
    const g = snap.data(), k = SPK[g.sport]; if (!k || g.final?.youth || !g.final?.players) return;
    const inSeason = seasonKey(g.when.toDate()) === season;
    for (const [u, p] of Object.entries(g.final.players)) {
      const side = (g.home || []).includes(u) ? 'home' : 'away', won = g.final.winner === side, lost = !!g.final.winner && !won;
      const x = per[u] ||= { sp: {}, ssp: { key: season } };
      for (const bag of inSeason ? [x.sp, x.ssp] : [x.sp]) { const r = bag[k] ||= { rp: 0, w: 0, l: 0 }; r.rp += p.earned || 0; r.w += won ? 1 : 0; r.l += lost ? 1 : 0 }
    }
  });
  const ids = Object.keys(per);
  for (let i = 0; i < ids.length; i += 400) {
    const batch = db().batch();
    for (const u of ids.slice(i, i + 400)) { const ref = db().doc(`users/${u}`); if ((await ref.get()).exists) batch.update(ref, per[u]) }
    await batch.commit();
  }
  await flag.set({ sportStats: true }, { merge: true });
  return ids.length;
}
// Player of the week: in each city, the player who earned the most player points Monday–Sunday (Texas time)
// gets a 250-point bonus. Runs from the 15-minute job; the week's potw/{week} record makes sure it pays once.
// A tie goes to the player with more points overall, then by name.
const POTW_BONUS = 250, POTW_START = '2026-11-30'; // the first week that pays the bonus
async function awardPlayerOfWeek(now = new Date()) {
  const wk = weekKey(new Date(now.getTime() - 7 * 864e5)), rec = db().doc(`potw/${wk}`);
  if (wk < POTW_START || (await rec.get()).exists) return null;
  const [a, b] = await Promise.all([db().collection('users').where('weekKey', '==', wk).get(), db().collection('users').where('lastWeekKey', '==', wk).get()]);
  const best = {};
  for (const snap of [...a.docs, ...b.docs]) {
    const d = snap.data(), n = d.weekKey === wk ? d.weekRp || 0 : d.lastWeekRp || 0;
    if (n <= 0 || !d.city || (d.role && d.role !== 'player')) continue;
    const cur = best[d.city], better = !cur || n > cur.n || (n === cur.n && ((d.rp || 0) > cur.rp || ((d.rp || 0) === cur.rp && (d.name || '') < cur.name)));
    if (better) best[d.city] = { uid: snap.id, n, rp: d.rp || 0, name: d.name || '' };
  }
  const season = seasonKey(now), winners = {};
  const paid = await db().runTransaction(async tx => {
    if ((await tx.get(rec)).exists) return false;
    const refs = Object.values(best).map(w => db().doc(`users/${w.uid}`)), snaps = await Promise.all(refs.map(r => tx.get(r)));
    snaps.forEach((u, i) => {
      if (!u.exists) return; const d = u.data(), w = Object.values(best)[i];
      winners[d.city] = { uid: w.uid, name: w.name, points: w.n };
      tx.update(refs[i], { rp: FieldValue.increment(POTW_BONUS), potwWins: FieldValue.increment(1), potwLast: wk, ...(d.seasonKey === season ? { seasonRp: FieldValue.increment(POTW_BONUS) } : {}) });
    });
    tx.set(rec, { week: wk, bonus: POTW_BONUS, winners, at: FieldValue.serverTimestamp() });
    return true;
  });
  if (!paid) return null;
  for (const [city, w] of Object.entries(winners)) await notify([w.uid], { type: 'potw', title: `👑 You're Player of the week in ${city.split(',')[0]}!`, body: `You earned ${w.points.toLocaleString()} player points last week. +${POTW_BONUS} bonus points added.`, link: `profile/${w.uid}` });
  return winners;
}
// Proving Ground spots. Keep in step with PG.events in public/app.js (min points and spot limit per event).
const PG_EVENTS = { 'pg-iso': { name: 'Iso Kings', min: 2500, cap: 150 }, 'pg-heist': { name: 'Half-Court Heist', min: 2500, cap: 0 }, 'pg-classic': { name: 'Full-Court Classic', min: 2500, cap: 0 }, 'pg-seven': { name: 'Gridiron Seven', min: 2500, cap: 0 } };
// A player claimed a spot: keep it only if they're a player with enough points and the event isn't full
// (first come, first served by claim time). Otherwise remove it and tell them why. cap 0 = no limit yet.
async function onPgClaim(eid, uid) {
  const ev = PG_EVENTS[eid], ref = db().doc(`pgEntries/${eid}/claims/${uid}`); if (!ev) return ref.delete();
  const u = (await db().doc(`users/${uid}`).get()).data() || {};
  let why = '';
  if ((u.role && u.role !== 'player') || (u.rp || 0) < ev.min) why = `You need ${ev.min.toLocaleString()} player points to get into ${ev.name} free.`;
  else if (ev.cap) {
    const all = await db().collection(`pgEntries/${eid}/claims`).orderBy('at').get();
    const pos = all.docs.findIndex(d => d.id === uid);
    if (pos >= ev.cap) why = `All ${ev.cap} spots in ${ev.name} were taken just before you. We'll let you know if one opens up.`;
  }
  if (!why) return null;
  await ref.delete();
  await notify([uid], { type: 'pg', title: `Couldn't save your spot in ${ev.name}`, body: why, link: '' });
  return why;
}
// Points, win streak and games played that come from one game, for a player's record.
function weeklyStreak(d, earned, won, lost, wk) {
  const streak = won ? (d.streak || 0) + 1 : lost ? 0 : (d.streak || 0);
  const out = { games: (d.games || 0) + 1, streak, bestStreak: Math.max(d.bestStreak || 0, streak) };
  if (!d.weekKey || wk > d.weekKey) Object.assign(out, { weekKey: wk, weekRp: earned }, d.weekKey ? { lastWeekKey: d.weekKey, lastWeekRp: d.weekRp || 0 } : {});
  else if (wk === d.weekKey) out.weekRp = (d.weekRp || 0) + earned;
  else if (wk === d.lastWeekKey) out.lastWeekRp = (d.lastWeekRp || 0) + earned;
  return out;
}
function seasonKey(date) {
  const d = new Date(date.toLocaleString('en-US', { timeZone: TZ })), m = d.getMonth(), y = d.getFullYear();
  if (m === 11) return `${y}-winter`;
  if (m < 2) return `${y - 1}-winter`;
  return `${y}-${m < 5 ? 'spring' : m < 8 ? 'summer' : 'fall'}`;
}
function when(g) { return g.when.toDate().toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: '2-digit' }); }

// Push to every phone/browser a player turned notifications on for. Never throws.
async function pushTo(uids, n) {
  for (const uid of new Set(uids)) {
    try {
      const snap = await db().collection(`users/${uid}/tokens`).get();
      if (snap.empty) continue;
      const res = await getMessaging().sendEachForMulticast({
        tokens: snap.docs.map(d => d.id),
        notification: { title: n.title, body: n.body },
        // The iPhone app opens this link (game, post, chat) when the notification is tapped.
        data: { link: String(n.link || '') },
        apns: { payload: { aps: { sound: 'default' } } },
        webpush: { fcmOptions: { link: `${SITE()}/#${n.link || ''}` }, notification: { icon: '/icon-192.png', badge: '/icon-192.png' } }
      });
      await Promise.all(res.responses.map((r, i) => !r.success && BAD_TOKEN.includes(r.error?.code) ? snap.docs[i].ref.delete() : null));
    } catch (e) { console.warn('push skipped', uid, e.code || e.message) }
  }
}

// Which switch in Settings → Notifications each kind of alert follows (notif.{group} on the user; missing = on).
const ALERT_GROUP = { open: 'games', need: 'games', friendgame: 'friends', series: 'games', center: 'games', full: 'games', join: 'games',
  courts: 'courts', here: 'courts', rank: 'ranks', tier: 'ranks', potw: 'ranks', pgnear: 'ranks', recap: 'ranks', play: 'ranks',
  like: 'feed', likes: 'feed', comment: 'feed', tag: 'feed', share: 'feed', friendreq: 'friends', team: 'teams', tournament: 'teams', bracket: 'teams', signup: 'teams' };
// About your own game soon: these still ring during quiet hours.
const URGENT = new Set(['reminder', 'changed', 'canceled', 'ball', 'weather']);
// "Games near you" alerts (not your own games): at most this many pushes a day each.
const NEARBY = new Set(['open', 'need', 'friendgame', 'center']), NEARBY_MAX = 3;
// Quiet hours: 11:30 PM to 6:30 AM Texas time.
const quietNow = (now = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(now).map(x => [x.type, x.value])); const m = +p.hour * 60 + +p.minute; return m >= 23 * 60 + 30 || m < 6 * 60 + 30 };
const dayKey = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);

// In-app notification (the bell) plus a push message. The bell always gets it; the push follows the player's
// switches (Settings → Notifications), quiet hours (11:30 PM to 6:30 AM Texas time, unless it's about their own game
// soon) and, for games near you, the daily limit. Nearby alerts past the limit are skipped completely.
async function notify(uids, n, { push = true, now = new Date() } = {}) {
  let list = [...new Set(uids)].filter(Boolean);
  if (!list.length) return;
  const group = ALERT_GROUP[n.type], loud = [];
  const docs = list.length ? await db().getAll(...list.map(u => db().doc(`users/${u}`))) : [];
  const day = dayKey(now), keep = [];
  for (const d of docs) {
    const u = d.data() || {}, prefs = u.notif || {};
    let ring = push && !(group && prefs[group] === false) && !(quietNow(now) && prefs.quiet !== false && !URGENT.has(n.type));
    if (NEARBY.has(n.type)) {
      const c = u.alertDay?.k === day ? u.alertDay.n || 0 : 0;
      if (c >= NEARBY_MAX || (group && prefs[group] === false)) continue;
      if (ring) await d.ref.set({ alertDay: { k: day, n: c + 1 } }, { merge: true }).catch(() => { });
    }
    keep.push(d.id); if (ring) loud.push(d.id);
  }
  list = keep; if (!list.length) return;
  for (let i = 0; i < list.length; i += 400) {
    const batch = db().batch();
    list.slice(i, i + 400).forEach(uid => batch.set(db().collection(`users/${uid}/notifications`).doc(), { type: n.type, title: n.title, body: n.body, link: n.item || n.link || '', read: false, at: FieldValue.serverTimestamp() }));
    await batch.commit();
  }
  if (loud.length) await pushTo(loud, n);
}

// Both sides agreed on the score: award points exactly once.
async function awardResult(ref) {
  return db().runTransaction(async tx => {
    const snap = await tx.get(ref), g = snap.data();
    if (!g || g.status !== 'confirmed' || g.awarded) return null;
    const hs = g.report.home, as = g.report.away, { winner, players, earned } = splitResult(g);
    const userRefs = [...g.home, ...g.away].map(u => db().doc(`users/${u}`));
    const teamRefs = ['home', 'away'].map(s => g[s + 'TeamId'] ? db().doc(`teams/${g[s + 'TeamId']}`) : null);
    const users = await Promise.all(userRefs.map(r => tx.get(r)));
    const teams = await Promise.all(teamRefs.map(r => r ? tx.get(r) : null));
    // Season or tournament game: read the league, and for youth games the kids on both rosters.
    const leagueSnap = g.leagueId ? await tx.get(db().doc(`leagues/${g.leagueId}`)) : null;
    const L = leagueSnap?.exists && [g.homeTeamId, g.awayTeamId].every(t => leagueSnap.data().teamIds.includes(t)) ? leagueSnap.data() : null;
    const youth = L?.division === 'youth';
    const kidPts = youth ? Object.entries({ ...(g.report.kids || {}), ...(g.confirmKids || {}) }).filter(([k, v]) => /^[A-Za-z0-9_-]{1,40}$/.test(k) && Number.isInteger(v) && v >= 0 && v <= 999).slice(0, 160) : [];
    const kidSnaps = [];
    for (const [kid] of kidPts) for (const side of ['home', 'away']) kidSnaps.push({ kid, side, snap: await tx.get(db().doc(`teams/${g[side + 'TeamId']}/kids/${kid}`)) });
    const season = seasonKey(g.when.toDate()), wk = weekKey(g.when.toDate());
    const record = side => winner ? { [winner === side ? 'wins' : 'losses']: FieldValue.increment(1) } : {};
    users.forEach(u => {
      const p = players[u.id]; if (!u.exists || !p || youth) return; // coaches don't earn points from youth games
      // Season totals restart when a game lands in a new season.
      const d = u.data(), fresh = d.seasonKey !== season, won = winner === p.side, lost = winner && !won;
      const seasonal = fresh ? { seasonKey: season, seasonRp: p.earned, seasonWins: won ? 1 : 0, seasonLosses: lost ? 1 : 0 }
        : { seasonRp: FieldValue.increment(p.earned), ...(won ? { seasonWins: FieldValue.increment(1) } : {}), ...(lost ? { seasonLosses: FieldValue.increment(1) } : {}) };
      tx.update(u.ref, { rp: FieldValue.increment(p.earned), ...(p.counted ? { scored: FieldValue.increment(p.scored) } : {}), ...record(p.side), ...seasonal, ...weeklyStreak(d, p.earned, won, lost, wk), ...sportStats(d, g.sport, p.earned, won, lost, season) });
    });
    teams.forEach((t, i) => { const side = i === 0 ? 'home' : 'away'; if (t?.exists) tx.update(t.ref, { rp: FieldValue.increment(earned[side]), ...record(side) }) });
    if (L) {
      const inc = n => FieldValue.increment(n), wl = side => winner ? { [winner === side ? 'wins' : 'losses']: inc(1) } : { ties: inc(1) };
      const score = { home: hs, away: as };
      for (const side of ['home', 'away']) {
        const other = side === 'home' ? 'away' : 'home';
        tx.set(db().doc(`leagues/${g.leagueId}/standings/${g[side + 'TeamId']}`), { name: g[side + 'TeamName'] || 'Team', games: inc(1), pf: inc(score[side]), pa: inc(score[other]), ...wl(side) }, { merge: true });
      }
      const statRow = (name, side, scored, counted, extra) => ({ name, teamId: g[side + 'TeamId'], teamName: g[side + 'TeamName'] || '', rp: inc(earnedFor(scored, winner === side)), ...(counted ? { scored: inc(scored) } : {}), games: inc(1), ...(winner ? { [winner === side ? 'wins' : 'losses']: inc(1) } : {}), ...extra });
      if (youth) {
        const done = new Set();
        for (const { kid, side, snap } of kidSnaps) {
          if (done.has(kid) || !snap.exists || snap.data().status !== 'approved') continue;
          done.add(kid);
          const pts = Object.fromEntries(kidPts)[kid];
          tx.set(db().doc(`leagues/${g.leagueId}/stats/kid_${kid}`), statRow(snap.data().name, side, pts, true, { youth: true, parentUid: snap.data().parentUid, jersey: snap.data().jersey || '' }), { merge: true });
        }
      } else {
        users.forEach(u => { const p = players[u.id]; if (u.exists && p) tx.set(db().doc(`leagues/${g.leagueId}/stats/${u.id}`), statRow(u.data().name, p.side, p.scored, p.counted, { youth: false }), { merge: true }) });
      }
    }
    const final = { home: hs, away: as, winner, pts: winner ? WIN_POINTS : 0, earned, players: youth ? {} : Object.fromEntries(Object.entries(players).map(([u, p]) => [u, { scored: p.scored, earned: p.earned }])), ...(youth ? { youth: true } : {}) };
    tx.update(ref, { status: 'final', awarded: true, final, finalAt: FieldValue.serverTimestamp() });
    return { winner, earned, players: youth ? {} : players, youth, league: L?.name || '' };
  });
}

// A new game that names an opponent: tell the challenged player, or the challenged team's captain.
async function onGameCreated(g, ref) {
  if (g.leagueId) return;
  const link = `game/${ref.id}`, body = `${g.format} ${g.sport} at ${g.venue}, ${when(g)}. Open it to accept or decline.`;
  if (g.challengedUid) return notify([g.challengedUid], { type: 'challenge', title: `${g.hostName} challenged you`, body, link });
  if (g.awayTeamId) {
    const t = (await db().doc(`teams/${g.awayTeamId}`).get()).data();
    if (t) await notify([t.captainUid], { type: 'challenge', title: `${g.homeTeamName || g.hostName} challenged ${t.name}`, body, link });
  }
}

async function onGameUpdated(before, after, ref) {
  const g = after, link = `game/${ref.id}`, title = `${g.format} at ${g.venue}`;
  const labels = { home: await sideLabel(g, 'home'), away: await sideLabel(g, 'away') }, sideName = (_, side) => labels[side];
  const joined = (g.players || []).filter(u => !(before.players || []).includes(u) && u !== g.hostUid);
  for (const u of joined) await notify([g.hostUid], { type: 'join', title: `${await nameOf(u)} joined your game`, body: `${title}, ${when(g)}. ${g.players.length} in so far.`, link });

  if (before.status === 'open' && g.status === 'declined') {
    await notify([g.hostUid], { type: 'challenge', title: `${await nameOf(g.responseBy)} declined your challenge`, body: `${title}, ${when(g)}. Try another time or challenge someone else.`, link });
  }
  if (before.status !== 'reported' && g.status === 'reported') {
    const r = g.report, other = r.side === 'home' ? g.away : g.home;
    await notify(other, { type: 'confirm', title: 'Confirm the final score', body: `${await nameOf(r.by)} reported ${sideName(g, 'home')} ${r.home}, ${sideName(g, 'away')} ${r.away}. Confirm it or dispute it.`, link });
  }
  if (before.status === 'reported' && g.status === 'disputed') {
    await notify(g.players, { type: 'disputed', title: 'Score disputed', body: `${await nameOf(g.responseBy)} disputed the score for ${title}. Talk it out, then report it again.`, link });
  }
  if (before.status !== 'confirmed' && g.status === 'confirmed') {
    const res = await awardResult(ref);
    if (res) {
      const score = `${g.report.home}–${g.report.away}`;
      if (res.youth) await notify(g.players, { type: 'final', title: `Final: ${score}`, body: `${res.winner ? sideName(g, res.winner) + ' won.' : 'A draw.'} ${res.league} standings and kid stats are updated.`, link });
      for (const [u, p] of Object.entries(res.players)) {
        const head = res.winner ? `${sideName(g, res.winner)} won ${score}.` : `A ${score} draw.`;
        await notify([u], { type: 'final', title: `Final: ${score}`, body: `${head} You earned ${p.earned} player points (${res.winner === p.side ? `${WIN_POINTS} for the win + ` : ''}${p.scored} you scored).`, link });
      }
    }
  }
}

// Seasons and tournaments
async function onLeagueEntry(lid, teamId, e) {
  const l = await db().doc(`leagues/${lid}`).get(); if (!l.exists) return;
  await notify([l.data().organizerUid], { type: 'team', title: `${e.teamName} wants to enter ${l.data().name}`, body: `${e.captainName} asked. Open the ${l.data().type} to approve.`, link: `league/${lid}` });
}
// Everyone in a season or tournament (organizer + every player on its teams), for its group chat.
async function syncLeaguePlayers(lid, league) {
  const l = league || (await db().doc(`leagues/${lid}`).get()).data(); if (!l) return;
  const teams = await Promise.all((l.teamIds || []).map(t => db().doc(`teams/${t}`).get()));
  const players = [...new Set([l.organizerUid, ...teams.flatMap(t => t.exists ? t.data().members || [] : [])])].filter(Boolean).sort();
  if (JSON.stringify(players) !== JSON.stringify([...(l.players || [])].sort())) await db().doc(`leagues/${lid}`).update({ players });
}
async function onTeamUpdated(tid, before, after) {
  if (JSON.stringify(before.members || []) === JSON.stringify(after.members || [])) return;
  const q = await db().collection('leagues').where('teamIds', 'array-contains', tid).get();
  for (const d of q.docs) await syncLeaguePlayers(d.id, d.data());
}
async function onLeagueMessage(lid, m) {
  const l = (await db().doc(`leagues/${lid}`).get()).data(); if (!l) return;
  const to = [...new Set([...(l.players || []), ...(l.staff || [])])].filter(u => u !== m.uid);
  const muted = await Promise.all(to.map(async u => ((await db().doc(`users/${u}`).get()).data()?.mutedChats || []).includes(lid)));
  await pushTo(to.filter((u, i) => !muted[i]), { title: l.name, body: `${m.name}: ${m.text ? m.text.slice(0, 120) : '📷 Photo'}`, link: `tour/${lid}` });
}
async function onTeamInboxMessage(cid, m) {
  const c = (await db().doc(`teamInbox/${cid}`).get()).data(); if (!c) return;
  const team = (await db().doc(`teams/${c.teamId}`).get()).data(); if (!team) return;
  const to = m.uid === c.uid ? team.captainUid : c.uid;
  if (((await db().doc(`users/${to}`).get()).data()?.mutedChats || []).includes(cid)) return;
  await pushTo([to], { title: m.uid === c.uid ? `${c.name} → ${team.name}` : team.name, body: m.text ? m.text.slice(0, 140) : '📷 Sent a photo', link: `tin/${cid}` });
}

async function onLeagueUpdated(lid, before, after) {
  if (JSON.stringify(before.teamIds || []) !== JSON.stringify(after.teamIds || []) || !after.players) await syncLeaguePlayers(lid, after);
  const added = (after.teamIds || []).filter(t => !(before.teamIds || []).includes(t));
  for (const t of added) {
    const team = await db().doc(`teams/${t}`).get(); if (!team.exists) continue;
    await notify(team.data().members, { type: 'team', title: `${team.data().name} is in ${after.name}`, body: `The organizer approved your team. Check the schedule and standings.`, link: `league/${lid}` });
  }
}
async function onKidAdded(tid, kidId, k) {
  const t = await db().doc(`teams/${tid}`).get(); if (!t.exists) return;
  await notify([t.data().captainUid], { type: 'team', title: `${k.parentName} added ${k.name} to ${t.data().name}`, body: 'Open the team to approve the player.', link: `team/${tid}` });
}

async function onDirectMessage(cid, m) {
  const [a, b] = cid.split('_'), to = m.uid === a ? b : a;
  if ((await db().doc(`users/${to}/blocked/${m.uid}`).get()).exists) return;
  // Muted chats don't send phone alerts.
  if (((await db().doc(`users/${to}`).get()).data()?.mutedChats || []).includes(cid)) return;
  await pushTo([to], { title: await nameOf(m.uid), body: m.text ? m.text.slice(0, 140) : m.video ? '🎥 Sent a video' : '📷 Sent a photo', link: `chat/${m.uid}` });
}

async function onTeamMessage(tid, m) {
  const t = await db().doc(`teams/${tid}`).get();
  if (!t.exists) return;
  await pushTo(t.data().members.filter(u => u !== m.uid), { title: t.data().name, body: `${m.name}: ${m.text.slice(0, 120)}`, link: `team/${tid}` });
}

async function onTeamRequest(tid, uid, r) {
  const t = await db().doc(`teams/${tid}`).get();
  if (!t.exists) return;
  await notify([t.data().captainUid], { type: 'team', title: `${r.name} wants to join ${t.data().name}`, body: 'Open the team to approve or decline.', link: `team/${tid}` });
}

// Three different people reporting the same post hides it until you review it.
// Posts, places and place photos reported by 3 different people are hidden until you review them.
async function onReport(r) {
  const path = { post: `posts/${r.targetId}`, place: `places/${r.targetId}`, photo: `places/${String(r.targetId).split('/')[0]}/photos/${String(r.targetId).split('/')[1]}` }[r.targetType];
  if (!path || (r.targetType === 'photo' && !/^[^/]+\/[^/]+$/.test(r.targetId))) return;
  const q = await db().collection('reports').where('targetType', '==', r.targetType).where('targetId', '==', r.targetId).get();
  if (new Set(q.docs.map(d => d.data().by)).size >= 3) await db().doc(path).update({ hidden: true }).catch(() => { });
}

// Runs every 15 minutes: remind players about games starting in about an hour.
async function sendReminders(now = new Date()) {
  const from = Timestamp.fromMillis(now.getTime() + 45 * 60e3), to = Timestamp.fromMillis(now.getTime() + 75 * 60e3);
  const q = await db().collection('games').where('when', '>=', from).where('when', '<=', to).get();
  let sent = 0;
  for (const d of q.docs) {
    const g = d.data();
    if (g.reminded || g.status !== 'open') continue;
    await d.ref.update({ reminded: true });
    await notify(g.players, { type: 'reminder', title: 'Game in about an hour', body: `${g.format} ${g.sport} at ${g.venue}, ${when(g)}.`, link: `game/${d.id}` });
    sent++;
  }
  return sent;
}

// ───────── Friends, likes, comments, tags, tournaments ─────────
// Phone alerts open the right place: friend requests, likes, comments and tags open the notifications
// (link), and tapping the item there opens the post or profile (item).
async function onFollowCreated(uid, other) {
  if (uid === other || (await db().doc(`users/${other}/blocked/${uid}`).get()).exists) return;
  const name = await nameOf(uid), back = (await db().doc(`users/${other}/following/${uid}`).get()).exists;
  if (back) return notify([other], { type: 'friend', title: `${name} accepted your friend request`, body: 'You’re friends now. Challenge them to a game.', link: 'notifications', item: `profile/${uid}` });
  return notify([other], { type: 'friendreq', title: `${name} sent you a friend request`, body: 'Open your notifications to accept.', link: 'notifications' });
}
async function onPostCreated(pid, p) {
  const tags = (p.tags || []).filter(u => u !== p.uid).slice(0, 10);
  if (tags.length) await notify(tags, { type: 'tag', title: `${p.name} tagged you in a post`, body: (p.caption || '').slice(0, 120), link: 'notifications', item: `post/${pid}` });
  // Someone shared your post to their profile.
  if (p.shareOf && p.sharedUid && p.sharedUid !== p.uid) await notify([p.sharedUid], { type: 'share', title: `${p.name} shared your post`, body: (p.caption || '').slice(0, 120), link: 'notifications', item: `post/${pid}` });
}
async function onPostUpdated(pid, before, after) {
  const was = new Set(before.likedBy || []), added = (after.likedBy || []).filter(u => !was.has(u) && u !== after.uid);
  for (const u of added.slice(0, 5)) await notify([after.uid], { type: 'like', title: `${await nameOf(u)} liked your post`, body: (after.caption || '').slice(0, 120), link: 'notifications', item: `post/${pid}` });
}
async function onComment(pid, c) {
  const post = (await db().doc(`posts/${pid}`).get()).data(); if (!post) return;
  // The comment count shown next to Comment on the post.
  await db().doc(`posts/${pid}`).update({ comments: FieldValue.increment(1) }).catch(() => { });
  const body = c.text ? c.text.slice(0, 140) : '📷 Photo', item = `comments/${pid}`;
  if (post.uid !== c.uid) await notify([post.uid], { type: 'comment', title: `${c.name} commented on your post`, body, link: 'notifications', item });
  if (c.parentId) {
    const parent = (await db().doc(`posts/${pid}/comments/${c.parentId}`).get()).data();
    if (parent && parent.uid !== c.uid && parent.uid !== post.uid) await notify([parent.uid], { type: 'comment', title: `${c.name} replied to your comment`, body, link: 'notifications', item });
  }
}
// A comment was deleted: one less on the post's count (never below 0).
async function onCommentDeleted(pid) {
  const ref = db().doc(`posts/${pid}`);
  await db().runTransaction(async tx => { const p = await tx.get(ref); if (p.exists) tx.update(ref, { comments: Math.max(0, (p.data().comments || 1) - 1) }) }).catch(() => { });
}
// One time, after this update: counts the comments already on recent posts (the last 90 days).
async function backfillCommentCounts() {
  const flag = db().doc('config/migrations');
  if ((await flag.get()).data()?.commentCounts) return 0;
  const since = new Date(Date.now() - 90 * 864e5), posts = await db().collection('posts').where('createdAt', '>=', since).get();
  let n = 0;
  for (const p of posts.docs) { const c = (await p.ref.collection('comments').count().get()).data().count; await p.ref.update({ comments: c }); n++ }
  await flag.set({ commentCounts: true }, { merge: true });
  return n;
}
// A new tournament: everyone in that city hears about it (up to 500 players).
// A league line for alerts: "Tuesdays 6–9 PM · starts Feb 16 · $250 per team".
const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
function hm12(t) { const [h, m] = String(t || '').split(':').map(Number); if (!Number.isFinite(h)) return ''; return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}` }
function leagueLine(l) {
  const i = l.info || {}, parts = [];
  if ((i.days || []).length) parts.push(i.days.map(d => DAYS[d]).join(' & ') + (i.from ? ` ${hm12(i.from)}${i.to ? '–' + hm12(i.to) : ''}` : ''));
  if (l.start) parts.push('starts ' + l.start.toDate().toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }));
  parts.push(l.entryFee > 0 ? `$${l.entryFee} per team` : 'free to enter');
  return parts.join(' · ');
}
// New adult league (season) or tournament: tell players in the city who play that sport.
async function onLeagueCreated(lid, l) {
  if (l.type !== 'tournament' && l.division !== 'adult') return;
  const q = await db().collection('users').where('city', '==', l.city).limit(500).get();
  const to = q.docs.filter(d => { const sp = d.data().sports; return !Array.isArray(sp) || !sp.length || sp.includes(l.sport) }).map(d => d.id).filter(u => u !== l.organizerUid);
  const what = l.type === 'tournament' ? 'tournament' : 'league', em = l.sport === 'Flag football' ? '🏈' : '🏀';
  await notify(to, { type: 'tournament', title: `${em} New ${l.format} ${what} in ${String(l.city).split(',')[0]}: ${l.name}`, body: `${leagueLine(l)}.${l.info?.agents ? ' Teams and free agents welcome.' : ''} Tap to sign up.`, link: `league/${lid}` });
}

// ───────── Invites and payments ─────────
// Someone who signs up with an invite code is listed under the inviter right away, but only counts once
// they start a paid plan (player or scout). At 10 paid sign-ups the inviter gets 6 months free (added on
// top of any time they already have). Once only.
// Payments: every paid plan is a document in payments/{id} { uid, days (or until), source }. App Store
// purchases will add these automatically; until then the owner can add one in the Firebase console to give
// someone paid time. Free time from invites is not a payment, so it never counts as an invite.
const INVITE_GOAL = 10, INVITE_FREE_DAYS = 182;
async function inviterOf(uid, u) {
  const code = String(u?.invitedBy || '');
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  const c = (await db().doc(`inviteCodes/${code}`).get()).data();
  return c && c.uid !== uid ? c.uid : null;
}
async function onUserCreated(uid, u) {
  const inviter = await inviterOf(uid, u); if (!inviter) return;
  await db().doc(`users/${inviter}/invited/${uid}`).set({ name: u.name || '', role: u.role || 'player', paid: false, at: FieldValue.serverTimestamp() });
  await notify([inviter], { type: 'friend', title: `${u.name || 'Someone'} signed up with your invite`, body: `They count toward your ${INVITE_GOAL} once they start a paid plan.`, link: 'notifications', item: `profile/${uid}` });
}
async function onPayment(pid, pay) {
  const uid = pay?.uid; if (!uid || pay.done) return;
  const ref = db().doc(`users/${uid}`), u = (await ref.get()).data(); if (!u) return;
  const base = Math.max(Date.now(), u.paidUntil ? u.paidUntil.toMillis() : 0);
  const until = pay.until?.toMillis ? pay.until.toMillis() : base + (Number(pay.days) || 7) * 864e5;
  await ref.update({ paidUntil: Timestamp.fromMillis(Math.max(until, u.paidUntil ? u.paidUntil.toMillis() : 0)), paidSource: pay.source || 'owner' });
  await db().doc(`payments/${pid}`).update({ done: true, at: FieldValue.serverTimestamp() });
  // First paid plan from someone you invited: it counts.
  const inviter = await inviterOf(uid, u); if (!inviter) return;
  const inv = db().doc(`users/${inviter}/invited/${uid}`), d = (await inv.get()).data();
  if (d?.paid) return;
  await inv.set({ name: u.name || '', role: u.role || 'player', paid: true, paidAt: FieldValue.serverTimestamp() }, { merge: true });
  const paid = (await db().collection(`users/${inviter}/invited`).where('paid', '==', true).get()).size;
  const iref = db().doc(`users/${inviter}`); let rewarded = false;
  await db().runTransaction(async tx => {
    const me = (await tx.get(iref)).data(); if (!me) return;
    const upd = { invites: paid };
    if (paid >= INVITE_GOAL && !me.inviteRewarded) {
      const b = Math.max(Date.now(), me.paidUntil ? me.paidUntil.toMillis() : 0);
      Object.assign(upd, { inviteRewarded: true, paidUntil: Timestamp.fromMillis(b + INVITE_FREE_DAYS * 864e5), paidSource: 'invite' }); rewarded = true;
    }
    tx.update(iref, upd);
  });
  if (rewarded) return notify([inviter], { type: 'friend', title: 'You unlocked 6 months free!', body: `${INVITE_GOAL} people you invited started a paid plan. Enjoy NextMatch on us.`, link: 'notifications' });
  return notify([inviter], { type: 'friend', title: `${u.name || 'Someone you invited'} started a paid plan`, body: `${Math.min(paid, INVITE_GOAL)} of ${INVITE_GOAL}. Get to ${INVITE_GOAL} for 6 months free.`, link: 'notifications', item: `profile/${uid}` });
}

// ───────── Delete account ─────────
// Removes a player's profile and what belongs to them: their user document (with notifications, friends
// list, tokens, watch list), cover photo, posts, invite codes, friend requests pointing at them, and
// upcoming games they host. Teams they captain go to the next member (or are removed if they're alone);
// on other teams they're taken off the roster. Finished games and messages stay, so other players'
// records and chats aren't broken; their name there shows as it was.
async function deleteAccountData(uid) {
  const d = db(), now = Date.now();
  const del = async q => { const r = await q.get(); await Promise.all(r.docs.map(x => d.recursiveDelete(x.ref))) };
  await del(d.collection('posts').where('uid', '==', uid));
  await del(d.collection('inviteCodes').where('uid', '==', uid));
  await del(d.collectionGroup('following').where('to', '==', uid));
  const games = await d.collection('games').where('hostUid', '==', uid).get();
  await Promise.all(games.docs.filter(g => g.data().status === 'open' && g.data().when?.toMillis() > now && !g.data().leagueId).map(g => g.ref.delete()));
  const teams = await d.collection('teams').where('members', 'array-contains', uid).get();
  for (const t of teams.docs) {
    const rest = (t.data().members || []).filter(u => u !== uid);
    if (!rest.length) await d.recursiveDelete(t.ref);
    else await t.ref.update({ members: rest, ...(t.data().captainUid === uid ? { captainUid: rest[0] } : {}) });
  }
  await d.doc(`covers/${uid}`).delete().catch(() => { });
  await d.recursiveDelete(d.doc(`users/${uid}`));
}

module.exports = { leagueLine, onPgClaim, PG_EVENTS, awardPlayerOfWeek, POTW_BONUS, deleteAccountData, onUserCreated, onPayment, INVITE_GOAL, onFollowCreated, onPostCreated, onPostUpdated, onComment, onCommentDeleted, backfillCommentCounts, onLeagueCreated, syncLeaguePlayers, onTeamUpdated, onLeagueMessage, onTeamInboxMessage, onGameCreated, onLeagueEntry, onLeagueUpdated, onKidAdded, WIN_POINTS, earnedFor, splitResult, seasonKey, weekKey, weeklyStreak, sportStats, backfillSportStats, awardResult, onGameUpdated, onDirectMessage, onTeamMessage, onTeamRequest, onReport, sendReminders, notify, quietNow, dayKey, nameOf, when };
