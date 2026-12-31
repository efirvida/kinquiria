/** Letters that are not another one with a mark, as they are written without them. */
const LETTERS: Readonly<Record<string, string>> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  ł: "l",
  ı: "i",
  þ: "th",
};

/**
 * What a person wrote as the name of a file, a folder or an id: small Latin letters, digits and single dashes. A letter
 * loses only its accent: "Tasa metabólica" is `tasa-metabolica`. A name with nothing of that is `otherwise`.
 */
export function dashed(text: string, otherwise: string, most = Number.POSITIVE_INFINITY): string {
  const name = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[ßæœøđðłıþ]/g, (letter) => LETTERS[letter] ?? letter)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, most)
    .replace(/-$/, "");
  return name === "" ? otherwise : name;
}
