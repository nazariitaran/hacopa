#!/bin/sh
# Lines of shipped parser code (src/), excluding the generated entity table; "code" = not blank and not a comment-only line.
cd "$(dirname "$0")/../src"
printf "%-14s %6s %6s\n" file total code
for f in scan.ts blocks.ts inline.ts segments.ts; do
  t=$(wc -l < $f | tr -d ' ')
  c=$(grep -v -E '^\s*$|^\s*//|^\s*/?\*\*?($|\s)|^\s*\*/' $f | wc -l | tr -d ' ')
  printf "%-14s %6s %6s\n" $f $t $c
done
echo "parser core = scan + blocks + inline; segments.ts = segment model, directives-to-nodes, toggleTask, dumps"
printf "entities.ts (generated data, excluded): %s lines, %s bytes\n" $(wc -l < entities.ts | tr -d ' ') $(wc -c < entities.ts | tr -d ' ')
cd ..; printf "tests and harnesses (not shipped): %s lines in test/ fuzz/ lines/ directives/ hostile/ bench/\n" $(cat test/*.ts fuzz/*.ts lines/*.ts directives/*.ts hostile/*.ts bench/*.ts | wc -l | tr -d ' ')
