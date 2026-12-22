const crypto = require('crypto');

// RFC 6238 time-based one-time codes (SHA-1, 6 digits, 30s) — what Google
// Authenticator, Authy and similar apps use.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const generateSecret = () =>
  Array.from(crypto.randomBytes(32), (b) => ALPHABET[b & 31]).join('');

const base32Decode = (str) => {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of str.toUpperCase().replace(/=+$/, '')) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 255);
      value &= (1 << bits) - 1;
    }
  }
  return Buffer.from(out);
};

const codeAt = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
};

/** Returns the matching time step, or null. Allows one step of clock drift. */
const verify = (secret, code, now = Date.now()) => {
  const given = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(given)) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current, current - 1, current + 1]) {
    if (crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(given))) return step;
  }
  return null;
};

const otpauthUrl = (secret, email) =>
  `otpauth://totp/${encodeURIComponent(`ShareVault:${email}`)}?secret=${secret}&issuer=ShareVault`;

module.exports = { generateSecret, codeAt, verify, otpauthUrl };
