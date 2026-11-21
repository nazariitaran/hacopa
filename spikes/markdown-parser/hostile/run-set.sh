#!/bin/sh
# Every case of a hostile set in its own bun process: 20 s alarm, max RSS from /usr/bin/time -l.
# usage: run-set.sh <script.ts> <base|extra> [extra args]
cd "$(dirname "$0")"
script=$1; set=$2; shift 2
if [ "$set" = extra ]; then n=$(bun -e 'import {HOSTILE_EXTRA} from "../shared/hostile-extra"; console.log(HOSTILE_EXTRA.length)'); else n=$(bun -e 'import {HOSTILE} from "../shared/hostile-cases"; console.log(HOSTILE.length)'); fi
i=0
while [ $i -lt $n ]; do
  tmp=$(mktemp -t ownh)
  out=$( /usr/bin/time -l perl -e 'alarm shift; exec @ARGV' 20 bun "$script" $set $i "$@" 2>$tmp | tail -1)
  rss=$(grep "maximum resident set size" $tmp | awk '{printf "%.0f", $1/1048576}')
  if [ -z "$out" ]; then out="KILLED/CRASHED $set case $i: $(grep -v -E 'instructions|cycles|footprint|resident|page|swaps|block|messages|signals|context|real|user|sys' $tmp | tail -2 | tr '\n' ' ' | cut -c1-160)"; fi
  echo "$out  rss=${rss}MB"
  rm -f $tmp
  i=$((i+1))
done
