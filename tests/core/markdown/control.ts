// Finds control characters left in the parser's output, other than newline and tab.

// biome-ignore lint/suspicious/noControlCharactersInRegex: it finds control characters left in the output.
export const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;

/** Every string in `value`, keys included, that holds a control character, as JSON. */
export function controlStrings(value: unknown): string[] {
  const found: string[] = [];
  const check = (s: string) => {
    if (CONTROL.test(s)) found.push(JSON.stringify(s).slice(0, 120));
  };
  JSON.stringify(value, (key, v: unknown) => {
    check(key);
    if (typeof v === "string") check(v);
    return v;
  });
  return found;
}
