/** The family name of an author as a library or a source writes it: "Okonkwo, C." or "C. Okonkwo". */
export const familyName = (author: string): string => {
  const name = author.trim();
  return (name.includes(",") ? name.split(",")[0] : name.split(/\s+/).at(-1))?.trim() ?? "";
};

/** Who wrote a work, as a sentence cites it: "Okonkwo", "Wang and Li", "Okonkwo et al.". */
export function citedWho(authors: readonly string[]): string {
  const [first = "", second = ""] = authors.map(familyName);
  if (authors.length <= 1 || first === "") return first;
  return authors.length === 2 && second !== "" ? `${first} and ${second}` : `${first} et al.`;
}
