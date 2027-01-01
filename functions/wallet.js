// Apple Wallet passes: the NextMatch player card and the Proving Ground golden ticket.
//
// - The app asks walletLink for a short-lived link; opening it on an iPhone shows Apple's "Add to Apple Wallet" sheet.
// - Passes are signed with the Pass Type ID certificate. The "Set up Apple Wallet" workflow makes it and saves it
//   in private/wallet (passTypeId, teamId, certPem, keyPem); players can't read that document.
// - Apple's pass web service (Wallet calls /wallet/v1/...) keeps cards up to date: after a game, the server pushes an
//   empty message to each phone that saved the card, and the phone downloads the new card (points, record, next game).
const crypto = require('crypto');
const zlib = require('zlib');
const http2 = require('http2');
const fs = require('fs');
const path = require('path');
const forge = require('node-forge');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

const db = () => getFirestore();
const SITE = () => process.env.SITE_URL || `https://${process.env.GCLOUD_PROJECT}.web.app`;
const BASE = () => `https://us-central1-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/wallet`;
const TIERS = [['Rookie', 0], ['Contender', 1000], ['Starter', 2500], ['All-City', 5000], ['Legend', 10000]];
const tierOf = rp => [...TIERS].reverse().find(([, m]) => (rp || 0) >= m)[0];
// The card wears the same metal as the player card in the app (colors from .m-* in styles.css): the strip picture is
// the brushed, scratched metal (card-{metal}.png, diamonds for Best in the World), and the rest of the pass matches it.
const METAL = { rookie: ['rgb(20,24,28)', 'rgb(255,255,255)', 'rgb(200,204,208)'], contender: ['rgb(43,143,210)', 'rgb(8,34,58)', 'rgb(20,60,95)'],
  starter: ['rgb(11,94,63)', 'rgb(255,255,255)', 'rgb(190,235,215)'], allcity: ['rgb(138,75,23)', 'rgb(255,255,255)', 'rgb(250,220,190)'],
  legend: ['rgb(230,235,240)', 'rgb(22,33,43)', 'rgb(70,82,94)'], best: ['rgb(247,215,106)', 'rgb(42,28,0)', 'rgb(90,62,6)'], world: ['rgb(247,215,106)', 'rgb(42,28,0)', 'rgb(90,62,6)'] };
async function metalOf(uid, u) {
  const top = await db().collection('users').orderBy('rp', 'desc').limit(1).get().catch(() => null);
  if ((u.rp || 0) > 0 && top?.docs[0]?.id === uid) return ['world', 'Best in the World'];
  if ((u.rp || 0) > 0 && u.cityRank === 1) return ['best', 'Best in the City'];
  const t = tierOf(u.rp); return [t.toLowerCase().replace(/[^a-z]/g, ''), t];
}
const IMG = Object.fromEntries(fs.readdirSync(path.join(__dirname, 'wallet')).filter(f => f.endsWith('.png')).map(f => [f, fs.readFileSync(path.join(__dirname, 'wallet', f))]));

let CREDS = null, WWDR = null;
async function creds() {
  if (CREDS && CREDS.at > Date.now() - 10 * 6e4) return CREDS;
  const d = (await db().doc('private/wallet').get()).data();
  CREDS = d && d.certPem && d.keyPem && d.passTypeId ? { ...d, at: Date.now() } : null;
  return CREDS;
}
// Apple's intermediate certificate (WWDR G4), needed in every pass signature.
async function wwdr() {
  if (WWDR) return WWDR;
  const r = await fetch('https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer');
  if (!r.ok) throw new Error('Could not download Apple WWDR certificate');
  const der = Buffer.from(await r.arrayBuffer());
  WWDR = forge.pki.certificateFromAsn1(forge.asn1.fromDer(der.toString('binary')));
  return WWDR;
}
const hmac = (c, s) => crypto.createHmac('sha256', c.keyPem).update(s).digest('hex').slice(0, 40);

// A plain (stored, not compressed) zip file.
function zip(files) {
  const parts = [], dir = []; let off = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name), crc = zlib.crc32(data) >>> 0, h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(33, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(33, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, n, data); dir.push(c, n); off += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22), cnt = Object.keys(files).length;
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cnt, 8); e.writeUInt16LE(cnt, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, d, e]);
}
// Detached PKCS #7 signature of manifest.json, as Wallet requires.
function signManifest(manifest, c, inter) {
  const p7 = forge.pkcs7.createSignedData(), cert = forge.pki.certificateFromPem(c.certPem), key = forge.pki.privateKeyFromPem(c.keyPem);
  p7.content = forge.util.createBuffer(manifest.toString('binary'));
  p7.addCertificate(cert); p7.addCertificate(inter);
  p7.addSigner({ key, certificate: cert, digestAlgorithm: forge.pki.oids.sha256, authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: new Date() }] });
  p7.sign({ detached: true });
  return Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary');
}
// images: file names, or [name in the pass, our file] pairs (the card's strip picks its metal).
async function pkpass(json, images) {
  const c = await creds(); if (!c) throw new Error('wallet-not-set-up');
  const pairs = images.map(f => Array.isArray(f) ? f : [f, f]).filter(([, f]) => IMG[f]);
  const files = { 'pass.json': Buffer.from(JSON.stringify(json)), ...Object.fromEntries(pairs.map(([n, f]) => [n, IMG[f]])) };
  const manifest = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(files).map(([n, b]) => [n, crypto.createHash('sha1').update(b).digest('hex')]))));
  return zip({ ...files, 'manifest.json': manifest, signature: signManifest(manifest, c, await wwdr()) });
}

async function nextGame(uid) {
  const q = await db().collection('games').where('players', 'array-contains', uid).where('when', '>=', Timestamp.now()).orderBy('when', 'desc').limit(20).get();
  return q.docs.map(d => ({ id: d.id, ...d.data() })).filter(g => g.status === 'open').sort((a, b) => a.when.toMillis() - b.when.toMillis())[0] || null;
}
const whenText = g => g.when.toDate().toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const common = (c, serial, description) => ({
  formatVersion: 1, passTypeIdentifier: c.passTypeId, teamIdentifier: c.teamId, serialNumber: serial, organizationName: 'NextMatch Sports', description,
  webServiceURL: BASE(), authenticationToken: hmac(c, 'auth:' + serial), sharingProhibited: true,
  backgroundColor: 'rgb(10,10,10)', foregroundColor: 'rgb(246,241,228)', labelColor: 'rgb(240,201,74)',
});

// The player card: name, title, points, record, city rank, next game (and its court for the lock screen).
async function cardPass(uid) {
  const c = await creds(), u = (await db().doc(`users/${uid}`).get()).data(); if (!u) throw new Error('no-user');
  const g = await nextGame(uid), serial = `card-${uid}`, [metal, title] = await metalOf(uid, u), [bg, fg, lb] = METAL[metal] || METAL.rookie;
  // Store card style: the only pass style with a full-width picture behind the big number, like the app's card.
  const json = { ...common(c, serial, 'NextMatch player card'), backgroundColor: bg, foregroundColor: fg, labelColor: lb,
    storeCard: {
      headerFields: [{ key: 'tier', label: 'TITLE', value: title, changeMessage: 'New title: %@' }],
      primaryFields: [{ key: 'rp', label: 'PLAYER POINTS', value: u.rp || 0, numberStyle: 'PKNumberStyleDecimal', changeMessage: 'Player points: %@' }],
      secondaryFields: [{ key: 'name', label: (u.city || '').split(',')[0].toUpperCase() || 'PLAYER', value: u.name || 'Player' }, { key: 'rec', label: 'RECORD', value: `${u.wins || 0}-${u.losses || 0}` }, ...(u.cityRank ? [{ key: 'rank', label: 'CITY RANK', value: `#${u.cityRank}`, changeMessage: 'You are %@ in your city' }] : [])],
      auxiliaryFields: g ? [{ key: 'next', label: 'NEXT GAME', value: `${g.format} · ${whenText(g)}`, changeMessage: 'Next game: %@' }, { key: 'at', label: 'WHERE', value: g.venue }] : [{ key: 'next', label: 'NEXT GAME', value: 'Find one in the app' }],
      backFields: [{ key: 'about', label: 'NextMatch Sports', value: 'Pickup basketball and flag football in Texas. Your card updates after every game.' }, { key: 'link', label: 'Your profile', value: `${SITE()}/#profile/${uid}` }],
    },
    barcodes: [{ format: 'PKBarcodeFormatQR', message: `${SITE()}/#profile/${uid}`, messageEncoding: 'iso-8859-1', altText: 'Scan to see my NextMatch profile' }],
    ...(g ? { relevantDate: g.when.toDate().toISOString(), ...(typeof g.venueLat === 'number' ? { locations: [{ latitude: g.venueLat, longitude: g.venueLng, relevantText: `${g.format} at ${g.venue}, ${whenText(g)}` }] } : {}) } : {}),
  };
  json.logoText = 'NextMatch'; // drawn in the card's own text color, so it shows on every metal (the gold logo picture wouldn't on gold)
  return pkpass(json, ['icon.png', 'icon@2x.png', 'icon@3x.png', ['strip.png', `card-${metal}.png`], ['strip@2x.png', `card-${metal}@2x.png`], ['strip@3x.png', `card-${metal}@3x.png`]]);
}
// The golden ticket for a Proving Ground spot (only for a player with a claimed spot).
async function ticketPass(uid, eid, PG_EVENTS) {
  const c = await creds(), ev = PG_EVENTS[eid]; if (!ev) throw new Error('no-event');
  const claim = await db().doc(`pgEntries/${eid}/claims/${uid}`).get(); if (!claim.exists) throw new Error('no-claim');
  const u = (await db().doc(`users/${uid}`).get()).data() || {}, serial = `pg-${eid}-${uid}`;
  const json = { ...common(c, serial, `${ev.name} golden ticket`),
    eventTicket: {
      headerFields: [{ key: 'pg', label: 'PROVING GROUND', value: 'Qualified' }],
      primaryFields: [{ key: 'ev', label: 'TOURNAMENT', value: ev.name }],
      secondaryFields: [{ key: 'who', label: 'PLAYER', value: u.name || 'Player' }, { key: 'city', label: 'CITY', value: ev.city || 'Dallas, TX' }],
      auxiliaryFields: [{ key: 'when', label: 'DATE', value: ev.date || 'Coming soon' }, { key: 'entry', label: 'ENTRY', value: 'No entry fee' }],
      backFields: [{ key: 'about', label: 'Golden ticket', value: 'You earned a spot in a NextMatch cash-prize tournament. Dates and prizes are announced in the app.' }],
    },
    barcodes: [{ format: 'PKBarcodeFormatQR', message: `${SITE()}/#profile/${uid}`, messageEncoding: 'iso-8859-1', altText: 'Show this at check-in' }],
  };
  return pkpass(json, ['icon.png', 'icon@2x.png', 'icon@3x.png', 'logo.png', 'logo@2x.png', 'logo@3x.png', 'strip.png', 'strip@2x.png', 'strip@3x.png']);
}

// A link the signed-in player opens to add a pass (good for 10 minutes).
async function linkFor(uid, kind) {
  const c = await creds(); if (!c) return null;
  const e = Date.now() + 10 * 6e4;
  return `${BASE()}/get?u=${encodeURIComponent(uid)}&k=${encodeURIComponent(kind)}&e=${e}&s=${hmac(c, `get:${uid}:${kind}:${e}`)}`;
}

// Tell phones that saved a player's card that it changed.
async function touch(uids) {
  const c = await creds(); if (!c) return 0;
  let sent = 0;
  for (const uid of new Set(uids.filter(Boolean))) {
    const serial = `card-${uid}`, regs = await db().collection('walletReg').where('serial', '==', serial).get();
    if (regs.empty) continue;
    await db().doc(`walletPass/${serial}`).set({ at: FieldValue.serverTimestamp() });
    for (const r of regs.docs) if (await apnsPush(c, r.data().pushToken)) sent++;
  }
  return sent;
}
function apnsPush(c, token) {
  return new Promise(resolve => {
    let s; try { s = http2.connect('https://api.push.apple.com', { cert: c.certPem, key: c.keyPem }) } catch { return resolve(false) }
    s.on('error', () => resolve(false));
    const req = s.request({ ':method': 'POST', ':path': `/3/device/${token}`, 'apns-topic': c.passTypeId, 'content-type': 'application/json' });
    req.on('response', h => { resolve(h[':status'] === 200); s.close() }); req.on('error', () => { resolve(false); s.close() });
    req.end('{}');
  });
}

// The pass web service (Apple's Wallet calls these) plus /get for adding a pass.
async function handle(req, res, PG_EVENTS) {
  const c = await creds(); if (!c) return res.status(503).send('Apple Wallet is not set up yet.');
  const parts = req.path.split('/').filter(Boolean), auth = String(req.get('Authorization') || '').replace(/^ApplePass /, '');
  const send = async (serial) => {
    const buf = serial.startsWith('card-') ? await cardPass(serial.slice(5)) : await (async () => { const m = serial.match(/^pg-(pg-[a-z]+)-(.+)$/); if (!m) throw new Error('bad'); return ticketPass(m[2], m[1], PG_EVENTS) })();
    res.set('Content-Type', 'application/vnd.apple.pkpass').set('Last-Modified', new Date().toUTCString()).set('Content-Disposition', 'attachment; filename="nextmatch.pkpass"').send(buf);
  };
  try {
    if (parts[0] === 'get') {
      const { u, k, e, s } = req.query;
      if (!u || !k || !(+e > Date.now()) || s !== hmac(c, `get:${u}:${k}:${e}`)) return res.status(403).send('This link has expired. Tap Add to Apple Wallet again.');
      return await send(k === 'card' ? `card-${u}` : `pg-${k}-${u}`);
    }
    if (parts[0] !== 'v1') return res.status(404).send('');
    if (parts[1] === 'log') return res.status(200).send('');
    if (parts[1] === 'devices' && parts[3] === 'registrations') {
      const device = parts[2], serial = parts[5];
      if (req.method === 'GET') {
        const since = +req.query.passesUpdatedSince || 0, regs = await db().collection('walletReg').where('device', '==', device).get();
        const serials = [];
        for (const r of regs.docs) { const at = (await db().doc(`walletPass/${r.data().serial}`).get()).data()?.at?.toMillis?.() || 0; if (at > since) serials.push(r.data().serial) }
        return serials.length ? res.json({ serialNumbers: serials, lastUpdated: String(Date.now()) }) : res.status(204).send('');
      }
      if (auth !== hmac(c, 'auth:' + serial)) return res.status(401).send('');
      const ref = db().doc(`walletReg/${crypto.createHash('sha1').update(device + serial).digest('hex')}`);
      if (req.method === 'DELETE') { await ref.delete(); return res.status(200).send('') }
      const had = (await ref.get()).exists;
      await ref.set({ device, serial, pushToken: req.body?.pushToken || '', at: FieldValue.serverTimestamp() });
      return res.status(had ? 200 : 201).send('');
    }
    if (parts[1] === 'passes') { const serial = parts[3]; if (auth !== hmac(c, 'auth:' + serial)) return res.status(401).send(''); return await send(serial) }
    return res.status(404).send('');
  } catch (e) { console.error('wallet', e.message); return res.status(e.message === 'no-claim' ? 403 : 500).send('Could not make the pass.') }
}

module.exports = { cardPass, ticketPass, linkFor, touch, handle, zip, signManifest, tierOf, creds };
