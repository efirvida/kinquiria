/** Where a [[wikilink]] is carried through Markdown: as a link whose address starts with this. */
export const WIKILINK_PREFIX = "#wikilink:";

/**
 * The text handed to the Markdown renderer. Without `wikilinks` it is the text itself, untouched; with it, each
 * `[[Target]]` becomes a link that the renderer draws as the mockup's chip (a link target, never followed).
 */
export function prepareMarkdown(text: string, wikilinks: boolean): string {
  if (!wikilinks) return text;
  return text.replace(
    /\[\[([^\]\n]+)\]\]/g,
    (_, target: string) =>
      `[\\[\\[${target}\\]\\]](${WIKILINK_PREFIX}${encodeURIComponent(target)})`,
  );
}

/** The target a wikilink address names, or undefined when the address is not one. */
export function wikilinkTarget(href: string | undefined): string | undefined {
  if (href === undefined || !href.startsWith(WIKILINK_PREFIX)) return undefined;
  try {
    return decodeURIComponent(href.slice(WIKILINK_PREFIX.length));
  } catch {
    return undefined;
  }
}
