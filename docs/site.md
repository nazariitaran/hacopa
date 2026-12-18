# The docs site

Sections refer to each other by name; they may be in a sibling file of `docs/`.

## Running it

The site is Astro Starlight in `site/`, with its own `package.json` and `bun.lock`. The root install does not include it, and the root's `node_modules` is not needed to build it.

```sh
cd site
bun install --frozen-lockfile
bun --bun run build      # site/dist: generate, astro build, check links
bun --bun run dev        # generate once, then serve with reload
bunx --bun astro preview # serve site/dist as built
```

Every URL is under the base path (`/hacopa/`). In `dev`, `/` and non-trailing-slash page URLs redirect to the trailing-slash URL under the base path (matching GitHub Pages), and Vite's `server.fs.allow` includes `../assets` so screenshots load. `--bun` runs Astro under Bun; no `node` is needed.

## What the build generates

- `bun run generate` writes four things from the checkout above `site/`, all gitignored; never edit them by hand.
- `scripts/gen-theme.ts` writes `src/theme/`: Starlight's colour variables, the `--hacopa-*` variables for the TUI colours outside Starlight's scale, and two code themes, from hacopa's `dark` and `light` themes in `src/core/themes/`. A theme change shows on the site at the next build.
- `scripts/gen-cli-ref.ts` writes `src/content/docs/cli/` from `hacopa help --json`, `hacopa syntax`, `ERROR_CODES` and `exitCodeOf` in `src/core/errors.ts`, and the error table of `src/core/skill/core.md`, which is the only place the codes' meanings live. It fails the build when the skill's table and `src/core/errors.ts` disagree on a code or an exit code. It runs hacopa with `HACOPA_HOME` set to a temporary folder.
- `scripts/gen-latest.ts` writes `public/latest.json`, `{ "version": "1.2.0" }`, from the newest `vX.Y.Z` tag of the checkout, and removes it when there is none. The TUI's update check reads it first, so it follows release tags, never `package.json`: a version is named only once its release exists. The deploy's checkout fetches the tags for it; a checkout without them publishes no `latest.json`, and the check falls back to GitHub.
- `scripts/gen-release-notes.ts` writes `src/content/docs/release-notes.md`, the last item of the sidebar, from every released section of `CHANGELOG.md`, read with `parseChangelog` of `scripts/release-notes.ts`; the `Unreleased` section stays off the site (see "Release notes" in `docs/release.md`).
- Command help reaches the site only through `help --json`: a summary in `src/cli/commands.ts` is what the reference shows.
- A flag whose value is a language of its own, such as a plan's `--filter`, links to the hand-written page that explains it, through `FLAG_REFERENCES` in `scripts/gen-cli-ref.ts`. The generator fails on an entry that names a flag `help --json` does not list, and `check-links` on a missing anchor, so renaming the flag or the heading breaks the build rather than the link.

## Writing pages

- Hand-written pages are `src/content/docs/<section>/*.md`; the sidebar in `astro.config.mjs` lists the sections, and `sidebar.order` in a page's front matter orders it. Write one line per paragraph.
- Links between pages are relative (`../plans/`, `../../cli/errors/`). Astro adds the base path to what it generates, not to links in markdown, so a link starting with `/` misses `/hacopa/`. `scripts/check-links.ts` runs last in the build and fails it on a link to a page, file or anchor the site does not have.
- Screenshots are read in place by relative path, and Astro converts and copies them: the app's screens, the README's among them, from `assets/readme/`, and the Pages and blocks section's (`concepts/pages/`) from `assets/site/`.
- `bun scripts/site-shots.tsx [shot...]` takes the `assets/site/` screenshots again, all of them or those named. It makes a sample project through the CLI in a temporary data folder, draws the app on OpenTUI's test renderer in the `hacopa` theme, and has headless Chrome paint each frame in FiraCode Nerd Font Mono, so it needs macOS with Google Chrome and that font installed. The pages it shows are in `scripts/site-shots/pages.ts`, and the site's pages quote their bodies next to the pictures: a change to one changes the other. Retake the screenshots after a change to how the reader draws a page, or to the app around it in the shots that show it.
- `bun scripts/readme-shots.tsx [hero-collage]` takes the `assets/readme/` screenshots again — all of them, or only the three split-pane home-page collage shots (`hero-board`, `hero-comments`, `hero-plan`) plus their composite `hero.png` for the README when `hero-collage` is passed. Each hero shot runs real commands in its lower pane that update its sample project. The README and the site quote what these show, so retake them after a change to the TUI they picture and reread the captions.
- Both scripts pin the theme in their sample data folder, and run themselves again under a temporary `HOME`, as Bun reads `HOME` only at start-up: the real agents' skills folders stay out of the shots, and the data folder shows as `~/.hacopa`. Chrome still gets the real `HOME`, and the fonts are looked up there; with the temporary one, macOS asks for a keychain.
- Fence a hacopa page as `hacopa` to colour its `:::` and `::` blocks and `[[...]]` links with `src/grammar/hacopa.tmLanguage.json`. The generated page-syntax page turns its `markdown` fences into `hacopa` ones.
- Smart punctuation is off on the Sätteri processor in `astro.config.mjs`; on, it turns the `--` of a flag in prose into a dash. `markdown.smartypants` is deprecated in Astro 7.
- `src/content/docs/404.md` is the site's 404 page, rendered by the docs route; Starlight's own 404 route is off (`disable404Route`), or both would build `/404`.
- The build warns that the `i18n` collection does not exist or is empty. Starlight queries it on every build and its attempt to hide the warning misses Astro 7's logger; it changes nothing in the output.
- After a change to the Expressive Code settings, `dev` can keep stale code-block CSS in `node_modules/.astro`; delete that folder.

## The look

- `src/styles/site.css` styles the site over the generated colours and uses only their variables, never a colour literal, so both themes and any theme change follow. A TUI colour the site needs goes into `scripts/gen-theme.ts` as a `--hacopa-*` variable.
- `src/styles/brand.css` holds the logo's colours as `--hacopa-brand-*` variables, the only colour literals of the site's own styles. The plain hues are for glows and lines; the `-text` ones are darker in the light theme so they pass 4.5:1 as text. `site.css` draws the page's backdrop from them, painted `fixed` on the body, header and sidebar so the three show no seam.
- A code block's title bar is a `<figcaption class="header">` too: style Starlight's header as `.page > header.header`, never `.header`. The frames' title bar and tabs take the theme's surface and border colours from the code themes `scripts/gen-theme.ts` writes, and carry no shadow.
- The logo is `assets/brand/hacopa-mark.svg`, with `hacopa-mark-light.svg` for light backgrounds; the site's header and the README show one or the other by theme. `site/public/favicon.svg` is a simpler copy on a dark tile, without the inner chevrons, so it reads at 16 pixels.
- `src/components/Hero.astro` replaces Starlight's hero on every splash page (the home page and `404.md`). On the home page it renders the layered diagonal cascade collage (`hero-board`, `hero-comments`, `hero-plan`); elsewhere it draws `hero.image` full width under the title.
- Fira Code is self-hosted from `@fontsource-variable/fira-code` and its ligatures are off wherever it is used, so a command shows the characters typed (`!=`, `->`, `||`).

## Checks

- `bun run check` covers the site's scripts with lint and the type check, and `check-pins` runs over `site/` too. It does not build the site; build it after a change to `site/`, to help text, to `hacopa syntax`, to error codes or the skill's error table, or to themes.
- The site's dependencies follow the root's rules (exact versions, empty `trustedDependencies`, `packageManager` `bun@1.4.4`, no `ws` or `react-devtools-core`).

## Deploying

- `.github/workflows/site.yml` builds the site and deploys it to GitHub Pages at `https://nazariitaran.github.io/hacopa/`. It needs the repository's Pages source set to GitHub Actions, which needs the repository public.
- It runs as the `site` job at the end of a release, after `brew-check`, on the release tag (see "The workflow" in `docs/release.md`), and by hand from the Actions tab on the ref chosen there, which should be the newest release tag. The `github-pages` environment must allow `v*` tags as well as `main`. It has no push trigger of its own: a deploy straight from a tag would let `latest.json` name a version whose release failed. Its actions are pinned to commit SHAs, and only the deploy job gets `pages: write` and `id-token: write`.
- A custom domain needs `site` and `base` changed in `astro.config.mjs`, the same base in the `build` script's `check-links.ts` argument in `site/package.json` and in the link of `src/content/docs/404.md`, and a `CNAME` file in `site/public/`.
- There is one site, with no versions: the docs of the newest release, built from its tag.
