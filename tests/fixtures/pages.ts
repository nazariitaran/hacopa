// A project with many pages in a folder tree, for the tests and benchmarks that need a large one. It
// writes the rows in one transaction, so it is fast; the rows are what the store would write.

import { storedBody } from "../../src/core/entities/page.ts";
import { newEtag } from "../../src/core/etag.ts";
import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { addProject } from "../../src/store/registry.ts";
import { openDatabaseFile, writeTransaction } from "../../src/store/sqlite/database.ts";
import { createProjectDatabase } from "../../src/store/sqlite/sqlite-store.ts";
import { checkNotRealDataFolder } from "./tickets.ts";

const START = Date.UTC(2026, 0, 1);

/** How many folders each depth holds, top level first: 100 folders, 4 deep. */
const FOLDERS_PER_DEPTH = [10, 30, 40, 20] as const;
const FOLDER_NAMES = ["Area", "Topic", "Part", "Detail"] as const;

export interface PageFixtureOptions {
  /** The data folder: an absolute path that is never the real `~/.hacopa`. */
  readonly home: string;
  readonly name?: string;
  readonly pages?: number;
  /** The body of the page at `index`, 0-based; empty or null is an empty page. */
  readonly body: (index: number, name: string) => string | null;
}

export interface PageFixture {
  readonly id: ProjectId;
  readonly name: string;
  readonly env: { readonly HACOPA_HOME: string };
  readonly databasePath: string;
  /** The folder paths in id order. */
  readonly folders: readonly string[];
  /** The pages in id order, each with its folder's path, or null at the top level. */
  readonly pages: readonly { readonly name: string; readonly folder: string | null }[];
}

/**
 * Creates a registered project with `pages` pages (1,000 by default) in 100 folders up to 4 deep,
 * and some at the top level. Each depth's folders are spread over the folders above them.
 */
export async function buildPageFixture(options: PageFixtureOptions): Promise<PageFixture> {
  const env = { HACOPA_HOME: options.home };
  checkNotRealDataFolder(env);
  const name = options.name ?? "pages";
  const count = options.pages ?? 1000;
  const id = Bun.randomUUIDv7();
  if (!isProjectId(id)) throw new Error("a new project id is malformed");

  await (await createProjectDatabase({ id, name }, env)).close();
  addProject({ id, name, folders: [] }, { env });

  const folders: string[] = [];
  const pages: { name: string; folder: string | null }[] = [];
  const databasePath = projectDatabasePath(id, env);
  const db = await openDatabaseFile(databasePath);
  try {
    writeTransaction(db, () => {
      const insertFolder = db.query<{ id: number }, [number | null, string]>(
        "INSERT INTO folder (parent_id, name) VALUES (?, ?) RETURNING id",
      );
      let above: { id: number | null; path: string }[] = [{ id: null, path: "" }];
      FOLDERS_PER_DEPTH.forEach((size, depth) => {
        const level: { id: number; path: string }[] = [];
        for (let n = 0; n < size; n++) {
          const parent = above[n % above.length] ?? { id: null, path: "" };
          const folderName = `${FOLDER_NAMES[depth]} ${n + 1}`;
          const row = insertFolder.get(parent.id, folderName);
          if (row === null) throw new Error("a fixture folder got no id");
          const path = parent.path === "" ? folderName : `${parent.path}/${folderName}`;
          level.push({ id: row.id, path });
          folders.push(path);
        }
        above = level;
      });

      const insertPage = db.query(
        `INSERT INTO page (folder_id, name, body, created, updated, etag)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      // Folder ids are 1 to 100 in the order made; one slot in 101 is the top level.
      for (let n = 0; n < count; n++) {
        const slot = n % (folders.length + 1);
        const folderId = slot < folders.length ? slot + 1 : null;
        const pageName = `Page ${n + 1}`;
        const created = START + n * 60_000;
        insertPage.run(
          folderId,
          pageName,
          storedBody(options.body(n, pageName)),
          created,
          created + (n % 7) * 3_600_000,
          newEtag(),
        );
        pages.push({ name: pageName, folder: folderId === null ? null : (folders[slot] ?? null) });
      }
    });
  } finally {
    db.close();
  }
  return { id, name, env, databasePath, folders, pages };
}
