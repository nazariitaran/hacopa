export const ETAG_PATTERN = /^[A-Za-z0-9]{6}$/;

export function isEtag(value: string): boolean {
  return ETAG_PATTERN.test(value);
}
