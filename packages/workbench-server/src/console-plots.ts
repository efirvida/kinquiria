/**
 * A plot of a console kept as a file of the project, and a note about it (ADR-0073; analysis.html, Results), wherever that console
 * is: the project, or a folder of another computer (ADR-0108, decision 20).
 */
import type { ConsoleEntry, Consoles } from "./consoles.js";
import type { DataRead } from "./data-read.js";
import { domainAsync, refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import { keepArtifact, noteOrigin, type Provenance, writeNote } from "./notebook-notes.js";

export interface ConsolePlotsOptions {
  readonly projectDir: string;
  readonly consoles: Pick<Consoles, "entry">;
  readonly now: () => Date;
  /** The names of the project's notes that are in a library: a new note takes none of them. */
  readonly takenNotes?: (() => ReadonlySet<string>) | undefined;
  /** Where one came from, for its record. */
  readonly source: (entry: ConsoleEntry, output: number) => Provenance;
  /** The script of the project that made it, and its run; nothing for what is not of the project. */
  readonly made?: (entry: ConsoleEntry) => { readonly script?: string; readonly run?: number };
  /** The files of the project that it was made from. */
  readonly data?: (entry: ConsoleEntry) => Promise<readonly DataRead[]>;
}

type Place = Methods["console.keepOutput"]["params"];

export function createConsolePlots(options: ConsolePlotsOptions) {
  const { projectDir, consoles, now } = options;
  function plotOf({ console, id, output: index }: Place) {
    const entry = consoles.entry(console, id);
    const output = entry?.outputs[index];
    if (entry === undefined || output === undefined)
      throw refusal("not_found", "the plot is no longer in the console");
    return { entry, output, index };
  }
  const keep = async ({ entry, output, index }: ReturnType<typeof plotOf>) =>
    keepArtifact(projectDir, {
      output,
      now: now(),
      source: options.source(entry, index),
      ...(options.data === undefined ? {} : { data: await options.data(entry) }),
    });

  return {
    keepOutput: (params: Place): Promise<Methods["console.keepOutput"]["result"]> =>
      domainAsync(async () => {
        const { name, file } = await keep(plotOf(params));
        return { artifact: { name, file } };
      }),
    /** A note about a plot: the plot is kept with it. */
    makeNote: (
      params: Extract<Methods["references.create"]["params"], { from: "console" }>,
    ): Promise<{ path: string }> =>
      domainAsync(async () => {
        if (params.title.trim() === "") throw refusal("rejected", "a note needs a title");
        const plot = plotOf(params);
        const artifact = await keep(plot);
        const path = await writeNote(
          projectDir,
          {
            title: params.title.trim(),
            text: params.text,
            tags: params.tags.map((tag) => tag.trim()).filter((tag) => tag !== ""),
            script: { ...options.made?.(plot.entry), output: plot.output, artifact },
            now: now(),
            origin: noteOrigin(projectDir),
            from: "analysis",
          },
          options.takenNotes?.(),
        );
        return { path };
      }),
  };
}
