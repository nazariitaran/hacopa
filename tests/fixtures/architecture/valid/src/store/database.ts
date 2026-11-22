import { Database } from "bun:sqlite";
import { TICKET } from "../core/ticket.ts";
import SCHEMA from "./schema.sql" with { type: "text" };

export function openDatabase(): string {
  return `${typeof Database} ${TICKET} ${SCHEMA}`;
}
