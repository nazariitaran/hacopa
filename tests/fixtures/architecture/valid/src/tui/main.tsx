export * from "@opentui/core";
export { useState } from "react";
export { listTickets } from "../service/tickets.ts";
export const crashMode = process.env.HACOPA_TEST_CRASH;
