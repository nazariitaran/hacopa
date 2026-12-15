---
title: Install
description: "Install hacopa from source on macOS or Linux."
sidebar:
  order: 1
---

hacopa runs on macOS and Linux. Pre-built release binaries are not published yet during pre-release, so install from a checkout using [Bun](https://bun.sh) 1.4.4 and git:

```sh
git clone https://github.com/nazariitaran/hacopa.git
cd hacopa
bun install --frozen-lockfile
bun link
```

`bun link` puts `hacopa` in `~/.bun/bin`, running straight from the checkout. Make sure `~/.bun/bin` is on your `PATH`, then verify the install:

```sh
hacopa version
```

To update later, pull the checkout and run `bun install --frozen-lockfile` again.

## Icons

By default, the TUI uses [Nerd Font](https://www.nerdfonts.com) icons. If your terminal does not have a Nerd Font configured, switch to plain Unicode icons either in TUI Settings (press `,` and open **Appearance**) or from the shell:

```sh
hacopa settings set icons unicode --scope user
```

Next: create your [first project](../first-project/).
