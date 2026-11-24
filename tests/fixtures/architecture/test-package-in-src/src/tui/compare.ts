import { micromark } from "micromark";

export const compare = (md: string) => micromark(md);
