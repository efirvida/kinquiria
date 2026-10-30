// Vite handles CSS imports; this only tells TypeScript the side-effect import is expected.
declare module "*.css";

declare module "*.png" {
  const url: string;
  export default url;
}
