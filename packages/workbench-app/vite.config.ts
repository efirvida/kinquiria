import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { lingui } from "@lingui/vite-plugin";
import { defineConfig, type Plugin } from "vite";
import { components } from "./scripts/licences.ts";

/**
 * The PDF reader draws standard fonts and decodes CJK CMaps from data files that ship with pdf.js. They are
 * served and emitted as same-origin files under `pdfjs/`, so the Content-Security-Policy stays as it is and
 * nothing is fetched from outside (ADR-0056 decision 5).
 */
function pdfjsData(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const folders = ["standard_fonts", "cmaps"];
  const listing = () =>
    folders.flatMap((folder) =>
      readdirSync(join(root, folder)).map((name) => ({
        folder,
        name,
        path: join(root, folder, name),
      })),
    );
  return {
    name: "pdfjs-data",
    configureServer(server) {
      server.middlewares.use("/pdfjs", (request, response, next) => {
        const [, folder, name] =
          /^\/(standard_fonts|cmaps)\/([\w.-]+)$/.exec(request.url ?? "") ?? [];
        const found = listing().find((file) => file.folder === folder && file.name === name);
        if (found === undefined) return next();
        response.setHeader("Content-Type", "application/octet-stream");
        response.end(readFileSync(found.path));
      });
    },
    generateBundle() {
      for (const file of listing())
        this.emitFile({
          type: "asset",
          fileName: `pdfjs/${file.folder}/${file.name}`,
          source: readFileSync(file.path),
        });
    },
  };
}

/**
 * The library of the molecules takes a function that is written as text and runs it. The application never gives it one, its
 * Content-Security-Policy would not run it, and what is not carried cannot be reached: the text is left as no function.
 */
function moleculesRunNoText(): Plugin {
  const runs = 'eval("("+callback+")")';
  return {
    name: "molecules-run-no-text",
    transform(code, id) {
      if (!/3Dmol\.es6-min\.js/.test(id)) return undefined;
      if (code.split(runs).length !== 2) this.error("3Dmol.js no longer runs text where it did");
      return { code: code.replace(runs, "undefined"), map: null };
    },
  };
}

// The renderer is a plain static build: Electron loads it over file://, and browser mode serves it over HTTP.
export default defineConfig({
  root: "src/renderer",
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(
      JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version,
    ),
  },
  // The sentences of the interface: the macros become catalog lookups and the .po files become modules (ADR-0076).
  plugins: [
    pdfjsData(),
    moleculesRunNoText(),
    components(import.meta.dirname),
    lingui({ macroTransform: true }),
  ],
  // monaco-vim names the editor by a path of earlier versions of it.
  resolve: { alias: [{ find: /^monaco-editor\/esm\/vs\//, replacement: "monaco-editor/" }] },
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    // Letters are files of the application (CSP font-src 'self'): a small one is not written inside the stylesheet.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
    // Minifying rewrites \`transparent\` as \`#0000\`; the UI tests check the shipped CSS for hard-coded colours.
    cssMinify: false,
    // The text editor (Monaco) is one lazy chunk of about 3.3 MB (M8b: 3,300,110 bytes with the quick-fix controller, hence 3400) that Vite cannot split without breaking its start order
    // (a size-split chunk fails with "t is not a constructor"). Every other chunk keeps the default 500 kB budget, which
    // test/vite-build.test.ts checks file by file; this limit only silences the warning for the editor's own chunk.
    chunkSizeWarningLimit: 3400,
    rolldownOptions: {
      output: {
        // The browser-mode server (transport-http.ts) knows `.js` but not `.mjs` as JavaScript; a module worker
        // served as application/octet-stream is refused. pdf.js's worker is emitted as `.js` for that reason.
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".mjs"))
            ? "assets/[name]-[hash].js"
            : "assets/[name]-[hash][extname]",
        codeSplitting: {
          // Keep the shared runtime, text pipeline and library workspace independently cacheable.
          groups: [
            // The text editor is loaded when a text file is first opened; its code and its worker stay out of the main chunk.
            // The colours of each language are a small file of their own, read when a file of that language is open.
            {
              name: "monaco",
              test: /node_modules[\\/]monaco-editor[\\/](?!esm[\\/]vs[\\/]languages[\\/]definitions[\\/])/,
            },
            { name: "react", test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
            {
              name: "markdown",
              test: /node_modules[\\/](?:react-markdown|remark-[^/\\]+|rehype-[^/\\]+|micromark[^/\\]*|mdast-[^/\\]+|hast-[^/\\]+|unist-[^/\\]+|unified)[\\/]/,
            },
            { name: "3dmol", test: /node_modules[\\/]3dmol[\\/]/ },
            // Formulas are drawn by several places; the first of them to be named here would take the whole library in.
            { name: "math", test: /node_modules[\\/]katex[\\/]/ },
            // The world map's outlines are 119 kB of path data: they stay out of the library workspace chunk.
            { name: "country-map", test: /views[\\/]library[\\/]country-map-data/ },
            // One reference: its details, its editor, its history and its merge, which several pages draw.
            {
              name: "reference",
              test: /src[\\/]renderer[\\/]views[\\/]library[\\/](?:Reference|MergeReference|merge|RemoveReference|useReferenceActions)/,
            },
            // What reads and writes the files of a project is used by every place: the first one named here would take it in.
            { name: "formats", test: /packages[\\/](?:formats|core)[\\/]/ },
            // The vocabulary screens (keywords, review queue, taxonomy, the map) are their own chunk, apart from the references.
            {
              name: "vocabulary",
              test: /src[\\/]renderer[\\/]views[\\/]library[\\/](?:[Vv]ocabulary|[Tt]axonomy|[Kk]eyword|[Rr]eview|[Tt]heme|[Gg]rouping)/,
            },
            // Bibliometrics, with its charts and their export, is another.
            {
              name: "bibliometrics",
              test: /src[\\/]renderer[\\/]views[\\/]library[\\/](?:[Bb]ibliometrics|ChartBlock|chart-export|Ranking)/,
            },
            { name: "library", test: /src[\\/]renderer[\\/]views[\\/]library[\\/]/ },
          ],
        },
      },
      // Dependencies such as xyflow ship "use client" for React Server Components; a static build has no use for it.
      onwarn(warning, defaultHandler) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.id?.includes("node_modules"))
          return;
        defaultHandler(warning);
      },
    },
  },
});
