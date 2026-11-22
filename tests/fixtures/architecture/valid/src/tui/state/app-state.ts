import { listTickets } from "../../service/tickets.ts";

// A comment may name setTimeout( or watch( without breaking the rule.
export function tickets(): string[] {
  return listTickets();
}
