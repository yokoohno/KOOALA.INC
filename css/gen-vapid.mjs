// Membuat sepasang kunci VAPID untuk Web Push.  Jalankan:  node scripts/gen-vapid.mjs
import { generateKeyPairSync } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pub = publicKey.export({ format: 'jwk' }), prv = privateKey.export({ format: 'jwk' });
const b = (s) => Buffer.from(s, 'base64url');
const uncompressed = Buffer.concat([Buffer.from([4]), b(pub.x), b(pub.y)]).toString('base64url');
console.log('VAPID_PUBLIC_KEY  =', uncompressed);
console.log('VAPID_PRIVATE_KEY =', prv.d);
console.log('\nSimpan keduanya sebagai secret Cloudflare (wrangler secret put VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).');
