---
title: Install
description: "Install hacopa with Homebrew on macOS or Linux, or from source."
sidebar:
  order: 1
---

hacopa runs on macOS 13 or later and on Linux with glibc 2.39 or later (Ubuntu 24.04, Debian 13, Fedora 40 and newer), on arm64 and x64. Install it with [Homebrew](https://brew.sh):

```sh
brew install nazariitaran/tap/hacopa
```

Then check it runs:

```sh
hacopa version
```

Upgrade with `brew upgrade hacopa`. `brew uninstall hacopa` removes the program and leaves your data in `~/.hacopa`.

The binary is self-contained: it needs no Bun, Node or other runtime. On Linux with an older glibc, Homebrew installs its own glibc next to hacopa, which adds several hundred megabytes.

## Verify a download

Every release archive and binary carries a [build attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds) that ties it to the commit and the release workflow that built it. Check one with the [GitHub CLI](https://cli.github.com):

```sh
gh attestation verify "$(brew --prefix)/bin/hacopa" --repo nazariitaran/hacopa
```

The same works for the archive Homebrew downloaded (`"$(brew --cache hacopa)"`) or an archive from the [releases page](https://github.com/nazariitaran/hacopa/releases).

## Without Homebrew

Each release on the [releases page](https://github.com/nazariitaran/hacopa/releases) has a `hacopa-<os>-<arch>.tar.gz` archive for each platform and a `SHA256SUMS` file. Unpack the archive and put `hacopa` on your `PATH`. On macOS, an archive downloaded in a browser is quarantined; clear that before the first run:

```sh
xattr -d com.apple.quarantine hacopa
```

## From source

With [Bun](https://bun.sh) 1.4.4 and git:

```sh
git clone https://github.com/nazariitaran/hacopa.git
cd hacopa
bun install --frozen-lockfile
bun link
```

`bun link` puts `hacopa` in `~/.bun/bin`, running straight from the checkout; make sure `~/.bun/bin` is on your `PATH`. To update, pull the checkout and run `bun install --frozen-lockfile` again.

## Icons

By default, the TUI uses [Nerd Font](https://www.nerdfonts.com) icons. If your terminal does not have a Nerd Font configured, switch to plain Unicode icons either in TUI Settings (press `,` and open **Appearance**) or from the shell:

```sh
hacopa settings set icons unicode --scope user
```

Next: create your [first project](../first-project/).
