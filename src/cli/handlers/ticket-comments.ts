import type { TicketComment } from "../../core/entities/comment.ts";
import {
  addTicketComment,
  deleteTicketComment,
  listTicketComments,
} from "../../service/comments.ts";
import { commentAuthor, commentBlocksText } from "../comments.ts";
import { idArg } from "../refs.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

function ticketCommentListText(comments: readonly TicketComment[]): string {
  if (comments.length === 0) return "no comments";
  return commentBlocksText(comments);
}

export function checkTicketCommentTicketId(line: CallLine): void {
  idArg(line, "ticket", "ticket-id");
}

export function checkTicketCommentId(line: CallLine): void {
  idArg(line, "comment", "comment-id");
}

export async function ticketCommentList(call: Call): Promise<CommandOutput> {
  const ticketId = idArg(call, "ticket", "ticket-id");
  const comments = await listTicketComments(call.resolvedProject(), ticketId);
  return { value: comments, text: ticketCommentListText(comments) };
}

export async function ticketCommentAdd(call: Call): Promise<CommandOutput> {
  const ticketId = idArg(call, "ticket", "ticket-id");
  const body = call.string("body") ?? "";
  const comment = await addTicketComment(
    call.resolvedProject(),
    ticketId,
    body,
    commentAuthor(call),
    call.boolean("inbox"),
  );
  return { value: comment, text: `added comment ${comment.id} to ticket ${comment.ticketId}` };
}

export async function ticketCommentDelete(call: Call): Promise<CommandOutput> {
  const commentId = idArg(call, "comment", "comment-id");
  const deletion = await deleteTicketComment(call.resolvedProject(), commentId);
  return {
    value: deletion,
    text: `deleted comment ${deletion.deleted.id} from ticket ${deletion.deleted.ticketId}`,
  };
}
