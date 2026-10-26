import { defineConfig } from "vite";

// The renderer is a plain static build: Electron loads it over file://, and browser mode serves it over HTTP.
export default defineConfig({
  root: "src/renderer",
  base: "./",
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    // Minifying rewrites \`transparent\` as \`#0000\`; the UI tests check the shipped CSS for hard-coded colours.
    cssMinify: false,
  },
});
