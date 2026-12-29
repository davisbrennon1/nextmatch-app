// Makes the Apple Maps (MapKit JS) key the app uses and writes it into public/apple-maps.js.
// Run by GitHub when it publishes the site and builds the iPhone app. Needs APPLE_TEAM_ID, MAPKIT_KEY_ID and
// MAPKIT_KEY (the .p8 file's text). Without them it leaves the file alone and the map stays OpenStreetMap.
// The key lasts a year; every publish or build makes a fresh one.
import { createPrivateKey, sign } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const { APPLE_TEAM_ID: team, MAPKIT_KEY_ID: kid, MAPKIT_KEY: pem } = process.env;
if (!team || !kid || !pem) { console.log('No Apple Maps key in the GitHub secrets yet: the map stays OpenStreetMap.'); process.exit(0) }
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64({ alg: 'ES256', kid: kid.trim(), typ: 'JWT' }), body = b64({ iss: team.trim(), iat: now, exp: now + 365 * 86400 });
let key;
try { key = createPrivateKey(pem.includes('BEGIN') ? pem : `-----BEGIN PRIVATE KEY-----\n${pem.trim()}\n-----END PRIVATE KEY-----`) }
catch { console.log('::error::The MAPKIT_KEY secret is not a whole .p8 key file. Paste the full file text again.'); process.exit(1) }
const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
writeFileSync(new URL('../public/apple-maps.js', import.meta.url), `// Made by scripts/apple-maps-token.mjs on ${new Date().toISOString().slice(0, 10)}.\nexport const APPLE_MAPS_TOKEN = '${head}.${body}.${sig}';\n`);
console.log('Apple Maps key written (good for a year).');
// Ask Apple whether it accepts the key, the way the map does when it starts, from the website and from inside
// the iPhone app. Only the answer's status is printed. Never stops the publish.
for (const [where, origin] of [['the website', 'https://nextmatch-9a6eb.web.app'], ['inside the iPhone app', 'capacitor://localhost'], ['no address', '']]) {
  try {
    const r = await fetch('https://cdn.apple-mapkit.com/ma/bootstrap?apiVersion=2&mkjsVersion=5.79.95&poi=1', {
      headers: { Authorization: `Bearer ${head}.${body}.${sig}`, ...(origin ? { Origin: origin, Referer: origin + '/' } : {}) } });
    const why = r.ok ? '' : ' ' + (await r.text()).replace(/\s+/g, ' ').slice(0, 200);
    console.log(`Apple's answer for ${where}: ${r.status} ${r.ok ? 'ACCEPTED' : 'REFUSED'}${why}`);
  } catch (e) { console.log(`Could not ask Apple (${where}):`, e.message) }
}
