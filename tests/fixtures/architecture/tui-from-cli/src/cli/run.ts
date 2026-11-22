export function openTui(): Promise<unknown> {
  return import("../tui/main.tsx");
}
