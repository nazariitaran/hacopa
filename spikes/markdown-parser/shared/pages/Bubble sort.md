---
kind: rich
---
# Bubble sort

The classic bubble sort flowchart, drawn by the app. The document points at a chart and the chart
is rendered in place.

```chart bubble-sort The classic bubble sort
```

## How it reads

The outer loop walks `i` from `0` to `n - 2`. The inner loop walks `j` from `0` to `n - i - 2`,
and swaps `arr[j]` with `arr[j+1]` whenever they are out of order. Each pass pushes the largest
remaining value to the end, so after `n - 1` passes the array is sorted.

The two arrows that go back up the side are the loop backs: the inner one returns to
`j < n - i - 1 ?`, the outer one to `i < n - 1 ?`.

## What this version leaves out

The early exit. The textbook optimisation keeps a `swapped` flag, and stops as soon as a whole
pass made no swaps, which is the case where the array was already sorted. That needs a third
branch and a second merge point, so it is left out here: the flowchart above is the plain
`O(n²)` version, and the optimisation is three lines of code on top of it.

## The same algorithm, in code

```ts
function bubbleSort(arr: number[]): number[] {
  for (let i = 0; i < arr.length - 1; i++) {
    for (let j = 0; j < arr.length - i - 1; j++) {
      if (arr[j] > arr[j + 1]) {
        const swap = arr[j]
        arr[j] = arr[j + 1]
        arr[j + 1] = swap
      }
    }
  }
  return arr
}
```
