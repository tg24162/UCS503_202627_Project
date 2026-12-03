import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Password hashing for LOCAL (on-device) authentication.
 *
 * PBKDF2-HMAC-SHA256 with a per-user random 16-byte salt. The iteration count is
 * stored per user, so it can be raised later without invalidating old accounts.
 *
 * In the Android app the derivation runs natively (modules/receipt-ocr,
 * NativeCryptoModule.kt), which allows 310,000 iterations (OWASP guidance for
 * PBKDF2-SHA256 is in this range) while staying under a second. Where the native
 * module is absent (unit tests on Node, Expo Go), the pure-JS implementation is used
 * with a lower default, because pure JS on Hermes takes several seconds per 30k.
 * Both produce identical bytes for the same inputs, so either can verify any stored hash.
 */
export const PBKDF2_ITERATIONS_NATIVE = 310_000;
export const PBKDF2_ITERATIONS_JS = 30_000;

type Pbkdf2Impl = (passwordHex: string, saltHex: string, iterations: number, keyLength: number) => Promise<string>;
let nativePbkdf2: Pbkdf2Impl | null = null;

/** Registers the native PBKDF2 implementation (called at app start when available). */
export function setNativePbkdf2(fn: Pbkdf2Impl | null) {
  nativePbkdf2 = fn;
}

/** Iteration count for NEW hashes on this runtime. */
export function defaultIterations(): number {
  return nativePbkdf2 ? PBKDF2_ITERATIONS_NATIVE : PBKDF2_ITERATIONS_JS;
}

type RandomSource = (n: number) => Uint8Array;
let randomSource: RandomSource | null = null;

/** Must be called at start-up with a cryptographically secure RNG (expo-crypto / node:crypto). */
export function setRandomSource(fn: RandomSource) {
  randomSource = fn;
}

export function randomBytes(n: number): Uint8Array {
  if (!randomSource) throw new Error('Secure random source not configured');
  return randomSource(n);
}

/** PBKDF2-HMAC-SHA256 over the UTF-8 bytes of `secret`; native when available. */
export async function pbkdf2Hex(secret: string, saltHex: string, iterations: number, keyLength = 32): Promise<string> {
  const pw = utf8ToBytes(secret);
  if (nativePbkdf2) return nativePbkdf2(bytesToHex(pw), saltHex, iterations, keyLength);
  return bytesToHex(await pbkdf2Async(sha256, pw, hexToBytes(saltHex), { c: iterations, dkLen: keyLength }));
}

export async function hashSecret(secret: string, saltHex?: string, iterations = defaultIterations()) {
  const salt = saltHex ?? bytesToHex(randomBytes(16));
  const hash = await pbkdf2Hex(secret, salt, iterations);
  return { hash, salt, iterations };
}

/** Constant-time comparison of two hex strings. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySecret(secret: string, hashHex: string, saltHex: string, iterations: number) {
  const { hash } = await hashSecret(secret, saltHex, iterations);
  return safeEqual(hash, hashHex);
}

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

/** A 12-character recovery code formatted as XXXX-XXXX-XXXX. */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) s += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}
