import { describe, expect, test } from "bun:test";
import { canRunSessions, expectTemporaryHome, runSession } from "./shell-session.ts";

// Each session runs as written, line by line, under bash; each line must end with exit status 0.
const SESSION = String.raw`export HACOPA_HOME=$(mktemp -d); cd $(mktemp -d)
hacopa init --name demo
printf 'Body\nline 2' | hacopa ticket create --title "First" --description - --tag cli --json
hacopa ticket show 1 --json | jq -e '.description == "Body\nline 2" and .tags == ["cli"]'
hacopa ticket list --tag cli --json | jq -e 'length == 1'
hacopa ticket update 1 --assignee ada --json | jq -e '.assignee == "ada"'
etag=$(hacopa ticket show 1 --json | jq -r .etag)
hacopa ticket update 1 --title "Second" --if-etag "$etag" --json | jq -e --arg e "$etag" '.etag != $e'
hacopa ticket update 1 --title "Third" --if-etag "$etag" --json 2>err.json; test $? -eq 1
jq -e '.error.code == "conflict"' err.json
hacopa ticket show 99 --json 2>err.json; test $? -eq 1
jq -e '.error.code == "not-found"' err.json
hacopa ticket delete 1 --json`;

const NO_BODY = `export HACOPA_HOME=$(mktemp -d); cd $(mktemp -d)
hacopa init --name demo
hacopa ticket create --title "No body" --json | jq -e '.description == null'`;

const ORDER_AND_LISTS = String.raw`export HACOPA_HOME=$(mktemp -d); cd $(mktemp -d)
hacopa init --name demo
for t in One Two Three; do hacopa ticket create --title "$t" --tag cli --json >/dev/null; done
hacopa ticket move 3 --before 1 --json >/dev/null
test "$(hacopa ticket list --json | jq '.[0].id')" = 3
hacopa ticket update 1 --depends-on 2,3 --json | jq -e '.dependsOn == [2,3]'
hacopa ticket update 2 --depends-on 1 --json 2>err.json; test $? -eq 1
jq -e '.error.code == "validation" and .error.details.rule == "cycle" and .error.details.path == [2,1,2]' err.json
hacopa status list --json | jq -e 'map(.name) == ["Backlog","To do","In progress","Done"] and map(.category) == ["backlog","unstarted","started","complete"] and map(.isStarting) == [false,true,false,false]'
hacopa status list --json | jq -r '.[].name' > names.txt
while read -r s; do hacopa ticket update 1 --status "$s" --json | jq -e --arg s "$s" '.status == $s' >/dev/null || exit 1; done < names.txt
hacopa ticket update 1 --status Someday --json 2>err.json; test $? -eq 1
jq -e '.error.code == "validation" and .error.details.statuses == ["Backlog","To do","In progress","Done"]' err.json
hacopa ticket update 1 --status "In progress" --json >/dev/null
hacopa ticket update 2 --status "In progress" --json >/dev/null
hacopa status remove "In progress" --json | jq -e '.movedTo.name == "Backlog" and .movedTicketIds == [1,2]'
hacopa ticket list --status Backlog --json | jq -e 'map(.id) == [1,2]'
hacopa status add Review --category started --json >/dev/null
hacopa ticket update 3 --status Review --json >/dev/null
hacopa status remove Review --move-to "To do" --json | jq -e '.movedTo.name == "To do" and .movedTicketIds == [3]'
hacopa status remove Backlog --json 2>err.json; test $? -eq 1
jq -e '.error.code == "validation"' err.json
hacopa ticket update 2 --add-tag tui --json >/dev/null
hacopa tag list --json | jq -e '. == [{"name":"cli","tickets":3},{"name":"tui","tickets":1}]'
hacopa tag rename cli tools --json | jq -e '.changedTicketIds == [1,2,3]'
hacopa ticket list --json | jq -e 'map(.tags) == [["tools"],["tools"],["tools","tui"]]'
hacopa tag rename tools TUI --json 2>err.json; test $? -eq 1
jq -e '.error.code == "name-taken"' err.json
hacopa tag delete tools --json | jq -e '.changedTicketIds == [1,2,3]'
hacopa ticket list --json | jq -e 'map(.tags) == [[],[],["tui"]]'`;

describe.skipIf(!canRunSessions("the ticket session"))(
  "the ticket session, as a shell script",
  () => {
    test("create, show, list, update with and without --if-etag, show a missing ticket, delete", async () => {
      const result = await runSession(SESSION);
      expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expectTemporaryHome(result.home);
      const deleted = JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "");
      expect(deleted).toMatchObject({ deleted: { id: 1, title: "Second" }, changedTicketIds: [] });
    });

    test("move, dependencies, statuses and tags", async () => {
      const result = await runSession(ORDER_AND_LISTS);
      expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expectTemporaryHome(result.home);
    });

    test("a ticket created without a description shows null", async () => {
      const result = await runSession(NO_BODY);
      expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expectTemporaryHome(result.home);
    });
  },
);
