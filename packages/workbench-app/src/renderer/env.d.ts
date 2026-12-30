// Vite handles CSS imports; this only tells TypeScript the side-effect import is expected.
declare module "*.css";
declare module "*.css?inline" {
  const text: string;
  export default text;
}
/** The version of package.json, put here by the build (vite.config.ts). */
declare const __APP_VERSION__: string;

declare module "*.png" {
  const url: string;
  export default url;
}

/** What the application carries inside, written when the interface is built (scripts/licences.ts). */
declare module "virtual:components" {
  const components: import("./views/settings/components.ts").Components;
  export default components;
}
