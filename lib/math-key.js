const crypto = require('node:crypto');

// The public site has no accounts. A device unlocks the family's profiles by opening a private
// link once; the key in it is long and random, so its hash is safe in this public repository.
// To shut out every device, replace the hash and hand out a new link.
const KEY_HASH = 'fa3180b39f9b5b7411cb8cc6d88544735bb4d4f1c7ff9f70681b5815e7f001b6';

function isFamilyKey(key, hash = KEY_HASH) {
  if (typeof key !== 'string') return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(key).digest(), Buffer.from(hash, 'hex'));
}

module.exports = { KEY_HASH, isFamilyKey };
