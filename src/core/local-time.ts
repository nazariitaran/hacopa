function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** An ISO 8601 time as the local date and time to the minute, `2026-11-23 14:05`. */
export function localDateTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const date = `${at.getFullYear()}-${twoDigits(at.getMonth() + 1)}-${twoDigits(at.getDate())}`;
  return `${date} ${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`;
}
