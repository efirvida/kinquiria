/** The folders where a manuscript looks for its figures: `\graphicspath{{img/}{plots/}}`, in a text without comments. */
export function graphicFolders(text: string): string[] {
  const places = /\\graphicspath\s*\{((?:\s*\{[^{}]*\})*)\s*\}/.exec(text)?.[1] ?? "";
  return [...places.matchAll(/\{([^{}]*)\}/g)].map((one) => (one[1] ?? "").trim());
}
