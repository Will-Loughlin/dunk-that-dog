// The scavenger-hunt prize. The link is never in the code: prize-box.js holds it encrypted
// (AES-GCM, key stretched from the password with PBKDF2; see tools/seal_prize.mjs).
// Only the right password gives a key that opens the box, so a wrong one just returns null.
import box from './prize-box.js';

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// WebCrypto only works on https (or localhost), which GitHub Pages is.
export const canOpen = () => !!globalThis.crypto?.subtle;

export async function openPrize(password) {
  const pw = password.trim().toLowerCase(); // same as the sealing script: forgiving of phone keyboards
  if (!pw || !canOpen()) return null;
  try {
    const { subtle } = crypto;
    const base = await subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    const key = await subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(box.salt), iterations: box.iterations },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data));
    return new TextDecoder().decode(plain);
  } catch {
    return null; // wrong password
  }
}

// The clue, lightly disguised so it isn't sitting in the page source or turning up in a
// search of the repo. (Anyone who digs can still decode it; the link is what's locked.)
const CLUE = 'RG9nIGR1bmtlZCwgeW91ciBwcml6ZSBhd2FpdHMgYmVoaW5kIHRoZSByZWQgYnV0dGVyZmx5IG9mIEFyaWFtaXM=';
export const clue = () => new TextDecoder().decode(bytes(CLUE));
