/**
 * One citation key per source (ADR-0066 amendment of 2026-12-07, point 4; M1 of Phase M). A key is the name a
 * manuscript cites a source by and never the source's identity (ADR-0008): everything else keeps using the
 * source's qualified reference (`<library>:<source>`), and a key is only looked up to find that reference.
 *
 * The rule, in the order it applies:
 *  1. A source imported from a `.bib` has that key: the key of the earliest import that declared one. It is kept
 *     as written when it is made of letters, digits and `_ : . + / -` (the characters every BibTeX and BibLaTeX
 *     tool takes). Otherwise accents are folded, anything else is dropped and the original key is kept as an alias
 *     when a `.bib` file can hold it (no space, comma, brace, `=`, `#`, `%`, quote, backslash or parenthesis).
 *  2. Any other key the source's imports declared is an alias: accepted by the build, never offered to the person.
 *  3. A source with no import key gets the first author's family name and the year: ASCII-folded, lower case,
 *     with spaces and punctuation removed (`muller2019`, `vonneumann1945`); no year, no year (`gauss`); no author,
 *     the first title word of more than three letters; nothing, `source`.
 *  4. A key another source of the project already holds (compared without case, as BibTeX does, and across every
 *     library, since two libraries both have an `S-0001`) is not taken: an import key falls back to rule 3, a
 *     derived key gets the suffix `b`, `c`, … `z`, `aa`, `ab`, … (the key without a suffix is the first).
 *
 * Stability: a key is assigned once and stored (`citation-keys.json` in the project's hidden folder) and never
 * recomputed. A stored mapping is needed because no function of the libraries' present contents is stable: a new
 * source in an earlier library, a corrected year, a deleted source or a reordered library path would all move
 * suffixes, and a manuscript that cites `smith2019b` would silently cite another work. It is per project, not per
 * library, because the library can be shared by projects and a key only has to be unique where it is cited. A key
 * of a source that is gone stays reserved for the same reason. A key a later import declares for a source that has
 * one becomes an alias; the primary key stays.
 *
 * Within one assignment, sources are taken in the order given (the caller gives the libraries' path order, then
 * source order), and every import key is claimed before any key is derived.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** What the server knows about a source that bears on its key. */
export interface CiteCandidate {
  /** `<library>:<source>`. */
  readonly ref: string;
  /** Every citekey the source's imports declared, earliest import first. */
  readonly importKeys: readonly string[];
  /** The first author's family name, as the catalog has it. */
  readonly family?: string | undefined;
  /** The first author as a display name, used when the catalog has no family name. */
  readonly firstAuthor?: string | undefined;
  readonly year?: number | undefined;
  readonly title: string;
}

export interface KeyEntry {
  readonly key: string;
  readonly aliases: readonly string[];
}

/** The stored mapping: source reference to its key and aliases. */
export type KeyMap = Readonly<Record<string, KeyEntry>>;

const MAP_VERSION = 1;
/** Letters Unicode decomposition does not reduce to ASCII. */
const SPECIAL: Record<string, string> = {
  ß: "ss",
  ø: "o",
  Ø: "O",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  đ: "d",
  Đ: "D",
  ł: "l",
  Ł: "L",
  ð: "d",
  Ð: "D",
  þ: "th",
  Þ: "Th",
  ı: "i",
};

const asciiFold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[ßøØæÆœŒđĐłŁðÐþÞı]/gu, (c) => SPECIAL[c] ?? c);

const compare = (text: string): string => text.toLowerCase();

/** A key every BibTeX and BibLaTeX tool takes as written. */
const PRIMARY_SAFE = /^[A-Za-z0-9_][A-Za-z0-9_:.+/-]*$/;
/** A key a `.bib` entry can be written under, and a `\cite{…}` list can name. */
const ALIAS_SAFE = /^[^\s{}(),=#%"'\\]+$/u;

/** An import key made safe: accents folded, other characters dropped, leading punctuation trimmed. */
function sanitized(key: string): string {
  return asciiFold(key)
    .replace(/[^A-Za-z0-9_:.+/-]/g, "")
    .replace(/^[^A-Za-z0-9_]+/, "");
}

/** The surname of "Okonkwo, A." or "Ana Gómez": before the comma, else the last word. */
function surname(author: string): string {
  const [family, given] = author.split(",", 2);
  if (given !== undefined) return family ?? "";
  return author.trim().split(/\s+/).at(-1) ?? "";
}

const normal = (text: string): string =>
  asciiFold(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** The key rule 3 gives, before any suffix. */
export function derivedKey(source: CiteCandidate): string {
  const family =
    source.family !== undefined && normal(source.family) !== ""
      ? source.family
      : source.firstAuthor !== undefined
        ? surname(source.firstAuthor)
        : "";
  const word =
    normal(family) !== ""
      ? family
      : (source.title
          .split(/[\s,:;.]+/)
          .map((part) => part.split("-")[0] ?? "")
          .find((part) => normal(part).length > 3) ?? "");
  const base = `${normal(word)}${source.year ?? ""}`;
  return base === "" ? "source" : base;
}

/** The suffix of the n-th collision (1-based): b … z, aa, ab, … */
function suffix(n: number): string {
  let number = n + 1;
  let out = "";
  while (number > 0) {
    number -= 1;
    out = String.fromCharCode(97 + (number % 26)) + out;
    number = Math.floor(number / 26);
  }
  return out;
}

/**
 * Gives every candidate without an entry its key, and adds the import keys an entry did not have yet as
 * aliases. Entries already in `existing` keep their primary key. `changed` is false when nothing was added.
 */
export function assignKeys(
  existing: KeyMap,
  candidates: readonly CiteCandidate[],
): { map: KeyMap; changed: boolean } {
  const map: Record<string, KeyEntry> = { ...existing };
  const taken = new Map<string, string>();
  for (const [ref, held] of Object.entries(existing))
    for (const name of [held.key, ...held.aliases]) taken.set(compare(name), ref);
  let changed = false;
  const claim = (ref: string, name: string): boolean => {
    const owner = taken.get(compare(name));
    if (owner !== undefined) return owner === ref;
    taken.set(compare(name), ref);
    return true;
  };

  const fresh = candidates.filter((c) => map[c.ref] === undefined);
  const primary = new Map<string, string>();
  const aliases = new Map<string, string[]>();
  // Pass 1: every import key is claimed before any key is derived, so a derived key never takes one a .bib declared.
  for (const candidate of fresh) {
    const mine: string[] = [];
    for (const declared of candidate.importKeys) {
      if (declared === "") continue;
      if (primary.has(candidate.ref)) {
        if (ALIAS_SAFE.test(declared) && claim(candidate.ref, declared)) mine.push(declared);
        continue;
      }
      if (PRIMARY_SAFE.test(declared)) {
        if (claim(candidate.ref, declared)) primary.set(candidate.ref, declared);
        continue;
      }
      const safe = sanitized(declared);
      if (safe !== "" && claim(candidate.ref, safe)) {
        primary.set(candidate.ref, safe);
        if (ALIAS_SAFE.test(declared) && claim(candidate.ref, declared)) mine.push(declared);
      }
    }
    aliases.set(candidate.ref, mine);
  }
  // Pass 2: the rest get a derived key, made unique.
  for (const candidate of fresh) {
    let name = primary.get(candidate.ref);
    if (name === undefined) {
      const base = derivedKey(candidate);
      name = base;
      for (let n = 1; !claim(candidate.ref, name); n++) name = `${base}${suffix(n)}`;
    }
    map[candidate.ref] = { key: name, aliases: aliases.get(candidate.ref) ?? [] };
    changed = true;
  }
  // Keys a later import declared for a source that already has an entry become aliases.
  for (const candidate of candidates) {
    const held = map[candidate.ref];
    if (held === undefined || fresh.includes(candidate)) continue;
    const more: string[] = [];
    for (const declared of candidate.importKeys)
      if (
        declared !== "" &&
        compare(declared) !== compare(held.key) &&
        !held.aliases.some((a) => compare(a) === compare(declared)) &&
        ALIAS_SAFE.test(declared) &&
        claim(candidate.ref, declared)
      )
        more.push(declared);
    if (more.length > 0) {
      map[candidate.ref] = { key: held.key, aliases: [...held.aliases, ...more] };
      changed = true;
    }
  }
  return { map, changed };
}

/** The source reference a typed key names: exactly, else without regard to case (BibTeX's own rule). */
export function resolveKey(map: KeyMap, typed: string): string | undefined {
  const wanted = compare(typed);
  let loose: string | undefined;
  for (const [ref, held] of Object.entries(map)) {
    for (const name of [held.key, ...held.aliases]) {
      if (name === typed) return ref;
      if (compare(name) === wanted) loose = ref;
    }
  }
  return loose;
}

/** The mapping on disk: one small JSON file, written whole or not at all. */
export function citationKeyStore(file: string) {
  return {
    /** Changes when the file does. */
    stamp(): string {
      const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
      return stat === undefined ? "" : `${stat.ino}:${stat.size}:${stat.mtimeNs}`;
    },
    load(): KeyMap {
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
        throw error;
      }
      try {
        const parsed = JSON.parse(text) as { version?: unknown; keys?: unknown };
        if (
          parsed.version !== MAP_VERSION ||
          typeof parsed.keys !== "object" ||
          parsed.keys === null
        )
          throw new Error("unexpected shape");
        for (const held of Object.values(parsed.keys as Record<string, unknown>)) {
          const { key, aliases } = held as { key?: unknown; aliases?: unknown };
          if (
            typeof key !== "string" ||
            !Array.isArray(aliases) ||
            aliases.some((a) => typeof a !== "string")
          )
            throw new Error("unexpected entry");
        }
        return parsed.keys as KeyMap;
      } catch (error) {
        // Starting over would re-key sources, so the file is left as it is and the caller carries on without it.
        throw new Error(`citation-keys: ${file} cannot be read (${(error as Error).message})`);
      }
    },
    save(map: KeyMap): void {
      mkdirSync(dirname(file), { recursive: true });
      const temporary = join(dirname(file), `.citation-keys.${randomBytes(6).toString("hex")}.tmp`);
      try {
        const sorted = Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1)));
        writeFileSync(
          temporary,
          `${JSON.stringify({ version: MAP_VERSION, keys: sorted }, null, 2)}\n`,
        );
        renameSync(temporary, file);
      } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
      }
    },
  };
}
