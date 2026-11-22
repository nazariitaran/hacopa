#!/bin/sh
# Runs the pty checks and writes their output to results/.
set -u
R=$(cd "$(dirname "$0")" && pwd); O=$R/results; cd "$R"; mkdir -p "$O"
{ uname -m; sysctl -n machdep.cpu.brand_string 2>/dev/null; echo "bun $(bun --version)"; } > "$O/machine.out"
bun pty-first-frame.ts 10 2 > "$O/first-frame.out" 2>&1
bun pty-exit-bytes.ts "$O" > "$O/exit-bytes.out" 2>&1
bun pty-startup-bytes.ts apple > "$O/startup-bytes.out" 2>&1
bun pty-startup-bytes.ts apple alt-first > "$O/startup-bytes-alt-first.out" 2>&1
bun pty-repaint.ts > "$O/repaint.out" 2>&1
echo done
