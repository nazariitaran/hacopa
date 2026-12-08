import type { Database } from "bun:sqlite";
import { foldName, sameName } from "../../core/names.ts";

interface PageName {
  id: number;
  name: string;
  archived: number;
}

function isAscii(text: string): boolean {
  for (let at = 0; at < text.length; at++) if (text.charCodeAt(at) > 0x7f) return false;
  return true;
}

/**
 * The page other than `except` whose name is `name` under `sameName`. SQL narrows the rows and
 * code decides. `NOCASE` finds an ASCII name through the index. A name outside ASCII can match too,
 * since `foldName` can take one to an ASCII name (the Kelvin sign to `k`), so those are read when
 * the index finds none; no ASCII name matches a name that folds outside ASCII.
 */
export function pageNamed(db: Database, name: string, except?: number): PageName | undefined {
  const folded = foldName(name);
  const match = (rows: readonly PageName[]) =>
    rows.find((row) => row.id !== except && sameName(row.name, name));
  if (isAscii(folded)) {
    const found = match(
      db
        .query<PageName, [string]>(
          "SELECT id, name, archived FROM page WHERE name = ? COLLATE NOCASE",
        )
        .all(folded),
    );
    if (found !== undefined) return found;
  }
  // length() counts the characters of text and the bytes of a blob.
  return match(
    db
      .query<PageName, []>(
        "SELECT id, name, archived FROM page WHERE length(name) <> length(CAST(name AS BLOB))",
      )
      .all(),
  );
}
