// Lock the prize link with the password, so the link itself is never in the code or the repo.
//
//   PRIZE_URL='https://...' PRIZE_PASSWORD='...' node tools/seal_prize.mjs
//
// Writes js/prize-box.js: a random salt, an IV and the link encrypted with AES-GCM under a key
// stretched from the password with PBKDF2. The game tries to open the box with whatever the
// player types; only the right password opens it (AES-GCM refuses anything else).
// Passwords are compared trimmed and in lower case, so a phone keyboard's capital or trailing space is fine.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto as crypto } from 'node:crypto';

export const ITERATIONS = 300000;
export const norm = (p) => p.trim().toLowerCase();
const b64 = (u8) => Buffer.from(u8).toString('base64');

export async function keyFrom(password, salt, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function open(box, password) {
  const salt = Buffer.from(box.salt, 'base64'), iv = Buffer.from(box.iv, 'base64');
  const key = await keyFrom(password, salt, box.iterations);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, Buffer.from(box.data, 'base64'));
  return new TextDecoder().decode(plain);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = process.env.PRIZE_URL, password = process.env.PRIZE_PASSWORD;
  if (!url || !password) { console.error('Set PRIZE_URL and PRIZE_PASSWORD'); process.exit(1); }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(url)));
  const box = { iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(data) };
  fs.writeFileSync(new URL('../js/prize-box.js', import.meta.url),
    '// The prize link, locked with the password. Made by tools/seal_prize.mjs: do not edit by hand.\n' +
    `export default ${JSON.stringify(box, null, 2)};\n`);
  // check it opens with the password (and only the password) before trusting it
  const back = await open(box, password);
  let wrongOpens = false;
  try { await open(box, password + 'x'); wrongOpens = true; } catch { /* good */ }
  console.log(back === url ? 'sealed: opens with the password and gives back the exact link' : 'MISMATCH');
  console.log(wrongOpens ? 'PROBLEM: a wrong password opened it' : 'a wrong password is refused');
}
