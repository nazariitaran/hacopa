import { listTickets } from "../service/tickets.ts";

export function runCli(): string[] {
  return listTickets();
}
