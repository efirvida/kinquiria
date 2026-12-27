/**
 * The methods of a manuscript, written from the records (ADR-0023, amendment of 2026-12-27): the searches, the analyses that
 * made the kept results, the programs they run with, and each systematic review. It says what the records show was done and
 * leaves out what they do not say. A person puts it in as a suggestion, and the agent gets it instead of guessing.
 */
import { existsSync } from "node:fs";
import { join, posix } from "node:path";
import {
  anchorOf,
  declaredLanguage,
  joinDocument,
  type LatexDocument,
  type SectionSpan,
  sectionsOf,
  texEscape,
} from "@kinquiria/formats";
import {
  listExpansions,
  listRuns,
  type RunQuery,
  type RunRecord,
  readWork,
  suggestChange,
} from "@kinquiria/harness";
import { talkOf } from "@kinquiria/writing";
import { GENERATED_FOLDER } from "./citations-scan.js";
import type { EnvironmentPackage, EnvironmentSummary } from "./environments.js";
import { domainAsync, refusal } from "./errors.js";
import type { createManuscriptService } from "./manuscript.js";
import type { Methods } from "./methods.js";
import type { RunFile } from "./notebook.js";
import type { Signer } from "./person.js";
import { inList, type RecordsWords, recordsWords } from "./records-words.js";
import type { SuggestionsService } from "./suggestions.js";
import type { ReviewMaterial } from "./systematic.js";
import { reviewMethods } from "./systematic-report.js";
import { reviewWords, sourceName } from "./systematic-words.js";
import { type Block, blocksInLatex } from "./written-blocks.js";

type Part = Methods["manuscript.records"]["result"]["parts"][number];

/** Searches that are told one by one; the rest are counted. */
const MOST_SEARCHES = 12;
/** What an environment has so that the application can run it, and no analysis uses. */
const OF_THE_APPLICATION = /^(ipykernel|r-irkernel|jupyter_client|jupyterlab|pip|python)$/i;
const METHODS =
  /^(?:(?:materials?|data|patients|participants|subjects)\s*(?:and|&)\s*)?methods?\b|^methodology\b|^experimental\b|^(?:(?:materiales|datos|pacientes)\s*y\s*)?m[ée]todos?\b|^metodolog[íi]a\b/i;
const LEVELS = ["part", "chapter", "section", "subsection", "subsubsection", "paragraph"];
/** What ends the text: its references, or the document. */
export const AFTER_TEXT =
  /\\(?:bibliographystyle|bibliography|printbibliography)\b[^\n]*|\\begin\s*\{thebibliography\}[^\n]*|\\end\s*\{document\}/;

export interface FromRecordsOptions {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly signer: Pick<Signer, "person">;
  readonly manuscript: Pick<ReturnType<typeof createManuscriptService>, "structure" | "read">;
  readonly suggestions: Pick<SuggestionsService, "where" | "serial">;
  readonly reviewChanged: (path: string) => void;
  /** The language of a manuscript that does not say its own. */
  readonly language: () => string;
  readonly results: () => Promise<Methods["results.check.read"]["result"]>;
  readonly plan: () => Pick<Methods["plan.read"]["result"], "versions">;
  /** The files an analysis opened the last time it ran. */
  readonly files: (path: string) => Promise<readonly RunFile[]>;
  readonly isOriginal: (path: string) => boolean;
  readonly environment: () => EnvironmentSummary | undefined;
  readonly packages: (name: string) => Promise<readonly EnvironmentPackage[]>;
  readonly reviews: () => readonly ReviewMaterial[];
}

type Search = Pick<RunRecord, "ts" | "origin" | "model"> & { readonly query: RunQuery };
const answered = ({ coverage }: RunQuery) => coverage.filter(({ status }) => status === "ok");
/** The same words to the same sources: a search that was made again. */
const sameSearch = ({ query }: Search) =>
  JSON.stringify([
    query.query.trim(),
    [...query.providers].sort(),
    query.yearFrom ?? 0,
    query.yearTo ?? 0,
  ]);

/** `inReviews`: the searches that a systematic review tells itself. */
export function searchBlocks(
  runs: readonly RunRecord[],
  options: {
    readonly words: RecordsWords;
    readonly day: (at: string) => string;
    readonly inReviews: ReadonlySet<string>;
    readonly followed: number;
    readonly added: (key: string) => boolean;
  },
): Block[] {
  const { words, day } = options;
  const every = runs
    .filter(({ id }) => !options.inReviews.has(id))
    .flatMap(({ ts, origin, model, queries }) =>
      queries.map(
        (query): Search => ({ ts, origin, ...(model === undefined ? {} : { model }), query }),
      ),
    )
    .filter(({ query }) => answered(query).length > 0)
    .sort((a, b) => (a.ts < b.ts ? -1 : 1));
  // Of one made again, the last: it is the one whose numbers hold.
  const searches = [...new Map(every.map((one) => [sameSearch(one), one])).values()].sort((a, b) =>
    a.ts < b.ts ? -1 : 1,
  );
  const [first, last] = [searches[0], searches.at(-1)];
  if (first === undefined || last === undefined) return [];
  const byModel = searches.filter(({ origin }) => origin === "agent");
  const models = [...new Set(byModel.flatMap(({ model }) => model ?? []))].sort();
  const added = new Set(
    searches.flatMap(({ query }) => query.keys).filter((key) => options.added(key)),
  ).size;
  const told = ({ ts, query }: Search) =>
    // A straight quotation mark is not one in LaTeX.
    `${query.query.trim().replace(/"([^"]*)"/g, "“$1”")}: ${[
      ...answered(query).map(({ provider, returned, total }) =>
        words.matches(sourceName(provider), returned ?? 0, total),
      ),
      ...(query.yearFrom === undefined && query.yearTo === undefined
        ? []
        : [words.years(query.yearFrom, query.yearTo)]),
      day(ts),
    ].join(", ")}`;
  const left = searches.length - MOST_SEARCHES;
  // When they are too many, those told are the ones that gave more to the library.
  const gave = new Map(
    searches.map((one) => [one, one.query.keys.filter((key) => options.added(key)).length]),
  );
  const chosen = new Set(
    [...searches].sort((a, b) => (gave.get(b) ?? 0) - (gave.get(a) ?? 0)).slice(0, MOST_SEARCHES),
  );
  return [
    { text: words.searched(day(first.ts), day(last.ts)) },
    {
      items: [
        ...searches.filter((one) => chosen.has(one)).map(told),
        ...(left > 0 ? [words.more(left)] : []),
      ],
    },
    ...(byModel.length === 0
      ? []
      : [{ text: words.byModel(byModel.length, searches.length, inList(models, words)) }]),
    ...(options.followed === 0 ? [] : [{ text: words.followed(options.followed) }]),
    ...(added === 0 ? [] : [{ text: words.added(added) }]),
  ];
}

export async function analysisBlocks(
  { analyses, last }: Methods["results.check.read"]["result"],
  options: {
    readonly words: RecordsWords;
    readonly day: (at: string) => string;
    readonly files: FromRecordsOptions["files"];
    readonly isOriginal: (path: string) => boolean;
  },
): Promise<Block[]> {
  const { words, day } = options;
  if (analyses.length === 0) return [];
  const originals = new Set<string>();
  const items = await Promise.all(
    analyses.map(async ({ path, results }) => {
      const read = (await options.files(path)).filter(
        (file) => file.role === "read" && file.path !== path && !/\.(py|ipynb|r)$/i.test(file.path),
      );
      const paths = [...new Set(read.map((file) => file.path))];
      for (const one of paths) if (options.isOriginal(one)) originals.add(one);
      const titles = results.map(({ title }) => words.titled(title));
      return `${path}${paths.length === 0 ? "" : words.reads(inList(paths, words))}${titles.length === 0 ? "" : `: ${titles.join(", ")}`}`;
    }),
  );
  const kept = [...originals].sort();
  // A check that was stopped, or failed half way, says nothing of the whole.
  const checked =
    last?.state === "done"
      ? last.analyses.flatMap(({ results }) => results.map((one) => one.outcome ?? "absent"))
      : [];
  const of = (outcome: string) => checked.filter((one) => one === outcome).length;
  const others = words.otherAgain(of("different"), of("absent"));
  return [
    { text: words.results },
    { items },
    ...(kept.length === 0 ? [] : [{ text: words.original(inList(kept, words), kept.length > 1) }]),
    ...(checked.length === 0 || last === undefined
      ? []
      : [
          {
            text: `${words.again(day(last.at), of("same"), checked.length)}${others === "" ? "" : ` ${others[0]?.toUpperCase()}${others.slice(1)}.`}`,
          },
        ]),
  ];
}

export function programBlocks(
  { pythonVersion, kernels, requested }: EnvironmentSummary,
  packages: readonly EnvironmentPackage[],
  words: RecordsWords,
): Block[] {
  const languages =
    pythonVersion === undefined
      ? kernels.flatMap(({ name, language, version }) =>
          version === undefined ? [] : [`${name || language} ${version}`],
        )
      : [`Python ${pythonVersion}`];
  const asked = new Set(requested.map((spec) => spec.split(/[\s<>=!~*[]/)[0]?.toLowerCase() ?? ""));
  const programs = [
    ...languages,
    ...packages
      .filter(({ name }) => asked.has(name.toLowerCase()) && !OF_THE_APPLICATION.test(name))
      .map(({ name, version }) => `${name} ${version}`),
  ];
  return programs.length === 0 ? [] : [{ text: words.runWith(inList(programs, words)) }];
}

/** The section of the methods, and where its text ends: before the references when it is the last one. */
export function methodsSection({ visible }: LatexDocument): SectionSpan | undefined {
  const found = sectionsOf(visible)
    .filter(({ title }) => METHODS.test(title.replace(/^\\\w+\s*/, "")))
    .sort((a, b) => a.level - b.level || a.at - b.at)[0];
  if (found === undefined) return undefined;
  const end = AFTER_TEXT.exec(visible.slice(found.at, found.to));
  return end === null ? found : { ...found, to: found.at + end.index };
}

/** The plan: when it was fixed, against the results; its changes; and what was expected. */
export function planBlocks(
  { versions }: Pick<Methods["plan.read"]["result"], "versions">,
  { words, day }: { readonly words: RecordsWords; readonly day: (at: string) => string },
): Block[] {
  const [now] = versions;
  const first = versions.at(-1);
  if (now === undefined || first === undefined) return [];
  const changes = versions.slice(0, -1).reverse();
  return [
    { text: words.planFixed(day(first.at), first.results) },
    ...changes.map(({ at, reason = "" }) => ({ text: words.planChanged(day(at), reason) })),
    ...(now.expects.length === 0
      ? []
      : [{ text: words.expected }, { items: now.expects.map(({ text }) => text) }]),
  ];
}

export function createFromRecords(options: FromRecordsOptions) {
  const { projectDir, manuscript } = options;

  async function read(path: string) {
    const { root, files } = await manuscript.structure({ path });
    const texts = new Map<string, string>();
    for (const file of files) texts.set(file, (await manuscript.read({ path: file })).text);
    const document = joinDocument(root, texts);
    const language = declaredLanguage(texts.get(root) ?? "") ?? options.language();
    return { root, texts, document, language, section: methodsSection(document) };
  }

  async function parts(language: string): Promise<Part[]> {
    const words = recordsWords(language);
    const format = new Intl.DateTimeFormat(language, { dateStyle: "long" });
    const day = (at: string) => format.format(new Date(at));
    const reviews = options.reviews().filter(({ flow }) => flow.searched !== undefined);
    const environment = options.environment();
    const [results, packages] = await Promise.all([
      options.results(),
      environment === undefined ? [] : options.packages(environment.name).catch(() => []),
    ]);
    const analysis = await analysisBlocks(results, {
      words,
      day,
      files: options.files,
      isOriginal: options.isOriginal,
    });
    const found: Part[] = [
      { id: "plan", title: words.plan, blocks: planBlocks(options.plan(), { words, day }) },
      {
        id: "search",
        title: words.search,
        blocks: searchBlocks(listRuns(projectDir), {
          words,
          day,
          inReviews: new Set(reviews.flatMap(({ review }) => review.runIds)),
          followed: listExpansions(projectDir).length,
          added: (key) => readWork(projectDir, key)?.imported !== undefined,
        }),
      },
      { id: "analysis", title: words.analysis, blocks: analysis },
      {
        id: "programs",
        title: words.programs,
        // An environment that no kept result comes from is not a method.
        blocks:
          environment === undefined || analysis.length === 0
            ? []
            : programBlocks(environment, packages, words),
      },
      ...reviews.map((material) => ({
        id: material.review.id,
        title: words.review(material.review.name),
        blocks: reviewMethods(material, reviewWords(language)),
      })),
    ];
    return found.filter(({ blocks }) => blocks.length > 0);
  }
  const inLatex = (chosen: readonly Part[], level: number): string =>
    chosen
      .flatMap(({ title, blocks }) => [
        `\\${LEVELS[Math.min(level + 1, LEVELS.length - 1)]}{${texEscape(title)}}`,
        ...blocksInLatex(blocks),
      ])
      .join("\n\n");

  return {
    read: ({ path }: Methods["manuscript.records"]["params"]) =>
      domainAsync(async (): Promise<Methods["manuscript.records"]["result"]> => {
        const { language, section } = await read(path);
        return {
          parts: await parts(language),
          ...(section === undefined ? {} : { section: section.title }),
        };
      }),

    /** Each part with its LaTeX, for the agent. */
    rows: async (path: string) => {
      const { language, section } = await read(path);
      return (await parts(language)).map((part) => ({
        id: part.id,
        title: part.title,
        text: inLatex([part], section?.level ?? 2),
      }));
    },

    /** Slides or a poster, as text: the person's file is made by who asks for it. */
    talk: ({ path, kind }: Methods["manuscript.talk"]["params"]) =>
      domainAsync(async (): Promise<Methods["manuscript.talk"]["result"]> => {
        const { root: main, texts } = await read(path);
        // What the build wrote is brought in again by the new file, and is not text of it.
        for (const file of texts.keys())
          if (file.split("/").includes(GENERATED_FOLDER)) texts.delete(file);
        const talk = talkOf(joinDocument(main, texts), { kind, name: posix.basename(main) });
        if (talk === undefined)
          throw refusal(
            "rejected",
            "this manuscript has no section with text, a figure or a table",
          );
        const { tex: text, ...counts } = talk;
        const stem = `${main.replace(/\.tex$/i, "")}-${kind}`;
        const free = (n: number): string => {
          const name = `${stem}${n === 1 ? "" : `-${n}`}.tex`;
          return existsSync(join(projectDir, name)) ? free(n + 1) : name;
        };
        return { path: free(1), text, ...counts };
      }),

    put: ({ path, parts: ids }: Methods["manuscript.records.put"]["params"]) =>
      options.suggestions.serial(() =>
        domainAsync(async (): Promise<Methods["manuscript.records.put"]["result"]> => {
          const { document, language, section, texts } = await read(path);
          const chosen = (await parts(language)).filter(({ id }) => ids.includes(id));
          if (chosen.length === 0)
            throw refusal("rejected", "nothing of this is in the records now");
          const { visible } = document;
          // After the last line of the section, in the file that line is in; without a section, before the references.
          const end =
            section === undefined
              ? AFTER_TEXT.exec(visible)?.index
              : section.at + visible.slice(section.at, section.to).trimEnd().length - 1;
          if (end === undefined)
            throw refusal("rejected", "the end of the manuscript was not found");
          const place = document.placeOf(end);
          const own = texts.get(place.path) as string;
          const from = own.lastIndexOf("\n", place.offset - 1) + 1;
          const to = own.indexOf("\n", place.offset);
          const quote = own.slice(from, to < 0 ? own.length : to).trimEnd();
          const written = inLatex(chosen, section?.level ?? 2);
          const anchor = anchorOf(own, from, from + quote.length);
          const { id } = suggestChange(
            {
              ...options.suggestions.where,
              target: place.path,
              change: {
                type: "replace",
                quote,
                prefix: anchor.prefix,
                suffix: anchor.suffix,
                replacement:
                  section === undefined
                    ? `\\section{${texEscape(recordsWords(language).methods)}}\n\n${written}\n\n${quote}`
                    : `${quote}\n\n${written}`,
              },
              anchor,
            },
            { author: options.signer.person(), now: options.now },
          );
          options.reviewChanged(place.path);
          return { path: place.path, proposalId: id, line: place.line };
        }),
      ),
  };
}
