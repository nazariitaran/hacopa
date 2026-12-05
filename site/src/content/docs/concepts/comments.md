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

The Inbox page of the TUI lists every open thread of the project. `hacopa comment list` gives the same from the CLI, the most recently updated first, and `--page` limits it to one page.

## Comments on tickets

A ticket has a plain list of comments, oldest first, with no threads and no resolving:

```sh
hacopa ticket comment add 12 --body "Needs a test for --flag=value."
hacopa ticket comment list 12
```

Comments are not edited: delete one and add it again. A comment's author is the user setting `name`, or `--author`.
