import { placeOutput } from "@kinquiria/formats";
import type { Events, Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

type Transcript = Methods["console.read"]["result"];
/** Something that ran in a console, or runs: a file, some of its lines, or what was typed. */
export type Entry = Transcript["entries"][number];
export type Output = Entry["outputs"][number];
/** What a console holds: what ran and what it printed, and its kernel, which is unknown until it was read. */
export interface Console {
  readonly entries: readonly Entry[];
  readonly kernel?: Transcript["kernel"];
}

const NONE: Console = { entries: [] };
/** Entries kept, as many as the server keeps: the oldest go first. */
const MAX_ENTRIES = 200;
/** Times a console is read again while it prints; one that never stops is taken as it is. */
const MAX_READS = 20;

/**
 * The consoles this window has looked at, each as the server says it is: read whole once, and then by what is announced. The server
 * keeps them while the project is open, so leaving Analysis, or a run that the agent asked for, loses nothing. Pure of React.
 */
export class ConsoleStore {
  private readonly consoles = new Map<string, Console>();
  /** The next output of these entries takes the place of the ones before (`clear_output(wait=True)`). */
  private readonly clearing = new Set<string>();
  /** How many announcements each console had: an answer that was on its way when one came may not hold it. */
  private readonly heard = new Map<string, number>();
  /** The last time a console's kernel was asked for: an answer to an older question is not used. */
  private readonly asked = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private readonly port: { read(console: string): Promise<Transcript> };

  constructor(port: { read(console: string): Promise<Transcript> }) {
    this.port = port;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = (): number => this.version;
  state(id: string): Console {
    return this.consoles.get(id) ?? NONE;
  }

  /** Reads a console whole. An answer that an announcement overtook is asked for again, or what it said would be lost. */
  async load(id: string): Promise<void> {
    for (let again = MAX_READS; ; again--) {
      const before = this.heard.get(id);
      const answer = await this.port.read(id);
      if (this.heard.get(id) === before || again === 0) return this.set(id, answer);
    }
  }
  /** A kernel changed (this console's, or any when the environments did): what ran stays as it is. */
  async refreshKernel(id?: string): Promise<void> {
    const which = id === undefined ? [...this.consoles.keys()] : [id];
    await Promise.all(
      which.map(async (one) => {
        const question = (this.asked.get(one) ?? 0) + 1;
        this.asked.set(one, question);
        const answer = await this.port.read(one).catch(() => undefined);
        const held = this.consoles.get(one);
        if (answer === undefined || held === undefined || this.asked.get(one) !== question) return;
        this.set(one, { ...held, kernel: answer.kernel });
      }),
    );
  }
  /** What a console showed was cleared. */
  async cleared(id: string): Promise<void> {
    this.hear(id);
    if (this.consoles.has(id)) await this.load(id).catch(() => undefined);
  }
  private hear(id: string): void {
    this.heard.set(id, (this.heard.get(id) ?? 0) + 1);
  }

  /** An entry was added, or what is known of it changed. */
  entry(entry: Entry): void {
    this.hear(entry.console);
    const held = this.consoles.get(entry.console);
    if (held === undefined) return;
    const known = held.entries.some((other) => other.id === entry.id);
    this.set(entry.console, {
      ...held,
      entries: known
        ? held.entries.map((other) => (other.id === entry.id ? entry : other))
        : [...held.entries, entry].slice(-MAX_ENTRIES),
    });
  }
  output(console: string, id: string, output: Output): void {
    this.hear(console);
    const first = this.clearing.delete(id);
    this.change(console, id, (entry) => {
      const { question: _answered, ...rest } = entry;
      return { ...rest, outputs: placeOutput(entry.outputs, output, first) };
    });
  }
  clear(console: string, id: string, wait: boolean): void {
    this.hear(console);
    if (wait) this.clearing.add(id);
    else this.change(console, id, (entry) => ({ ...entry, outputs: [] }));
  }

  private change(console: string, id: string, next: (entry: Entry) => Entry): void {
    const held = this.consoles.get(console);
    if (held === undefined) return;
    this.set(console, {
      ...held,
      entries: held.entries.map((entry) => (entry.id === id ? next(entry) : entry)),
    });
  }
  private set(id: string, console: Console): void {
    this.consoles.set(id, console);
    this.version++;
    for (const listener of this.listeners) listener();
  }
}

/** Keeps the consoles as what is announced says; the answer ends it. */
export function followConsoles(bridge: WorkbenchBridge, consoles: ConsoleStore): () => void {
  type Told = Pick<Events, Extract<keyof Events, `console.${string}`>>;
  const hear: { readonly [E in keyof Told]: (data: Told[E]) => void } = {
    "console.entry": ({ entry }) => consoles.entry(entry),
    "console.output": ({ console, id, output }) => consoles.output(console, id, output),
    "console.output.clear": ({ console, id, wait }) => consoles.clear(console, id, wait),
    "console.cleared": ({ console }) => void consoles.cleared(console),
    "console.kernel": ({ console }) => void consoles.refreshKernel(console),
  };
  return bridge.subscribe(({ event, data }) => hear[event as keyof Told]?.(data as never));
}

/** What runs now, first the one that has the kernel and then those that wait for it. */
export const runningIn = (console: Console): readonly Entry[] =>
  console.entries.filter((entry) => entry.status === "running");

/** A figure that code drew in a console, for Results. */
export interface Plot {
  readonly entry: Entry;
  /** Its place among the outputs of its entry. */
  readonly output: number;
  readonly data: Readonly<Record<string, unknown>>;
  readonly metadata: unknown;
}

/** The figures of a console, the oldest first; the ones from before it was cleared are still there. */
export const plotsIn = (console: Console): readonly Plot[] =>
  console.entries.flatMap((entry) =>
    entry.outputs.flatMap((output, at) => {
      if (output.output_type !== "display_data" && output.output_type !== "execute_result")
        return [];
      const data = output.data as Readonly<Record<string, unknown>>;
      return data["image/png"] !== undefined || data["image/svg+xml"] !== undefined
        ? [{ entry, output: at, data, metadata: output.metadata }]
        : [];
    }),
  );
