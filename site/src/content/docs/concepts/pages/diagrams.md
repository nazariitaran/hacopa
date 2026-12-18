---
title: Diagrams
description: "Mermaid flowcharts, state, sequence, ER and C4 diagrams and mind maps, drawn in the terminal."
sidebar:
  order: 6
---

Write a `mermaid` code fence to render flowcharts, sequence diagrams, state diagrams, entity relationship diagrams, C4 diagrams, or mind maps natively in the terminal using box-drawing characters. Unsupported Mermaid diagram types fall back cleanly to plain code blocks, and the CLI prints the raw Mermaid source.

Each diagram displays a caption showing either its `title` or its diagram kind. Flowcharts, state, ER, and C4 diagrams always lay out top to bottom—if your source specifies another direction, a short note below the diagram says so—while mind maps branch out to both sides of the root node. Each diagram sits in a thin frame. When a diagram is too wide for the page, hacopa automatically switches to a more compact detail level if that fits, or clips the right edge with an overflow marker so you can open it full screen. A diagram taller than four-fifths of the terminal's height is clipped at the bottom the same way.

## Flowcharts

Start with `flowchart` or `graph` and a direction. hacopa supports Mermaid's node bracket shapes, standard and extended arrow styles (`-->`, `---`, `-.->`, `==>`) with inline or piped edge labels, chained edges, `&` groupings, `subgraph` ... `end` blocks, and `direction` directives.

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

Start with `sequenceDiagram`. Supports participants and actors, all Mermaid arrow types, activations, notes, `loop`, `alt`/`else`, `opt`, `par`/`and`, `critical`/`option`, `break`, and `rect` blocks, as well as `autonumber` and `title`.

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

Start with `stateDiagram` or `stateDiagram-v2`. Supports start and end states (`[*]`), labelled transitions, `state "Label" as id`, composite states, `<<choice>>`, `<<fork>>`, and `<<join>>` pseudostates, state descriptions, and `direction`. Notes and `--` concurrent regions are parsed and listed beneath the diagram rather than drawn inline.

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

Start with `erDiagram`. Supports entities with typed attribute blocks (`PK`, `FK`, and `UK` keys plus comments), aliases, and relationships written either symbolically (`||--o{`) or in words (`1 to zero or more`). Relationship endpoints render in crow's-foot notation where each edge meets an entity box: a bar for one, a circle for zero, and a crow's foot for many.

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

Start with `C4Context`, `C4Container`, `C4Component`, `C4Dynamic`, or `C4Deployment`. Supports people, systems, containers, and components (including database, queue, and external variants), boundaries, relationships, and `title`.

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

Start with `mindmap`, placing one node per line indented beneath its parent. Supports Mermaid's node shapes (square, rounded, circle, bang, cloud, and hexagon) with plain, quoted, or Markdown labels. The root sits in the centre, branches balance across the left and right sides, and each top-level branch gets its own colour. Icons and class directives are parsed and skipped.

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

## Exploring diagrams full screen

Press `enter` on a diagram's caption, or click the diagram or its caption in the reader, to open it in a full-screen interactive view at full detail. Dragging across a diagram still selects its text. Focusing a box highlights it along with its connected edges, and the status bar beneath the caption describes the focused item and its connections.

![The flowchart in the diagram view](../../../../../../assets/site/diagram-view.png)

| Key | Action |
| --- | --- |
| `up` / `down` / `left` / `right` (graph diagrams) | In flowcharts, state, ER, C4, and mind maps, move focus to the nearest box in that direction, or follow a focused edge to its endpoint |
| `up` / `down` (sequence diagrams) | Step through messages |
| `left` / `right` (sequence diagrams) | Step across participants |
| `shift` + arrows | Pan the viewport |
| `-` | Decrease detail level |
| `+` or `=` | Increase detail level |
| `0` | Fit to the highest detail level that fits on screen |
| `s` | Toggle the raw Mermaid source overlay |
| `escape` | Clear focus first, then return to the page |
| `enter` or `space` (mind maps) | Collapse or expand the focused node |
| `c` (mind maps) | Collapse every branch down to the root and its direct children |
| `e` (mind maps) | Expand every node |

Flowcharts, state, C4, and ER diagrams offer multiple detail levels (shown on the right side of the caption) so you can zoom out to see the whole structure at once. The focused box stays anchored on screen as you zoom, and any hidden edge labels still appear in the status bar when that edge is focused.

| Kind | Detail levels (most to least detail) |
| --- | --- |
| Flowchart, state diagram | **full**; **short labels** (single-line node labels, no state descriptions, no edge labels) |
| C4 diagram | **full**; **compact** (no descriptions or relationship technologies); **names only** (no types or relationship labels) |
| ER diagram | **full**; **keys only** (only keyed attributes with name and key badges); **names only** (no attributes or relationship labels) |

You can also click any box or edge to focus it. On mind maps, a collapsed node shows how many descendants it hides (such as `+3`); clicking that badge—or clicking the focused node—toggles it. Collapsed state lasts only while the diagram view stays open.

![A mind map in the diagram view, with one branch open and the others collapsed](../../../../../../assets/site/mindmap-view.png)

## Comments, styling, and limits

All six diagram types accept `%%` comments, YAML front matter containing `title`, and `accTitle` / `accDescr` accessibility lines. Styling directives are ignored where Mermaid allows them (such as `classDef`, `style`, and `click` in flowcharts, or `Update...` calls in C4 diagrams) and reported as syntax problems elsewhere.

Any unsupported line inside one of the six rendered diagram kinds is flagged beneath the diagram in the TUI and reported as `diagram-syntax` by `hacopa page check`. Diagrams that exceed size limits (such as 120 nodes, 200 edges, 40 participants, or 300 mind map nodes) fall back to a code block and report `diagram-too-large`. For exact syntax support and every size limit, see the [diagrams section of the page syntax reference](../../../cli/page-syntax/#diagrams).
