import { describe, expect, test } from "bun:test";
import { canRunSessions, expectTemporaryHome, runSession } from "./shell-session.ts";

// Each line must end with exit status 0.
const SESSION = String.raw`export HACOPA_HOME=$(mktemp -d); cd $(mktemp -d)
hacopa init --name demo
hacopa folder create guides/setup --json | jq -e '.path == "guides/setup" and .pages == 0'
printf '# Install\n\nRun it.\n' | hacopa page create Install --folder guides --body - --json | jq -e '.folder == "guides" and .body == "# Install\n\nRun it.\n"'
printf '# Notes\n' | hacopa page create Notes --body - --json | jq -e '.folder == null'
hacopa page list --json | jq -e 'map(.name) == ["Install","Notes"] and all(has("body") | not)'
hacopa page move install --folder guides/setup --json | jq -e '.folder == "guides/setup"'
hacopa page rename notes "Release notes" --json | jq -e '.name == "Release notes"'
hacopa folder list --json | jq -e 'map([.path, .pages]) == [["guides",0],["guides/setup",1]]'
hacopa page list --folder guides --json | jq -e 'map(.name) == ["Install"]'
etag=$(hacopa page show Install --json | jq -r .etag)
printf '# Install\n\nRun it twice.\n' | hacopa page update Install --body - --if-etag "$etag" --json | jq -e --arg e "$etag" '.etag != $e and .body == "# Install\n\nRun it twice.\n"'
printf 'Lost\n' | hacopa page update Install --body - --if-etag "$etag" --json 2>err.json; test $? -eq 1
jq -e '.error.code == "conflict"' err.json
hacopa page show Install --json | jq -e '.body == "# Install\n\nRun it twice.\n"'
hacopa page show Nope --json 2>err.json; test $? -eq 1
jq -e '.error.code == "not-found"' err.json
hacopa folder delete guides --json`;

describe.skipIf(!canRunSessions("the page session"))("the page session, as a shell script", () => {
  test("folders, pages from stdin, move, rename, update with an etag and with a stale one", async () => {
    const result = await runSession(SESSION);
    expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expectTemporaryHome(result.home);
    const deleted = JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "");
    expect(deleted).toMatchObject({
      deleted: { path: "guides", pages: 0 },
      folders: ["guides/setup"],
      pages: ["Install"],
    });
  });
});
