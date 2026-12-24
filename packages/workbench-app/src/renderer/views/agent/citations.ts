/**
 * The citation as plain text inside a note's words (ADR-0029 amendment 2): "Okonkwo et al. 2019 · p. 7 · §4.1" is
 * written "Okonkwo et al. 2019, p. 7". The section stays in the card; a page is what a person writes after an author.
 */
export function plainCitation(label: string): string {
  const parts = label.split(" · ");
  const first = parts[0] ?? label;
  if (/^(?:Your|Agent-written) note$/.test(first)) return parts.join(": ");
  const page = parts.find((part, at) => at > 0 && /^p\. /.test(part));
  return page === undefined ? first : `${first}, ${page}`;
}
