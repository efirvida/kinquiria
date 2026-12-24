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

/** What `pattern` (a global one) matches in the text of each file of one kind. A file with none is left out. */
async function matchesIn(
  projectDir: string,
  scanner: ProjectScanner,
  kind: "map" | "manuscript",
  pattern: RegExp,
): Promise<{ path: string; matches: string[] }[]> {
  const found: { path: string; matches: string[] }[] = [];
  for (const path of (await scanner.scan()).files[kind]) {
    try {
      const file = join(projectDir, ...path.split("/"));
      const info = await lstat(file);
      if (!info.isFile() || info.size > MAX_MAP_BYTES) continue;
      const matches = (await readFile(file, "utf8")).match(pattern);
      if (matches !== null) found.push({ path, matches });
    } catch {
      // A file that went away while the project was read names nothing.
    }
  }
  return found;
}

/** The files of one kind whose text has `pattern` (a global one), and how many times. */
const filesNaming = async (
  ...where: Parameters<typeof matchesIn>
): Promise<{ path: string; places: number }[]> =>
  (await matchesIn(...where)).map(({ path, matches }) => ({ path, places: matches.length }));

/** The manuscripts that name each note by its id (`\kqcite{R-3c4d5e6f}`), by that id. */
export async function manuscriptsByNote(
  projectDir: string,
  scanner: ProjectScanner,
): Promise<Map<string, string[]>> {
  const named = new Map<string, string[]>();
  const ids = /(?<![\w-])R-[0-9a-f]{8}(?![\w-])/g;
  for (const { path, matches } of await matchesIn(projectDir, scanner, "manuscript", ids))
    for (const id of new Set(matches)) named.set(id, [...(named.get(id) ?? []), path]);
  return named;
}

/** The maps whose nodes name the reference (`ref:<library>:<source>`), by any of the refs it is known by. */
export async function mapsNaming(
  projectDir: string,
  scanner: ProjectScanner,
  refs: readonly string[],
): Promise<string[]> {
  const names = new RegExp(`ref:(?:${refs.map(escaped).join("|")})(?![\\w-])`, "g");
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

/** The files with a `\cite` of a reference `cited` accepts, under its key or an alias of it, and the lines. */
export async function passagesCiting(
  projectDir: string,
  scanner: ProjectScanner,
  keys: KeyMap,
  cited: (qualifiedRef: string) => boolean,
): Promise<{ path: string; lines: number[] }[]> {
  const found = new Map<string, Set<number>>();
  for (const path of (await scanner.scan()).files.manuscript) {
    const { cites } = await collectCitations(projectDir, join(projectDir, ...path.split("/")));
    for (const place of cites) {
      const ref = resolveKey(keys, place.key);
      if (ref === undefined || !cited(ref)) continue;
      const lines = found.get(place.file) ?? new Set<number>();
      found.set(place.file, lines.add(place.line));
    }
  }
  return [...found]
    .map(([path, lines]) => ({ path, lines: [...lines].sort((a, b) => a - b) }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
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
