---
title: Diagrams
description: "Mermaid flowcharts, state, sequence, ER and C4 diagrams and mind maps, drawn in the terminal."
sidebar:
  order: 6
---

A `mermaid` fence holding a flowchart, a state diagram, a sequence diagram, an entity relationship diagram, a C4 diagram or a mind map is drawn as a diagram in the TUI, with box-drawing characters. A fence of any other Mermaid kind shows as code, and the CLI prints the source as written.

Each diagram has a caption: its kind, or the `title` it gives. Flowcharts, state, ER and C4 diagrams are always drawn top to bottom, and one that names another direction says so under it; a mind map grows out to both sides of its root. A diagram too wide for the page is drawn in less detail when that fits, and is otherwise cut at the right edge with a mark that it goes on; open it to see all of it.

## Flowcharts

`flowchart` or `graph`, with a direction. Nodes take any of Mermaid's bracket shapes, links any of its arrows (`-->`, `---`, `-.->`, `==>` and their longer forms) with text inside the link or between pipes, and chains, `&` lists, `subgraph` ... `end` and `direction` are read.

````hacopa
```mermaid
flowchart LR
  Runner[Check runner] --> Results[(Results)]
  Runner -->|down| Alert{Alert?}
  Alert -->|email| Email([Email])
  Alert -->|webhook| Slack([Slack])
```
````

![A flowchart drawn top to bottom](../../../../../../assets/site/flowchart.png)

## Sequence diagrams

`sequenceDiagram`: participants and actors, messages with every arrow, activations, notes, `loop`, `alt`/`else`, `opt`, `par`/`and`, `critical`/`option`, `break` and `rect` blocks, `autonumber` and `title`.

````hacopa
```mermaid
sequenceDiagram
  participant R as Runner
  participant H as Host
  participant A as Alerts
  R->>H: GET /health
  H-->>R: 503
  loop backoff
    R->>H: retry
  end
  R->>A: check down
  Note over A: email and Slack
```
````

![A sequence diagram with a loop and a note](../../../../../../assets/site/sequence.png)

## State diagrams

`stateDiagram` or `stateDiagram-v2`: start and end states, transitions with events, `state "Label" as id`, composite states, `<<choice>>`, `<<fork>>` and `<<join>>`, descriptions and `direction`. Notes and `--` regions are read but not drawn: they are listed under the diagram as notes.

````hacopa
```mermaid
stateDiagram-v2
  [*] --> Up
  Up --> Retrying: check fails
  Retrying --> Up: check passes
  Retrying --> Down: retries spent
  Down --> Up: check passes
```
````

![A state diagram](../../../../../../assets/site/state.png)

## Entity relationship diagrams

`erDiagram`: entities with attribute blocks (type, name, `PK`, `FK` and `UK` keys and a comment), aliases, and relationships in symbols (`||--o{`) or in words (`1 to zero or more`). Each end of a relationship is marked where it meets a box, in crow's-foot notation: a bar for one, a circle for zero, and a crow's foot for many.

````hacopa
```mermaid
erDiagram
  HOST ||--o{ CHECK : has
  CHECK ||--o{ RESULT : records
  CHECK {
    int id PK
    int host_id FK
    string url
  }
  RESULT {
    int check_id FK
    bool ok
    int ms
  }
```
````

![An ER diagram of three entities](../../../../../../assets/site/er.png)

## C4 diagrams

`C4Context`, `C4Container`, `C4Component`, `C4Dynamic` and `C4Deployment`: people, systems, containers and components with their database, queue and external forms, boundaries, relationships and `title`.

````hacopa
```mermaid
C4Context
  title Beacon
  Person(admin, "Admin", "Sets up checks")
  System(beacon, "Beacon", "Runs checks, sends alerts")
  System_Ext(slack, "Slack", "Shows alerts")
  Rel(admin, beacon, "Configures")
  Rel(beacon, slack, "Posts to")
```
````

![A C4 context diagram](../../../../../../assets/site/c4.png)

## Mind maps

`mindmap`: one node a line, each under the nearest line above it that is indented less, in Mermaid's shapes (square, rounded, circle, bang, cloud and hexagon) with plain, quoted or markdown text. The root sits in the middle, its branches are shared between its right and left sides, and each branch is drawn in a colour of its own. Icons and classes are read but not drawn.

````hacopa
```mermaid
mindmap
  root((Beacon))
    Checks
      HTTP
      TCP
      cert))Cert expiry((
    Alerts
      Email
      Slack
      hooks{{Webhooks}}
    hosts[Hosts]
      EU
      US
    ideas)Ideas(
      Status page
      Maintenance windows
```
````

![A mind map with its branches on both sides of the root](../../../../../../assets/site/mindmap.png)

## The diagram view

`enter` or a click on a diagram's caption opens it on a screen of its own, in full detail. The focused box and its edges are highlighted, and the line under the caption names it and where its edges go.

![The flowchart in the diagram view](../../../../../../assets/site/diagram-view.png)

| Key | Action |
| --- | --- |
| arrows | move the focus to the nearest box that way, or from a focused edge to its end that way; in a sequence diagram, `up` and `down` walk the messages and `left` and `right` the participants |
| `shift` + arrows | pan |
| `-` | less detail |
| `+` or `=` | more detail |
| `0` | the most detail that fits the screen |
| `s` | show the diagram's source |
| `escape` | clear the focus, then go back to the page |
| `enter` or `space` | in a mind map, collapse the focused node, or expand it |
| `c` | in a mind map, collapse every branch, leaving the root and its branches |
| `e` | in a mind map, expand every node |

Flowcharts, state, C4 and ER diagrams have levels of detail, named at the right of the caption, so a large diagram can be seen whole. The focused box stays where it is on screen as the level changes, and a label left out is still in the line under the caption when its edge is focused.

| Kind | Levels, from most detail |
| --- | --- |
| Flowchart, state diagram | full; short labels: each node's label on one line, no state descriptions and no edge labels |
| C4 diagram | full; compact: no descriptions and no technologies on relationships; names only: no types and no relationship labels |
| ER diagram | full; keys only: the attributes with keys, by name and keys; names only: no attributes and no relationship labels |

A click focuses a box or an edge. In a mind map, a collapsed node shows how many nodes it hides, such as `+3`; a click on that marker, or on the focused node, expands or collapses it. The collapsed nodes last while the view is open.

![A mind map in the diagram view, with one branch open and the others collapsed](../../../../../../assets/site/mindmap-view.png)

## What is not drawn

Every kind reads `%%` comments, front matter with a `title`, and `accTitle` and `accDescr` lines. Styling lines are skipped where the kind allows them, such as a flowchart's `classDef`, `style` and `click` lines or a C4 diagram's `Update...` calls; elsewhere they are problems.

A line of a drawn kind that hacopa does not read is a problem: the TUI lists it under the diagram, and `hacopa page check` reports it as `diagram-syntax`. A diagram over a limit (120 nodes, 200 edges, 40 participants, 300 mind map nodes and so on) shows as code and is reported as `diagram-too-large`. The [page syntax](../../../cli/page-syntax/#diagrams) reference lists what each kind reads, line by line, and every limit.
