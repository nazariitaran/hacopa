import { readFileSync } from "node:fs";
import { satteri } from "@astrojs/markdown-satteri";
import starlight from "@astrojs/starlight";
import { ExpressiveCodeTheme } from "@astrojs/starlight/expressive-code";
import { defineConfig } from "astro/config";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const codeTheme = (name) => ExpressiveCodeTheme.fromJSONString(read(`./src/theme/${name}.json`));

export default defineConfig({
  site: "https://nazariitaran.github.io",
  base: "/hacopa",
  // Smartypants would turn the `--` of a flag in prose into a dash.
  markdown: { processor: satteri({ features: { smartPunctuation: false } }) },
  integrations: [
    starlight({
      title: "hacopa",
      disable404Route: true,
      description:
        "A terminal project tracker for one developer and the coding agents next to them.",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/nazariitaran/hacopa" }],
      customCss: ["./src/theme/hacopa.css"],
      expressiveCode: {
        themes: [codeTheme("code-dark"), codeTheme("code-light")],
        shiki: { langs: [JSON.parse(read("./src/grammar/hacopa.tmLanguage.json"))] },
      },
      sidebar: [
        { label: "Getting started", items: [{ autogenerate: { directory: "getting-started" } }] },
        { label: "Concepts", items: [{ autogenerate: { directory: "concepts" } }] },
        { label: "Writing pages", items: [{ autogenerate: { directory: "writing" } }] },
        { label: "The TUI", items: [{ autogenerate: { directory: "tui" } }] },
        "agents/working-with-agents",
        {
          label: "CLI reference",
          collapsed: true,
          items: [{ autogenerate: { directory: "cli" } }],
        },
        "settings/settings-and-themes",
        "data/data-and-privacy",
      ],
    }),
  ],
});
