import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { satteri } from "@astrojs/markdown-satteri";
import starlight from "@astrojs/starlight";
import { ExpressiveCodeTheme } from "@astrojs/starlight/expressive-code";
import { defineConfig } from "astro/config";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const codeTheme = (name) => ExpressiveCodeTheme.fromJSONString(read(`./src/theme/${name}.json`));
const base = "/hacopa/";

// Match GitHub Pages' directory redirects in `astro dev` so relative links always resolve
// against a trailing-slash URL, and redirect `/` to the base path.
const devRedirects = {
  name: "hacopa-dev-redirects",
  configureServer(server) {
    // Return a post-hook so we unshift after Astro's own baseMiddleware post-hook.
    return () => {
      server.middlewares.stack.unshift({
        route: "",
        handle(req, res, next) {
          if (req.method !== "GET" && req.method !== "HEAD") return next();
          const url = req.url ?? "/";
          const q = url.indexOf("?");
          const pathname = q === -1 ? url : url.slice(0, q);
          const search = q === -1 ? "" : url.slice(q);
          const baseNoSlash = base.slice(0, -1);

          if (pathname === "/" || pathname === baseNoSlash) {
            res.statusCode = 302;
            res.setHeader("Location", `${base}${search}`);
            res.end();
            return;
          }

          if (pathname.startsWith(base) && !pathname.endsWith("/")) {
            const rel = pathname.slice(base.length);
            const last = rel.split("/").pop() ?? "";
            if (
              !rel.startsWith("_") &&
              !rel.startsWith("@") &&
              !rel.startsWith("src/") &&
              !rel.startsWith("node_modules/") &&
              !last.includes(".")
            ) {
              res.statusCode = 302;
              res.setHeader("Location", `${pathname}/${search}`);
              res.end();
              return;
            }
          }

          next();
        },
      });
    };
  },
};

export default defineConfig({
  site: "https://nazariitaran.github.io",
  base,
  // Smartypants would turn the `--` of a flag in prose into a dash.
  markdown: { processor: satteri({ features: { smartPunctuation: false } }) },
  vite: {
    server: {
      fs: {
        // Screenshots live in ../assets/ outside site/; allow Vite's dev server to serve them.
        allow: [
          fileURLToPath(new URL(".", import.meta.url)),
          fileURLToPath(new URL("../assets", import.meta.url)),
        ],
      },
    },
    plugins: [devRedirects],
  },
  integrations: [
    starlight({
      title: "hacopa",
      disable404Route: true,
      logo: {
        dark: "../assets/brand/hacopa-mark.svg",
        light: "../assets/brand/hacopa-mark-light.svg",
        alt: "",
      },
      description:
        "A terminal project tracker for one developer and the coding agents next to them.",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/nazariitaran/hacopa" }],
      customCss: [
        "@fontsource-variable/fira-code/wght.css",
        "./src/theme/hacopa.css",
        "./src/styles/brand.css",
        "./src/styles/site.css",
      ],
      components: { Hero: "./src/components/Hero.astro" },
      expressiveCode: {
        themes: [codeTheme("code-dark"), codeTheme("code-light")],
        // Flat, like the rest of the site: frames are split from the page by their border.
        styleOverrides: { frames: { frameBoxShadowCssValue: "none" } },
        shiki: { langs: [JSON.parse(read("./src/grammar/hacopa.tmLanguage.json"))] },
      },
      sidebar: [
        { label: "Getting started", items: [{ autogenerate: { directory: "getting-started" } }] },
        {
          label: "Concepts",
          items: [
            "concepts/projects",
            "concepts/tickets",
            "concepts/milestones",
            "concepts/plans",
            {
              label: "Pages and blocks",
              collapsed: true,
              items: [{ autogenerate: { directory: "concepts/pages" } }],
            },
            "concepts/comments",
          ],
        },
        {
          label: "CLI reference",
          collapsed: true,
          items: [{ autogenerate: { directory: "cli" } }],
        },
        "data/data-and-privacy",
        "release-notes",
      ],
    }),
  ],
});
