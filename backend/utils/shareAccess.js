const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// After the right password is entered we hand back a short-lived key that goes
// in the download URL (?k=), because a plain <a>/<img>/<video> request can't
// carry a header. Changing the password changes `v`, which kills old keys.
const versionOf = (doc) =>
  crypto.createHash('sha256').update(doc.passwordHash || 'open').digest('hex').slice(0, 12);

const signKey = (doc, { own = false } = {}) =>
  jwt.sign({ purpose: 'share', sub: String(doc._id), v: versionOf(doc), own }, process.env.JWT_SECRET, {
    expiresIn: '2h',
  });

/** Returns { ok, own }. `own` marks a key issued to the file's owner. */
const checkKey = (doc, key) => {
  if (key) {
    try {
      const d = jwt.verify(String(key), process.env.JWT_SECRET);
      if (d.purpose === 'share' && d.sub === String(doc._id) && d.v === versionOf(doc)) {
        return { ok: true, own: !!d.own };
      }
    } catch (_) {
      /* expired or forged: fall through */
    }
  }
  return { ok: !doc.passwordHash, own: false };
};

module.exports = { signKey, checkKey };
