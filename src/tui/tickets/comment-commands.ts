import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import { arrowInField, type Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";
import { TICKET_DETAILS, TICKET_LAYER } from "./detail-commands.ts";

/** Active while the ticket detail's Comments section has focus. */
export const TICKET_COMMENTS_LAYER = "field:ticket-comments" satisfies LayerId;
/** Active while focus is inside the inline comment composer. */
export const COMMENT_COMPOSER_LAYER = "field:ticket-comment-composer" satisfies LayerId;

export interface TicketCommentsControl {
  move(step: 1 | -1): void;
  hasSelection(): boolean;
  deleteSelected(): void;
}

export interface CommentComposerControl {
  submit(): void;
  cancel(): void;
  /** With `wrap` false it stops at the ends and returns false there. */
  nextPart(step: Step, wrap?: boolean): boolean;
}

export const TICKET_COMMENTS: Controls<TicketCommentsControl> = createControls();
export const COMMENT_COMPOSERS: Controls<CommentComposerControl> = createControls();

function detailOf(context: CommandContext) {
  return TICKET_DETAILS.nearest(context.renderer);
}

function commentsOf(context: CommandContext) {
  return TICKET_COMMENTS.nearest(context.renderer);
}

function composerOf(context: CommandContext) {
  return COMMENT_COMPOSERS.nearest(context.renderer);
}

/** Commands for adding, navigating, and deleting comments in Ticket Detail. */
export const TICKET_COMMENT_COMMANDS: readonly CommandSpec[] = [
  {
    id: "ticket.comment-add",
    title: "Add comment",
    layer: TICKET_LAYER,
    keys: ["c"],
    footer: { title: "Comment" },
    available: (context) => detailOf(context) !== undefined,
    run(context) {
      const detail = detailOf(context);
      if (detail === undefined) return false;
      detail.openCommentComposer();
    },
  },
  {
    id: "ticket.comment-up",
    title: "Previous comment",
    layer: TICKET_COMMENTS_LAYER,
    keys: ["k"],
    footer: "hide",
    available: (context) => commentsOf(context)?.hasSelection() === true,
    run(context) {
      const comments = commentsOf(context);
      if (comments === undefined || !comments.hasSelection()) return false;
      comments.move(-1);
    },
  },
  {
    id: "ticket.comment-down",
    title: "Next comment",
    layer: TICKET_COMMENTS_LAYER,
    keys: ["j"],
    footer: "hide",
    available: (context) => commentsOf(context)?.hasSelection() === true,
    run(context) {
      const comments = commentsOf(context);
      if (comments === undefined || !comments.hasSelection()) return false;
      comments.move(1);
    },
  },
  {
    id: "ticket.comment-delete",
    title: "Delete comment",
    layer: TICKET_COMMENTS_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    footer: { title: "Delete comment" },
    available: (context) => commentsOf(context)?.hasSelection() === true,
    run(context) {
      const comments = commentsOf(context);
      if (comments === undefined || !comments.hasSelection()) return false;
      comments.deleteSelected();
    },
  },
  {
    id: "ticket.comment-submit",
    title: "Post comment",
    layer: COMMENT_COMPOSER_LAYER,
    keys: ["mod+s"],
    footer: { title: "Post" },
    run(context) {
      const composer = composerOf(context);
      if (composer === undefined) return false;
      composer.submit();
    },
  },
  {
    id: "ticket.comment-cancel",
    title: "Cancel comment",
    layer: COMMENT_COMPOSER_LAYER,
    keys: ["escape"],
    footer: { title: "Cancel" },
    run(context) {
      const composer = composerOf(context);
      if (composer === undefined) return false;
      composer.cancel();
    },
  },
  {
    id: "ticket.comment-next-part",
    title: "Next part",
    layer: COMMENT_COMPOSER_LAYER,
    keys: ["tab", "shift+tab"],
    footer: "hide",
    run(context, key) {
      const composer = composerOf(context);
      if (composer === undefined) return false;
      composer.nextPart(key?.shift === true ? -1 : 1);
    },
  },
  {
    id: "ticket.comment-previous-part",
    title: "Previous part",
    layer: COMMENT_COMPOSER_LAYER,
    keys: ["up"],
    footer: "hide",
    run(context, key) {
      const composer = composerOf(context);
      if (composer === undefined || arrowInField(context, key)) return false;
      if (!composer.nextPart(-1, false)) return false;
    },
  },
  {
    id: "ticket.comment-close",
    title: "Cancel comment",
    layer: TICKET_LAYER,
    keys: ["escape"],
    footer: "hide",
    available: (context) => detailOf(context)?.isComposing() === true,
    run(context) {
      const detail = detailOf(context);
      if (detail === undefined || !detail.isComposing()) return false;
      detail.cancelCommentComposer();
    },
  },
];
