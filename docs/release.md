# Releasing hacopa

Sections refer to each other by name; they may be in a sibling file of `docs/`. This file stays in the repository: it is not on the docs site or in the README.

## Cutting a release

1. On `main`, with `bun run check` passing, raise `version` in `package.json` (major.minor.patch only) and write the version's section of `CHANGELOG.md` (see "Release notes"). Commit both together and push `main`.
2. Optionally run the dry run first (see "The dry run").
3. Tag the commit `v<version>` and push the tag: `git tag v1.2.0 && git push origin v1.2.0`. Nothing else publishes.
4. Watch the run under Actions. When `brew-check` passes, `brew upgrade hacopa` reaches every user, and the `site` job deploys the docs site, whose `latest.json` now names the version.

## Rules

- A published release is never edited, replaced or deleted, and its tag never moves: immutable releases and the `v*` tag ruleset enforce it. A mistake is fixed with a new patch version.
- The tag must equal `v` plus the `package.json` version; the `build` job refuses anything else, before anything is built.
- From `v1.0.0` on, `brew upgrade` puts each new binary in front of every user's existing databases. A release that raises `SCHEMA_VERSION` carries the migrations from every earlier release (see "Schema version and migrations" in `docs/storage.md`). A released migration step and a file in `tests/fixtures/databases/` never change.
- The release files are the four `hacopa-<os>-<arch>.tar.gz` archives (macOS and glibc Linux, arm64 and x64) and `SHA256SUMS`. Adding a target means `scripts/build-release.ts`, `scripts/render-formula.ts`, and the `smoke` and `brew-check` matrices of the workflow; the `release` job attests every `hacopa-*` file of the build.
- The formula in `nazariitaran/homebrew-tap` is never edited by hand: the `tap` job writes it with `scripts/render-formula.ts`.

## Release notes

`CHANGELOG.md` at the root is the only source of release notes, in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format, written for users: what they can now do, what behaves differently, what was fixed, never how. Its version's section, without the heading, is the release's body on GitHub, and every released section is the docs site's Release notes page (see "What the build generates" in `docs/site.md`).

- A change users notice may add a line under `## Unreleased` as it lands; nothing checks it.
- Before tagging, `bun scripts/release-notes.ts draft` prints a section for the `package.json` version from the `feat`, `fix` and `perf` commits since the newest `v*` tag: `feat` under Added, `perf` under Changed, `fix` under Fixed, prefix and scope stripped, breaking ones marked. It changes no file. Merge it with what `Unreleased` already holds, rewrite each line for users, drop what they never see (tests, tooling, the site's internals), and put the result under `## [<version>](https://github.com/nazariitaran/hacopa/releases/tag/v<version>) - <date>` below an emptied `## Unreleased`.
- `bun scripts/release-notes.ts section <version>` prints what the release body will be. The `build` job runs it before anything is built and fails when the section is missing, or holds nothing but headings; that run also catches a missing section in the dry run.
- A released section is never rewritten, like the release it describes; a wrong line is corrected in the next version's notes.

## The workflow

`.github/workflows/release.yml`, started by a pushed `v*` tag. Every action is pinned to a commit SHA.

| Job | Runs on | Does |
| --- | --- | --- |
| `build` | `macos-15` | checks the version, the tag and the version's section of `CHANGELOG.md`; check-pins, lint, type check, tests (3 workers and a 30 s per-test limit; the speed budgets stay local); `scripts/build-release.ts`; smoke-tests the darwin-arm64 archive; uploads the files as the `release` artifact and the section as the `release-notes` artifact |
| `smoke` | `macos-15-intel`, `ubuntu-24.04`, `ubuntu-24.04-arm` | checks `SHA256SUMS` and smoke-tests the other three archives |
| `release` | `ubuntu-24.04` | attests the four archives and the four bare binaries, then publishes the release with the archives, `SHA256SUMS` and the `release-notes` artifact as its body |
| `tap` | `ubuntu-24.04`, environment `release` | renders `Formula/hacopa.rb` and pushes it to the tap with `TAP_DEPLOY_KEY`; a re-run with nothing to change pushes nothing |
| `brew-check` | the four runners | installs from the tap as a user would, runs `brew test`, checks the installed binary equals the archive's, and verifies the attestations of the archive, Homebrew's cached archive and the installed binary |
| `site` | `ubuntu-24.04` | calls `.github/workflows/site.yml`, which builds the docs site from the tag and deploys it |

A failed job can be re-run from the Actions page; re-run `site` only for the newest release, since it deploys the docs of the tag it runs on. A run that failed after `release` published has used up its version: fix forward with a new patch version.

## The dry run

Run the workflow by hand from the Actions tab (`gh workflow run release.yml --ref main`). It runs `build` and `smoke` and skips everything after, so it publishes nothing and works while the repository is private. The files stay as the run's `release` artifact for 14 days. Never push a `v*` tag to try the workflow: any pushed `v*` tag is a real release.

## The tap's deploy key

- The `tap` job pushes to `nazariitaran/homebrew-tap` with an SSH deploy key: its public half is a write deploy key on the tap, its private half is the secret `TAP_DEPLOY_KEY` of the `release` environment of `nazariitaran/hacopa`. It does not expire.
- The `release` environment's deployment rule lets only `v*` tags use it, so no branch or pull request reaches the key.
- To replace the key, from a folder outside any repository:

```sh
ssh-keygen -t ed25519 -N "" -C "hacopa release" -f tap-key
gh repo deploy-key add tap-key.pub --repo nazariitaran/homebrew-tap --allow-write --title "hacopa release"
gh secret set TAP_DEPLOY_KEY --repo nazariitaran/hacopa --env release < tap-key
rm tap-key tap-key.pub
```

Then delete the old key: find its id with `gh repo deploy-key list --repo nazariitaran/homebrew-tap` and run `gh repo deploy-key delete <id> --repo nazariitaran/homebrew-tap`.

## Repository settings

These are set once, on `nazariitaran/hacopa`, while it is public; attestations, the `release` environment and GitHub Pages all need a public repository on the free plan.

- Immutable releases on.
- A tag ruleset on `v*`: no deletion, no update, no force push.
- The environment `release`, its deployment rule `v*` tags only, and its secret `TAP_DEPLOY_KEY`.
- GitHub Pages with GitHub Actions as its source. The `github-pages` environment it creates lets only `main` deploy; its deployment rule must also allow `v*` tags, or the `site` job is refused.
