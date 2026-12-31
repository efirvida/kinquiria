/**
 * The package to deposit (ADR-0093): the data, the code, the kept results and the environment of the project in one folder
 * that says what each thing is, for people (README.md) and for programs (RO-Crate), and the same in one .zip. It is made in
 * the application's folder and nothing sends it anywhere: the person deposits it. What the records do not say is left out,
 * and what to look at before it is public is said beside it, without stopping anything.
 */

import { constants, existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { isKeptFile, layoutPath, layoutRelative } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { CODE_FILES, isCodeFile } from "@kinquiria/formats";
import { readProjectEnvironment } from "@kinquiria/harness";
import { exportReferences } from "@kinquiria/writing";
import { type DescribedTable, tableMetadata } from "./columns.js";
import { isRecord } from "./common-schemas.js";
import { DEPOSIT_PARTS, isOrcid } from "./deposit-methods.js";
import {
  claimsText,
  passagesOf,
  readSupport,
  type Support,
  type SupportOptions,
  type UsedReference,
} from "./deposit-references.js";
import {
  availabilityOf,
  contributionsOf,
  type DepositWords,
  depositWords,
  rolesOf,
  type Shared,
} from "./deposit-words.js";
import type { EnvironmentPackage, EnvironmentSummary } from "./environments.js";
import { type EquationTies, type HeldEquation, theoremKey } from "./equation-ties.js";
import { domainAsync, refusal, safeMessage } from "./errors.js";
import { quoted } from "./far-script.js";
import { sha256OfFile } from "./file-io.js";
import { readKept } from "./kept-file.js";
import { RUN_NOTEBOOK, runNotebookPath } from "./kernel.js";
import type { createManuscriptService } from "./manuscript.js";
import type { Methods } from "./methods.js";
import type { RunFile } from "./notebook.js";
import { listArtifacts, slug } from "./notebook-notes.js";
import { newerResult, oldData } from "./own-results.js";
import type { Signer } from "./person.js";
import { skippedName } from "./project-scan.js";
import type { AcceptedTheorem } from "./proof-text.js";
import { listReferences } from "./reference-index.js";
import { type CrateFile, type CrateRun, crateMetadata, LICENCES } from "./ro-crate.js";
import type { SuggestionsService } from "./suggestions.js";
import { listed } from "./systematic-words.js";
import { suggestStatement } from "./written-statement.js";
import { fitsInZip, writeZip } from "./zip-file.js";

type Read = Methods["deposit.read"]["result"];
type Save = Methods["deposit.save"]["params"];
type PartId = Read["parts"][number]["id"];
type Says = Read["parts"][number]["files"][number]["says"][number];
type Lack = Read["lacks"][number];

const isNotebook = (path: string): boolean => /\.ipynb$/i.test(path);
const isProgram = (path: string): boolean => isNotebook(path) || /\.py$/i.test(path);

const MOST_FILES = 5000;
/** A text longer than this is not looked into: data in columns, mostly. Its beginning says enough. */
const LOOKED_BYTES = 2 * 1024 * 1024;
/** What must stay free on the disk. */
const SPARE_BYTES = 256 * 1024 * 1024;
const DATA = new Set(
  ".csv .tsv .dat .xlsx .xls .ods .json .jsonl .xml .h5 .hdf5 .nc .npy .npz .parquet .feather .mat .rds .rdata .sav .dta .fits .vtk .vtu .msh .stl .cif .pdb .fasta .fastq .sqlite .db".split(
    " ",
  ),
);
const WRITING = new Set(".tex .bib .cls .sty .bst .docx .odt".split(" "));
const TEXT = new Set([
  ...".txt .md .csv .tsv .dat .json .jsonl .xml .yaml .yml .toml .ini .cfg .inp .geo .tex .bib".split(
    " ",
  ),
  ...CODE_FILES,
]);
const FOLDER =
  /(?:\/home\/|\/Users\/|\b[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/))[^\s/\\"'<>:|?*]+/;
const MAIL = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/;
const KEY =
  /\bsk-[\w-]{20,}|\bgh[pousr]_\w{30,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:api_?-?key|secret|password|passwd|token)["']?\s*[=:]\s*["'][^"'\s]{8,}["']/i;

interface Kept {
  readonly title?: string;
  readonly description: string;
  readonly dataLicence: Read["dataLicence"];
  readonly codeLicence: Read["codeLicence"];
  readonly way: Read["way"];
  readonly place: string;
  readonly reason: string;
  readonly people?: Read["people"];
  /** What the person said of a part or of a file; the rest goes or stays by what it is. */
  readonly parts: Readonly<Partial<Record<PartId, boolean>>>;
  readonly files: Readonly<Record<string, boolean>>;
  readonly made?: Omit<NonNullable<Read["made"]>, "changed"> & { readonly of: string };
  readonly failed?: NonNullable<Read["failed"]>;
}
const NOTHING: Kept = {
  description: "",
  dataLicence: "",
  codeLicence: "",
  way: "open",
  place: "",
  reason: "",
  parts: {},
  files: {},
};
const GOES: Readonly<Record<PartId, boolean>> = {
  data: true,
  code: true,
  results: true,
  environment: true,
  plan: true,
  references: true,
  manuscript: false,
  other: false,
};

export interface DepositOptions {
  /** A table of the project with what was said of its columns; nothing when nothing was. */
  readonly describedTable: (path: string) => Promise<DescribedTable | undefined>;
  readonly projectDir: string;
  readonly now: () => Date;
  readonly signer: Pick<Signer, "person" | "signed">;
  /** The name of the project. */
  readonly title: () => string;
  /** The language of the person's texts. */
  readonly language: () => string;
  readonly files: (path: string) => Promise<readonly RunFile[]>;
  readonly results: () => Promise<Methods["results.check.read"]["result"]>;
  readonly plan: () => Pick<Methods["plan.read"]["result"], "versions">;
  /** What Lean accepts in the files of proofs, as they are now. */
  readonly theorems: () => Promise<readonly AcceptedTheorem[]>;
  /** The equations each theorem proves, by `theoremKey`. */
  readonly equations: () => ReturnType<EquationTies["held"]>;
  readonly environment: () => EnvironmentSummary | undefined;
  readonly packages: (name: string) => Promise<readonly EnvironmentPackage[]>;
  readonly manuscript: Pick<ReturnType<typeof createManuscriptService>, "list" | "read">;
  /** What the work cites and claims, and where its libraries keep it (ADR-0112). */
  readonly support: Omit<SupportOptions, "projectDir">;
  readonly suggestions: Pick<SuggestionsService, "where" | "serial">;
  readonly reviewChanged: (path: string) => void;
  readonly changed: () => void;
}

/** One kept figure or table, and what the records say made it. */
interface Result {
  /** Its file in the project. */
  readonly path: string;
  readonly name: string;
  readonly title: string;
  readonly at: string;
  readonly program?: string;
  readonly cell?: number;
  /** The data it was made with that are others now (ADR-0094). */
  readonly old: readonly string[];
}
/** A theorem, and the equations of the manuscripts it proves. */
type Theorem = AcceptedTheorem & {
  readonly equations: readonly HeldEquation[];
};
interface Looked {
  readonly read: Read;
  readonly results: readonly Result[];
  readonly theorems: readonly Theorem[];
  readonly reads: ReadonlyMap<string, readonly string[]>;
  readonly support: Support;
  /** What would go, by where it is in the project, with the date it was changed. */
  readonly stamp: string;
}

const REFERENCES = "references";
/** Where the article of a reference goes in the package. */
const articlePath = (key: string): string =>
  `${REFERENCES}/articles/${key.replace(/[^\p{L}\p{N}._-]+/gu, "-")}.pdf`;

/** A name right inside the folder of the packages, as `slug` writes it. */
const isMade = (path: unknown): boolean =>
  typeof path === "string" &&
  /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(basename(path)) &&
  basename(path) !== "deposit.json" &&
  path === layoutRelative("deposit", basename(path));

export type Deposit = ReturnType<typeof createDeposit>;
/** Whether something of a part goes: a file of it, or what the application writes. The list of references needs no article. */
const goesAtAll = ({ id, goes, files }: Read["parts"][number]): boolean =>
  goes && (id === "references" || files.length === 0 || files.some((file) => file.goes));

export function createDeposit(options: DepositOptions) {
  const { projectDir } = options;
  const folder = layoutPath(projectDir, "deposit");
  const stateFile = join(folder, "deposit.json");
  let live: { readonly stop: AbortController; done: number; of: number } | undefined;
  let work: Promise<void> = Promise.resolve();
  /** What was found in each text, while it does not change. */
  const seen = new Map<string, { readonly stamp: string; readonly says: readonly Says[] }>();

  function load(): Kept {
    const { made, ...kept } = readKept<Kept>(
      stateFile,
      NOTHING,
      (value) =>
        isRecord(value) && isRecord(value.parts) && isRecord(value.files)
          ? (value as unknown as Kept)
          : undefined,
      () => refusal("rejected", "The file of the package to deposit cannot be read."),
    );
    // The package made before is removed when it is made again, and this file may have come with somebody else's project:
    // nothing outside this folder is ever taken for a package.
    const ours =
      isRecord(made) &&
      isMade(made.folder) &&
      (made.zip === undefined || isMade(made.zip)) &&
      made.zip !== made.folder;
    return { ...NOTHING, ...kept, ...(ours ? { made } : {}) };
  }
  const store = (kept: Kept) => {
    writeWhole(stateFile, jsonText({ format: 1, ...kept }));
    options.changed();
  };

  async function saysOf(path: string, bytes: number, stamp: string): Promise<readonly Says[]> {
    if (bytes === 0 || !TEXT.has(extname(path).toLowerCase())) return [];
    const before = seen.get(path);
    if (before?.stamp === stamp) return before.says;
    const all = await readFile(join(projectDir, path)).catch(() => Buffer.alloc(0));
    const text = all.subarray(0, LOOKED_BYTES).toString("utf8");
    const says = [
      ...(KEY.test(text) ? (["key"] as const) : []),
      ...(MAIL.test(text) ? (["mail"] as const) : []),
      ...(FOLDER.test(text) ? (["folder"] as const) : []),
    ];
    seen.set(path, { stamp, says });
    return says;
  }

  /** What an article says of itself is worth more than what a catalogue says of it. */
  function ofArticle(path: string, pdf: NonNullable<UsedReference["pdf"]>): Says {
    const before = seen.get(path);
    // The text of an article can come after the article.
    if (before?.stamp === pdf.stamp && before.says.includes("licensed")) return "licensed";
    if (!pdf.licensed()) return pdf.open ? "open" : "theirs";
    seen.set(path, { stamp: pdf.stamp, says: ["licensed"] });
    return "licensed";
  }

  async function walk(): Promise<{
    files: { path: string; bytes: number; stamp: string }[];
    truncated: boolean;
  }> {
    const files: { path: string; bytes: number; stamp: string }[] = [];
    const folders = [""];
    for (const at of folders) {
      const entries = await readdir(join(projectDir, at), { withFileTypes: true }).catch(() => []);
      // A library: what is in it others published, and it is theirs.
      const has = (name: string) => entries.some((entry) => entry.name === name);
      if (at !== "" && has("library.json") && has("ledger")) continue;
      for (const entry of entries) {
        if (skippedName(entry.name)) continue;
        const path = at === "" ? entry.name : `${at}/${entry.name}`;
        if (entry.isDirectory()) folders.push(path);
        else if (entry.isFile()) {
          if (files.length >= MOST_FILES) return { files, truncated: true };
          const info = await stat(join(projectDir, path)).catch(() => undefined);
          if (info !== undefined)
            files.push({ path, bytes: info.size, stamp: `${info.size}-${info.mtimeMs}` });
        }
      }
    }
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    return { files, truncated: false };
  }

  /** The kept figures and tables that no newer one replaced. */
  function resultsNow(): Result[] {
    const records = listArtifacts(projectDir);
    const references = listReferences(projectDir);
    return records.flatMap((record) => {
      const path = layoutRelative("keptOutputs", record.file);
      if (
        record.kind === "text" ||
        !existsSync(join(projectDir, path)) ||
        newerResult(projectDir, path, { records, references }) !== undefined
      )
        return [];
      const { source } = record;
      const program =
        "notebook" in source ? source.notebook : "script" in source ? source.script : undefined;
      const named = references.find(
        (one) =>
          (one.type === "figure" || one.type === "table") &&
          isKeptFile(one.anchor.artifact) &&
          basename(one.anchor.artifact) === record.file,
      );
      return [
        {
          path,
          name: record.file,
          title: named?.title ?? record.name,
          at: record.createdAt,
          old: oldData(projectDir, path, { records, references })?.paths ?? [],
          ...(program === undefined ? {} : { program }),
          ...("notebook" in source ? { cell: source.cellIndex + 1 } : {}),
        },
      ];
    });
  }

  const peopleOf = (kept: Kept): Read["people"] =>
    kept.people ??
    (options.signer.signed() === undefined
      ? []
      : [{ name: options.signer.signed() as string, orcid: "", roles: [] }]);

  async function look(): Promise<Looked> {
    // Before the record is read: what ends in the meantime is told by the event that it ends with.
    const making = live === undefined ? undefined : { done: live.done, of: live.of };
    const kept = load();
    const results = resultsNow();
    const [{ files, truncated }, manuscripts, check] = await Promise.all([
      walk(),
      options.manuscript.list(),
      options.results(),
    ]);
    const programs = files.filter(({ path }) => isProgram(path)).map(({ path }) => path);
    const reads = new Map(
      await Promise.all(
        programs.map(async (path) => {
          const opened = await options.files(path).catch(() => []);
          return [
            path,
            [
              ...new Set(
                opened
                  .filter((one) => one.role === "read" && one.path !== path)
                  .map((one) => one.path),
              ),
            ],
          ] as const;
        }),
      ),
    );
    const input = new Set([...reads.values()].flat());
    const partOf = (path: string): PartId => {
      const extension = extname(path).toLowerCase();
      if (isCodeFile(path)) return "code";
      if (WRITING.has(extension)) return "manuscript";
      return DATA.has(extension) || input.has(path) ? "data" : "other";
    };
    const goesPart = (id: PartId) => kept.parts[id] ?? GOES[id];
    const stamps: string[] = [];
    const byPart = new Map<PartId, Read["parts"][number]["files"][number][]>();
    const put = (id: PartId, file: Read["parts"][number]["files"][number], stamp: string) => {
      const own = byPart.get(id);
      if (own === undefined) byPart.set(id, [file]);
      else own.push(file);
      if (goesPart(id) && file.goes) stamps.push(`${file.path} ${stamp}`);
    };
    for (const { path, bytes, stamp } of files) {
      const id = partOf(path);
      const says = await saysOf(path, bytes, stamp);
      const risky = says.includes("key") || (id === "data" && says.includes("mail"));
      put(id, { path, bytes, says: [...says], goes: kept.files[path] ?? !risky }, stamp);
    }
    for (const { path, title } of results) {
      const { size, mtimeMs } = await stat(join(projectDir, path));
      put(
        "results",
        { path, title, bytes: size, says: [], goes: kept.files[path] ?? true },
        `${size}-${mtimeMs}`,
      );
    }
    const support = await readSupport(
      { projectDir, ...options.support },
      (byPart.get("other") ?? []).flatMap(({ path, goes }) =>
        goes && goesPart("other") && path.endsWith(".canvas") ? [path] : [],
      ),
    );
    for (const { key, title, pdf } of support.references) {
      if (pdf === undefined) continue;
      const path = articlePath(key);
      put(
        "references",
        {
          path,
          title,
          bytes: pdf.bytes,
          says: [ofArticle(path, pdf)],
          // It is somebody else's: it never goes in silence.
          goes: kept.files[path] ?? false,
        },
        pdf.stamp,
      );
    }
    const environment = readProjectEnvironment(projectDir);
    const usable =
      environment !== undefined && !("problem" in environment) ? environment : undefined;
    const fixed = options.plan().versions;
    const parts = DEPOSIT_PARTS.flatMap((id): Read["parts"] => {
      if (id === "environment")
        return usable === undefined
          ? []
          : [{ id, goes: goesPart(id), files: [], name: usable.name }];
      if (id === "plan")
        return fixed[0] === undefined
          ? []
          : [{ id, goes: goesPart(id), files: [], at: fixed[0].at }];
      const own = byPart.get(id);
      if (id === "references")
        return support.references.length === 0
          ? []
          : [
              {
                id,
                goes: goesPart(id),
                files: own ?? [],
                references: support.references.length,
                passages: passagesOf(support),
              },
            ];
      return own === undefined ? [] : [{ id, goes: goesPart(id), files: own }];
    });
    const people = peopleOf(kept);
    const title = kept.title ?? options.title();
    const going = new Set(
      parts
        .flatMap((part) => (part.goes ? part.files.filter(({ goes }) => goes) : []))
        .map(({ path }) => path),
    );
    const has = (id: PartId) => parts.some((part) => part.id === id && goesAtAll(part));
    const here = new Set(files.map(({ path }) => path));
    const language = options.language();
    const { of: _of, ...madeAs } = kept.made ?? {};
    const said = {
      title,
      description: kept.description,
      dataLicence: kept.dataLicence,
      codeLicence: kept.codeLicence,
      way: kept.way,
      place: kept.place,
      reason: kept.reason,
    };
    // Only of the tables that go: what is said of another does not change the package.
    const described = (
      await Promise.all(
        [...going].sort().map(async (path) => [path, await options.describedTable(path)] as const),
      )
    ).filter(([, table]) => table !== undefined);
    const accepted = (await options.theorems()).filter(({ path }) => going.has(path));
    const equations = accepted.length === 0 ? undefined : await options.equations();
    const theorems = accepted.map(
      (one): Theorem => ({
        ...one,
        equations: equations?.get(theoremKey(one.path, one.name)) ?? [],
      }),
    );
    // Where it is comes after it was made, and the package does not change for it.
    const { place: _place, reason: _reason, way: _way, ...inPackage } = said;
    const stamp = JSON.stringify([
      inPackage,
      described,
      theorems,
      people,
      stamps.sort(),
      has("environment") ? usable?.digest : "",
      has("plan") ? fixed[0]?.at : "",
      goesPart("references") ? support : "",
    ]);
    const shared = (["data", "code", "results"] as const satisfies readonly Shared[]).filter(has);
    const outcomes =
      check.last?.state === "done"
        ? check.last.analyses.flatMap((one) => one.results.map(({ outcome }) => outcome))
        : undefined;
    const others = outcomes?.filter((one) => one !== "same").length ?? 0;
    const lacks: Lack[] = [
      ...(title.trim() === "" ? [{ what: "title" as const }] : []),
      ...(kept.description.trim() === "" ? [{ what: "description" as const }] : []),
      ...(has("data") && kept.dataLicence === "" ? [{ what: "dataLicence" as const }] : []),
      ...(has("code") && kept.codeLicence === "" ? [{ what: "codeLicence" as const }] : []),
      ...(people.length === 0 ? [{ what: "people" as const }] : []),
      ...(has("code") && !has("environment") ? [{ what: "environment" as const }] : []),
      ...[...reads].flatMap(([path, all]) =>
        going.has(path)
          ? all
              .filter((one) => here.has(one) && !going.has(one))
              .map((one) => ({ what: "reads" as const, path, reads: one }))
          : [],
      ),
      ...parts.flatMap((part) =>
        part.goes
          ? part.files.flatMap((file) =>
              file.goes
                ? file.says.map((says) => ({
                    what: "says" as const,
                    path: file.path,
                    ...(part.id === "references" && file.title !== undefined
                      ? { title: file.title }
                      : {}),
                    says,
                  }))
                : [],
            )
          : [],
      ),
      ...results.flatMap(({ path, title, old }) =>
        old.length > 0 && going.has(path)
          ? [{ what: "oldData" as const, title, data: [...old] }]
          : [],
      ),
      ...(!has("results") || check.analyses.length === 0
        ? []
        : outcomes === undefined
          ? [{ what: "notRun" as const }]
          : others > 0
            ? [{ what: "notSame" as const, count: others, of: outcomes.length }]
            : []),
    ];
    return {
      results,
      theorems,
      reads,
      support,
      stamp,
      read: {
        ...said,
        people,
        parts,
        lacks,
        statements: {
          availability: availabilityOf(said, shared, language),
          contributions: contributionsOf(people, language),
        },
        manuscripts: manuscripts.files.map(({ path }) => path),
        ...(manuscripts.main === undefined ? {} : { main: manuscripts.main }),
        ...(truncated ? { truncated: true as const } : {}),
        ...(making === undefined ? {} : { making }),
        ...(kept.made === undefined || !existsSync(join(projectDir, kept.made.folder))
          ? {}
          : {
              made: {
                ...(madeAs as Omit<NonNullable<Read["made"]>, "changed">),
                ...(kept.made.of === stamp ? {} : { changed: true as const }),
              },
            }),
        ...(kept.failed === undefined ? {} : { failed: kept.failed }),
      },
    };
  }

  /** A name nothing in the package has. */
  const free = (taken: ReadonlySet<string>, name: string): string => {
    let candidate = name;
    for (
      let n = 2;
      [...taken].some((path) => path === candidate || path.startsWith(`${candidate}/`));
      n++
    )
      candidate = `${name}-${n}`;
    return candidate;
  };

  async function build(
    { read, results, theorems, reads, support, stamp }: Looked,
    signal: AbortSignal,
  ): Promise<Kept["made"]> {
    const going = read.parts.filter(({ goes }) => goes);
    const chosen = going.flatMap(({ id, files }) =>
      files.filter(({ goes }) => goes).map((file) => ({ ...file, part: id })),
    );
    const own = new Set(
      chosen
        .filter(({ part }) => part !== "results" && part !== "references")
        .map(({ path }) => path),
    );
    const resultsFolder = free(own, "results");
    const environmentFolder = free(own, "environment");
    const referencesFolder = free(own, REFERENCES);
    const articles = new Map(
      support.references.flatMap(({ key, pdf }) =>
        pdf === undefined ? [] : [[articlePath(key), pdf.file] as const],
      ),
    );
    const words = depositWords(options.language());
    const day = (at: string | Date) =>
      new Intl.DateTimeFormat(options.language(), { dateStyle: "long" }).format(new Date(at));
    const bytes = chosen.reduce((sum, file) => sum + file.bytes, 0);
    await mkdir(folder, { recursive: true });
    const disk = await statfs(folder);
    // The folder and its .zip.
    const needed = 2 * bytes + SPARE_BYTES;
    if (needed > disk.bavail * disk.bsize)
      throw refusal("rejected", "It does not fit on this disk: it needs {gigabytes} GB free.", {
        gigabytes: Math.ceil(needed / 1e8) / 10,
      });
    const making = join(folder, "making");
    await rm(making, { recursive: true, force: true });
    await mkdir(making);
    const files: CrateFile[] = [];
    const licence = (part: PartId) =>
      part === "references"
        ? undefined
        : part === "code"
          ? read.codeLicence || undefined
          : read.dataLicence || undefined;
    const add = async (
      from: string,
      to: string,
      about: Omit<CrateFile, "path" | "bytes" | "sha256">,
    ) => {
      signal.throwIfAborted();
      const target = join(making, to);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(from, target, constants.COPYFILE_FICLONE);
      files.push({
        path: to,
        bytes: (await stat(target)).size,
        sha256: (await sha256OfFile(target)).slice("sha256:".length),
        ...about,
      });
    };
    const write = async (
      to: string,
      text: string,
      about: Omit<CrateFile, "path" | "bytes" | "sha256"> = {},
    ) => {
      const target = join(making, to);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text, { flag: "wx" });
      files.push({
        path: to,
        bytes: Buffer.byteLength(text),
        sha256: (await sha256OfFile(target)).slice("sha256:".length),
        ...about,
      });
    };

    const tables: { from: PartId; to: string; table: DescribedTable }[] = [];
    let told = 0;
    for (const file of chosen) {
      const article = file.part === "references" ? articles.get(file.path) : undefined;
      const to =
        article !== undefined
          ? `${referencesFolder}${file.path.slice(REFERENCES.length)}`
          : file.part === "results"
            ? `${resultsFolder}/${basename(file.path)}`
            : file.path;
      const given = licence(file.part);
      await add(article ?? join(projectDir, file.path), to, {
        ...(article === undefined
          ? {}
          : { description: "Its licence is the one of who published it." }),
        ...(file.part === "code" ? { code: true } : {}),
        ...(file.title === undefined ? {} : { name: file.title }),
        ...(given === undefined ? {} : { licence: given }),
      });
      const table = article === undefined ? await options.describedTable(file.path) : undefined;
      if (table !== undefined) tables.push({ from: file.part, to, table });
      if (live !== undefined) live.done += 1;
      if (performance.now() - told > 500) {
        told = performance.now();
        options.changed();
      }
    }
    const goes = (id: PartId) => going.some((part) => part.id === id);
    let programs: { readonly name: string; readonly packages: EnvironmentPackage[] } | undefined;
    if (goes("environment")) {
      for (const file of ["pixi.toml", "pixi.lock"])
        await add(
          layoutPath(projectDir, "environmentCopy", file),
          `${environmentFolder}/${file}`,
          {},
        );
      if (chosen.some(({ part, path }) => part === "code" && isNotebook(path)))
        await add(runNotebookPath(), `${environmentFolder}/${RUN_NOTEBOOK}`, {});
      const environment = options.environment();
      if (environment !== undefined) {
        const asked = new Set([
          "python",
          ...environment.requested.map((spec) => spec.split(/[\s<>=!~*[]/)[0]?.toLowerCase() ?? ""),
        ]);
        const all = await options.packages(environment.name).catch(() => []);
        programs = {
          name: environment.name,
          packages: all.filter(({ name }) => asked.has(name.toLowerCase())),
        };
      }
    }
    const { versions } = options.plan();
    if (goes("plan") && versions.length > 0)
      await write(`${free(own, "study-plan")}.md`, planText(versions, words, day), {
        name: words.files.plan,
      });

    const used = goes("references") ? support : undefined;
    if (used !== undefined) {
      const bib = exportReferences(
        used.references.map((one) => ({ ...one, keywords: [] })),
        "bibtex",
        { abstracts: false },
      );
      await write(`${referencesFolder}/references.bib`, bib.text, { name: words.files.references });
      if (used.claims.length > 0)
        await write(`${referencesFolder}/claims.md`, claimsText(used, words), {
          name: words.files.claims,
        });
    }

    const inPackage = new Set(files.map(({ path }) => path));
    for (const { from, to, table } of tables) {
      const beside = `${to}-metadata.json`;
      // One that the person put there says what they wanted it to say.
      if (inPackage.has(beside)) continue;
      const given = licence(from);
      await write(beside, jsonText(tableMetadata(basename(to), table, options.language())), {
        name: words.columnsOf(to),
        ...(given === undefined ? {} : { licence: given }),
      });
      inPackage.add(beside);
    }
    const by = read.people.findIndex(({ name }) => name === options.signer.signed());
    const runs = results.flatMap((one): CrateRun[] => {
      const result = `${resultsFolder}/${one.name}`;
      if (one.program === undefined || !inPackage.has(result)) return [];
      return [
        {
          result,
          title: one.title,
          program: one.program,
          ...(one.cell === undefined ? {} : { cell: one.cell }),
          // The file in the package is not the one it read when that changed since.
          reads: (reads.get(one.program) ?? []).filter(
            (path) => inPackage.has(path) && !one.old.includes(path),
          ),
          at: one.at,
          ...(by < 0 ? {} : { by }),
        },
      ];
    });
    const at = options.now();
    const readme = inPackage.has("README.md") ? "README-package.md" : "README.md";
    if (inPackage.has(readme) || inPackage.has("ro-crate-metadata.json"))
      throw refusal(
        "rejected",
        "The project has a file with the name of one of the package: {name}.",
        {
          name: inPackage.has(readme) ? readme : "ro-crate-metadata.json",
        },
      );
    await write(
      readme,
      readmeText({
        read,
        words,
        day: day(at),
        language: options.language(),
        runs,
        theorems,
        tables,
        code: chosen.filter(({ part }) => part === "code").map(({ path }) => path),
        count: (id) => chosen.filter(({ part }) => part === id).length,
        resultsFolder,
        ...(goes("environment") ? { environmentFolder } : {}),
        ...(used === undefined ? {} : { used, referencesFolder }),
      }),
    );
    await writeFile(
      join(making, "ro-crate-metadata.json"),
      jsonText(
        crateMetadata({
          title: read.title.trim() || basename(projectDir),
          description: read.description.trim() || read.title.trim() || basename(projectDir),
          at,
          ...(read.dataLicence === "" ? {} : { licence: read.dataLicence }),
          place: read.place.trim(),
          people: read.people,
          files,
          runs,
          ...(used === undefined ? {} : { references: used.references }),
          ...(programs === undefined ? {} : { environment: programs }),
        }),
      ),
    );

    const name = slug(read.title, "package");
    const paths = [...files.map(({ path }) => path), "ro-crate-metadata.json"];
    const sizes = await Promise.all(
      paths.map(async (path) => ({ path, bytes: (await stat(join(making, path))).size })),
    );
    const zipped = fitsInZip(sizes);
    const zipMaking = join(folder, "making.zip");
    if (zipped) await writeZip(zipMaking, making, paths, { inside: name, at, signal });
    signal.throwIfAborted();
    // The ones made before go only when the new ones are whole.
    const before = load().made;
    if (before !== undefined)
      for (const path of [before.folder, before.zip ?? []].flat())
        await rm(join(projectDir, path), { recursive: true, force: true });
    await rm(join(folder, name), { recursive: true, force: true });
    await rename(making, join(folder, name));
    if (zipped) await rename(zipMaking, join(folder, `${name}.zip`));
    return {
      at: at.toISOString(),
      folder: layoutRelative("deposit", name),
      files: sizes.length,
      bytes: sizes.reduce((sum, one) => sum + one.bytes, 0),
      ...(zipped ? { zip: layoutRelative("deposit", `${name}.zip`) } : {}),
      of: stamp,
    };
  }

  const clear = () =>
    Promise.all(
      ["making", "making.zip"].map((name) =>
        rm(join(folder, name), { recursive: true, force: true }),
      ),
    );

  return {
    read: () => domainAsync(async () => (await look()).read),

    save: (change: Save) =>
      domainAsync(async () => {
        const kept = load();
        const { part, file, people, ...said } = change;
        for (const { orcid } of people ?? [])
          if (orcid !== "" && !isOrcid(orcid))
            throw refusal("rejected", "{orcid} is not an ORCID.", { orcid });
        store({
          ...kept,
          ...said,
          ...(people === undefined
            ? {}
            : { people: people.map((one) => ({ ...one, name: one.name.trim() })) }),
          ...(part === undefined ? {} : { parts: { ...kept.parts, [part.id]: part.goes } }),
          ...(file === undefined ? {} : { files: { ...kept.files, [file.path]: file.goes } }),
        });
        return {};
      }),

    make: () =>
      domainAsync(async () => {
        if (live !== undefined) return {};
        const own = { stop: new AbortController(), done: 0, of: 0 };
        live = own;
        try {
          const looked = await look();
          own.of = looked.read.parts.reduce(
            (sum, part) => sum + (part.goes ? part.files.filter(({ goes }) => goes).length : 0),
            0,
          );
          // The list of references, the plan and the environment go without a file of the person.
          if (!looked.read.parts.some(goesAtAll))
            throw refusal("rejected", "Nothing goes in: choose something first.");
          work = build(looked, own.stop.signal)
            .then((made) => {
              const { failed: _failed, ...kept } = load();
              live = undefined;
              store({ ...kept, ...(made === undefined ? {} : { made }) });
            })
            .catch(async (error: unknown) => {
              await clear();
              live = undefined;
              if (own.stop.signal.aborted) options.changed();
              else
                store({
                  ...load(),
                  failed: {
                    at: options.now().toISOString(),
                    problem: safeMessage(error, "It could not be written."),
                  },
                });
            })
            // The record could not be written either: the page asks again and says why.
            .catch(() => options.changed());
        } catch (error) {
          live = undefined;
          throw error;
        }
        options.changed();
        return {};
      }),

    stop: async () => {
      live?.stop.abort();
      await work;
      return {};
    },

    putStatement: ({ path, which }: Methods["deposit.statement.put"]["params"]) =>
      options.suggestions.serial(() =>
        domainAsync(async () => {
          const words = (await look()).read.statements[which];
          if (words === "") throw refusal("rejected", "there is no statement yet");
          const proposalId = suggestStatement(
            { path, text: (await options.manuscript.read({ path })).text },
            { title: depositWords(options.language())[which], words },
            { suggestions: options.suggestions, author: options.signer.person(), now: options.now },
          );
          options.reviewChanged(path);
          return { path, proposalId };
        }),
      ),

    /** Ends what is being made, before the server does. */
    close: async () => {
      live?.stop.abort();
      await work;
    },
  };
}

type Day = (at: string | Date) => string;
function planText(
  versions: Methods["plan.read"]["result"]["versions"],
  words: DepositWords,
  day: Day,
): string {
  return `${[
    `# ${words.files.plan}`,
    ...versions.flatMap((one) => [
      `## ${words.version(one.version, day(one.at))}`,
      ...(one.reason === undefined ? [] : [words.reason(one.reason)]),
      ...(["question", "expects", "measures", "analysis", "excludes", "wrong"] as const).flatMap(
        (ask) => {
          const said =
            ask === "expects" ? one.expects.map(({ text }) => `- ${text}`).join("\n") : one[ask];
          return said === "" ? [] : [`### ${words.plan[ask]}`, said];
        },
      ),
    ]),
  ].join("\n\n")}\n`;
}

/** What to type to run it again: what made the results or, with none, every program of the package. */
function againCommands(folder: string, runs: readonly CrateRun[], code: readonly string[]): string {
  const word = (text: string) =>
    /^[\w./-]+$/.test(text) ? text : /["$`\\!%]/.test(text) ? quoted(text) : `"${text}"`;
  const made = new Set(runs.map(({ program }) => program));
  const programs = code.filter((path) => isProgram(path) && (made.size === 0 || made.has(path)));
  const manifest = `--manifest-path ${word(`${folder}/pixi.toml`)}`;
  return [
    "```sh",
    `pixi install --frozen ${manifest}`,
    ...programs.map(
      (path) =>
        `pixi run --frozen ${manifest} python ${isNotebook(path) ? `${word(`${folder}/${RUN_NOTEBOOK}`)} ` : ""}${word(path)}`,
    ),
    "```",
  ].join("\n");
}

function readmeText({
  read,
  words,
  day,
  language,
  runs,
  theorems,
  tables,
  code,
  count,
  resultsFolder,
  environmentFolder,
  used,
  referencesFolder,
}: {
  readonly read: Read;
  readonly words: DepositWords;
  readonly day: string;
  readonly language: string;
  readonly runs: readonly CrateRun[];
  readonly theorems: readonly Theorem[];
  readonly tables: readonly { readonly to: string; readonly table: DescribedTable }[];
  readonly code: readonly string[];
  readonly count: (part: PartId) => number;
  readonly resultsFolder: string;
  readonly environmentFolder?: string;
  readonly used?: Support;
  readonly referencesFolder?: string;
}): string {
  const licence = (id: string) =>
    id === "" ? words.noLicence : `${LICENCES[id]?.name ?? id} (${LICENCES[id]?.url ?? id})`;
  const file = (path: string) => `\`${path}\``;
  return `${[
    `# ${read.title}`,
    ...(read.description.trim() === "" ? [] : [read.description.trim()]),
    words.made(day),
    ...(read.people.length === 0
      ? []
      : [
          `## ${words.who}`,
          read.people
            .map((one) => {
              const roles = rolesOf(one, language);
              return `- ${one.name}${one.orcid === "" ? "" : ` (https://orcid.org/${one.orcid})`}${roles === "" ? "" : `: ${roles}`}`;
            })
            .join("\n"),
        ]),
    `## ${words.what}`,
    DEPOSIT_PARTS.flatMap((id) => {
      const n = count(id);
      return n === 0 || id === "references"
        ? []
        : [`- ${words.files[id]}: ${n}${id === "results" ? ` (\`${resultsFolder}/\`)` : ""}`];
    }).join("\n"),
    ...(runs.length === 0
      ? []
      : [
          `## ${words.results}`,
          runs
            .map(
              (run) =>
                `- ${file(run.result)}, ${run.title}: ${words.by(file(run.program), run.cell)}${run.reads.length === 0 ? "" : `, ${words.reads(run.reads.map(file).join(", "))}`}`,
            )
            .join("\n"),
        ]),
    ...(theorems.length === 0
      ? []
      : [
          `## ${words.proved}`,
          words.provedBy(listed([...new Set(theorems.map(({ lean }) => lean))].sort(), words)),
          theorems
            .map(
              ({ path, name, states, axioms, equations }) =>
                `- ${[
                  `${file(name)}, ${file(path)}: ${file(states.replace(/\s+/g, " ").trim())}`,
                  ...(equations.length === 0
                    ? []
                    : [
                        words.equations(
                          listed(
                            equations.map((one) =>
                              words.equation(
                                file(one.label),
                                file(one.manuscript),
                                one.statement === true,
                              ),
                            ),
                            words,
                          ),
                        ),
                      ]),
                  ...(axioms.length === 0 ? [] : [words.assumes(listed(axioms.map(file), words))]),
                ].join(". ")}`,
            )
            .join("\n"),
        ]),
    ...(used === undefined
      ? []
      : [
          `## ${words.rests}`,
          [
            words.usesReferences(
              file(`${referencesFolder}/references.bib`),
              used.references.length,
            ),
            ...(used.claims.length === 0
              ? []
              : [words.usesClaims(file(`${referencesFolder}/claims.md`))]),
            ...(count("references") === 0
              ? []
              : [words.usesArticles(file(`${referencesFolder}/articles/`))]),
          ]
            .map((one) => `- ${one}`)
            .join("\n"),
        ]),
    ...(tables.length === 0
      ? []
      : [
          `## ${words.columns}`,
          ...tables.flatMap(({ to, table }) => [
            file(to),
            table.columns
              .map(
                ({ name, what, unit }) =>
                  `- ${file(name)}${unit === undefined ? "" : ` (${unit})`}: ${what ?? words.unsaid}`,
              )
              .join("\n"),
          ]),
        ]),
    ...(environmentFolder === undefined
      ? []
      : [
          `## ${words.again}`,
          words.againWith(environmentFolder),
          againCommands(environmentFolder, runs, code),
          ...(code.some(isNotebook) ? [words.againNotebook] : []),
        ]),
    `## ${words.licences}`,
    `- ${words.dataLicence}: ${licence(read.dataLicence)}\n- ${words.codeLicence}: ${licence(read.codeLicence)}`,
    words.metadata,
  ].join("\n\n")}\n`;
}
