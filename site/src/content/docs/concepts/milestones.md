---
title: Milestones
description: "Named, ordered packages of tickets with an optional date."
---

A milestone is a named package of tickets, with an optional date and a markdown description. Milestones have an order of their own, which you set; the date orders nothing. A ticket is in one milestone or none: you put it there on the ticket itself, and a milestone has no query of its own. To gather tickets across milestones, or part of one, use a [plan](../plans/) and its [filter](../plans/#the-filter).

A milestone counts its tickets and the complete ones, which the Milestones page of the TUI and the `::progress` block draw as progress. Renaming a milestone renames it on its tickets and in plans; deleting one clears it from its tickets.

A milestone's screen lists its tickets beside its description.

![A milestone with its tickets and description](../../../../../assets/readme/milestone.png)
