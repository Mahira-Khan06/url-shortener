const crypto = require('crypto');

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'; // base62
const CODE_LENGTH = 7; // 62^7 is about 3.5 trillion combinations

// 248 = 62 * 4. Bytes at or above it are skipped so every character
// is equally likely (avoids modulo bias).
const MAX_UNBIASED = 248;

function generateCode(length = CODE_LENGTH) {
  let out = '';
  while (out.length < length) {
    const bytes = crypto.randomBytes(length * 2);
    for (const b of bytes) {
      if (b < MAX_UNBIASED && out.length < length) {
        out += ALPHABET[b % 62];
      }
    }
  }
  return out;
}

module.exports = { generateCode, CODE_LENGTH };
