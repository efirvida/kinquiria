/** A text to compare with another: no case, no accents, dashes as spaces, one space between words (ADR-0011). */
export const plainWords = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
    .replace(/[-‐-―]/g, " ")
    .replace(/\s+/g, " ");
