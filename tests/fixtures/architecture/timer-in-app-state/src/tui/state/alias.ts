const later = setTimeout;

export function soon(run: () => void): void {
  later(run, 10);
}
