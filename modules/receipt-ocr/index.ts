import { requireOptionalNativeModule } from 'expo';
import type { OcrResult } from '../../src/ocr/types';
import { friendlyNativeError } from './errors';

export { friendlyNativeError };

interface ReceiptOcrNative {
  recognizeAsync(uri: string): Promise<OcrResult>;
}

/**
 * The Kotlin module is only present in the PrudenceMoney Android build (it is not
 * part of Expo Go), so it is loaded optionally and callers get a clear error.
 */
const native = requireOptionalNativeModule<ReceiptOcrNative>('ReceiptOcr');

export const isReceiptOcrAvailable = native !== null;

interface PrudenceCryptoNative {
  pbkdf2Sha256Async(passwordHex: string, saltHex: string, iterations: number, keyLength: number): Promise<string>;
}

const cryptoNative = requireOptionalNativeModule<PrudenceCryptoNative>('PrudenceCrypto');

/** Native PBKDF2-HMAC-SHA256 (hex in, hex out), or null outside the Android build. */
export const nativePbkdf2Sha256 = cryptoNative
  ? (passwordHex: string, saltHex: string, iterations: number, keyLength: number) =>
      cryptoNative.pbkdf2Sha256Async(passwordHex, saltHex, iterations, keyLength)
  : null;

export async function recognizeReceipt(uri: string): Promise<OcrResult> {
  if (!native) {
    throw new Error('On-device OCR is only available in the installed PrudenceMoney Android app (not in Expo Go).');
  }
  try {
    return await native.recognizeAsync(uri);
  } catch (e) {
    throw new Error(friendlyNativeError(e));
  }
}
