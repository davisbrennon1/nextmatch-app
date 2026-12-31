// Data for the iPhone home and lock screen widgets ("Next game", "Open games").
// The app asks widgetToken for a private key (widgetTokens/{uid}, no client access) and saves it where the widget
// can read it; the widget then calls /widget?t=KEY every 30 minutes or so.
const crypto = require('crypto');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const db = () => getFirestore();
const TIERS = [['Rookie', 0], ['Contender', 1000], ['Starter', 2500], ['All-City', 5000], ['Legend', 10000]];
const spots = g => Math.max(0, (parseInt(g.format) || 0) * 2 - (g.players || []).length);
const shape = g => ({ id: g.id, format: g.format, sport: g.sport, venue: g.venue, when: g.when.toDate().toISOString(), spots: spots(g) });

async function tokenFor(uid) {
  const ref = db().doc(`widgetTokens/${uid}`), d = (await ref.get()).data();
  if (d?.token) return d.token;
  const token = crypto.randomBytes(24).toString('hex');
  await ref.set({ token, at: Timestamp.now() });
  return token;
}
async function dataFor(uid) {
  const u = (await db().doc(`users/${uid}`).get()).data(); if (!u) return null;
  const now = Timestamp.now();
  const mine = await db().collection('games').where('players', 'array-contains', uid).where('when', '>=', now).orderBy('when', 'desc').limit(20).get();
  const next = mine.docs.map(d => ({ id: d.id, ...d.data() })).filter(g => g.status === 'open').sort((a, b) => a.when.toMillis() - b.when.toMillis())[0];
  const city = u.city ? await db().collection('games').where('city', '==', u.city).where('when', '>=', now).orderBy('when').limit(25).get() : { docs: [] };
  const open = city.docs.map(d => ({ id: d.id, ...d.data() })).filter(g => g.status === 'open' && !g.leagueId && !g.challengedUid && !(g.players || []).includes(uid) && spots(g) > 0).slice(0, 3);
  return { name: u.name || '', rp: u.rp || 0, tier: [...TIERS].reverse().find(([, m]) => (u.rp || 0) >= m)[0], city: u.city || '', next: next ? shape(next) : null, open: open.map(shape) };
}
async function handle(req, res) {
  const t = String(req.query.t || '');
  if (!/^[a-f0-9]{48}$/.test(t)) return res.status(400).json({});
  const q = await db().collection('widgetTokens').where('token', '==', t).limit(1).get();
  if (q.empty) return res.status(404).json({});
  const d = await dataFor(q.docs[0].id);
  return d ? res.set('Cache-Control', 'private, max-age=300').json(d) : res.status(404).json({});
}
module.exports = { tokenFor, dataFor, handle };
