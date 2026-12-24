/** Where the project uses one library reference, and the reference written as a citation. Read only. */
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { generateKeyedBib } from "@kinquiria/writing";
import { type KeyMap, resolveKey } from "./citation-keys.js";
import { collectCitations } from "./citations-scan.js";
import type { Methods } from "./methods.js";
import type { ProjectScanner } from "./project-scan.js";

const MAX_MAP_BYTES = 8 * 1024 * 1024;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The files of one kind whose text has `pattern` (a global one), and how many times. */
async function filesNaming(
  projectDir: string,
  scanner: ProjectScanner,
  kind: "map" | "manuscript",
  pattern: RegExp,
): Promise<{ path: string; places: number }[]> {
  const found: { path: string; places: number }[] = [];
  for (const path of (await scanner.scan()).files[kind]) {
    try {
      const file = join(projectDir, ...path.split("/"));
      const info = await lstat(file);
      if (!info.isFile() || info.size > MAX_MAP_BYTES) continue;
      const places = [...(await readFile(file, "utf8")).matchAll(pattern)].length;
      if (places > 0) found.push({ path, places });
    } catch {
      // A file that went away while the project was read names nothing.
    }
  }
  return found;
}

/** The maps whose nodes name the reference (`ref:<library>:<source>`). */
export async function mapsNaming(
  projectDir: string,
  scanner: ProjectScanner,
  qualifiedRef: string,
): Promise<string[]> {
  const names = new RegExp(`ref:${escaped(qualifiedRef)}(?![\\w-])`, "g");
  return (await filesNaming(projectDir, scanner, "map", names)).map(({ path }) => path);
}

/** The texts and the maps that name a claim by its id. */
export async function claimUses(
  projectDir: string,
  scanner: ProjectScanner,
  claimId: string,
): Promise<{ manuscripts: { path: string; places: number }[]; maps: string[] }> {
  const names = new RegExp(`(?<![\\w-])${escaped(claimId)}(?![\\w-])`, "g");
  return {
    manuscripts: await filesNaming(projectDir, scanner, "manuscript", names),
    maps: (await filesNaming(projectDir, scanner, "map", names)).map(({ path }) => path),
  };
}

/** The files with a `\cite` of a reference `cited` accepts, under its key or an alias of it. */
export async function manuscriptsCiting(
  projectDir: string,
  scanner: ProjectScanner,
  keys: KeyMap,
  cited: (qualifiedRef: string) => boolean,
): Promise<string[]> {
  const found = new Set<string>();
  for (const path of (await scanner.scan()).files.manuscript) {
    const { places } = await collectCitations(projectDir, join(projectDir, ...path.split("/")));
    for (const place of places) {
      const ref = resolveKey(keys, place.key);
      if (ref !== undefined && cited(ref)) found.add(place.file);
    }
  }
  return [...found].sort();
}

type Metadata = Methods["library.source"]["result"]["metadata"];

/** `Ada B. Lovelace` as `Lovelace, A. B.`; a name already written family first keeps its family name. */
function apaName(name: string): string {
  const [family, given] = name.includes(",")
    ? (name.split(",", 2).map((part) => part.trim()) as [string, string])
    : [name.trim().split(/\s+/).at(-1) ?? name, name.trim().split(/\s+/).slice(0, -1).join(" ")];
  const initials = given
    .split(/[\s.]+/)
    .filter((part) => part !== "")
    .map((part) => `${part[0]?.toUpperCase()}.`)
    .join(" ");
  return initials === "" ? family : `${family}, ${initials}`;
}

/** The reference as APA (7th edition) writes it in a list, in plain text. What no record states is left out. */
export function apaText(metadata: Metadata): string {
  const names = metadata.authors.map(apaName);
  const authors =
    names.length > 20
      ? `${names.slice(0, 19).join(", ")}, … ${names.at(-1)}`
      : names.length > 1
        ? `${names.slice(0, -1).join(", ")}, & ${names.at(-1)}`
        : (names[0] ?? "");
  const sentence = (text: string) => (/[.?!]$/.test(text) ? text : `${text}.`);
  const venue = [metadata.venue, metadata.volume, metadata.pages?.replace(/--?/g, "–")].filter(
    (part) => part !== undefined && part !== "",
  );
  const doi = metadata.doi ?? metadata.identifiers.find((id) => id.scheme === "doi")?.value;
  const year = `(${metadata.year ?? "n.d."}).`;
  return [
    ...(authors === ""
      ? [sentence(metadata.title), year]
      : [sentence(authors), year, sentence(metadata.title)]),
    ...(venue.length === 0 ? [] : [sentence(venue.join(", "))]),
    ...(doi === undefined ? [] : [`https://doi.org/${doi}`]),
  ].join(" ");
}

export const bibtexOf = (libraryRoot: string, sourceId: string, key: string): string =>
  generateKeyedBib([{ libraryRoot, sourceId, key }]).bib.trim();
