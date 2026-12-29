/**
 * What a package says of itself for programs: `ro-crate-metadata.json`, as RO-Crate 1.1 and its profile for the runs of
 * programs (Process Run Crate 0.5, which rests on 1.1) ask. Every kept result names what made it, from which files, when and with which programs.
 * It only says what is recorded: a run whose files are not known says none.
 */
import { extname } from "node:path";
import type { CREDIT_ROLES } from "./deposit-methods.js";

type Id = { readonly "@id": string };
type Entity = Id & {
  readonly "@type": string | readonly string[];
  readonly [key: string]: unknown;
};

const CRATE = "https://w3id.org/ro/crate/1.1";
const PROFILE = "https://w3id.org/ro/wfrun/process/0.5";
const CREDIT = "https://credit.niso.org/contributor-roles/";

export const LICENCES: Readonly<Record<string, { readonly name: string; readonly url: string }>> = {
  "CC-BY-4.0": {
    name: "Creative Commons Attribution 4.0 International",
    url: "https://creativecommons.org/licenses/by/4.0/",
  },
  "CC0-1.0": {
    name: "Creative Commons Zero 1.0 Universal",
    url: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  MIT: { name: "MIT License", url: "https://spdx.org/licenses/MIT" },
  "BSD-3-Clause": {
    name: 'BSD 3-Clause "New" or "Revised" License',
    url: "https://spdx.org/licenses/BSD-3-Clause",
  },
  "Apache-2.0": { name: "Apache License 2.0", url: "https://spdx.org/licenses/Apache-2.0" },
  "GPL-3.0-or-later": {
    name: "GNU General Public License v3.0 or later",
    url: "https://spdx.org/licenses/GPL-3.0-or-later",
  },
};

/** The type of a file by its extension; the ones science uses that no list of the system has. */
const TYPES: Readonly<Record<string, string>> = {
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".json": "application/json",
  ".py": "text/x-python",
  ".r": "text/x-r",
  ".jl": "text/x-julia",
  ".m": "text/x-matlab",
  ".sh": "application/x-sh",
  ".ipynb": "application/x-ipynb+json",
  ".tex": "application/x-tex",
  ".bib": "application/x-bibtex",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".h5": "application/x-hdf5",
  ".hdf5": "application/x-hdf5",
  ".toml": "application/toml",
  ".lock": "application/yaml",
};
const LANGUAGES: Readonly<Record<string, string>> = {
  ".py": "Python",
  ".ipynb": "Jupyter Notebook",
  ".r": "R",
  ".rmd": "R Markdown",
  ".jl": "Julia",
  ".m": "MATLAB",
  ".sh": "Shell",
};

export interface CrateFile {
  /** Its path in the package. */
  readonly path: string;
  readonly bytes: number;
  /** 64 hex digits. */
  readonly sha256: string;
  readonly code?: boolean;
  readonly name?: string;
  readonly description?: string;
  readonly licence?: string;
}
export interface CratePerson {
  readonly name: string;
  readonly orcid: string;
  readonly roles: readonly (typeof CREDIT_ROLES)[number][];
}
/** What made a result. `program`: a file of the package, or the name of one that is not in it. */
export interface CrateRun {
  readonly result: string;
  readonly title: string;
  readonly program: string;
  /** The cell of a notebook, from 1. */
  readonly cell?: number;
  readonly reads: readonly string[];
  readonly at: string;
  /** The place of who ran it in `people`. */
  readonly by?: number;
}
export interface Crate {
  readonly title: string;
  readonly description: string;
  readonly at: Date;
  readonly licence?: string;
  /** Its address, when a repository gave it one. */
  readonly place: string;
  readonly people: readonly CratePerson[];
  readonly files: readonly CrateFile[];
  readonly runs: readonly CrateRun[];
  /** The works it rests on. */
  readonly references?: readonly {
    readonly key: string;
    readonly title: string;
    readonly authors: readonly string[];
    readonly year?: string;
    readonly doi?: string;
  }[];
  /** The programs of the environment, and the files that say how to make it again. */
  readonly environment?: {
    readonly name: string;
    readonly packages: readonly { readonly name: string; readonly version: string }[];
  };
}

/** A path as an address: each part of it with what an address cannot have written with `%`. */
const at = (path: string): string => path.split("/").map(encodeURIComponent).join("/");
const ref = (id: string): Id => ({ "@id": id });
const refs = (ids: readonly string[]): Id | Id[] | undefined =>
  ids.length === 0 ? undefined : ids.length === 1 ? ref(ids[0] as string) : ids.map(ref);
const isAddress = (text: string) => /^https?:\/\/\S+$/.test(text);
const typeOf = (path: string): string =>
  TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
/** The moment without its thousandths: some programs do not read them. */
const moment = (when: Date | string) => new Date(when).toISOString().replace(/\.\d+Z$/, "+00:00");

export function crateMetadata(crate: Crate): object {
  const { files, runs, people, environment, references = [] } = crate;
  const workId = ({ key, doi }: (typeof references)[number]) =>
    doi === undefined ? `#work-${encodeURIComponent(key)}` : `https://doi.org/${encodeURI(doi)}`;
  const inside = new Set(files.map(({ path }) => path));
  const personId = ({ orcid }: CratePerson, index: number) =>
    orcid === "" ? `#person-${index + 1}` : `https://orcid.org/${orcid}`;
  const programId = (path: string) => (inside.has(path) ? at(path) : `#${at(path)}`);
  const packageId = (one: { name: string; version: string }) =>
    `#package-${encodeURIComponent(one.name)}-${encodeURIComponent(one.version)}`;
  const licenceOf = (id: string | undefined) => (id === undefined ? undefined : LICENCES[id]);
  const used = [
    ...new Set([crate.licence, ...files.map(({ licence }) => licence)].flatMap((id) => id ?? [])),
  ].flatMap((id) => licenceOf(id) ?? []);
  const outside = [...new Set(runs.map(({ program }) => program))].filter(
    (path) => !inside.has(path),
  );
  const ran = new Set(runs.map(({ program }) => program));
  const needs =
    environment === undefined || environment.packages.length === 0
      ? undefined
      : refs(environment.packages.map(packageId));
  const madeBy = new Map(runs.map((run, index) => [run.result, `#run-${index + 1}`]));
  // The software a program is: what a run points at has to be one, with its name.
  const software = (path: string) => ({
    ...(LANGUAGES[extname(path).toLowerCase()] === undefined
      ? {}
      : { programmingLanguage: LANGUAGES[extname(path).toLowerCase()] }),
    ...(ran.has(path) && needs !== undefined ? { softwareRequirements: needs } : {}),
  });

  const root: Entity = {
    "@id": "./",
    "@type": "Dataset",
    conformsTo: ref(PROFILE),
    name: crate.title,
    description: crate.description,
    datePublished: moment(crate.at),
    license:
      licenceOf(crate.licence) === undefined
        ? "No licence was given: ask its authors before you use it."
        : ref(licenceOf(crate.licence)?.url as string),
    ...(isAddress(crate.place) ? { identifier: crate.place, url: crate.place } : {}),
    ...(people.length === 0
      ? {}
      : {
          author: refs(people.map(personId)),
          contributor: refs(
            people.flatMap((one, index) => one.roles.map((role) => `#did-${index + 1}-${role}`)),
          ),
        }),
    hasPart: files.map(({ path }) => ref(at(path))),
    mentions: runs.map((_, index) => ref(`#run-${index + 1}`)),
    ...(references.length === 0 ? {} : { citation: references.map((one) => ref(workId(one))) }),
  };

  const graph: Entity[] = [
    {
      "@id": "ro-crate-metadata.json",
      "@type": "CreativeWork",
      about: ref("./"),
      conformsTo: ref(CRATE),
    },
    root,
    {
      "@id": PROFILE,
      "@type": ["CreativeWork", "Profile"],
      name: "Process Run Crate",
      version: "0.5",
    },
    ...used.map(({ name, url }) => ({
      "@id": url,
      "@type": "CreativeWork",
      name,
      description: `${name}: its text is at ${url}`,
      url,
    })),
    ...people.map((one, index) => ({
      "@id": personId(one, index),
      "@type": "Person",
      name: one.name,
    })),
    ...people.flatMap((one, index) =>
      one.roles.map((role) => ({
        "@id": `#did-${index + 1}-${role}`,
        "@type": "Role",
        contributor: ref(personId(one, index)),
        roleName: ref(`${CREDIT}${role}/`),
      })),
    ),
    ...[...new Set(people.flatMap(({ roles }) => roles))].map((role) => ({
      "@id": `${CREDIT}${role}/`,
      "@type": "DefinedTerm",
      name: ROLE_NAMES.en[role],
      inDefinedTermSet: "https://credit.niso.org/",
    })),
    ...files.map((file) => ({
      "@id": at(file.path),
      "@type": file.code === true ? ["File", "SoftwareSourceCode"] : "File",
      name: file.name ?? file.path,
      ...(file.description === undefined ? {} : { description: file.description }),
      contentSize: String(file.bytes),
      sha256: file.sha256,
      encodingFormat: typeOf(file.path),
      // Its version is what it says: the beginning of its fingerprint.
      ...(file.code === true ? { version: file.sha256.slice(0, 12), ...software(file.path) } : {}),
      ...(licenceOf(file.licence) === undefined
        ? {}
        : { license: ref(licenceOf(file.licence)?.url as string) }),
    })),
    ...references.map((one) => ({
      "@id": workId(one),
      "@type": "ScholarlyArticle",
      name: one.title,
      ...(one.authors.length === 0 ? {} : { creditText: one.authors.join(", ") }),
      ...(one.year === undefined ? {} : { datePublished: one.year }),
      ...(one.doi === undefined ? {} : { identifier: `https://doi.org/${encodeURI(one.doi)}` }),
    })),
    ...outside.map((path) => ({
      "@id": programId(path),
      "@type": "SoftwareSourceCode",
      name: path,
      description: "It is not in this package.",
      ...software(path),
    })),
    ...(environment?.packages ?? []).map((one) => ({
      "@id": packageId(one),
      "@type": "SoftwareApplication",
      name: one.name,
      softwareVersion: one.version,
    })),
    ...runs.map((run) => ({
      "@id": madeBy.get(run.result) as string,
      "@type": "CreateAction",
      name: `${run.title}, by ${run.program}${run.cell === undefined ? "" : `, cell ${run.cell}`}`,
      description:
        run.reads.length === 0
          ? "What it read was not recorded."
          : "The files are those the program read the last time it ran.",
      instrument: ref(programId(run.program)),
      ...(run.reads.length === 0 ? {} : { object: run.reads.map((path) => ref(at(path))) }),
      result: ref(at(run.result)),
      endTime: moment(run.at),
      ...(run.by === undefined || people[run.by] === undefined
        ? {}
        : { agent: ref(personId(people[run.by] as CratePerson, run.by)) }),
      actionStatus: "http://schema.org/CompletedActionStatus",
    })),
  ];
  return {
    "@context": [`${CRATE}/context`, "https://w3id.org/ro/terms/workflow-run/context"],
    "@graph": graph,
  };
}

type RoleNames = Readonly<Record<(typeof CREDIT_ROLES)[number], string>>;
/** The roles as CRediT writes them, in the languages the texts can have. */
export const ROLE_NAMES: Readonly<Record<"en" | "es", RoleNames>> = {
  en: {
    conceptualization: "Conceptualization",
    "data-curation": "Data curation",
    "formal-analysis": "Formal analysis",
    "funding-acquisition": "Funding acquisition",
    investigation: "Investigation",
    methodology: "Methodology",
    "project-administration": "Project administration",
    resources: "Resources",
    software: "Software",
    supervision: "Supervision",
    validation: "Validation",
    visualization: "Visualization",
    "writing-original-draft": "Writing – original draft",
    "writing-review-editing": "Writing – review & editing",
  },
  es: {
    conceptualization: "Conceptualización",
    "data-curation": "Curación de datos",
    "formal-analysis": "Análisis formal",
    "funding-acquisition": "Adquisición de fondos",
    investigation: "Investigación",
    methodology: "Metodología",
    "project-administration": "Administración del proyecto",
    resources: "Recursos",
    software: "Software",
    supervision: "Supervisión",
    validation: "Validación",
    visualization: "Visualización",
    "writing-original-draft": "Redacción – borrador original",
    "writing-review-editing": "Redacción – revisión y edición",
  },
};
