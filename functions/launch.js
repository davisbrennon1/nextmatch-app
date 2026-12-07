// Launch courts: courts and fields NextMatch adds to the Map when it launches in a new city, so the first
// players there see named spots with notes (they show in color, like spots players add). Each one's exact
// spot comes from the OpenStreetMap list the app already uses (venues.js), matched by park name.
// Added once per list: config/migrations.launchPlaces holds the list's version.
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const venues = require('./venues');

const LAUNCH_VERSION = 'dallas-1';
const LAUNCH_PLACES = [
  { id: 'dal-reverchon', city: 'Dallas, TX', match: 'Reverchon', name: 'Reverchon Park Courts', kind: 'Basketball court', sports: ['Basketball'],
    address: '3505 Maple Ave, Dallas, TX 75219', notes: 'One of the most popular pickup runs in Dallas, with several full courts.' },
  { id: 'dal-kiest', city: 'Dallas, TX', match: 'Kiest', name: 'Kiest Park Courts', kind: 'Basketball court', sports: ['Basketball'],
    address: '3080 S Hampton Rd, Dallas, TX 75224', notes: 'Big Oak Cliff run with lit courts and a recreation center on site.' },
  { id: 'dal-tietze', city: 'Dallas, TX', match: 'Tietze', name: 'Tietze Park Courts', kind: 'Basketball court', sports: ['Basketball'],
    address: '6000 Velasco Ave, Dallas, TX 75214', notes: 'Neighborhood courts in East Dallas.' },
  { id: 'dal-fretz', city: 'Dallas, TX', match: 'Fretz', name: 'Fretz Park Fields', kind: 'Field', sports: ['Flag football'],
    address: '6950 Belt Line Rd, Dallas, TX 75254', notes: 'Adult flag football leagues play here on weeknights.' },
  { id: 'fb-gussie-field', city: 'Farmers Branch, TX', match: 'Gussie Field', name: 'Gussie Field Watterworth Park Courts', kind: 'Basketball court', sports: ['Basketball'],
    address: 'Gussie Field Watterworth Park, Farmers Branch, TX', notes: 'Several lit courts, good for evening runs.' },
  { id: 'irv-trinity-view', city: 'Irving, TX', match: 'Trinity View', name: 'Trinity View Park Fields', kind: 'Field', sports: ['Flag football'],
    address: 'Trinity View Park, Irving, TX', notes: 'Adult flag football leagues play here on weeknights.' },
];

// Finds a launch court in a city's map list: a court or field of the same kind in that park, or else the
// park itself. Returns { lat, lng } or null.
function findSpot(spec, list) {
  const m = spec.match.toLowerCase(), has = v => `${v.name} ${v.park || ''}`.toLowerCase().includes(m);
  const hit = list.find(v => v.kind === spec.kind && has(v)) || list.find(v => v.kind === 'Sports court' && has(v)) || list.find(v => v.kind === 'Park' && has(v));
  return hit ? { lat: hit.lat, lng: hit.lng } : null;
}

// Adds the launch courts that aren't there yet. Runs from the 15-minute job until every court is placed
// (a court the map can't find is tried again next time).
async function seedLaunchPlaces({ getVenues = venues.getVenues } = {}) {
  const db = getFirestore(), flag = db.doc('config/migrations');
  if ((await flag.get()).data()?.launchPlaces === LAUNCH_VERSION) return 0;
  const lists = {}, missing = [];
  let added = 0;
  for (const p of LAUNCH_PLACES) {
    const ref = db.doc(`places/${p.id}`);
    if ((await ref.get()).exists) continue;
    try { lists[p.city] ??= (await getVenues(p.city)).venues || [] } catch (e) { lists[p.city] = null; console.error('launch places map', p.city, e) }
    const spot = lists[p.city] && findSpot(p, lists[p.city]);
    if (!spot) { missing.push(p.id); continue }
    await ref.set({ name: p.name, kind: p.kind, sports: p.sports, access: 'Public', cost: 'Free', price: 0, priceUnit: '', address: p.address, notes: p.notes,
      city: p.city, lat: spot.lat, lng: spot.lng, addedBy: 'nextmatch', addedByName: 'NextMatch', launch: true, createdAt: FieldValue.serverTimestamp() });
    added++;
  }
  if (!missing.length) await flag.set({ launchPlaces: LAUNCH_VERSION }, { merge: true });
  else console.log('launch places not found on the map yet', missing.join(', '));
  return added;
}

module.exports = { LAUNCH_PLACES, LAUNCH_VERSION, findSpot, seedLaunchPlaces };
