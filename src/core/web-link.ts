const WEB_SCHEME = /^(?:https?:\/\/|mailto:)/i;
const encoder = new TextEncoder();

/**
 * The URL a markdown link hands the terminal as a hyperlink: an `http`, `https` or `mailto` href,
 * with every byte outside printable ASCII percent-encoded so no control character or escape
 * reaches the terminal; none for any other href, such as a relative path or `javascript:`.
 */
export function webLinkUrl(href: string): string | undefined {
  if (!WEB_SCHEME.test(href)) return undefined;
  let url = "";
  for (const char of href) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0x20 && code < 0x7f) {
      url += char;
      continue;
    }
    for (const byte of encoder.encode(char)) {
      url += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return url;
}
