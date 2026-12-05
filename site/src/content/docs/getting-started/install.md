---
title: Install
description: "Install hacopa from a checkout."
sidebar:
  order: 1
---

You need [Bun](https://bun.sh) 1.4.4 and git.

```sh
git clone https://github.com/nazariitaran/hacopa.git
cd hacopa
bun install --frozen-lockfile
bun link
```

`bun link` puts `hacopa` in `~/.bun/bin`, running from the checkout. Make sure that folder is on your `PATH`, then check it works:

```sh
hacopa version
```

To update, pull the checkout and run `bun install --frozen-lockfile` again.

## Icons

The TUI draws its icons from a [Nerd Font](https://www.nerdfonts.com) by default. If your terminal has none, switch to plain Unicode icons, which need no special font:

```sh
hacopa settings set icons unicode --scope user
```

Next: [your first project](../first-project/).
