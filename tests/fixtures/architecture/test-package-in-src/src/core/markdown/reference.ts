import { Parser } from "commonmark";
import { dataFolder } from "../../store/paths.ts";

export const reference = () => [new Parser(), dataFolder];
