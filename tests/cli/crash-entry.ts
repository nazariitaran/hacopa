// The process entry with the test commands, killed by SIGKILL where it would rename a file into
// place. A call that writes the registry last dies after its other writes and before the registry
// changes.
import { readFileSync } from "node:fs";

const WRITE = "renameSync(temp, path);";

Bun.plugin({
  name: "crash-before-atomic-rename",
  setup(build) {
    build.onLoad({ filter: /src\/store\/atomic-file\.ts$/ }, ({ path }) => {
      const source = readFileSync(path, "utf8");
      if (!source.includes(WRITE)) throw new Error(`${path} no longer has ${WRITE}`);
      return {
        loader: "ts",
        contents: source.replace(WRITE, 'process.kill(process.pid, "SIGKILL");'),
      };
    });
  },
});

await import("./entry.ts");
