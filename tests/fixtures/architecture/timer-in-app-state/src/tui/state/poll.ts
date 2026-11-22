export function poll(refresh: () => void): void {
  setInterval(refresh, 1000);
}
