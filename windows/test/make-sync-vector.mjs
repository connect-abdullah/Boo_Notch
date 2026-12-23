// Writes sync-vector.json: one fixed handshake and its first frames, computed with Node's crypto from the description
// in src/core/sync.ts. The Windows and the Mac tests both check themselves against it, so the two can't drift apart.
import crypto from 'node:crypto';
import fs from 'node:fs';
const PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const priv = (n) => crypto.createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.alloc(32, n)]), format: 'der', type: 'pkcs8' });
const pub = (k) => crypto.createPublicKey(k).export({ type: 'spki', format: 'der' }).subarray(-32);
const pc = priv(1), mac = priv(2), shared = Buffer.alloc(32, 3);
const pcHello = Buffer.from(JSON.stringify({ v: 1, id: 'pc', pk: pub(pc).toString('base64') }));
const macHello = Buffer.from(JSON.stringify({ v: 1, pk: pub(mac).toString('base64') }));
const ikm = Buffer.concat([crypto.diffieHellman({ privateKey: pc, publicKey: crypto.createPublicKey(mac) }), shared]);
const okm = Buffer.from(crypto.hkdfSync('sha256', ikm, crypto.createHash('sha256').update(pcHello).update(macHello).digest(), 'boo-sync-1', 64));
const seal = (key, n, text) => {
  const nonce = Buffer.alloc(12); nonce.writeBigUInt64BE(BigInt(n), 4);
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
  return Buffer.concat([c.update(text), c.final(), c.getAuthTag()]).toString('base64');
};
fs.writeFileSync(new URL('./sync-vector.json', import.meta.url), JSON.stringify({
  pcPrivate: Buffer.alloc(32, 1).toString('base64'), macPrivate: Buffer.alloc(32, 2).toString('base64'), shared: shared.toString('base64'),
  pcHello: pcHello.toString(), macHello: macHello.toString(),
  pcToMac: [seal(okm.subarray(0, 32), 0, 'hello mac'), seal(okm.subarray(0, 32), 1, 'again')], macToPC: [seal(okm.subarray(32), 0, 'hello pc')],
  code: { address: [192, 168, 1, 23], secret: Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x7f]).toString('base64'), text: 'R2M0-25YY-NPZE-Y03Z' },
  text: [
    { mac: 'a', pc: 'a', out: 'a' }, { mac: 'new', pc: 'old', base: 'old', out: 'new' }, { mac: 'old', pc: 'new', base: 'old', out: 'new' },
    { mac: '', pc: 'kept', out: 'kept' }, { mac: '', pc: 'old', base: 'old', out: '' }, { mac: 'from mac', pc: 'from pc', base: 'x', out: 'from mac\n\nfrom pc' },
    { mac: 'one two', pc: 'one', base: 'x', out: 'one two' },
  ],
}, null, 2) + '\n');
