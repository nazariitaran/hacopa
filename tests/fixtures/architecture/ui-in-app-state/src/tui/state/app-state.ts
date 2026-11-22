import { RGBA } from "@opentui/core";
import type { ReactNode } from "react";

export const toColour = (hex: string) => RGBA.fromHex(hex);
export type Slot = ReactNode;
