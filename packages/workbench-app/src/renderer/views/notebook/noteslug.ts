/** A file name made of what a person typed: lower-case ASCII, digits and single dashes (the server makes the same). */
export function slug(text: string, fallback: string): string {
  const base = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return base === "" ? fallback : base;
}
