export const ETAG_PATTERN = /^[A-Za-z0-9]{6}$/;

export function isEtag(value: string): boolean {
  return ETAG_PATTERN.test(value);
}

const ETAG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const ETAG_LENGTH = 6;
// The largest multiple of the alphabet's size that fits in a byte: bytes from it up are skipped,
// so every character is equally likely.
const BYTE_LIMIT = 256 - (256 % ETAG_ALPHABET.length);

/** Fills `length` random bytes. */
export type RandomBytes = (length: number) => Uint8Array;

const cryptoBytes: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));

/** A new etag, never equal to `previous`. */
export function newEtag(previous?: string, random: RandomBytes = cryptoBytes): string {
  for (;;) {
    let etag = "";
    while (etag.length < ETAG_LENGTH) {
      for (const byte of random(ETAG_LENGTH)) {
        if (byte < BYTE_LIMIT && etag.length < ETAG_LENGTH) {
          etag += ETAG_ALPHABET[byte % ETAG_ALPHABET.length];
        }
      }
    }
    if (etag !== previous) return etag;
  }
}
