#!/usr/bin/env bun
import pkg from "../package.json" with { type: "json" };

const args = process.argv.slice(2);

if (args.length === 1 && args[0] === "--version") {
  process.stdout.write(`${pkg.version}\n`);
} else {
  process.stderr.write("usage: hacopa --version\n");
  process.exitCode = 2;
}
