import { TICKET } from "../core/ticket.ts";

export function log(message: string): string {
  return `${TICKET}: ${message}`;
}
