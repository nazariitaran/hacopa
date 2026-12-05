---
title: Milestones
description: "Named, ordered packages of tickets with an optional date."
sidebar:
  order: 5
---

A milestone is a named package of tickets, with an optional date and a markdown description. Milestones have an order of their own, which you set; the date orders nothing. A ticket is in one milestone or none.

```sh
hacopa milestone create Beta --date 2027-03-31 --description "The public beta."
hacopa ticket update 12 --milestone Beta
hacopa ticket list --milestone beta
hacopa milestone move 2 --before Beta
```

A milestone counts its tickets and the complete ones, which the Milestones page of the TUI and the `::progress` block draw as progress. Renaming a milestone renames it on its tickets and in plans; deleting one clears it from its tickets.
