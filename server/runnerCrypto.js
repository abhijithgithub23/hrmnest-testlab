// ------------------------------------------------------------------
// The secure channel between the shared Test Lab (the hub) and a tester's computer (Test Lab Runner).
// Used by both sides (server/runners.js and scripts/runner.js); no database, no files.
//
// Pairing (once per computer, with a one-time code the tester takes from the dashboard):
//   • each side makes an X25519 key pair and they swap public keys;
//   • the code itself never travels: the runner proves it knows the code (HMAC over its public key) and the hub
//     proves it too (HMAC over both keys), so neither a listener nor a fake hub learns or fakes anything;
//   • the computer's key = HKDF(shared X25519 secret, salt = code). Only the two ends ever hold it.
// Every later message (both ways) is sealed with AES-256-GCM under that key: the HRMNest passwords a run needs,
// the run's log, its report files. The time and a fresh nonce are part of the sealed message, so an old message
// cannot be replayed.
// ------------------------------------------------------------------
const crypto = require('crypto');

const MAX_SKEW_MS = 5 * 60_000;

function newKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  return { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), privateKey };
}

function sharedKey(privateKey, otherPublicB64, code) {
  const other = crypto.createPublicKey({ key: Buffer.from(String(otherPublicB64), 'base64'), type: 'spki', format: 'der' });
  const shared = crypto.diffieHellman({ privateKey, publicKey: other });
  return Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.from(normCode(code)), Buffer.from('testlab-runner-v1'), 32));
}

/** Codes are shown in groups (ABCD-EFGH-JK); dashes, spaces and case do not matter. */
function normCode(code) { return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

const hmac = (code, ...parts) => crypto.createHmac('sha256', normCode(code)).update(parts.join('|')).digest('hex');
/** The runner's proof that it knows the code (sent instead of the code). */
const runnerProof = (code, runnerPublic) => hmac(code, 'runner', runnerPublic);
/** The hub's proof that it knows the code (the runner checks it before it trusts the hub's key). */
const hubProof = (code, hubPublic, runnerPublic) => hmac(code, 'hub', hubPublic, runnerPublic);
const sameText = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const newNonce = () => crypto.randomBytes(12).toString('hex');

/** A new one-time code: 10 letters and digits (no 0/O/1/I), shown as ABCD-EFGH-JK. */
function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(10);
  const raw = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/**
 * Seals a message. aad binds it to where it goes (the runner and the path, or the request it answers),
 * so a sealed message cannot be moved to another call. n = the message's nonce (an answer is bound to its question's).
 */
function seal(key, aad, data, n = newNonce()) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad));
  const plain = Buffer.from(JSON.stringify({ t: Date.now(), n, data }));
  const d = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv: iv.toString('base64'), d: d.toString('base64'), g: cipher.getAuthTag().toString('base64') };
}

/** Opens a sealed message; throws when it was changed, sealed with another key, or is too old. Returns { data, n, t }. */
function open(key, aad, box) {
  if (!box || typeof box !== 'object') throw new Error('Not a sealed message.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(String(box.iv || ''), 'base64'));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(String(box.g || ''), 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(String(box.d || ''), 'base64')), decipher.final()]);
  const msg = JSON.parse(plain.toString('utf8'));
  if (Math.abs(Date.now() - Number(msg.t)) > MAX_SKEW_MS) throw new Error('The message is too old (or the two computers\' clocks differ by more than 5 minutes).');
  return msg;
}

module.exports = { newNonce, newKeyPair, sharedKey, normCode, runnerProof, hubProof, sameText, newCode, seal, open, MAX_SKEW_MS };
