// More notifications: games near you, friends playing, changes to your games, courts, rankings, weekly recap.
// Every one goes through lib.notify, which follows the player's switches (Settings → Notifications), quiet
// hours (11:30 PM to 6:30 AM Texas time) and the limit of 3 "games near you" alerts a day.
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const lib = require('./lib');

const db = () => getFirestore();
const TZ = 'America/Chicago';
const H = 36e5;
const size = g => parseInt(g.format) || 0;
const spotsLeft = g => Math.max(0, size(g) * 2 - (g.players || []).length);
const TIERS = [['Rookie', 0], ['Contender', 1000], ['Starter', 2500], ['All-City', 5000], ['Legend', 10000]];
const PG_MIN = Math.min(...Object.values(lib.PG_EVENTS).map(e => e.min));
const cityShort = c => String(c || '').split(',')[0];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const texas = (now = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', hour: 'numeric', weekday: 'short' }).formatToParts(now).map(x => [x.type, x.value]));
  return { h: +p.hour, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
};

// Players in a city who play this sport (or haven't picked sports).
async function cityPlayers(city, sport, limit = 500) {
  if (!city) return [];
  const q = await db().collection('users').where('city', '==', city).limit(limit).get();
  return q.docs.filter(d => { const sp = d.data().sports; return !sport || !Array.isArray(sp) || !sp.length || sp.includes(sport) }).map(d => d.id);
}
// Friends = both added each other.
async function friendsOf(uid) {
  const [mine, back] = await Promise.all([db().collection(`users/${uid}/following`).get(), db().collectionGroup('following').where('to', '==', uid).limit(500).get()]);
  const added = new Set(mine.docs.map(d => d.id));
  return back.docs.map(d => d.ref.parent.parent.id).filter(u => added.has(u));
}
const gameLine = g => `${g.format} ${g.sport.toLowerCase()} at ${g.venue}, ${lib.when(g)}`;

// ── A new open game: city players, the host's friends, the team, the rec center's followers. ──
async function onGameCreated(id, g) {
  if (!g || g.leagueId || g.challengedUid || g.awayTeamId || g.status !== 'open' || !g.when) return;
  if (g.when.toMillis() < Date.now()) return;
  const link = `game/${id}`, left = spotsLeft(g), skip = new Set([g.hostUid, ...(g.players || [])]), sent = new Set(skip);
  const send = async (uids, n) => { const to = uids.filter(u => !sent.has(u)); to.forEach(u => sent.add(u)); if (to.length) await lib.notify(to, { ...n, link }) };
  if (g.homeTeamId) { const t = (await db().doc(`teams/${g.homeTeamId}`).get()).data(); if (t) await send(t.members || [], { type: 'team', title: `${t.name} posted a game`, body: `${gameLine(g)}. Tap to join your team.` }) }
  if (g.hostUid) await send(await friendsOf(g.hostUid), { type: 'friendgame', title: `${g.hostName || 'Your friend'} posted a game`, body: `${gameLine(g)}. ${plural(left, 'spot')} open.` });
  if (g.centerId) { const f = await db().collection(`centers/${g.centerId}/fans`).limit(500).get(); await send(f.docs.map(d => d.id), { type: 'center', title: `${g.centerName || 'A rec center you follow'} posted a game`, body: `${gameLine(g)}. ${plural(left, 'spot')} open.` }) }
  await send(await cityPlayers(g.city, g.sport), { type: 'open', title: `🏀 New ${g.format} game in ${cityShort(g.city)}`.replace('🏀', g.sport === 'Flag football' ? '🏈' : '🏀'), body: `${g.venue}, ${lib.when(g)}. ${plural(left, 'spot')} open. Tap to join.` });
}

// ── Changes to a game: new time/place/rules, a friend joined, the game filled up. ──
async function onGameUpdated(id, before, g) {
  if (!before || !g) return;
  const link = `game/${id}`;
  const moved = (before.when?.toMillis?.() !== g.when?.toMillis?.()) || before.venue !== g.venue || before.mode !== g.mode || JSON.stringify(before.custom || null) !== JSON.stringify(g.custom || null);
  if (moved && g.status === 'open') {
    const what = before.when?.toMillis?.() !== g.when?.toMillis?.() ? `New time: ${lib.when(g)}.` : before.venue !== g.venue ? `New place: ${g.venue}.` : 'The rules changed. Check them before you play.';
    await lib.notify((g.players || []).filter(u => u !== g.hostUid), { type: 'changed', title: `Your ${g.format} game changed`, body: `${what} ${g.format} ${g.sport.toLowerCase()} at ${g.venue}.`, link });
  }
  const joined = (g.players || []).filter(u => !(before.players || []).includes(u));
  if (joined.length && g.status === 'open' && spotsLeft(g) > 0 && !g.leagueId && g.when?.toMillis?.() > Date.now()) {
    for (const u of joined.slice(0, 3)) {
      const name = await lib.nameOf(u), fr = (await friendsOf(u)).filter(f => !(g.players || []).includes(f));
      if (fr.length) await lib.notify(fr, { type: 'friendgame', title: `${name} is playing ${g.format} ${lib.when(g).split(' ')[0]}`, body: `${g.venue}, ${lib.when(g)}. ${plural(spotsLeft(g), 'spot')} left. Join them.`, link });
    }
  }
  if (spotsLeft(before) > 0 && spotsLeft(g) === 0 && g.status === 'open') {
    await lib.notify(g.players || [], { type: 'full', title: 'Your game is full', body: `${gameLine(g)}. Everyone's in. See you there.`, link });
  }
}

// ── Open runs and open gyms: tell the city (same as a new open game), and the people going when it changes. ──
const feeLine = r => r.fee > 0 ? `$${r.fee} to get in` : 'Free';
const runName = r => r.title || (r.kind === 'gym' ? 'Open gym' : 'Open run');
async function onRunCreated(id, r) {
  if (!r || !r.when || r.when.toMillis() < Date.now()) return;
  const link = `run/${id}`, sent = new Set([r.hostUid]);
  const send = async (uids, n) => { const to = uids.filter(u => !sent.has(u)); to.forEach(u => sent.add(u)); if (to.length) await lib.notify(to, { ...n, link }) };
  const line = `${r.venue}, ${lib.when(r)}. ${feeLine(r)}.`;
  if (r.hostUid) await send(await friendsOf(r.hostUid), { type: 'friendgame', title: `${r.hostName || 'Your friend'} posted an ${runName(r).toLowerCase()}`, body: line });
  if (r.centerId) { const f = await db().collection(`centers/${r.centerId}/fans`).limit(500).get(); await send(f.docs.map(d => d.id), { type: 'center', title: `${r.centerName || 'A rec center you follow'}: ${runName(r)}`, body: line }) }
  await send(await cityPlayers(r.city, r.sport), { type: 'open', title: `${r.sport === 'Flag football' ? '🏈' : '🏀'} ${runName(r)} in ${cityShort(r.city)}`, body: `${line} Tap to see details.` });
}
async function onRunUpdated(id, before, r) {
  if (!before || !r) return;
  const going = (r.going || []).filter(u => u !== r.hostUid);
  const moved = before.when?.toMillis?.() !== r.when?.toMillis?.() || before.venue !== r.venue || before.fee !== r.fee;
  if (moved && going.length && r.when?.toMillis?.() > Date.now()) {
    const what = before.when?.toMillis?.() !== r.when?.toMillis?.() ? `New time: ${lib.when(r)}.` : before.venue !== r.venue ? `New place: ${r.venue}.` : `New price: ${feeLine(r)}.`;
    await lib.notify(going, { type: 'changed', title: `${runName(r)} changed`, body: `${what} ${r.venue}.`, link: `run/${id}` });
  }
}
async function onRunDeleted(id, r) {
  if (!r || !r.when || r.when.toMillis() < Date.now()) return;
  const going = (r.going || []).filter(u => u !== r.hostUid);
  if (going.length) await lib.notify(going, { type: 'canceled', title: `${runName(r)} canceled`, body: `${r.hostName || 'The organizer'} canceled ${runName(r).toLowerCase()} at ${r.venue}, ${lib.when(r)}.`, link: 'play' });
}

// ── A game was deleted (canceled) before it started. ──
async function onGameDeleted(id, g) {
  if (!g || !g.when || g.when.toMillis() < Date.now() || ['final', 'confirmed'].includes(g.status)) return;
  await lib.notify((g.players || []).filter(u => u !== g.hostUid), { type: 'canceled', title: 'Game canceled', body: `${g.hostName || 'The host'} canceled the ${gameLine(g)}.`, link: 'today' });
}

// ── A weekly game posted its next game: tell the people who played the last ones. ──
async function onSeriesPosted(sid, gid, g) {
  const q = await db().collection('games').where('seriesId', '==', sid).limit(20).get();
  const past = q.docs.filter(d => d.id !== gid).sort((a, b) => b.data().when.toMillis() - a.data().when.toMillis()).slice(0, 3);
  const to = [...new Set(past.flatMap(d => d.data().players || []))].filter(u => u !== g.hostUid);
  if (to.length) await lib.notify(to, { type: 'series', title: `Next week's game is up`, body: `${gameLine(g)}. You played the last one. Save your spot.`, link: `game/${gid}` });
}

// ── Courts: a new court in your city; players checked in at a court you starred. ──
async function onPlaceCreated(pid, p) {
  if (!p || p.addedBy === 'nextmatch' || !p.city) return;
  const to = (await cityPlayers(p.city, null)).filter(u => u !== p.addedBy);
  await lib.notify(to, { type: 'courts', title: `New ${/flag|football|field/i.test((p.sports || []).join(' ') + ' ' + (p.kind || '')) && !/basket/i.test((p.sports || []).join(' ')) ? 'field' : 'court'} in ${cityShort(p.city)}`, body: `${p.name} was added to the map.`, link: `place/${pid}` });
}
async function onCheckIn(pid, uid) {
  const ref = db().doc(`places/${pid}`), p = (await ref.get()).data(); if (!p) return;
  const here = await ref.collection('here').where('at', '>=', Timestamp.fromMillis(Date.now() - 3 * H)).get();
  if (here.size < 4 || (p.hereAlertAt?.toMillis?.() || 0) > Date.now() - 3 * H) return;
  await ref.update({ hereAlertAt: FieldValue.serverTimestamp() });
  const fans = await db().collection('users').where('favPlaces', 'array-contains', pid).limit(300).get(), at = new Set(here.docs.map(d => d.id));
  await lib.notify(fans.docs.map(d => d.id).filter(u => !at.has(u)), { type: 'here', title: `${here.size} players at ${p.name} now`, body: 'Head over and get a run in.', link: `place/${pid}` });
}

// ── Posts: like milestones. ──
async function onPostLikes(pid, before, after) {
  const a = (before.likedBy || []).length, b = (after.likedBy || []).length, hit = [10, 25, 50, 100, 250, 500].find(m => a < m && b >= m);
  if (hit) await lib.notify([after.uid], { type: 'likes', title: `🔥 Your post hit ${hit} likes`, body: (after.caption || 'People love your post.').slice(0, 120), link: 'notifications', item: `post/${pid}` });
}

// ── Tournaments and seasons: bracket or schedule is out. ──
async function onLeagueUpdated(lid, before, l) {
  const players = l.players || [], link = `league/${lid}`;
  if (!before.bracketAt && l.bracketAt) await lib.notify(players, { type: 'bracket', title: `The ${l.name} bracket is out`, body: 'See who you play first.', link });
  if (!before.schedule && l.schedule) await lib.notify(players, { type: 'bracket', title: `The ${l.name} schedule is out`, body: 'See your games for the season.', link });
  // The organizer tapped "Tell players there are spots open" (the rules allow it once every 3 days).
  const at = l.info?.spotsAt?.toMillis?.(), was = before.info?.spotsAt?.toMillis?.();
  if (at && at !== was && l.start?.toMillis?.() > Date.now() - 14 * 864e5) {
    const left = l.maxTeams ? l.maxTeams - (l.teamIds || []).length : 0;
    const need = left > 0 ? `needs ${plural(left, 'more team')}` : 'has spots open';
    await lib.notify((await cityPlayers(l.city, l.sport)).filter(u => u !== l.organizerUid && !(l.players || []).includes(u)), { type: 'signup', title: `${l.name} ${need}`, body: `${lib.leagueLine(l)}.${l.info?.agents ? ' No team? Sign up as a free agent.' : ''}`, link });
  }
}

// ── The 15-minute job. Each alert is sent once (a flag on the game, league or config/alerts). ──
async function weatherAt(g) {
  if (typeof g.venueLat !== 'number' || typeof g.venueLng !== 'number') return null;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${g.venueLat}&longitude=${g.venueLng}&hourly=temperature_2m,precipitation_probability&temperature_unit=fahrenheit&timezone=UTC&forecast_days=3`);
    const j = await r.json(), t = g.when.toDate().toISOString().slice(0, 13) + ':00', i = j.hourly?.time?.indexOf(t);
    return i >= 0 ? { temp: j.hourly.temperature_2m[i], rain: j.hourly.precipitation_probability[i] } : null;
  } catch { return null }
}
async function gameJobs(now) {
  const t = now.getTime();
  // Games starting in 1 to 3 hours that still need players.
  const soon = await db().collection('games').where('when', '>=', Timestamp.fromMillis(t + H)).where('when', '<=', Timestamp.fromMillis(t + 3 * H)).get();
  for (const d of soon.docs) {
    const g = d.data(); if (g.needAlert || g.status !== 'open' || g.leagueId || g.challengedUid || !(g.players || []).length || !spotsLeft(g)) continue;
    await d.ref.update({ needAlert: true });
    const left = spotsLeft(g), have = new Set(g.players);
    await lib.notify((await cityPlayers(g.city, g.sport)).filter(u => !have.has(u)), { type: 'need', title: left === 1 ? `1 spot left: ${g.format} at ${g.venue}` : `${g.venue} needs ${left} more players`, body: `${g.format} ${g.sport.toLowerCase()}, ${lib.when(g)}. Tap to join.`, link: `game/${d.id}` });
  }
  // The day before: no game ball yet, and the weather.
  const tmr = await db().collection('games').where('when', '>=', Timestamp.fromMillis(t + 20 * H)).where('when', '<=', Timestamp.fromMillis(t + 28 * H)).get();
  for (const d of tmr.docs) {
    const g = d.data(); if (g.dayAlert || g.status !== 'open' || !(g.players || []).length) continue;
    await d.ref.update({ dayAlert: true });
    if (!(g.balls || []).length) await lib.notify(g.players, { type: 'ball', title: 'No game ball yet for tomorrow', body: `${gameLine(g)}. Can you bring one? Tap to say you will.`, link: `game/${d.id}` });
    const w = await weatherAt(g);
    if (w && (w.rain >= 60 || w.temp >= 100)) await lib.notify(g.players, { type: 'weather', title: w.rain >= 60 ? `Rain likely for tomorrow's game (${Math.round(w.rain)}%)` : `Hot one tomorrow: ${Math.round(w.temp)}°F`, body: `${gameLine(g)}. ${w.rain >= 60 ? 'Check with your group before you head out.' : 'Bring extra water.'}`, link: `game/${d.id}` });
  }
  // Organizer-run games 2 hours after the start with no score yet.
  const done = await db().collection('games').where('when', '>=', Timestamp.fromMillis(t - 26 * H)).where('when', '<=', Timestamp.fromMillis(t - 2 * H)).get();
  for (const d of done.docs) {
    const g = d.data(); if (!g.organized || g.scoreAlert || g.status !== 'open') continue;
    await d.ref.update({ scoreAlert: true });
    await lib.notify([g.hostUid], { type: 'join', title: 'Enter the final score', body: `${gameLine(g)}. Enter the score so players get their points.`, link: `game/${d.id}` });
  }
  // Tournaments starting in 2 days with room left: last call for teams in that city.
  const ls = await db().collection('leagues').where('start', '>=', Timestamp.fromMillis(t + 36 * H)).where('start', '<=', Timestamp.fromMillis(t + 60 * H)).get();
  for (const d of ls.docs) {
    const l = d.data(); if ((l.type !== 'tournament' && l.division !== 'adult') || l.closeAlert || (l.maxTeams && (l.teamIds || []).length >= l.maxTeams)) continue;
    await d.ref.update({ closeAlert: true });
    const left = l.maxTeams ? l.maxTeams - (l.teamIds || []).length : 0;
    await lib.notify((await cityPlayers(l.city, l.sport)).filter(u => u !== l.organizerUid && !(l.players || []).includes(u)), { type: 'signup', title: `Last call: ${l.name}`, body: `It starts in 2 days${left > 0 ? ` and still needs ${plural(left, 'team')}` : ''}. Sign your team up${l.info?.agents ? ' or join as a free agent' : ''} before it fills.`, link: `league/${d.id}` });
  }
}

// Once a day: city rankings (moved up, someone passed you), close to a title, close to a golden ticket.
async function rankJobs(now) {
  const users = await db().collection('users').where('rp', '>', 0).limit(5000).get(), byCity = {};
  users.docs.forEach(d => (byCity[d.data().city] ||= []).push(d));
  for (const [city, list] of Object.entries(byCity)) {
    list.sort((a, b) => (b.data().rp || 0) - (a.data().rp || 0));
    const was = Object.fromEntries(list.map(d => [d.id, d.data().cityRank || 0]));
    for (let i = 0; i < list.length; i++) {
      const d = list[i], u = d.data(), rank = i + 1, old = was[d.id], up = {};
      if (old !== rank) up.cityRank = rank;
      if (old && rank < old && rank <= 50) await lib.notify([d.id], { type: 'rank', title: `You're #${rank} in ${cityShort(city)} now`, body: `Up ${old - rank} from #${old}. Keep it going.`, link: 'rankings' }, { now });
      if (old && rank > old && rank <= 25) {
        const by = list.slice(0, i).find(x => (was[x.id] || 1e9) > old);
        await lib.notify([d.id], { type: 'rank', title: `${by ? by.data().name : 'Someone'} passed you in ${cityShort(city)}`, body: `You're #${rank} now. Get a game in to take your spot back.`, link: 'rankings' }, { now });
      }
      const next = TIERS.find(([, min]) => min > (u.rp || 0));
      if (next && next[1] - u.rp <= Math.max(100, next[1] * 0.06) && u.tierNear !== next[0]) { up.tierNear = next[0]; await lib.notify([d.id], { type: 'tier', title: `${next[1] - u.rp} points from ${next[0]}`, body: 'One good game could do it.', link: 'profile' }, { now }) }
      if (u.rp < PG_MIN && PG_MIN - u.rp <= 300 && !u.pgNear) { up.pgNear = true; await lib.notify([d.id], { type: 'pgnear', title: `${PG_MIN - u.rp} points from a golden ticket`, body: 'Reach the Proving Ground and play NextMatch cash-prize tournaments with no entry fee.', link: 'tournaments' }, { now }) }
      if (Object.keys(up).length) await d.ref.update(up);
    }
  }
}

// Weekly: Friday's Player of the week race, Saturday's "get a game in", Monday's recap.
async function weekJobs(now) {
  const { h, wd } = texas(now), wk = lib.weekKey(now), last = lib.weekKey(new Date(now.getTime() - 7 * 864e5));
  const flag = db().doc('config/alerts'), f = (await flag.get()).data() || {}, mark = k => flag.set({ [k]: wk }, { merge: true });
  if (wd === 5 && h >= 17 && f.potwRace !== wk) {
    await mark('potwRace');
    const q = await db().collection('users').where('weekKey', '==', wk).get(), byCity = {};
    q.docs.forEach(d => (byCity[d.data().city] ||= []).push(d));
    for (const [city, list] of Object.entries(byCity)) {
      list.sort((a, b) => (b.data().weekRp || 0) - (a.data().weekRp || 0));
      for (const [i, d] of list.slice(0, 5).entries()) await lib.notify([d.id], { type: 'potw', title: i === 0 ? `You're leading the Player of the week race` : `You're #${i + 1} in the Player of the week race`, body: `${cityShort(city)} · ${d.data().weekRp || 0} points this week. The week ends Sunday night.`, link: 'today' }, { now });
    }
  }
  if (wd === 6 && h >= 11 && f.playNudge !== wk) {
    await mark('playNudge');
    const q = await db().collection('users').where('weekKey', '==', last).limit(2000).get();
    await lib.notify(q.docs.map(d => d.id), { type: 'play', title: 'Get a game in this weekend', body: 'You played last week. Find an open game near you and keep earning points.', link: 'play' }, { now });
  }
  if (wd === 1 && h >= 9 && f.recap !== wk) {
    await mark('recap');
    const q = await db().collection('users').where('weekKey', '==', last).limit(2000).get();
    for (const d of q.docs) { const u = d.data(); await lib.notify([d.id], { type: 'recap', title: 'Your week on NextMatch', body: `Last week you earned ${u.weekRp || 0} player points${u.cityRank ? ` and you're #${u.cityRank} in ${cityShort(u.city)}` : ''}. ${u.streak > 1 ? `${u.streak}-game win streak going.` : 'New week, new points.'}`, link: 'profile' }, { now }) }
  }
}

// 1–3 hours before an open run: remind the people going (with the price, so they bring the money).
async function runReminders(now = new Date()) {
  const q = await db().collection('runs').where('when', '>=', Timestamp.fromMillis(now.getTime() + 36e5)).where('when', '<=', Timestamp.fromMillis(now.getTime() + 3 * 36e5)).limit(200).get();
  for (const d of q.docs) {
    const r = d.data(); if (r.remindAlert) continue;
    await d.ref.update({ remindAlert: true });
    const going = (r.going || []).filter(u => u !== r.hostUid);
    if (going.length) await lib.notify(going, { type: 'reminder', title: `${runName(r)} soon`, body: `${r.venue}, ${lib.when(r)}. ${r.fee > 0 ? `$${r.fee} to get in.` : 'Free.'}`, link: `run/${d.id}` });
  }
}
async function runJobs(now = new Date()) {
  await gameJobs(now).catch(e => console.error('game alerts', e));
  await runReminders(now).catch(e => console.error('run reminders', e));
  const day = lib.dayKey(now), flag = db().doc('config/alerts');
  if (texas(now).h >= 10 && ((await flag.get()).data() || {}).rankDay !== day) { await flag.set({ rankDay: day }, { merge: true }); await rankJobs(now).catch(e => console.error('rank alerts', e)) }
  await weekJobs(now).catch(e => console.error('weekly alerts', e));
}

module.exports = { runReminders, onRunCreated, onRunUpdated, onRunDeleted, onGameCreated, onGameUpdated, onGameDeleted, onSeriesPosted, onPlaceCreated, onCheckIn, onPostLikes, onLeagueUpdated, runJobs, gameJobs, rankJobs, weekJobs, spotsLeft };
