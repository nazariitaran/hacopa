# Rich page syntax

```
A rich page is a markdown file that starts with the front matter "kind: rich".

  ---
  kind: rich
  ---

Containers open with "::: <type> [key=value ...] [title]" and close with a bare ":::". They nest.

  ::: tabs                  holds only "::: tab <title>" blocks
  ::: details <title>       an expander; open=yes starts it open
  ::: callout [tone=<tone>] [title]   tone: note, tip, warning, danger
  ::: columns               holds only "::: column" blocks

Widgets take one line: "::<type> [key=value ...] [title]".

  ::items [status=todo|in-progress|done] [tag=<tag>] [assignee=<name>] [limit=<n>]   live work items
  ::progress [tag=<tag>] [assignee=<name>]    done / all work items, live
  ::meter value=<n> max=<n>                   a fixed bar
  ::table [filters as ::items] [columns=status,title,assignee,tag] [sort=<column>] [desc=yes] [limit=<n>]
                                              a sortable table of work items; enter opens the row's item
  ::plan [filters as ::items]                 the dependency plan of those items; enter opens it full screen
  ::image src=<path> [width=<cells>] [height=<rows>] [caption]
                                              a picture; the path is from the project folder, or from .projecttui/.
                                              "![caption](path)" on a line of its own is the same thing

Links are markdown links. "[text](Guides/Setup)" opens that page (a path from the docs folder, or next
to this page, or just a title); "[text](item:<id or title>)" opens a work item. tab stops on them.

Diagrams are fenced code blocks with the language "mermaid" (flowchart, state, C4, sequence) or
"chart <name>". They are
drawn only in rich pages; in a markdown page they are code blocks.

"- [ ] text" and "- [x] text" lines are checkboxes a reader can tick; ticking rewrites the line.
Everything else is markdown. A value with spaces is quoted: assignee="Ada L".
```
