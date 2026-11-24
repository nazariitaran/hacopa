---
kind: rich
---
# Rich page showcase

A rich page: markdown plus blocks. Press **tab** to move between the widgets, or click them.
The rollback is described in [the rollback plan](Rollback plan), and the riskiest ticket is
[the importer bug](item:Fix the importer's missing-currency bug).

::progress Release progress

::: tabs
::: tab Summary
The release moves billing to the new ledger and retires the legacy importer.

::: callout tone=warning Freeze
The code freeze starts on Friday. Only fixes for release blockers go in after that.
:::

::: columns
::: column
## Goals

- One ledger for every market
- Imports under five minutes
:::
::: column
## Not in scope

- The mobile client
- Price changes
:::
:::
:::
::: tab Checklist
Tick these as they are done; a tick is saved to the page.

- [x] Draft the migration plan
- [ ] Rehearse the rollback on staging
- [ ] Tell support about the freeze

::: details Why a rehearsal?
The last rollback took four hours because nobody had run the script against production-sized data.

```sh
./rollback.sh --dry-run --dataset=large
```
:::
:::
::: tab Work
::ticket-table sort=status All work

::ticket-list status=in-progress In progress now
:::
::: tab Plan
::plan The release plan
:::
::: tab Flow
```mermaid
flowchart TD
  freeze[Code freeze] --> rehearse[Rehearse rollback]
  rehearse --> ok{Clean?}
  ok -->|yes| ship[Ship 2.0]
  ok -->|no| fix[Fix and repeat]
  fix --> rehearse
```
:::
::: tab Picture
![Import minutes per day: before (grey) and after (green)](assets/rich-demo-chart.png)
:::
:::

::: details Risks open=yes
::meter value=6 max=10 Confidence in the date

::: callout tone=danger Data loss
The importer drops rows with a missing currency. This must be fixed before the freeze.
:::
:::

::: callout tone=tip Comments
Select any text with the mouse (or press **v**) and press **c** to comment, exactly as on a markdown page.
A thread on text in a closed tab or expander opens it when you jump to the thread.
:::
