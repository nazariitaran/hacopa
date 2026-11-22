import { Database } from "bun:sqlite";
import { TICKET } from "../core/ticket.ts";

export function openDatabase(): string {
  return `${typeof Database} ${TICKET}`;
}
