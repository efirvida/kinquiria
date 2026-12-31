/**
 * The report of a systematic review, written from its records (ADR-0019 decision 7): as a LaTeX document, as a Word
 * document, or as a section of a manuscript. What is not decided and the works with no full text are said, never left out.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";
import { writeWholeAsync } from "@kinquiria/core/write-file";
import {
  bibliographyPlace,
  declaredLanguage,
  definitionsPlace,
  lineForBlock,
  maskHidden,
  texEscape,
  withEdits,
} from "@kinquiria/formats";
import { excludedFor, type JudgmentRecord, shownCell, standing } from "@kinquiria/harness";
import { generateKeyedBib } from "@kinquiria/writing";
import { type Citable, GENERATED_MARK } from "./bibliography.js";
import { familyName } from "./cite-name.js";
import { refusal } from "./errors.js";
import { errno } from "./file-io.js";
import { fileStem } from "./free-name.js";
import { convertSvg } from "./kq-svg.js";
import type { Methods } from "./methods.js";
import { confineToProject } from "./project-path.js";
import type { ReviewMaterial } from "./systematic.js";
import { reviewCsv } from "./systematic-csv.js";
import { flowPicture, flowRows, flowSteps } from "./systematic-flow.js";
import { listed, type ReviewWords, reviewWords, sourceName } from "./systematic-words.js";
import { makeWord, type RunPandoc } from "./word-manuscript.js";
import { type Block, blocksInLatex, latexItems } from "./written-blocks.js";

/** Values in one table beside the name of the work: more of them make another table. */
const COLUMNS = 4;
/** Works that a list of what waits names; the CSV has them all. */
const NAMED = 40;

interface Written {
  /** The body, with no preamble. */
  readonly tex: string;
  readonly cited: ReadonlySet<string>;
  /** Works it names that no library has, so they have no entry in the references. */
  readonly apart: number;
}

/** How the works were looked for and decided on: the methods of the review, from its protocol and its decisions. */
export function reviewMethods(
  { protocol, flow, abstract, full, cells }: ReviewMaterial,
  words: ReviewWords,
): Block[] {
  const out: Block[] = [];
  const { search } = protocol;
  if (flow.searched === undefined) out.push({ text: words.notSearched });
  else
    out.push(
      {
        text: words.searched(
          listed(search.providers.map(sourceName), words),
          flow.searched.slice(0, 10),
        ),
      },
      { quote: search.query },
      ...(search.yearFrom === undefined && search.yearTo === undefined
        ? []
        : [{ text: words.years(search.yearFrom, search.yearTo) }]),
    );
  const added = flow.elsewhere.reduce((sum, { count }) => sum + count, 0);
  if (added > 0)
    out.push({
      text: words.addedToo(
        added,
        listed(
          flow.elsewhere.map(({ from, count }) => words.from[from](count)),
          words,
        ),
      ),
    });
  const gaps = [
    ...flow.notRead.map(({ provider, returned, total }) =>
      words.notRead(sourceName(provider), returned, total),
    ),
    ...flow.silent.map(({ provider }) => words.silent(sourceName(provider))),
  ];
  if (gaps.length > 0) out.push({ text: gaps.join(" ") });
  for (const kind of ["include", "exclude"] as const) {
    const list = protocol.criteria.filter((one) => one.kind === kind);
    if (list.length === 0) continue;
    out.push(
      { text: kind === "include" ? words.includeWhen : words.excludeWhen },
      { items: list.map(({ text }) => text) },
    );
  }
  const records = [...abstract.values(), ...full.values()];
  const every = [...cells.values()].flatMap((record) => Object.values(record.cells));
  const byAgent = every.filter(({ agent }) => agent !== undefined);
  const models = [
    ...new Set(
      [...records.map(({ agent }) => agent?.model), ...byAgent.map(({ agent }) => agent?.model)]
        .filter((model) => model !== undefined)
        .sort(),
    ),
  ];
  // The records say whether a model took part, whatever the protocol says now.
  if (flow.agent.decisions > 0 || byAgent.length > 0 || protocol.readers === "agent")
    out.push({
      text: [
        words.withModel(listed(models, words)),
        ...(flow.agent.decisions === 0
          ? []
          : [words.modelDid(flow.agent.decisions, flow.agent.changed)]),
        ...(byAgent.length === 0
          ? []
          : [
              words.modelValues(
                byAgent.length,
                byAgent.filter(
                  ({ agent, person }) =>
                    person !== undefined &&
                    person.state !== "confirmed" &&
                    person.state !== agent?.state,
                ).length,
              ),
            ]),
      ].join(" "),
    });
  else out.push({ text: words.onePerson });
  if (protocol.version > 1)
    out.push({
      text: words.versions(
        protocol.version,
        records.filter(
          ({ person }) => person !== undefined && (person.version ?? 1) < protocol.version,
        ).length,
      ),
    });
  return out;
}

/** Writes the body. `top`: the command of its first headings; `wide`: whether a table over several pages can be used. */
export function reportBody(
  material: ReviewMaterial,
  words: ReviewWords,
  options: {
    readonly top: "section" | "subsection";
    readonly figure: string;
    readonly label: string;
    readonly wide: boolean;
    readonly keyOf: (ref: string) => string | undefined;
  },
): Written {
  const { protocol, flow, works, readInFull, abstract, full, cells, workOf, refOf } = material;
  const { top, figure, label, wide, keyOf } = options;
  const sub = top === "section" ? "subsection" : "subsubsection";
  const cited = new Set<string>();
  const apart = new Set<string>();
  const title = (key: string) => workOf(key)?.title ?? key;
  /** The work as a sentence names it, with its citation; its title and its DOI when no library has it. */
  const named = (key: string): string => {
    const work = workOf(key);
    const families = (work?.authors ?? []).map(familyName).filter((one) => one !== "");
    const who =
      families.length > 2
        ? `${families[0]} et al.`
        : families.length > 0
          ? listed(families, words)
          : title(key);
    const name = texEscape(work?.year === undefined ? who : `${who} (${work.year})`);
    const ref = refOf(key);
    const cite = ref === undefined ? undefined : keyOf(ref);
    if (cite !== undefined) {
      cited.add(cite);
      return `${name}~\\cite{${cite}}`;
    }
    apart.add(key);
    const more = [
      ...(families.length > 0 ? [title(key)] : []),
      ...(work?.doi === undefined ? [] : [`https://doi.org/${work.doi}`]),
    ];
    return more.length === 0 ? name : `${name}, ${more.map(texEscape).join(", ")}`;
  };
  const items = latexItems;
  const some = (keys: readonly string[], write: (key: string) => string) =>
    items([
      ...keys.slice(0, NAMED).map(write),
      ...(keys.length > NAMED ? [texEscape(words.andMore(keys.length - NAMED))] : []),
    ]);
  const heading = (command: string, text: string) => `\\${command}{${texEscape(text)}}`;
  const criterion = (id: string) => protocol.criteria.find((one) => one.id === id)?.text ?? id;
  const out: string[] = [];

  // ---- the question and how it was answered ----
  if (protocol.question.trim() !== "")
    out.push(heading(top, words.question), texEscape(protocol.question));
  out.push(heading(top, words.methods));
  out.push(...blocksInLatex(reviewMethods(material, words)));

  // ---- what was found ----
  const included = readInFull.filter((key) => standing(full.get(key)) === "include");
  out.push(
    heading(top, words.results),
    `${words.figure}~\\ref{fig:${label}} ${texEscape(words.seeFlow)}`,
    [
      "\\begin{figure}[htbp]",
      "  \\centering",
      `  \\includegraphics[width=.9\\linewidth]{${figure}}`,
      `  \\caption{${texEscape(words.flowCaption(material.review.name, flow.full.include, flow.found))}}\\label{fig:${label}}`,
      "\\end{figure}",
    ].join("\n"),
    heading(sub, words.characteristics),
  );
  let left = 0;
  const cell = (key: string, field: string): string => {
    const one = shownCell(cells.get(key)?.cells[field]);
    if (one === undefined) {
      left += 1;
      return `\\emph{${texEscape(words.notReadValue)}}`;
    }
    if (one.shown === "none") {
      if (one.by === "agent") left += 1;
      const said =
        one.by === "agent" ? `${words.notReported} (${words.unconfirmed})` : words.notReported;
      return `\\emph{${texEscape(said)}}`;
    }
    const mark =
      one.shown === "proposed" ? words.unconfirmed : one.shown === "invalid" ? words.invalid : "";
    if (mark !== "") left += 1;
    const after = [one.page === undefined ? "" : words.page(one.page), mark].filter(Boolean);
    return `${texEscape(one.value ?? "")}${after.length === 0 ? "" : ` (${texEscape(after.join("; "))})`}`;
  };
  const { fields } = protocol;
  if (included.length === 0) out.push(texEscape(words.noneIncluded));
  else if (fields.length === 0) out.push(items(included.map(named)));
  else if (!wide)
    out.push(
      items(
        included.map(
          (key) =>
            `${named(key)}. ${fields.map(({ id, name }) => `${texEscape(name)}: ${cell(key, id)}`).join("; ")}.`,
        ),
      ),
    );
  else
    for (let at = 0; at < fields.length; at += COLUMNS) {
      const group = fields.slice(at, at + COLUMNS);
      // Each column has a margin on both sides, about 3.6 % of the line.
      const width = (1 / (group.length + 1) - 0.036).toFixed(3);
      out.push(
        [
          `\\begin{longtable}{${`p{${width}\\linewidth}`.repeat(group.length + 1)}}`,
          `\\caption{${texEscape(words.characteristicsCaption)}}\\\\`,
          "\\hline",
          `${[words.work, ...group.map(({ name }) => name)].map((name) => `\\textbf{${texEscape(name)}}`).join(" & ")} \\tabularnewline`,
          "\\hline",
          "\\endhead",
          ...included.map(
            (key) =>
              `${[named(key), ...group.map(({ id }) => cell(key, id))].map((one) => `\\raggedright ${one}`).join(" & ")} \\tabularnewline`,
          ),
          "\\hline",
          "\\end{longtable}",
        ].join("\n"),
      );
    }
  const excluded = readInFull.filter((key) => standing(full.get(key)) === "exclude");
  if (excluded.length > 0)
    out.push(
      heading(sub, words.excludedFull),
      items(
        excluded.map(
          (key) =>
            `${named(key)}. ${words.reason}: ${texEscape(criterion(excludedFor(full.get(key))))}.`,
        ),
      ),
    );

  // ---- what is not finished ----
  out.push(heading(top, words.pending));
  const waiting = (keys: readonly string[], of: ReadonlyMap<string, JudgmentRecord>) =>
    keys.filter((key) => !["include", "exclude"].includes(standing(of.get(key))));
  const why = (of: ReadonlyMap<string, JudgmentRecord>) => (key: string) =>
    `${named(key)} (${texEscape(words.waitingWhy[standing(of.get(key)) as "todo"])})`;
  const first = waiting(works, abstract);
  const second = waiting(readInFull, full);
  const noText = works.filter(
    (key) => standing(abstract.get(key)) === "include" && !readInFull.includes(key),
  );
  for (const [keys, of, stage] of [
    [first, abstract, words.waitingFirst],
    [second, full, words.waitingFull],
  ] as const)
    if (keys.length > 0)
      out.push(`${texEscape(`${words.waiting}, ${stage} (${keys.length})`)}:`, some(keys, why(of)));
  if (noText.length > 0)
    out.push(`${texEscape(`${words.notObtained} (${noText.length})`)}:`, some(noText, named));
  if (left > 0) out.push(texEscape(words.valuesLeft(left)));
  if (first.length + second.length + noText.length + left === 0)
    out.push(texEscape(words.finished));
  out.push(texEscape(words.limits));
  return { tex: `${out.join("\n\n")}\n`, cited, apart: apart.size };
}

const PACKAGES = ["graphicx", "longtable"] as const;
const hasPackage = (visible: string, name: string): boolean =>
  new RegExp(
    `\\\\usepackage\\s*(?:\\[[^\\]]*\\])?\\s*\\{(?:[^{}]*,)?\\s*${name}\\s*(?:,[^{}]*)?\\}`,
  ).test(visible);
/** Whether the pages have two columns: a table over several pages cannot be there. */
const inColumns = (visible: string): boolean =>
  /\\twocolumn\b|\\documentclass\s*\[[^\]]*\b(?:twocolumn|sigconf|sigplan|reprint|5p)\b[^\]]*\]|\\documentclass\s*(?:\[[^\]]*\])?\s*\{(?:IEEEtran|acmart|revtex[^{}]*)\}/.test(
    visible,
  );

function wholeDocument(body: string, name: string, words: ReviewWords, cites: boolean): string {
  return [
    "\\documentclass[11pt,a4paper]{article}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage[T1]{fontenc}",
    `\\usepackage[${words.babel}]{babel}`,
    "\\usepackage{graphicx}",
    "\\usepackage{longtable}",
    "",
    `\\title{${texEscape(name)}}`,
    "\\author{}",
    "\\date{\\today}",
    "",
    "\\begin{document}",
    "\\maketitle",
    "",
    body,
    ...(cites ? ["\\bibliographystyle{plain}", "\\bibliography{refs}", ""] : []),
    "\\end{document}",
    "",
  ].join("\n");
}

export function createReviewWriter(options: {
  readonly workspace: string;
  readonly now: () => Date;
  readonly material: (id: string) => ReviewMaterial;
  readonly citable: () => Citable;
  /** Runs Pandoc; `undefined` while it is not on this computer. */
  readonly pandoc: () => Promise<RunPandoc | undefined>;
}) {
  const { workspace, material } = options;
  const folderOf = ({ review }: ReviewMaterial): string => {
    const slug = review.name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
    return posix.join("reviews", slug || review.id);
  };
  /** Makes the first name that is free, and never writes over what is there. */
  async function free(stem: string, make: (path: string) => Promise<unknown>, end = "") {
    for (let n = 1; n < 1000; n += 1) {
      const path = `${stem}${n === 1 ? "" : `-${n}`}${end}`;
      try {
        await make(path);
        return path;
      } catch (error) {
        if (errno(error) !== "EEXIST") throw error;
      }
    }
    throw refusal("rejected", "there are too many reports of this review already");
  }
  const place = (path: string) => confineToProject(workspace, path, "files").target;
  const drawn = async (held: ReviewMaterial, words: ReviewWords): Promise<Buffer> => {
    const { svg } = flowPicture(flowSteps(held.flow, held.protocol.criteria, words));
    const made = await convertSvg(Buffer.from(svg));
    if (!made.ok) throw refusal("rejected", "the figure of the flow could not be drawn");
    return made.png;
  };
  const citing = () => {
    const { keys, where } = options.citable();
    return {
      keyOf: (ref: string) => (where.has(ref) ? keys[ref]?.key : undefined),
      bib: (cited: ReadonlySet<string>): string => {
        const sources = Object.entries(keys).flatMap(([ref, { key }]) => {
          const at = where.get(ref);
          return cited.has(key) && at !== undefined ? [{ ...at, key }] : [];
        });
        return `${GENERATED_MARK}\n\n${generateKeyedBib(sources).bib}`;
      },
    };
  };

  async function intoManuscript(held: ReviewMaterial, into: string, language: string) {
    if (!/\.tex$/i.test(into)) throw refusal("rejected", "choose a LaTeX manuscript");
    const target = place(into);
    const before = await readFile(target, "utf8").catch((error: unknown) => {
      if (errno(error) === "ENOENT") throw refusal("not_found", "no file {path}", { path: into });
      throw error;
    });
    const visible = maskHidden(before);
    const line = lineForBlock(before, 0);
    const packagesAt = definitionsPlace(before);
    if (line === undefined || packagesAt === undefined)
      throw refusal(
        "rejected",
        "that file is a part of a manuscript: choose the one that begins it",
      );
    const words = reviewWords(declaredLanguage(before) ?? language);
    const folder = dirname(target);
    const { keyOf } = citing();
    const png = await drawn(held, words);
    const stem = `review-${fileStem(held.review.name, held.review.id.toLowerCase())}`;
    let apart = 0;
    let cites = false;
    const made = await free(
      join(folder, stem),
      async (path) => {
        const own = basename(path, ".tex");
        const wide = !inColumns(visible);
        const body = reportBody(held, words, {
          top: "subsection",
          figure: `${own}-flow.png`,
          label: `${own}-flow`,
          wide,
          keyOf,
        });
        apart = body.apart;
        cites = body.cited.size > 0;
        await writeFile(path, `\\section{${texEscape(held.review.name)}}\n\n${body.tex}`, {
          flag: "wx",
        });
        await writeFile(join(folder, `${own}-flow.png`), png);
      },
      ".tex",
    );
    const own = basename(made, ".tex");
    const offset = before
      .split("\n")
      .slice(0, line - 1)
      .reduce((sum, one) => sum + one.length + 1, 0);
    const list = cites ? bibliographyPlace(before) : undefined;
    const needed = PACKAGES.filter((name) => !hasPackage(visible, name));
    const after = withEdits(
      before,
      [
        ...(needed.length === 0
          ? []
          : [
              {
                from: packagesAt.offset,
                to: packagesAt.offset,
                text: needed.map((name) => `\n\\usepackage{${name}}`).join(""),
              },
            ]),
        { from: offset, to: offset, text: `\\input{${own}}\n\n` },
        ...(list === undefined ? [] : [{ from: list.offset, to: list.offset, text: list.text }]),
      ].sort((a, b) => a.from - b.from),
    );
    // Someone may have written in it while the figure was drawn.
    if ((await readFile(target, "utf8")) !== before)
      throw refusal("conflict", "the manuscript changed meanwhile: try again");
    await writeWholeAsync(target, after);
    const beside = posix.dirname(into);
    return {
      files: [into, posix.join(beside, `${own}.tex`), posix.join(beside, `${own}-flow.png`)],
      apart,
    };
  }

  return {
    picture({
      id,
      language,
    }: Methods["systematic.flow.picture"]["params"]): Methods["systematic.flow.picture"]["result"] {
      const { flow, protocol, review } = material(id);
      const words = reviewWords(language);
      const steps = flowSteps(flow, protocol.criteria, words);
      const caption = words.flowCaption(review.name, flow.full.include, flow.found);
      return {
        title: words.flow,
        caption,
        ...flowPicture(steps, { title: words.flow, caption }),
        head: [words.step, words.what, words.count],
        rows: flowRows(steps),
      };
    },

    async report({
      id,
      as,
      language,
      into,
    }: Methods["systematic.report"]["params"]): Promise<Methods["systematic.report"]["result"]> {
      const held = material(id);
      if (as === "manuscript") {
        if (into === undefined) throw refusal("rejected", "choose a LaTeX manuscript");
        return intoManuscript(held, into, language);
      }
      const run = as === "word" ? await options.pandoc() : undefined;
      if (as === "word" && run === undefined)
        throw refusal("rejected", "Pandoc is not on this computer yet: download it first");
      const words = reviewWords(language);
      const { keyOf, bib } = citing();
      const png = await drawn(held, words);
      const { tex, cited, apart } = reportBody(held, words, {
        top: "section",
        figure: "flow.png",
        label: "flow",
        wide: true,
        keyOf,
      });
      const whole = wholeDocument(tex, held.review.name, words, cited.size > 0);
      const files = [
        { name: "flow.png", bytes: png },
        ...(cited.size > 0 ? [{ name: "refs.bib", bytes: bib(cited) }] : []),
      ];
      const folder = folderOf(held);
      await mkdir(place(folder), { recursive: true });
      if (run !== undefined) {
        const { file } = await makeWord({
          flat: { tex: whole, files, missing: [] },
          name: "report.tex",
          run,
        });
        const path = await free(
          posix.join(folder, "report"),
          (one) => writeFile(place(one), file, { flag: "wx" }),
          ".docx",
        );
        return { files: [path], apart };
      }
      const own = await free(posix.join(folder, "report"), (one) => mkdir(place(one)));
      const all = [{ name: "report.tex", bytes: whole }, ...files];
      for (const { name, bytes } of all) await writeFile(place(posix.join(own, name)), bytes);
      return { files: all.map(({ name }) => posix.join(own, name)), apart };
    },

    async csv({
      id,
    }: Methods["systematic.export"]["params"]): Promise<Methods["systematic.export"]["result"]> {
      const held = material(id);
      const folder = folderOf(held);
      await mkdir(place(folder), { recursive: true });
      const { decisions, values } = reviewCsv(held);
      const files = [posix.join(folder, "decisions.csv"), posix.join(folder, "values.csv")];
      await writeFile(place(files[0] as string), decisions);
      await writeFile(place(files[1] as string), values);
      return { files };
    },
  };
}
