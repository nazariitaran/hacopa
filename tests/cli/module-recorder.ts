// Preloaded into a process by the import-closure test: when the process exits, it writes every
// module the process loaded to the file MODULE_LIST_FILE names, one absolute path per line.
import { writeFileSync } from "node:fs";

const out = process.env.MODULE_LIST_FILE;
if (out !== undefined) {
  process.on("exit", () => {
    writeFileSync(out, `${Object.keys(require.cache).join("\n")}\n`);
  });
}
