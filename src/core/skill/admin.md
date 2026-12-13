# hacopa: statuses, tags, settings and the skill

The core (`hacopa skill show`) holds what this topic builds on: addressing, tickets and errors.

## Statuses, tags and settings

A new project has Backlog (fixed), To do (starting), In progress and Done; removing a status moves
its tickets to Backlog or `--move-to`. Tags come and go with tickets. `name` and `theme` are user
and project settings (`--scope user|project`; `""` resets one). The project setting
`hideDoneAfterDays` (whole days) hides older Done tickets in the TUI only; `ticket list` still lists
them.

```sh
hacopa status list --json
hacopa status add Review --category started --json
hacopa status move Review --before Done --json
hacopa status rename Review "In review" --json
hacopa status default "To do" --json
hacopa status remove "In review" --move-to "In progress" --json
hacopa tag list --json
hacopa tag rename docs documentation --json | jq -c .changedPlanIds
hacopa tag rename cli documentation --json      # exits 1, code: name-taken
hacopa tag delete documentation --json
hacopa ticket delete 2 --json
hacopa settings list --json
hacopa settings get startupPage --json
hacopa settings set startupPage docs --json
hacopa settings set hideDoneAfterDays 30 --json
```

## The skill for coding agents

hacopa installs this skill as a short `SKILL.md` that says to run `hacopa skill show`, so the
instructions always come from the hacopa installed and an upgrade needs no reinstall. Install or
remove it only when the user asks. `skill list` gives each place it can go,
`{agent, name, path, found, installed}`: `found` when one of its agents is set up for the user,
`installed` when the skill is there. `skill install` installs it for every agent found, or for each
`--agent <agent>`; `skill remove` takes it out of every place, or out of each `--agent`. Both return
the list as `skill list` does. They change the user setting `agentSkills`, which `settings set`
refuses (rule `agent-skills`). An `--agent` hacopa does not know is `validation`, rule
`unknown-agent`, with `details.agents`; no agent found is rule `no-agent-found`; a folder holding a
skill hacopa did not write, or one it cannot write, is rule `skill-folder` with `details.path`.

```sh
hacopa skill list --json | jq -c '[.[] | select(.found) | .agent]'
hacopa skill install --json  # exits 1, code: validation, rule: no-agent-found
hacopa skill install --agent claude --agent agents --json | jq -c '[.[] | select(.installed) | .agent]'
hacopa skill install --agent nope --json  # exits 1, code: validation, rule: unknown-agent
hacopa settings get agentSkills --json
hacopa settings set agentSkills claude --json  # exits 1, code: validation, rule: agent-skills
hacopa skill remove --agent agents --json | jq -c '[.[] | select(.installed) | .agent]'
hacopa skill remove --json
hacopa skill show nope --json  # exits 2, code: usage
```
