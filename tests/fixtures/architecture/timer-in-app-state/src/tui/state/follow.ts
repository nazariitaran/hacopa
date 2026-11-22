import * as fs from "node:fs";

export function follow(path: string, refresh: () => void): void {
  fs.watch(path, refresh);
}
