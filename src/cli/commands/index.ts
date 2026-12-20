import type { CommandSpec } from "../registry.ts";
import { MILESTONE_COMMANDS } from "./milestone.ts";
import { PAGE_COMMANDS } from "./page.ts";
import { PAGE_COMMENT_COMMANDS } from "./page-comment.ts";
import { PAGE_FOLDER_COMMANDS } from "./page-folder.ts";
import { PLAN_COMMANDS } from "./plan.ts";
import { SETTINGS_COMMANDS } from "./settings.ts";
import { INBOX_LIST, INIT, LOGS, PROJECT_LIST, SEARCH, SYNTAX } from "./single.ts";
import { SKILL_COMMANDS } from "./skill.ts";
import { STATUS_COMMANDS } from "./status.ts";
import { TAG_COMMANDS } from "./tag.ts";
import { TICKET_COMMANDS } from "./ticket.ts";

/** The specs load their handlers with `import()`, so a call loads only the command it runs. */
export const COMMANDS: readonly CommandSpec[] = [
  LOGS,
  INIT,
  PROJECT_LIST,
  ...TICKET_COMMANDS,
  ...STATUS_COMMANDS,
  ...TAG_COMMANDS,
  ...MILESTONE_COMMANDS,
  ...PLAN_COMMANDS,
  ...PAGE_COMMANDS,
  ...PAGE_FOLDER_COMMANDS,
  ...PAGE_COMMENT_COMMANDS,
  SYNTAX,
  ...SKILL_COMMANDS,
  INBOX_LIST,
  ...SETTINGS_COMMANDS,
  SEARCH,
];
