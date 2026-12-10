import type { Methods, Task } from "@kinquiria/workbench-server/protocol";

/** What `manuscript.toolchain` reports: the tools found on this computer's PATH and the route a build takes. */
export type Toolchain = Methods["manuscript.toolchain"]["result"];
export type Engine = "pdflatex" | "xelatex" | "lualatex";

export interface ToolRow {
  /** The name the mockup's table gives the tool. */
  readonly name: string;
  readonly does: string;
  readonly found: boolean;
}
export interface EngineOption {
  readonly value: Engine;
  readonly label: string;
  readonly found: boolean;
}

/** What the release of the managed Tectonic says, as `manuscript.toolchain` reports it. */
export type TectonicRelease = NonNullable<NonNullable<Toolchain["managed"]>["release"]>;
/** The task of fetching it (`task.updated`). */
export type ToolTask = Extract<Task, { kind: "managed_tool" }>;

/** Sizes the page prints are decimal megabytes, whole, and never "0 MB" for something that is there; a thousand of them is a gigabyte. */
export function megabytes(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(Math.round(bytes / 1e8) / 10).toString()} GB`;
  if (bytes <= 0) return "0 MB";
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** Editor and LaTeX, LaTeX environment section: `none` is settings-latex.html#none, `found` is #found, `managed` is #managed. */
export type LatexPage =
  | {
      readonly state: "none";
      /**
       * The Tectonic row's sizes (the draft's "Download about 24 MB · on disk about 62 MB", replaced by the release's own).
       * `onDisk` is the size of the program, known only for a platform where the pinned asset was unpacked and measured.
       * Absent when the release has no build for this computer.
       */
      readonly tectonic?: { readonly download: string; readonly onDisk: string | undefined };
    }
  | {
      readonly state: "managed";
      readonly title: string;
      readonly version: string;
      readonly keptIn: string;
      readonly program: string;
      readonly cache: string;
    }
  | {
      readonly state: "found";
      readonly title: string;
      readonly environment: string;
      /** The folder the route's tool is in. */
      readonly foundAt: string;
      readonly installedBy: "Your system";
      readonly usedForBuilds: "Yes";
      readonly rows: readonly ToolRow[];
      /** The sentence under the table, from what is missing; absent when nothing is. */
      readonly note?: string;
      readonly engines: readonly EngineOption[];
    };

const ROWS = [
  {
    tool: "latexmk",
    name: "latexmk",
    does: "Runs the engine and the bibliography tool as many times as a build needs",
  },
  { tool: "pdflatex", name: "pdfLaTeX", does: "Engine, the usual one" },
  { tool: "xelatex", name: "XeLaTeX", does: "Engine for Unicode text and system fonts" },
  {
    tool: "lualatex",
    name: "LuaLaTeX",
    does: "Engine for Unicode text, system fonts and Lua code",
  },
  { tool: "bibtex", name: "BibTeX", does: "Bibliography tool" },
  { tool: "biber", name: "Biber", does: "Bibliography tool for biblatex" },
] as const;

const ENGINES: readonly { value: Engine; label: string }[] = [
  { value: "pdflatex", label: "pdfLaTeX" },
  { value: "xelatex", label: "XeLaTeX" },
  { value: "lualatex", label: "LuaLaTeX" },
];

/** The environment as the tools state it; a distribution no tool stated is not guessed. */
function environmentOf(distribution: Toolchain["distribution"]): string {
  if (distribution === undefined) return "LaTeX";
  return distribution.name === "TeX Live" && distribution.year !== undefined
    ? `TeX Live ${distribution.year}`
    : distribution.name;
}

const dirOf = (path: string): string => {
  const cut = path.lastIndexOf("/");
  return cut <= 0 ? (cut === 0 ? "/" : ".") : path.slice(0, cut);
};

export function latexPageOf(report: Toolchain): LatexPage {
  const managed = report.managed;
  if (managed?.inUse === true)
    return {
      state: "managed",
      title: managed.version === undefined ? "Tectonic" : `Tectonic ${managed.version}`,
      version: managed.version ?? "Not stated",
      keptIn: managed.keptIn,
      program: megabytes(managed.programBytes ?? 0),
      cache: megabytes(managed.cacheBytes ?? 0),
    };
  if (report.route === undefined) {
    const release = managed?.release;
    return release === undefined
      ? { state: "none" }
      : {
          state: "none",
          tectonic: {
            download: megabytes(release.bytes),
            onDisk:
              release.programBytes === undefined ? undefined : megabytes(release.programBytes),
          },
        };
  }
  const names = new Set(
    [...report.engines, ...report.drivers, ...report.bibliography].map(
      (tool) => tool.name as string,
    ),
  );
  const environment = environmentOf(report.distribution);
  const sentences: string[] = [];
  // Tectonic runs the whole build and fetches what it needs itself: latexmk and BibTeX are not what is missing then.
  if (report.route.tool !== "tectonic") {
    if (!names.has("latexmk"))
      sentences.push(
        `latexmk was not found, so a build runs the engine ${names.has("bibtex") ? "and BibTeX " : ""}itself, in turn.`,
      );
    if (!names.has("bibtex"))
      sentences.push(
        "BibTeX was not found: a document with a BibTeX bibliography cannot be built until BibTeX is installed.",
      );
  }
  if (!names.has("biber"))
    sentences.push(
      "Biber was not found: a document that uses biblatex with Biber cannot be built until Biber is installed.",
    );
  return {
    state: "found",
    title: `${environment} found`,
    environment,
    foundAt: dirOf(report.route.path),
    installedBy: "Your system",
    usedForBuilds: "Yes",
    rows: ROWS.map((row) => ({ name: row.name, does: row.does, found: names.has(row.tool) })),
    ...(sentences.length === 0 ? {} : { note: sentences.join(" ") }),
    engines: ENGINES.map((engine) => ({ ...engine, found: names.has(engine.value) })),
  };
}

/** What Look again says once it has looked (the mockup's `#lx-look` line). */
export function lookedAgain(before: LatexPage | undefined, after: LatexPage): string {
  if (after.state === "none") return "Looked again: no LaTeX environment found.";
  if (after.state === "managed")
    return `Looked again: Tectonic at ${after.keptIn} ${before?.state === "managed" ? "is still" : "is now"} the environment in use.`;
  const same =
    before?.state === "found" &&
    before.environment === after.environment &&
    before.foundAt === after.foundAt;
  return `Looked again: ${after.environment} at ${after.foundAt} ${same ? "is still" : "is now"} the environment in use.`;
}

/** What a confirmation says before anything is fetched: from where, how much, how big on disk, where it is kept. */
export interface ConfirmFacts {
  readonly from: string;
  readonly download: string;
  readonly onDisk: string;
  readonly keptIn: string;
}

/** The facts of a release, in the page's words; shared by every tool the application fetches (Tectonic, LTeX+). */
export function confirmFacts(
  release: {
    readonly host: string;
    readonly bytes: number;
    readonly programBytes?: number | undefined;
  },
  keptIn: string,
): ConfirmFacts {
  return {
    from: release.host,
    download: `about ${megabytes(release.bytes)}`,
    // Known only where the pinned asset was unpacked and measured; elsewhere the page says so (ADR-0061, "Not estimated").
    onDisk:
      release.programBytes === undefined
        ? "Not estimated"
        : `about ${megabytes(release.programBytes)}`,
    keptIn,
  };
}

/** The confirmation before anything is fetched (#confirm). */
export function confirmOf(report: Toolchain): ConfirmFacts | undefined {
  const managed = report.managed;
  if (managed?.release === undefined) return undefined;
  return confirmFacts(managed.release, managed.keptIn);
}

/** What waits while a download runs: the sentence that ends the line under the bar, which each tool words for itself. */
export const BUILDS_WAIT = "so builds stay unavailable until then";

/** The download in progress (#fetching): the bar's percent and the words under it, from the bytes the server counted. */
export function fetchingOf(
  task: ToolTask,
  waits: string = BUILDS_WAIT,
): {
  readonly percent: number;
  readonly text: string;
  readonly valueText: string;
} {
  const done = task.progress?.done ?? 0;
  const total = task.progress?.total ?? 0;
  const percent = total <= 0 ? 0 : Math.min(100, Math.floor((done / total) * 100));
  const of = `${Math.round(done / 1e6)} of ${megabytes(total)}`;
  return {
    percent,
    text: `Downloading from ${task.host ?? "the release host"} · ${of}. Nothing is installed until the download is complete, ${waits}.`,
    valueText: `${percent} percent, ${of}`,
  };
}

/** A download that failed: offline (#offline) when the host could not be reached at all, else the server's reason (#failed). */
export function failureOf(
  task: ToolTask,
):
  | { readonly kind: "offline"; readonly host: string }
  | { readonly kind: "failed"; readonly reason: string } {
  if (task.offline === true) return { kind: "offline", host: task.host ?? "the release host" };
  return { kind: "failed", reason: task.error ?? "The download failed." };
}
