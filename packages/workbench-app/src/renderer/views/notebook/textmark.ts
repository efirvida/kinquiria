/**
 * A short mark of a text (FNV-1a, 32 bits), to tell whether a cell is still what it was when it ran. It guards nothing: two texts
 * with the same mark only leave "changed since" unsaid. Pure.
 */
export function textMark(text: string): string {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
