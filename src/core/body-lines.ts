// A final line break ends the last line rather than starting an empty one, so a body and the same
// body with a trailing newline number their lines alike.
export function bodyLines(body: string | null | undefined): string[] {
  if (!body) return [];
  const lines = body.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}
