---
title: Comments
description: "Threads anchored to a quote in a page, and comment lists on tickets."
sidebar:
  order: 4
---

## Threads on pages

A page carries threads, each anchored to a quote: the exact words it is about. Select text in the TUI's page reader to start one, or name the quote from the CLI:

```sh
hacopa comment create guides/Install --quote "run it twice" --body "Why twice?"
hacopa comment reply 1 --body "The first run only creates the folder."
hacopa comment resolve 1
```

The quote matches the text as the reader draws it, without markdown marks: `**config**` is quoted as `config`. When it appears more than once, `--occurrence` picks one.

When the page is edited, a thread follows its text: it stays where it was if the quote is still there, or moves to the same words elsewhere on the page. Only when the words are gone is it detached; it attaches again if they come back.

![A page with a comment thread open beside it](../../../../../assets/readme/comments.png)

`hacopa comment list` lists the open threads, the most recently updated first, and `--page` limits it to one page.

## Comments on tickets

A ticket has a plain list of comments, oldest first, with no threads and no resolving:

```sh
hacopa ticket comment add 12 --body "Needs a test for --flag=value."
hacopa ticket comment list 12
```

Comments are not edited: delete one and add it again. A comment's author is the user setting `name`, or `--author`.

## The Inbox

An agent that needs you, to ask a question, flag a decision or hand over something to look at, adds `--inbox` to `comment create`, `comment reply` or `ticket comment add`. The comment stays where it was written and also shows in the Inbox page of the TUI, which lists such comments newest first, with the unread count on its tab. Comments you write never reach it.

```sh
hacopa ticket comment add 12 --body "Keep --dry-run or rename it?" --author Claude --inbox
hacopa inbox list --status all
```

An item is read once you see its comment: the thread open on its page, or the ticket's detail. In the Inbox, `enter` opens it, and `r` and `u` mark it read or unread. Only you mark items; `hacopa inbox list` lets an agent see whether you have read what it flagged.
