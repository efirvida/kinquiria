/**
 * What a work rests on, for its package (ADR-0112 decision 5): the references that its manuscripts, its accepted claims and
 * the maps that go with it name, and those claims with the passages they quote. The rest of the library is not of this work.
 */
import { readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ASSET_MEDIA_TYPE, describeSource, LibraryCatalog } from "@kinquiria/library";
import { citedWork } from "@kinquiria/writing";
import type { Citable } from "./bibliography.js";
import { type KeyMap, resolveKey } from "./citation-keys.js";
import { collectCitations } from "./citations-scan.js";
import type { DepositWords } from "./deposit-words.js";
import type { AcceptedClaim } from "./ledger-service.js";
import type { ProjectScanner } from "./project-scan.js";
import { assetFile, newestPdf } from "./reader.js";
import type { ReferenceIndex } from "./reference-index.js";

export interface UsedReference {
  /** The key by which the project cites it. */
  readonly key: string;
  readonly libraryRoot: string;
  readonly sourceId: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year?: string;
  readonly doi?: string;
  /**
   * Its article, when the library has it. `open`: somebody says that it can be read by anyone. `licensed`: the article itself says
   * that it has a Creative Commons licence.
   */
  readonly pdf?: {
    readonly file: string;
    readonly bytes: number;
    readonly stamp: string;
    readonly open: boolean;
    readonly licensed: () => boolean;
  };
}
/** What the claim rests on, in the order in which it was put. `key`: a reference; the others are results of the person. */
export interface Resting {
  readonly text: string;
  readonly evidence: readonly (Pick<
    AcceptedClaim["evidence"][number],
    "relation" | "page" | "quote" | "title" | "retracted"
  > & { readonly key?: string })[];
}
export interface Support {
  /** In the order of their keys. */
  readonly references: readonly UsedReference[];
  readonly claims: readonly Resting[];
}

export interface SupportOptions {
  readonly projectDir: string;
  readonly scanner: ProjectScanner;
  readonly citable: () => Citable;
  /** The passages of the project, that a manuscript names by their id. */
  readonly references: () => ReferenceIndex;
  readonly claims: () => Promise<readonly AcceptedClaim[]>;
  /** The reference as its library names it today: one joined with another is that one. */
  readonly current: (qualifiedRef: string) => string;
}

/** The references that the manuscripts of the project cite, by their key or by a passage of them. */
async function citedIn(
  { projectDir, scanner, references }: SupportOptions,
  keys: KeyMap,
): Promise<Set<string>> {
  const cited = new Set<string>();
  const passages = references();
  for (const path of (await scanner.scan()).files.manuscript) {
    const { cites, macros } = await collectCitations(projectDir, join(projectDir, path));
    for (const { key } of cites) {
      const ref = resolveKey(keys, key);
      if (ref !== undefined) cited.add(ref);
    }
    for (const { macro, argument } of macros) {
      const passage = macro === "kqcite" ? passages(argument) : undefined;
      if (passage?.type === "source-passage" && passage.anchor.target.source !== undefined)
        cited.add(passage.anchor.target.source);
    }
  }
  return cited;
}

/** How an article says it of itself. A figure "adapted under CC BY" is of another work, and is not this. */
const LICENSED =
  /(?:distributed|published|licen[sc]ed|available)\s+under\s+(?:the\s+terms\s+(?:and\s+conditions\s+)?of\s+)?(?:the\s+|an?\s+)?Creative\s+Commons/i;
export const isLicensed = (text: string): boolean => LICENSED.test(text);
/** The words of its text, however the line of a column cut them. */
function saysItIsFree(root: string, catalog: LibraryCatalog, sourceId: string): boolean {
  return catalog
    .assetsOf(sourceId)
    .filter(({ mediaType }) => mediaType === ASSET_MEDIA_TYPE.text)
    .some(({ byteHash }) => {
      try {
        return isLicensed(readFileSync(assetFile(root, byteHash), "utf8"));
      } catch {
        return false;
      }
    });
}

/** `maps`: the ones that go in the package. A map that stays out does not say what is on it. */
export async function readSupport(
  options: SupportOptions,
  maps: readonly string[],
): Promise<Support> {
  const { keys, where } = options.citable();
  const [used, claims, texts] = await Promise.all([
    citedIn(options, keys),
    options.claims(),
    Promise.all(
      maps.map((path) => readFile(join(options.projectDir, path), "utf8").catch(() => "")),
    ),
  ]);
  for (const text of texts)
    for (const [, ref = ""] of text.matchAll(/ref:([\w.-]+:[\w-]+)/g)) used.add(ref);
  // Of what another project that shares the library claims, only what is about a reference that this work names.
  const accepted = claims.filter(
    ({ elsewhere, evidence }) =>
      !elsewhere || evidence.some(({ ref }) => ref !== undefined && used.has(ref)),
  );
  for (const { evidence } of accepted)
    for (const { ref } of evidence) if (ref !== undefined) used.add(ref);

  const catalogs = new Map<string, LibraryCatalog>();
  const catalogOf = (root: string) => {
    const catalog = catalogs.get(root) ?? LibraryCatalog.open(root);
    catalogs.set(root, catalog);
    return catalog;
  };
  // A map and a passage keep the name that a reference had.
  const references = [...new Set([...used].map(options.current))].flatMap(
    (ref): UsedReference[] => {
      const place = where.get(ref);
      const key = keys[ref]?.key;
      if (place === undefined || key === undefined) return [];
      const { libraryRoot, sourceId } = place;
      const catalog = catalogOf(libraryRoot);
      const work = citedWork(catalog.state, sourceId);
      if (work === undefined) return [];
      const pdf = newestPdf(libraryRoot, catalog, sourceId);
      const info = pdf === undefined ? undefined : statSync(pdf, { throwIfNoEntry: false });
      return [
        {
          key,
          libraryRoot,
          sourceId,
          title: work.title,
          authors: work.authors.map(({ family, given }) =>
            given === undefined ? family : `${given} ${family}`,
          ),
          ...(work.year === undefined ? {} : { year: work.year }),
          ...(work.doi === undefined ? {} : { doi: work.doi }),
          ...(pdf === undefined || info === undefined
            ? {}
            : {
                pdf: {
                  file: pdf,
                  bytes: info.size,
                  stamp: `${info.size}-${info.mtimeMs}`,
                  open:
                    describeSource(catalog.state.descriptors, sourceId).openAccess.value === true,
                  licensed: () => saysItIsFree(libraryRoot, catalog, sourceId),
                },
              }),
        },
      ];
    },
  );
  return {
    references: references.sort((a, b) => (a.key < b.key ? -1 : 1)),
    claims: accepted.map(({ text, evidence }) => ({
      text,
      evidence: evidence.map(({ ref, ...line }) => {
        const key = ref === undefined ? undefined : keys[ref]?.key;
        return { ...line, ...(key === undefined ? {} : { key }) };
      }),
    })),
  };
}

/** The passages, of all the claims. */
export const passagesOf = ({ claims }: Support): number =>
  claims.reduce(
    (sum, { evidence }) => sum + evidence.filter(({ quote }) => quote !== undefined).length,
    0,
  );

const inOneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Each claim and what it rests on, for people. A quotation is as long as the one the person marked. */
export function claimsText({ claims }: Support, words: DepositWords): string {
  return `${[
    `# ${words.files.claims}`,
    words.claimsSaid,
    ...claims.flatMap(({ text, evidence }) => [
      `## ${inOneLine(text)}`,
      ...evidence.map(({ relation, key, page, quote, title, retracted }) => {
        const what = [
          words.relation[relation as keyof DepositWords["relation"]] ?? relation,
          [
            key === undefined ? (title ?? "") : `\`${key}\``,
            ...(page === undefined ? [] : [words.page(page)]),
            ...(retracted === true ? [words.retracted] : []),
          ].join(", "),
        ].join(": ");
        return `- ${what}${quote === undefined ? "" : `\n\n  > ${inOneLine(quote)}`}`;
      }),
    ]),
  ].join("\n\n")}\n`;
}
