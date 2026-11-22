import { HacopaError } from "./errors.ts";

// Names are printed in tables and on single lines, so a control character in one would break the
// layout or reach the terminal.
const CONTROL = /\p{Cc}/u;

/** A name is not blank after trimming and holds no control character, tab and newline included. */
export function checkName(name: string, what: string, rule: string): void {
  if (name.trim() === "") {
    throw new HacopaError("validation", `a ${what} cannot be blank`, { rule });
  }
  if (CONTROL.test(name)) {
    throw new HacopaError("validation", `a ${what} cannot contain a control character`, { rule });
  }
}
