import { TICKET } from "../core/ticket.ts";
import { log } from "../log/logger.ts";
import { openDatabase } from "../store/database.ts";

export function listTickets(): string[] {
  log(openDatabase());
  return [TICKET];
}
