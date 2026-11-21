#!/bin/sh
# Runs every check and writes its output to results/. About 3 minutes.
set -u
R=$(cd "$(dirname "$0")" && pwd); O=$R/results; cd "$R"; mkdir -p $O
bun test/spec.ts -v > $O/spec.out 2>&1
bun test/spec-wiki.ts > $O/spec-wiki.out 2>&1
bun test/gfm-spec.ts -v > $O/gfm-spec.out 2>&1
bun test test/directives.test.ts > $O/directives-tests.out 2>&1
bun shared/torture.ts > $O/torture-dump.out 2>&1
(for seed in 1 2 3; do bun fuzz/differential.ts 100000 $seed; echo; done) > $O/differential.out 2>&1
(bun fuzz/gfm-differential.ts 50000 5; bun fuzz/gfm-differential.ts 50000 6) > $O/gfm-differential.out 2>&1
bun directives/directive-fuzz.ts 20000 > $O/directive-fuzz.out 2>&1
(cd lines && bun lines-check.ts > $O/lines-check.out 2>&1 && bun lines-adversarial.ts > $O/lines-adversarial.out 2>&1)
bun lines/toggle-check.ts 50000 > $O/toggle-check.out 2>&1
bun lines/sourcepos-oracle.ts 50000 > $O/sourcepos-oracle.out 2>&1
(./hostile/run-set.sh one.ts base; ./hostile/run-set.sh one.ts extra) > $O/hostile.out 2>&1
(cd bench && bun bench.ts > $O/bench.out 2>&1 && bun scaling.ts > $O/scaling.out 2>&1)
bun bench/scaling-check.ts > $O/scaling-check.out 2>&1
./tools/loc.sh > $O/loc.out
echo done
