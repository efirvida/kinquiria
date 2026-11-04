/** A project's name as an environment's: lower-case letters, digits, `-` and `_`. */
export function suggestedName(project: string | undefined): string {
  const slug = (project ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[^a-z0-9]+|-+$/g, "")
    .slice(0, 40);
  return slug === "" ? "default" : slug;
}
