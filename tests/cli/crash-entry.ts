// The process entry with the test commands, killed by SIGKILL where it would replace registry.json:
// a crash after the project's database exists and before the registry names it.
import { readFileSync } from "node:fs";

const WRITE = "renameSync(temp, path);";

Bun.plugin({
  name: "crash-before-registry-write",
  setup(build) {
    build.onLoad({ filter: /src\/store\/registry\.ts$/ }, ({ path }) => {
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
