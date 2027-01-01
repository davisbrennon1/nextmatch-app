// Server-code checks against the emulators. Run with: npm run test:functions
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, addDoc, collection, getDocs, serverTimestamp, Timestamp, arrayUnion } from 'firebase/firestore';
import { createRequire } from 'module';
import fs from 'fs';

const require = createRequire(import.meta.url);
const env = await initializeTestEnvironment({ projectId: 'demo-nextmatch', firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
await env.clearFirestore();
const as = uid => env.authenticatedContext(uid).firestore();
const admin = async fn => { let r; await env.withSecurityRulesDisabled(async ctx => { r = await fn(ctx.firestore()) }); return r };
let pass = 0, failN = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failN++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : extra) };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(400) } return null }
const user = n => ({ name: n, city: 'Austin', sports: ['Basketball'], rp: 0, wins: 0, losses: 0, adult: true, createdAt: serverTimestamp() });
for (const n of ['alice', 'bob', 'carol', 'dave', 'erin']) await setDoc(doc(as(n), 'users', n), user(n[0].toUpperCase() + n.slice(1)));
const read = async p => (await admin(db => getDoc(doc(db, p)))).data();
const notifs = async uid => (await admin(db => getDocs(collection(db, 'users', uid, 'notifications')))).docs.map(d => d.data());

// Teams for a team game.
await setDoc(doc(as('alice'), 'teams/t1'), { name: 'Eastside', sport: 'Basketball', city: 'Austin', captainUid: 'alice', members: ['alice'], rp: 0, wins: 0, losses: 0, createdAt: serverTimestamp() });
await setDoc(doc(as('bob'), 'teams/t2'), { name: 'North Loop', sport: 'Basketball', city: 'Austin', captainUid: 'bob', members: ['bob'], rp: 0, wins: 0, losses: 0, createdAt: serverTimestamp() });

console.log('— Join request notifies the captain');
await setDoc(doc(as('carol'), 'teams/t1/requests/carol'), { name: 'Carol', at: serverTimestamp() });
const reqN = await waitFor(async () => (await notifs('alice')).find(n => n.type === 'team'));
check('captain notified of join request', !!reqN && /Carol wants to join Eastside/.test(reqN.title), JSON.stringify(reqN));
await admin(db => updateDoc(doc(db, 'teams/t1'), { members: ['alice', 'carol'] }));

console.log('— Joining a game notifies the host');
const when = Timestamp.fromDate(new Date(Date.now() + 864e5));
await setDoc(doc(as('alice'), 'games/g1'), { hostUid: 'alice', hostName: 'Alice', sport: 'Basketball', format: '2v2', need: 'Team challenge', venue: 'Pease Park', city: 'Austin', when, home: ['alice'], away: [], players: ['alice'], status: 'open', homeTeamId: 't1', homeTeamName: 'Eastside', awayTeamId: 't2', awayTeamName: 'North Loop', createdAt: serverTimestamp() });
await updateDoc(doc(as('carol'), 'games/g1'), { home: arrayUnion('carol'), players: arrayUnion('carol') });
await updateDoc(doc(as('bob'), 'games/g1'), { away: arrayUnion('bob'), players: arrayUnion('bob') });
const joinN = await waitFor(async () => (await notifs('alice')).filter(n => n.type === 'join').length >= 2 && (await notifs('alice')).filter(n => n.type === 'join'));
check('host notified for each player who joins', joinN?.length === 2, JSON.stringify(joinN));

console.log('— Report → confirm → points');
await admin(db => updateDoc(doc(db, 'games/g1'), { when: Timestamp.fromDate(new Date(Date.now() - 36e5)) }));
await updateDoc(doc(as('bob'), 'games/g1'), { status: 'reported', report: { by: 'bob', side: 'away', home: 21, away: 17, players: { alice: 14, carol: 7, bob: 17 }, at: serverTimestamp() } });
const confN = await waitFor(async () => (await notifs('carol')).find(n => n.type === 'confirm'));
check('other side asked to confirm', !!confN && /21/.test(confN.body), JSON.stringify(confN));
check('reporter’s own side is not asked', !(await notifs('bob')).some(n => n.type === 'confirm'));
await updateDoc(doc(as('carol'), 'games/g1'), { status: 'confirmed', responseBy: 'carol' });
const fin = await waitFor(async () => { const g = await read('games/g1'); return g.status === 'final' && g });
check('game finalized with each player’s points', fin?.final?.winner === 'home' && fin.final.home === 21 && fin.final.players?.alice?.earned === 114 && fin.final.players?.carol?.scored === 7 && fin.final.earned?.home === 121, JSON.stringify(fin?.final));
const [a, c, b] = [await read('users/alice'), await read('users/carol'), await read('users/bob')];
check('each winner gets 100 + their own points (114 and 107)', a.rp === 114 && a.wins === 1 && c.rp === 107 && c.wins === 1, JSON.stringify({ a, c }));
check('points scored are added to each player’s career total', a.scored === 14 && c.scored === 7, JSON.stringify({ a: a.scored, c: c.scored }));
check('season totals start with this game', a.seasonRp === 114 && a.seasonWins === 1 && a.seasonLosses === 0 && /^\d{4}-(winter|spring|summer|fall)$/.test(a.seasonKey) && b.seasonRp === 17 && b.seasonLosses === 1, JSON.stringify({ a: [a.seasonKey, a.seasonRp, a.seasonWins], b: [b.seasonRp, b.seasonLosses] }));
check('games played, win streak and weekly points are kept', a.games === 1 && a.streak === 1 && a.bestStreak === 1 && a.weekRp === 114 && /^\d{4}-\d\d-\d\d$/.test(a.weekKey) && b.streak === 0 && b.games === 1 && b.weekRp === 17, JSON.stringify({ a: [a.games, a.streak, a.weekKey, a.weekRp], b: [b.games, b.streak, b.weekRp] }));
check('points are also kept by sport (basketball)', a.sp?.b?.rp === 114 && a.sp.b.w === 1 && a.ssp?.b?.rp === 114 && b.sp?.b?.l === 1 && !a.sp.f, JSON.stringify({ a: [a.sp, a.ssp], b: b.sp }));
check('loser gets their own points (17) and a loss', b.rp === 17 && b.scored === 17 && b.losses === 1 && b.wins === 0, JSON.stringify(b));
const [t1, t2] = [await read('teams/t1'), await read('teams/t2')];
check('winning team gets 121 and a win', t1.rp === 121 && t1.wins === 1, JSON.stringify(t1));
check('losing team gets 17 and a loss', t2.losses === 1 && t2.rp === 17, JSON.stringify(t2));
const finalN = await waitFor(async () => (await notifs('carol')).find(n => n.type === 'final'));
check('each player told what they earned', !!finalN && /You earned 107 player points \(100 for the win \+ 7 you scored\)/.test(finalN.body), JSON.stringify(finalN));
await sleep(1500);
const again = await read('users/alice');
check('points awarded exactly once', again.rp === 114 && again.wins === 1, JSON.stringify(again));

console.log('— Tie and dispute');
const past = Timestamp.fromDate(new Date(Date.now() - 36e5));
await admin(db => setDoc(doc(db, 'games/g2'), { hostUid: 'dave', hostName: 'Dave', sport: 'Basketball', format: '1v1', need: 'Open', venue: 'Givens', city: 'Austin', when: past, home: ['dave'], away: ['erin'], players: ['dave', 'erin'], status: 'open' }));
await updateDoc(doc(as('dave'), 'games/g2'), { status: 'reported', report: { by: 'dave', side: 'home', home: 21, away: 3, at: serverTimestamp() } });
await updateDoc(doc(as('erin'), 'games/g2'), { status: 'disputed', responseBy: 'erin' });
const dispN = await waitFor(async () => (await notifs('dave')).find(n => n.type === 'disputed'));
check('dispute notifies players', !!dispN, '');
check('no points after a dispute', (await read('users/dave')).rp === 0);
await updateDoc(doc(as('erin'), 'games/g2'), { status: 'reported', report: { by: 'erin', side: 'away', home: 20, away: 20, at: serverTimestamp() } });
await updateDoc(doc(as('dave'), 'games/g2'), { status: 'confirmed', responseBy: 'dave' });
const tie = await waitFor(async () => { const g = await read('games/g2'); return g.status === 'final' && g });
check('tie finalizes with no winner', tie?.final?.winner === null && tie.final.pts === 0 && tie.final.earned?.home === 20, JSON.stringify(tie?.final));
const [dv, er] = [await read('users/dave'), await read('users/erin')];
check('tie changes nobody’s record', dv.wins === 0 && dv.losses === 0 && er.wins === 0 && er.losses === 0);
check('tie gives each player their scored points (20)', dv.rp === 20 && er.rp === 20, JSON.stringify({ dv: dv.rp, er: er.rp }));
await admin(db => updateDoc(doc(db, 'users/erin'), { seasonKey: '1999-fall', seasonRp: 999, seasonWins: 9, seasonLosses: 9 }));

console.log('— Per-player points that don’t add up');
const daveScoredBefore = (await read('users/dave')).scored || 0;
await admin(db => setDoc(doc(db, 'games/g4'), { hostUid: 'dave', hostName: 'Dave', sport: 'Basketball', format: '2v2', need: 'Open', venue: 'Givens', city: 'Austin', when: past, home: ['dave', 'erin'], away: ['bob'], players: ['dave', 'erin', 'bob'], status: 'open' }));
await updateDoc(doc(as('dave'), 'games/g4'), { status: 'reported', report: { by: 'dave', side: 'home', home: 21, away: 10, players: { dave: 30, erin: 30, bob: 10 }, at: serverTimestamp() } });
await updateDoc(doc(as('bob'), 'games/g4'), { status: 'confirmed', responseBy: 'bob' });
const g4 = await waitFor(async () => { const g = await read('games/g4'); return g.status === 'final' && g });
check('a side whose points don’t add up falls back to the side score', g4?.final?.players?.dave?.scored === 21 && g4.final.players.erin.earned === 121 && g4.final.players.bob.scored === 10, JSON.stringify(g4?.final?.players));
const er4 = await read('users/erin'), dv4 = await read('users/dave');
check('an old season’s totals restart with the new game', er4.seasonKey !== '1999-fall' && er4.seasonRp === 121 && er4.seasonWins === 1 && er4.seasonLosses === 0, JSON.stringify([er4.seasonKey, er4.seasonRp, er4.seasonWins]));
check('a second game this season adds to the season total', dv4.seasonRp === 20 + 121 && dv4.seasonWins === 1, JSON.stringify([dv4.seasonRp, dv4.seasonWins]));
check('fallback points are not added to career totals', ((await read('users/dave')).scored || 0) === daveScoredBefore, JSON.stringify(await read('users/dave')));

console.log('— Challenges');
check('team challenge tells the other captain', !!(await waitFor(async () => (await notifs('bob')).find(n => n.type === 'challenge' && /Eastside challenged North Loop/.test(n.title)))));
await setDoc(doc(as('dave'), 'games/ch1'), { hostUid: 'dave', hostName: 'Dave', sport: 'Basketball', format: '1v1', need: 'Challenge: Erin', venue: 'Givens', city: 'Austin', when, home: ['dave'], away: [], players: ['dave'], status: 'open', challengedUid: 'erin', createdAt: serverTimestamp() });
const chN = await waitFor(async () => (await notifs('erin')).find(n => n.type === 'challenge'));
check('challenged player is told', !!chN && chN.title === 'Dave challenged you' && chN.link === 'game/ch1', JSON.stringify(chN));
await updateDoc(doc(as('erin'), 'games/ch1'), { status: 'declined', responseBy: 'erin' });
const decN = await waitFor(async () => (await notifs('dave')).find(n => n.type === 'challenge'));
check('host is told about a decline', !!decN && /Erin declined your challenge/.test(decN.title), JSON.stringify(decN));

console.log('— Reported posts');
await setDoc(doc(as('erin'), 'posts/p1'), { uid: 'erin', name: 'Erin', city: 'Austin', kind: 'Highlight', caption: 'spam spam', sport: 'Basketball', art: 'ball', mediaUrl: null, mediaType: null, likedBy: [], createdAt: serverTimestamp() });
const rep = by => addDoc(collection(as(by), 'reports'), { by, targetType: 'post', targetId: 'p1', targetUid: 'erin', reason: 'Spam or scam', details: '', at: serverTimestamp() });
await rep('alice'); await rep('alice'); await rep('bob'); await sleep(2500);
check('two people reporting does not hide a post', !(await read('posts/p1')).hidden);
await rep('carol');
check('three different people hide it', !!(await waitFor(async () => (await read('posts/p1')).hidden)));

console.log('— Reported places and pictures');
await setDoc(doc(as('erin'), 'places/pl1'), { name: 'Fake Court', kind: 'Basketball court', sports: ['Basketball'], access: 'Public', cost: 'Free', price: 0, priceUnit: '', address: '1 Nowhere St, Austin', notes: '', city: 'Austin', lat: 30.2, lng: -97.7, addedBy: 'erin', addedByName: 'Erin', createdAt: serverTimestamp() });
await setDoc(doc(as('erin'), 'places/pl1/photos/ph1'), { uid: 'erin', name: 'Erin', data: 'data:image/jpeg;base64,AAAA', at: serverTimestamp() });
const repP = (by, targetType, targetId) => addDoc(collection(as(by), 'reports'), { by, targetType, targetId, targetUid: 'erin', reason: 'Spam or scam', details: '', at: serverTimestamp() });
for (const by of ['alice', 'bob', 'carol']) { await repP(by, 'place', 'pl1'); await repP(by, 'photo', 'pl1/ph1') }
check('three reports hide a place', !!(await waitFor(async () => (await read('places/pl1')).hidden)));
check('three reports hide a picture', !!(await waitFor(async () => (await read('places/pl1/photos/ph1')).hidden)));

console.log('— Game reminders');
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'; process.env.GCLOUD_PROJECT = 'demo-nextmatch';
const { initializeApp } = require(require.resolve('firebase-admin/app', { paths: [new URL('../functions/', import.meta.url).pathname] }));
initializeApp({ projectId: 'demo-nextmatch' });
const lib = require('../functions/lib.js');
const inAnHour = Timestamp.fromDate(new Date(Date.now() + 60 * 6e4)), tomorrow = Timestamp.fromDate(new Date(Date.now() + 864e5));
await admin(async db => {
  await setDoc(doc(db, 'games/r1'), { hostUid: 'alice', hostName: 'Alice', sport: 'Basketball', format: '1v1', need: 'Open', venue: 'Zilker', city: 'Austin', when: inAnHour, home: ['alice'], away: ['bob'], players: ['alice', 'bob'], status: 'open' });
  await setDoc(doc(db, 'games/r2'), { hostUid: 'carol', hostName: 'Carol', sport: 'Basketball', format: '1v1', need: 'Open', venue: 'Mueller', city: 'Austin', when: tomorrow, home: ['carol'], away: [], players: ['carol'], status: 'open' });
});
const sent = await lib.sendReminders();
check('reminder sent for the game in an hour only', sent === 1, 'sent=' + sent);
check('both players reminded', (await notifs('bob')).some(n => n.type === 'reminder') && (await notifs('alice')).some(n => n.type === 'reminder'));
check('no reminder for tomorrow’s game', !(await notifs('carol')).some(n => n.type === 'reminder'));
check('reminders are not sent twice', (await lib.sendReminders()) === 0);

console.log('— Seasons and tournaments');
const lpast = Timestamp.fromDate(new Date(Date.now() - 36e5));
await admin(async db => {
  await setDoc(doc(db, 'leagues/L1'), { type: 'season', division: 'adult', sport: 'Basketball', format: '2v2', name: 'ATX Fall Hoops', description: '', start: Timestamp.fromDate(new Date(Date.now() - 864e6)), end: Timestamp.fromDate(new Date(Date.now() + 864e6)), city: 'Austin, TX', organizerUid: 'dave', organizerName: 'Dave', teamIds: ['t1'], teamNames: { t1: 'Eastside' }, staff: ['dave', 'alice'] });
});
await setDoc(doc(as('bob'), 'leagues/L1/entries/t2'), { teamName: 'North Loop', captainUid: 'bob', captainName: 'Bob', at: serverTimestamp() });
check('organizer told about the entry', !!(await waitFor(async () => (await notifs('dave')).find(n => /North Loop wants to enter ATX Fall Hoops/.test(n.title)))));
await updateDoc(doc(as('dave'), 'leagues/L1'), { teamIds: arrayUnion('t2'), teamNames: { t1: 'Eastside', t2: 'North Loop' }, staff: arrayUnion('bob'), lastChange: 't2' });
check('team told it’s in', !!(await waitFor(async () => (await notifs('bob')).find(n => /North Loop is in ATX Fall Hoops/.test(n.title)))));
await admin(db => setDoc(doc(db, 'games/s1'), { hostUid: 'alice', hostName: 'Alice', sport: 'Basketball', format: '2v2', need: 'Season game', venue: 'Pan Am', city: 'Austin, TX', when: lpast, home: ['alice', 'carol'], away: ['bob'], players: ['alice', 'carol', 'bob'], status: 'open', homeTeamId: 't1', homeTeamName: 'Eastside', awayTeamId: 't2', awayTeamName: 'North Loop', leagueId: 'L1', leagueName: 'ATX Fall Hoops' }));
await updateDoc(doc(as('alice'), 'games/s1'), { status: 'reported', report: { by: 'alice', side: 'home', home: 21, away: 18, players: { alice: 15, carol: 6, bob: 18 }, at: serverTimestamp() } });
await updateDoc(doc(as('bob'), 'games/s1'), { status: 'confirmed', responseBy: 'bob' });
await waitFor(async () => (await read('games/s1')).status === 'final');
const [st1, st2] = [await read('leagues/L1/standings/t1'), await read('leagues/L1/standings/t2')];
check('standings updated', st1?.wins === 1 && st1.pf === 21 && st1.pa === 18 && st2?.losses === 1 && st2.pf === 18, JSON.stringify({ st1, st2 }));
const [sa, sb] = [await read('leagues/L1/stats/alice'), await read('leagues/L1/stats/bob')];
check('season stats per player', sa?.rp === 115 && sa.scored === 15 && sa.wins === 1 && sa.youth === false && sa.teamName === 'Eastside' && sb?.rp === 18 && sb.losses === 1, JSON.stringify({ sa, sb }));
console.log('— Tournament group chat members');
await admin(db => updateDoc(doc(db, 'leagues/L1'), { teamIds: ['t1', 't2'], teamNames: { t1: 'Eastside', t2: 'North Loop' } }));
const pl1 = await waitFor(async () => { const l = await read('leagues/L1'); return l.players?.includes('bob') && l.players });
check('players list includes everyone on its teams and the organizer', !!pl1 && ['alice', 'bob', 'dave'].every(u => pl1.includes(u)), JSON.stringify(pl1));
await admin(db => updateDoc(doc(db, 'teams/t2'), { members: ['bob', 'erin'] }));
check('a new teammate joins the group chat', !!(await waitFor(async () => (await read('leagues/L1')).players?.includes('erin'))));

console.log('— Youth season');
await admin(async db => {
  await setDoc(doc(db, 'leagues/LY'), { type: 'season', division: 'youth', ageGroup: '12U', sport: 'Football', format: '11v11', name: 'Austin Youth Football 12U', city: 'Austin, TX', organizerUid: 'carol', organizerName: 'Carol', teamIds: ['y1', 'y2'], teamNames: { y1: 'Eagles', y2: 'Panthers' }, staff: ['carol', 'dave', 'erin'] });
  await setDoc(doc(db, 'teams/y1'), { name: 'Eagles', sport: 'Football', city: 'Austin, TX', captainUid: 'dave', members: ['dave'], rp: 0, wins: 0, losses: 0, youth: true, ageGroup: '12U' });
  await setDoc(doc(db, 'teams/y2'), { name: 'Panthers', sport: 'Football', city: 'Austin, TX', captainUid: 'erin', members: ['erin'], rp: 0, wins: 0, losses: 0, youth: true, ageGroup: '12U' });
  await setDoc(doc(db, 'teams/y2/kids/k2'), { name: 'Mia T.', jersey: '7', parentUid: 'bob', parentName: 'Bob', status: 'approved' });
  await setDoc(doc(db, 'teams/y1/kids/k3'), { name: 'Not Approved', jersey: '', parentUid: 'bob', parentName: 'Bob', status: 'pending' });
});
await setDoc(doc(as('alice'), 'teams/y1/kids/k1'), { name: 'Jayden R.', jersey: '12', parentUid: 'alice', parentName: 'Alice', status: 'pending', at: serverTimestamp() });
check('coach told a parent added a kid', !!(await waitFor(async () => (await notifs('dave')).find(n => /Alice added Jayden R\. to Eagles/.test(n.title)))));
await updateDoc(doc(as('dave'), 'teams/y1/kids/k1'), { status: 'approved' });
const daveBefore = (await read('users/dave')).rp || 0;
await admin(db => setDoc(doc(db, 'games/yg1'), { hostUid: 'dave', hostName: 'Dave', sport: 'Football', format: '11v11', need: 'Season game', venue: 'House Park', city: 'Austin, TX', when: lpast, home: ['dave'], away: ['erin'], players: ['dave', 'erin'], status: 'open', homeTeamId: 'y1', homeTeamName: 'Eagles', awayTeamId: 'y2', awayTeamName: 'Panthers', leagueId: 'LY', leagueName: 'Austin Youth Football 12U' }));
await updateDoc(doc(as('dave'), 'games/yg1'), { status: 'reported', report: { by: 'dave', side: 'home', home: 21, away: 7, kids: { k1: 14, k3: 30, nobody: 50 }, at: serverTimestamp() } });
await updateDoc(doc(as('erin'), 'games/yg1'), { status: 'confirmed', responseBy: 'erin', confirmKids: { k2: 7 } });
const yg = await waitFor(async () => { const g = await read('games/yg1'); return g.status === 'final' && g });
const [k1, k2, k3, kn] = [await read('leagues/LY/stats/kid_k1'), await read('leagues/LY/stats/kid_k2'), await read('leagues/LY/stats/kid_k3'), await read('leagues/LY/stats/kid_nobody')];
check('kids get their own points: 100 for the win + points scored', k1?.rp === 114 && k1.scored === 14 && k1.wins === 1 && k1.youth === true && k1.parentUid === 'alice' && k2?.rp === 7 && k2.losses === 1, JSON.stringify({ k1, k2 }));
check('unapproved or unknown kids get nothing', !k3 && !kn);
check('coaches don’t earn points from youth games', ((await read('users/dave')).rp || 0) === daveBefore && Object.keys(yg.final.players).length === 0);
check('youth standings updated', (await read('leagues/LY/standings/y1'))?.wins === 1);
check('kid names stay off the game record', !JSON.stringify(yg).includes('Jayden'));

console.log('— Courts, fields and parks');
const V = require('../functions/venues.js');
const sample = [
  { type: 'way', id: 1, center: { lat: 30.285, lon: -97.755 }, tags: { leisure: 'park', name: 'Pease Park' } },
  { type: 'way', id: 2, center: { lat: 30.2853, lon: -97.7552 }, tags: { leisure: 'pitch', sport: 'basketball' } },
  { type: 'way', id: 3, center: { lat: 30.2855, lon: -97.7549 }, tags: { leisure: 'pitch', sport: 'basketball' } },
  { type: 'way', id: 4, center: { lat: 30.40, lon: -97.90 }, tags: { leisure: 'pitch', sport: 'american_football' } },
  { type: 'way', id: 5, center: { lat: 30.266, lon: -97.77 }, tags: { leisure: 'pitch', sport: 'soccer', name: 'Zilker Field 3' } },
  { type: 'node', id: 6, lat: 30.25, lon: -97.71, tags: { leisure: 'sports_centre', name: 'Pan American Recreation Center', 'addr:housenumber': '2100', 'addr:street': 'E 3rd St' } },
  { type: 'way', id: 7, center: { lat: 30.3, lon: -97.7 }, tags: { leisure: 'pitch', sport: 'basketball', name: 'Private Court', access: 'private' } },
  { type: 'way', id: 8, center: { lat: 30.29, lon: -97.72 }, tags: { leisure: 'pitch', sport: 'basketball;tennis', name: 'Rosewood Park Basketball Court', lit: 'yes' } }
];
const list = V.normalize(sample), names = list.map(v => v.name);
check('unnamed courts in a park get the park’s name', names.includes('Pease Park courts') && list.find(v => v.name === 'Pease Park courts').count === 2, JSON.stringify(names));
check('unnamed courts far from any park are left out', !list.some(v => v.lat === 30.4));
check('private courts are left out', !names.includes('Private Court'));
check('fields are for flag football, courts for basketball', list.find(v => v.name === 'Zilker Field 3').sports.join() === 'Flag football' && list.find(v => v.name === 'Rosewood Park Basketball Court').sports.join() === 'Basketball');
check('rec centers keep their address', list.find(v => v.kind === 'Rec center')?.address === '2100 E 3rd St');
check('courts and fields are listed before parks', list.findIndex(v => v.kind === 'Park') > list.findIndex(v => v.kind === 'Field'));
check('city lookup works', !!V.cityInfo('Austin, TX') && !V.cityInfo('Atlantis, TX'));
let calls = 0;
const fake = async q => { calls++; if (!/leisure/.test(q)) throw new Error('bad query'); return sample };
const first = await V.getVenues('Austin, TX', { fetchElements: fake });
const second = await V.getVenues('Austin, TX', { fetchElements: fake });
check('looks a city up once, then uses the saved list', calls === 1 && first.source === 'openstreetmap' && second.source === 'saved' && second.venues.length === first.venues.length, JSON.stringify({ calls, a: first.source, b: second.source }));
const later = await V.getVenues('Austin, TX', { fetchElements: async () => { throw new Error('map down') }, now: Date.now() + 40 * 864e5 });
check('if the map is down, the old saved list is used', later.source === 'saved' && later.venues.length === first.venues.length);
let unknown = null; try { await V.getVenues('Atlantis, TX', { fetchElements: fake }) } catch (e) { unknown = e.code }
check('unknown cities are refused', unknown === 'invalid-argument');

console.log('— Launch courts (Dallas)');
const L = require('../functions/launch.js');
const dalList = [
  { name: 'Reverchon Park', kind: 'Park', lat: 32.80, lng: -96.81 },
  { name: 'Reverchon Park courts', kind: 'Basketball court', park: 'Reverchon Park', lat: 32.8011, lng: -96.8122 },
  { name: 'Kiest Park', kind: 'Park', lat: 32.72, lng: -96.86 },
  { name: 'Fretz Park fields', kind: 'Field', park: 'Fretz Park', lat: 32.953, lng: -96.784 },
];
check('finds the court inside the park', JSON.stringify(L.findSpot(L.LAUNCH_PLACES[0], dalList)) === JSON.stringify({ lat: 32.8011, lng: -96.8122 }));
check('falls back to the park when no court is mapped', L.findSpot(L.LAUNCH_PLACES.find(p => p.id === 'dal-kiest'), dalList)?.lat === 32.72);
check('a park missing from the map gives nothing', L.findSpot(L.LAUNCH_PLACES.find(p => p.id === 'dal-tietze'), dalList) === null);
const fakeVenues = async city => ({ venues: city === 'Dallas, TX' ? dalList : [] });
const addedFirst = await L.seedLaunchPlaces({ getVenues: fakeVenues });
const rev = await read('places/dal-reverchon');
check('launch courts are added with their map spot', addedFirst === 3 && rev?.lat === 32.8011 && rev.addedBy === 'nextmatch' && rev.city === 'Dallas, TX' && rev.cost === 'Free', JSON.stringify({ addedFirst, rev }));
check('courts the map can’t find wait for the next run', !(await read('config/migrations'))?.launchPlaces && !(await read('places/dal-tietze')));
const allMapped = async city => ({ venues: [...dalList, { name: 'Tietze Park', kind: 'Park', lat: 32.82, lng: -96.76 }, { name: 'Gussie Field Watterworth Park', kind: 'Park', lat: 32.93, lng: -96.88 }, { name: 'Trinity View Park', kind: 'Park', lat: 32.83, lng: -96.99 }] });
const addedNext = await L.seedLaunchPlaces({ getVenues: allMapped });
check('the rest are added later, and only once', addedNext === 3 && (await read('config/migrations'))?.launchPlaces === L.LAUNCH_VERSION && (await L.seedLaunchPlaces({ getVenues: allMapped })) === 0);

console.log('— Friend requests, likes, comments, tags');
await setDoc(doc(as('dave'), 'users/dave/following/erin'), { at: serverTimestamp(), to: 'erin', from: 'dave' });
const fr = await waitFor(async () => (await notifs('erin')).find(n => n.type === 'friendreq'));
check('friend request notifies the other player', !!fr && /Dave sent you a friend request/.test(fr.title) && fr.link === 'notifications', JSON.stringify(fr));
await setDoc(doc(as('erin'), 'users/erin/following/dave'), { at: serverTimestamp(), to: 'dave', from: 'erin' });
const acc = await waitFor(async () => (await notifs('dave')).find(n => n.type === 'friend'));
check('accepting tells the sender, linking to the profile', !!acc && /Erin accepted/.test(acc.title) && acc.link === 'profile/erin', JSON.stringify(acc));
await setDoc(doc(as('dave'), 'posts/pf1'), { uid: 'dave', name: 'Dave', city: 'Austin', kind: 'Highlight', caption: 'Buckets', sport: 'Basketball', art: 'ball', mediaUrl: null, mediaType: null, likedBy: [], tags: ['erin'], createdAt: serverTimestamp() });
const tg = await waitFor(async () => (await notifs('erin')).find(n => n.type === 'tag'));
check('tagged player is notified', !!tg && tg.link === 'post/pf1', JSON.stringify(tg));
await updateDoc(doc(as('erin'), 'posts/pf1'), { likedBy: arrayUnion('erin') });
const lk = await waitFor(async () => (await notifs('dave')).find(n => n.type === 'like'));
check('a like notifies the poster', !!lk && /Erin liked your post/.test(lk.title), JSON.stringify(lk));
await addDoc(collection(as('erin'), 'posts/pf1/comments'), { uid: 'erin', name: 'Erin', text: 'Nice', up: [], down: [], at: serverTimestamp() });
const cm = await waitFor(async () => (await notifs('dave')).find(n => n.type === 'comment'));
check('a comment notifies the poster, linking to the comments', !!cm && cm.link === 'comments/pf1', JSON.stringify(cm));

console.log('— Invite codes: only paid sign-ups count; 10 unlock 6 months free');
await setDoc(doc(as('ivy'), 'users/ivy'), user('Ivy'));
await setDoc(doc(as('ivy'), 'inviteCodes/IVY123'), { uid: 'ivy', at: serverTimestamp() });
for (let i = 0; i < 10; i++) await setDoc(doc(as('inv' + i), 'users/inv' + i), { ...user('Inv' + i), role: i === 9 ? 'scout' : 'player', invitedBy: 'IVY123' });
const listed = await waitFor(async () => (await admin(db => getDocs(collection(db, 'users/ivy/invited')))).size === 10 || null);
check('sign-ups are listed under the inviter', !!listed);
await sleep(1500);
check('signing up alone does not count', !(await read('users/ivy'))?.invites);
for (let i = 0; i < 9; i++) await admin(db => setDoc(doc(db, 'payments/p' + i), { uid: 'inv' + i, days: 7, source: 'owner' }));
const nine = await waitFor(async () => { const u = await read('users/ivy'); return u?.invites === 9 ? u : null });
check('each paid plan counts', !!nine && !nine.paidUntil, JSON.stringify(nine));
const paidU = await read('users/inv0');
check('a payment gives that person paid time', !!paidU?.paidUntil && paidU.paidUntil.toMillis() > Date.now() + 6 * 864e5);
await admin(db => setDoc(doc(db, 'payments/p0b'), { uid: 'inv0', days: 7, source: 'owner' }));
await sleep(1500);
check('paying again does not count twice', (await read('users/ivy'))?.invites === 9);
await admin(db => setDoc(doc(db, 'payments/p9'), { uid: 'inv9', days: 30, source: 'owner' }));
const ten = await waitFor(async () => { const u = await read('users/ivy'); return u?.paidUntil ? u : null });
const days = ten ? (ten.paidUntil.toMillis() - Date.now()) / 864e5 : 0;
check('10th paid sign-up (a scout counts too) unlocks about 6 months free', !!ten && ten.inviteRewarded === true && days > 175 && days < 190, JSON.stringify(ten));
const rn = await waitFor(async () => (await notifs('ivy')).find(n => /6 months free/.test(n.title)));
check('inviter is told about the reward', !!rn);

console.log('— Delete account');
await setDoc(doc(as('del'), 'users/del'), user('Del'));
await setDoc(doc(as('del'), 'posts/dp1'), { uid: 'del', name: 'Del', city: 'Austin', kind: 'Highlight', caption: 'Bye', sport: 'Basketball', art: 'ball', mediaUrl: null, mediaType: null, likedBy: [], createdAt: serverTimestamp() });
await setDoc(doc(as('del'), 'teams/dt1'), { name: 'Del Team', sport: 'Basketball', city: 'Austin', captainUid: 'del', members: ['del'], rp: 0, wins: 0, losses: 0, createdAt: serverTimestamp() });
await admin(db => setDoc(doc(db, 'teams/dt2'), { name: 'Shared', sport: 'Basketball', city: 'Austin', captainUid: 'del', members: ['del', 'alice'], rp: 0, wins: 0, losses: 0, createdAt: serverTimestamp() }));
await setDoc(doc(as('alice'), 'users/alice/following/del'), { at: serverTimestamp(), to: 'del', from: 'alice' });
await setDoc(doc(as('del'), 'inviteCodes/DEL123'), { uid: 'del', at: serverTimestamp() });
await lib.deleteAccountData('del');
check('profile is gone', !(await read('users/del')));
check('their posts are gone', !(await read('posts/dp1')));
check('a team they were alone on is gone', !(await read('teams/dt1')));
const shared = await read('teams/dt2');
check('a shared team passes to the next member', shared?.captainUid === 'alice' && shared.members.join() === 'alice', JSON.stringify(shared));
check('friend requests to them are gone', !(await read('users/alice/following/del')));
check('their invite code is gone', !(await read('inviteCodes/DEL123')));

// One-time catch-up: points by sport worked out from finished games.
await admin(db => updateDoc(doc(db, 'users/alice'), { sp: null, ssp: null }));
const fixed = await lib.backfillSportStats();
const al = await read('users/alice');
check('catch-up rebuilds points by sport from finished games', fixed > 0 && al.sp?.b?.rp >= 114 && al.sp.b.w >= 1 && al.ssp?.b?.rp >= 114, JSON.stringify([fixed, al.sp, al.ssp]));
check('catch-up runs only once', (await lib.backfillSportStats()) === 0);
// Player of the week: most points last week in each city wins +250, paid once.
{ const now = new Date('2026-12-09T18:00:00Z'), last = lib.weekKey(new Date(now - 7 * 864e5)), cur = lib.weekKey(now);
  await admin(async db => {
    await setDoc(doc(db, 'users/pw1'), { name: 'Pat', city: 'Waco, TX', role: 'player', rp: 1000, weekKey: last, weekRp: 300 });
    await setDoc(doc(db, 'users/pw2'), { name: 'Quinn', city: 'Waco, TX', rp: 2000, weekKey: cur, weekRp: 50, lastWeekKey: last, lastWeekRp: 410 });
    await setDoc(doc(db, 'users/pw3'), { name: 'Rae', city: 'Waco, TX', role: 'viewer', rp: 0, weekKey: last, weekRp: 900 });
    await setDoc(doc(db, 'users/pw4'), { name: 'Sky', city: 'Tyler, TX', rp: 10, weekKey: last, weekRp: 120 });
  });
  const w = await lib.awardPlayerOfWeek(now);
  const q = await read('users/pw2'), pt = await read('users/pw1'), sk = await read('users/pw4');
  check('player of the week wins +250 in each city (viewers are not ranked)', w?.['Waco, TX']?.uid === 'pw2' && q.rp === 2250 && q.potwWins === 1 && pt.rp === 1000 && sk.rp === 260, JSON.stringify([w, q.rp, pt.rp, sk.rp]));
  check('player of the week is paid only once a week', (await lib.awardPlayerOfWeek(now)) === null && (await read('users/pw2')).rp === 2250);
  check('player of the week gets a notification', (await notifs('pw2')).some(n => n.type === 'potw' && /\+250/.test(n.body))); }
// Proving Ground spots: server keeps a claim only with enough points and while spots are left.
{ await admin(async db => {
    await setDoc(doc(db, 'users/pg1'), { name: 'Low', city: 'Austin', rp: 100 });
    await setDoc(doc(db, 'users/pg2'), { name: 'High', city: 'Austin', rp: 3000 });
    await setDoc(doc(db, 'users/pg3'), { name: 'Late', city: 'Austin', rp: 3000 });
  });
  await admin(db => setDoc(doc(db, 'pgEntries/pg-iso/claims/pg1'), { uid: 'pg1', name: 'Low', city: 'Austin', at: Timestamp.now() }));
  const gone = await waitFor(async () => !(await admin(db => getDoc(doc(db, 'pgEntries/pg-iso/claims/pg1')))).exists());
  check('spot removed when the player is short on points', !!gone);
  check('player told why their spot was removed', !!(await waitFor(async () => (await notifs('pg1')).some(n => n.type === 'pg'))));
  await admin(db => setDoc(doc(db, 'pgEntries/pg-heist/claims/pg2'), { uid: 'pg2', name: 'High', city: 'Austin', at: Timestamp.fromMillis(Date.now() - 6e4) }));
  await admin(db => setDoc(doc(db, 'pgEntries/pg-heist/claims/pg3'), { uid: 'pg3', name: 'Late', city: 'Austin', at: Timestamp.now() }));
  await sleep(3000);
  lib.PG_EVENTS['pg-heist'].cap = 1;
  const late = await lib.onPgClaim('pg-heist', 'pg3'), first = await lib.onPgClaim('pg-heist', 'pg2');
  lib.PG_EVENTS['pg-heist'].cap = 0;
  check('first come keeps the last spot; a late claim is removed when full', first === null && /taken/.test(late || '') && !(await admin(db => getDoc(doc(db, 'pgEntries/pg-heist/claims/pg3')))).exists(), JSON.stringify([first, late])); }
// Week math (pure functions, no database)
check('weeks start on Monday', lib.weekKey(new Date('2026-12-06T18:00:00Z')) === '2026-11-30' && lib.weekKey(new Date('2026-12-07T18:00:00Z')) === '2026-12-07');
{ const r = lib.weeklyStreak({ streak: 4, bestStreak: 4, games: 9, weekKey: '2026-11-23', weekRp: 300 }, 110, true, false, '2026-11-30');
  check('a new week moves this week’s points to last week', r.weekKey === '2026-11-30' && r.weekRp === 110 && r.lastWeekKey === '2026-11-23' && r.lastWeekRp === 300 && r.streak === 5 && r.bestStreak === 5 && r.games === 10, JSON.stringify(r)); }
{ const r = lib.weeklyStreak({ streak: 6, bestStreak: 8, weekKey: '2026-11-30', weekRp: 50, lastWeekKey: '2026-11-23', lastWeekRp: 10 }, 20, false, true, '2026-11-23');
  check('a loss ends the streak; a late score counts for last week', r.streak === 0 && r.bestStreak === 8 && r.lastWeekRp === 30 && r.weekRp === undefined, JSON.stringify(r)); }

// App Store plans: the first 150 get a month free once the paywall is on; signatures must be Apple's.
{ const iap = require('../functions/iap.js');
  console.log('— Launch month and App Store checks');
  await admin(db => setDoc(doc(db, 'config/app'), { paywall: true }, { merge: true }));
  await setDoc(doc(as('lf1'), 'users', 'lf1'), { ...user('Launch One'), role: 'player' });
  const lf = await waitFor(async () => { const u = await read('users/lf1'); return u?.launchFree && u });
  const days = lf?.paidUntil ? (lf.paidUntil.toMillis() - Date.now()) / 864e5 : 0;
  check('a new player gets their first month free while spots last', lf?.launchFree >= 1 && days > 29 && days < 31 && lf.paidSource === 'launch', JSON.stringify(lf));
  const again = await iap.grantLaunchFree('lf1');
  check('the free month is given only once', again === 0);
  await admin(db => setDoc(doc(db, 'config/launchFree'), { count: iap.LAUNCH_FREE_MAX }, { merge: true }));
  await setDoc(doc(as('lf2'), 'users', 'lf2'), { ...user('Launch Two'), role: 'player' });
  await sleep(4000);
  check('after 150 no more free months', !(await read('users/lf2'))?.launchFree);
  await setDoc(doc(as('lf3'), 'users', 'lf3'), { ...user('Viewer'), role: 'viewer' });
  await admin(db => setDoc(doc(db, 'config/launchFree'), { count: 0 }, { merge: true }));
  check('viewers don’t use a spot', (await iap.grantLaunchFree('lf3')) === 0);
  let refused = '';
  try { await iap.iapVerify('lf1', 'e30.e30.e30') } catch (e) { refused = e.message }
  check('a purchase not signed by Apple is refused', /check this purchase/.test(refused), refused);
  check('each account gets its own Apple account id', iap.tokenFor('a') !== iap.tokenFor('b') && /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(iap.tokenFor('a')));
  // A checked purchase (as if Apple signed it) unlocks the account and counts once.
  await iap.applyTransaction({ bundleId: 'com.nextmatch.sports', productId: 'com.nextmatch.sports.scout.monthly', transactionId: 't100', originalTransactionId: 'o100', expiresDate: Date.now() + 30 * 864e5, appAccountToken: iap.tokenFor('lf2') }, { uid: 'lf2' });
  const paid = await waitFor(async () => { const u = await read('users/lf2'); return u?.paidSource === 'appstore' && u });
  check('a scout plan purchase unlocks the account and makes them a scout', paid?.role === 'scout' && paid.paidPlan === 'scout' && paid.paidUntil.toMillis() > Date.now() + 29 * 864e5, JSON.stringify(paid));
  let other = '';
  try { await iap.applyTransaction({ bundleId: 'com.nextmatch.sports', productId: 'com.nextmatch.sports.scout.monthly', transactionId: 't101', originalTransactionId: 'o100', expiresDate: Date.now() + 30 * 864e5 }, { uid: 'lf1' }) } catch (e) { other = e.message }
  check('someone else’s App Store plan can’t be used on another account', /another NextMatch account/.test(other), other);
  await iap.applyTransaction({ bundleId: 'com.nextmatch.sports', productId: 'com.nextmatch.sports.scout.monthly', transactionId: 't100', originalTransactionId: 'o100', expiresDate: Date.now() + 30 * 864e5, revocationDate: Date.now() });
  check('a refund ends the paid time', (await read('users/lf2')).paidUntil.toMillis() <= Date.now() + 1000);
  // Free forever: the owner's list.
  await setDoc(doc(as('ff1'), 'users', 'ff1'), { ...user('Gift One'), role: 'player' });
  await waitFor(async () => (await read('users/ff1'))?.launchFree);
  const r1 = await iap.compSet('Gift1@Example.com ', true, async e => e === 'gift1@example.com' ? 'ff1' : null);
  const g1 = await read('users/ff1');
  check('free forever unlocks a signed-up player for good', r1.signedUp && g1.comp === true && g1.paidUntil.toMillis() > Date.UTC(2099, 0, 1) && g1.paidSource === 'comp', JSON.stringify(g1));
  const r2 = await iap.compSet('later@example.com', true, async () => null);
  await setDoc(doc(as('ff2'), 'users', 'ff2'), { ...user('Gift Two'), role: 'player' });
  check('someone on the list who signs up later is unlocked', !r2.signedUp && await iap.compOnSignUp('ff2', 'Later@example.com') && (await read('users/ff2')).comp === true);
  check('free forever people don’t use a launch spot', (await iap.grantLaunchFree('ff2')) === 0);
  await iap.applyTransaction({ bundleId: 'com.nextmatch.sports', productId: 'com.nextmatch.sports.player.monthly', transactionId: 't200', originalTransactionId: 'o200', expiresDate: Date.now() + 864e5, revocationDate: Date.now() }, { uid: 'ff1' });
  check('a refund doesn’t end free forever', (await read('users/ff1')).paidUntil.toMillis() > Date.UTC(2099, 0, 1));
  await iap.compSet('gift1@example.com', false, async () => 'ff1');
  const g3 = await read('users/ff1');
  check('taking someone off the list ends it', g3.comp === false && g3.paidUntil.toMillis() <= Date.now() + 1000 && !((await read('comp/list')).emails || []).includes('gift1@example.com'), JSON.stringify(g3));
  let bad = ''; try { await iap.compSet('nope', true, async () => null) } catch (e) { bad = e.message }
  check('a bad email is refused', /email address/.test(bad));
  await admin(db => setDoc(doc(db, 'config/app'), { paywall: false }, { merge: true })); }

console.log('— Organizer tools');
{ const org = require('../functions/organizer.js');
  for (const u of ['oa', 'ob', 'oc']) await setDoc(doc(as(u), 'users', u), user(u.toUpperCase()));
  // An organizer-run game: the organizer enters the score and players get their points.
  await admin(db => setDoc(doc(db, 'games/og1'), { hostUid: 'oa', hostName: 'OA', sport: 'Basketball', format: '1v1', need: 'Open run', venue: 'Pan Am', city: 'Austin', when: Timestamp.fromDate(new Date(Date.now() - 36e5)), home: ['ob'], away: ['oc'], players: ['ob', 'oc'], balls: [], status: 'open', organized: true, createdAt: Timestamp.now() }));
  await updateDoc(doc(as('oa'), 'games/og1'), { status: 'confirmed', responseBy: 'oa', report: { by: 'oa', side: 'host', home: 11, away: 6, at: serverTimestamp() } });
  const fin = await waitFor(async () => { const g = await read('games/og1'); return g?.status === 'final' ? g : null });
  const ob = await read('users/ob'), oa = await read('users/oa');
  check('organizer’s score makes the game final', !!fin && fin.final?.winner === 'home', JSON.stringify(fin?.final));
  check('players get points from an organizer-run game', (ob.rp || 0) >= 100 && ob.wins === 1, JSON.stringify({ rp: ob.rp, w: ob.wins }));
  check('the organizer gets no player points', !(oa.rp > 0));
  // Weekly games: posted once it's less than a week away, once per week.
  const soonT = new Date(Date.now() + 2 * 36e5), p = org.tzParts(soonT);
  await admin(db => setDoc(doc(db, 'series/w1'), { hostUid: 'oa', hostName: 'OA', sport: 'Basketball', format: '5v5', need: 'Need players', venue: 'Pan Am', city: 'Austin', day: p.wd, hour: p.h, minute: p.mi, organized: true, active: true, firstWhen: Timestamp.fromDate(new Date(Date.now() - 6 * 864e5)), centerId: 'cx', centerName: 'Pan Am Rec' }));
  const n1 = await org.postSeriesGames();
  const games = (await admin(async db => (await getDocs(collection(db, 'games'))).docs.map(d => ({ id: d.id, ...d.data() })))).filter(g => g.seriesId === 'w1');
  check('weekly game posts the next one', n1 >= 1 && games.length === 1 && games[0].organized === true && games[0].players.length === 0 && games[0].centerName === 'Pan Am Rec', JSON.stringify(games.map(g => g.id)));
  check('posted for the right day and time (Texas)', games[0] && Math.abs(games[0].when.toMillis() - soonT.getTime()) < 6e4, games[0]?.when.toDate().toISOString());
  check('the same week isn’t posted twice', (await org.postSeriesGames()) === 0);
  const w1 = await read('series/w1');
  check('the weekly game remembers when it last posted', w1.lastWhen && Math.abs(w1.lastWhen.toMillis() - soonT.getTime()) < 6e4);
  await admin(db => updateDoc(doc(db, 'series/w1'), { active: false, lastWhen: null }));
  check('a paused weekly game posts nothing', (await org.postSeriesGames()) === 0);
  const next = org.nextMeeting({ day: 2, hour: 18, minute: 0 }, new Date('2027-07-01T12:00:00Z'));
  check('Tuesday 6 PM in summer is 11 PM UTC', next.toISOString() === '2027-07-06T23:00:00.000Z', next.toISOString());
  // Rec center followers.
  await admin(db => setDoc(doc(db, 'centers/cx'), { name: 'Pan Am Rec', city: 'Austin', ownerUid: 'oa', staff: ['oa'], followers: 0 }));
  await setDoc(doc(as('ob'), 'centers/cx/fans/ob'), { at: serverTimestamp() });
  check('following a rec center counts', !!(await waitFor(async () => (await read('centers/cx'))?.followers === 1)));
  await org.setOfficial('cx', true);
  check('the owner marks it Official', (await read('centers/cx')).official === true); }

console.log('— Alerts: open games, switches, daily limit, changes, cancel');
{ const A = require('../functions/alerts.js');
  const soon = Timestamp.fromDate(new Date(Date.now() + 5 * 36e5));
  for (const n of ['pa', 'pb', 'pc', 'pd']) await admin(db => setDoc(doc(db, 'users', n), { name: n.toUpperCase(), city: 'Waco', sports: ['Basketball'], rp: 0 }));
  await admin(db => updateDoc(doc(db, 'users/pc'), { notif: { games: false } }));
  await admin(db => updateDoc(doc(db, 'users/pd'), { alertDay: { k: lib.dayKey(), n: 3 } }));
  const og = { hostUid: 'pa', hostName: 'PA', sport: 'Basketball', format: '3v3', need: 'Casual run', venue: 'Cameron Park', city: 'Waco', when: soon, home: ['pa'], away: [], players: ['pa'], balls: [], status: 'open' };
  await A.onGameCreated('ag1', og);
  const nb = (await notifs('pb')).find(n => n.type === 'open');
  check('a new open game alerts city players', !!nb && /New 3v3 game in Waco/.test(nb.title) && /5 spots open/.test(nb.body), JSON.stringify(nb));
  check('no alert to the person who posted it', !(await notifs('pa')).some(n => n.type === 'open'));
  check('"Games near you" switched off: no alert', !(await notifs('pc')).some(n => n.type === 'open'));
  check('3 nearby alerts a day at most', !(await notifs('pd')).some(n => n.type === 'open'));
  await A.onGameCreated('ag2', { ...og, city: 'Tyler' });
  check('players in other cities aren’t alerted', (await notifs('pb')).filter(n => n.type === 'open').length === 1);
  const later = Timestamp.fromDate(new Date(Date.now() + 8 * 36e5));
  await A.onGameUpdated('ag1', { ...og, players: ['pa', 'pb'] }, { ...og, players: ['pa', 'pb'], when: later });
  check('players hear when the time changes', (await notifs('pb')).some(n => n.type === 'changed' && /New time/.test(n.body)));
  await A.onGameDeleted('ag1', { ...og, players: ['pa', 'pb'] });
  check('players hear when the game is canceled', (await notifs('pb')).some(n => n.type === 'canceled'));
  const full = { ...og, format: '1v1', players: ['pa'], home: ['pa'] };
  await A.onGameUpdated('ag3', full, { ...full, players: ['pa', 'pb'], away: ['pb'] });
  check('everyone hears when the game is full', (await notifs('pa')).some(n => n.type === 'full'));
  await A.onPostLikes('px', { uid: 'pa', likedBy: Array(9).fill('x') }, { uid: 'pa', likedBy: Array(10).fill('x'), caption: 'Dunk' });
  check('a post hitting 10 likes is celebrated', (await notifs('pa')).some(n => n.type === 'likes' && /10 likes/.test(n.title)));
  check('quiet hours: 11:45 PM and 6 AM Texas are quiet', lib.quietNow(new Date('2027-03-02T05:45:00Z')) && lib.quietNow(new Date('2027-03-02T12:00:00Z')));
  check('quiet hours: 11 PM, 7 AM and noon Texas are not', !lib.quietNow(new Date('2027-03-02T05:00:00Z')) && !lib.quietNow(new Date('2027-03-02T13:00:00Z')) && !lib.quietNow(new Date('2027-03-02T18:00:00Z')));
  // Open runs / open gyms and leagues.
  const rn = { hostUid: 'pa', hostName: 'PA', kind: 'gym', sport: 'Basketball', title: '', venue: 'Dewey Rec Center', city: 'Waco', when: soon, endsAt: Timestamp.fromMillis(soon.toMillis() + 3 * 36e5), fee: 5, pay: { how: 'cashapp', to: '$PA' }, going: ['pb'] };
  await A.onRunCreated('rn1', rn);
  const rnb = (await notifs('pb')).find(n => n.link === 'run/rn1');
  check('a new open gym alerts city players with the price', !!rnb && /Open gym in Waco/.test(rnb.title) && /\$5 to get in/.test(rnb.body), JSON.stringify(rnb));
  await A.onRunUpdated('rn1', rn, { ...rn, fee: 10 });
  check('people going hear when the price changes', (await notifs('pb')).some(n => n.type === 'changed' && /New price: \$10/.test(n.body)));
  await A.onRunDeleted('rn1', rn);
  check('people going hear when an open gym is canceled', (await notifs('pb')).some(n => n.type === 'canceled' && /Open gym canceled/.test(n.title)));
  const lgx = { type: 'season', division: 'adult', sport: 'Basketball', format: '4v4', name: 'Overtime League', city: 'Waco', organizerUid: 'pa', start: Timestamp.fromMillis(Date.now() + 20 * 864e5), entryFee: 300, maxTeams: 8, teamIds: ['t1', 't2'], info: { days: [2], from: '18:00', to: '21:00', agents: true } };
  await lib.onLeagueCreated('lg1', lgx);
  const lgn = (await notifs('pb')).find(n => n.link === 'league/lg1');
  check('a new league alerts city players (days, times, cost)', !!lgn && /New 4v4 league in Waco/.test(lgn.title) && /Tuesdays 6 PM–9 PM/.test(lgn.body) && /\$300 per team/.test(lgn.body) && /free agents/.test(lgn.body), JSON.stringify(lgn));
  await A.onLeagueUpdated('lg1', lgx, { ...lgx, info: { ...lgx.info, spotsAt: Timestamp.now() } });
  check('"spots open" tells city players how many teams are needed', (await notifs('pb')).some(n => n.type === 'signup' && /needs 6 more teams/.test(n.title)));
  // Rankings once a day: moving up.
  await admin(db => updateDoc(doc(db, 'users/pb'), { rp: 900, cityRank: 3 }));
  await admin(db => updateDoc(doc(db, 'users/pa'), { rp: 100, cityRank: 1 }));
  await A.rankJobs(new Date('2027-03-02T18:00:00Z'));
  check('moving up in your city rankings', (await notifs('pb')).some(n => n.type === 'rank' && /#1 in Waco/.test(n.title)));
  const W = require('../functions/wallet.js');
  check('Apple Wallet waits until it is set up', (await W.linkFor('pa', 'card')) === null);
  check('Wallet titles match the app', W.tierOf(0) === 'Rookie' && W.tierOf(2500) === 'Starter' && W.tierOf(12000) === 'Legend');
  check('Wallet card has a metal picture for every title', ['rookie', 'contender', 'starter', 'allcity', 'legend', 'best', 'world'].every(m => ['', '@2x', '@3x'].every(x => fs.existsSync(new URL(`../functions/wallet/card-${m}${x}.png`, import.meta.url)))));
  const WG = require('../functions/widget.js');
  const wt = await WG.tokenFor('pb');
  check('widget key is made once and kept', wt.length === 48 && (await WG.tokenFor('pb')) === wt);
  await admin(db => setDoc(doc(db, 'games/wg1'), { ...og, players: ['pb'], home: ['pb'], hostUid: 'pb' }));
  await admin(db => setDoc(doc(db, 'games/wg2'), { ...og, hostUid: 'pa' }));
  const wd = await WG.dataFor('pb');
  check('widget shows your next game', wd?.next?.id === 'wg1' && wd.next.venue === 'Cameron Park', JSON.stringify(wd?.next));
  check('widget shows open games near you (not yours)', wd?.open?.some(g => g.id === 'wg2') && !wd.open.some(g => g.id === 'wg1'), JSON.stringify(wd?.open));
  check('close to the next title', (await notifs('pb')).some(n => n.type === 'tier' && /100 points from Contender/.test(n.title)));
}

console.log(`\n${pass} passed, ${failN} failed`);
await env.cleanup(); process.exit(failN ? 1 : 0);
