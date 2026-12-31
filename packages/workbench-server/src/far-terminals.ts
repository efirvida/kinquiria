/** The terminals that are open in folders of other computers: one for each folder, for as long as the application is. */
import { randomUUID } from "node:crypto";
import { refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import type { OpenTerminal, PlaceTerminal, Size } from "./places/place-terminal.js";

/** What is kept of what it printed, for a page that is drawn again. */
const MOST_KEPT = 256 * 1024;
/** What is printed goes to the page together, and a program that prints without end waits for it. */
const TOGETHER_MS = 12;
const MOST_TOGETHER = 128 * 1024;

export interface FarTerminalsOptions {
  readonly folder: (id: string) => {
    readonly computer: string;
    readonly path: string;
    readonly modules: readonly string[];
    readonly before: string;
  };
  readonly place: (computer: string) => {
    readonly terminals: PlaceTerminal | undefined;
    readonly before: string;
  };
  readonly said: (event: { terminal: string; folder: string; text: string }) => void;
  readonly ended: (event: { terminal: string }) => void;
}

const sized = ({ cols, rows }: Size): Size => {
  const from = (least: number, value: number) => Math.min(1000, Math.max(least, value));
  return { cols: from(2, cols), rows: from(1, rows) };
};

interface Kept {
  readonly id: string;
  readonly folder: string;
  readonly computer: string;
  readonly opened: Promise<OpenTerminal>;
  printed: string;
  waits: string;
  stopped: boolean;
  timer?: NodeJS.Timeout;
}

export function createFarTerminals(options: FarTerminalsOptions) {
  const all = new Map<string, Kept>();
  const of = (id: string): Kept => {
    const found = all.get(id);
    if (found === undefined) throw refusal("not_found", "That terminal ended.");
    return found;
  };
  const flush = (kept: Kept): void => {
    clearTimeout(kept.timer);
    delete kept.timer;
    const text = kept.waits;
    kept.waits = "";
    if (text !== "") options.said({ terminal: kept.id, folder: kept.folder, text });
    if (!kept.stopped) return;
    kept.stopped = false;
    void kept.opened.then((terminal) => terminal.resume()).catch(() => undefined);
  };
  const forget = (kept: Kept): void => {
    if (all.get(kept.id) !== kept) return;
    flush(kept);
    all.delete(kept.id);
    options.ended({ terminal: kept.id });
  };
  const end = (kept: Kept): void => {
    forget(kept);
    void kept.opened.then((terminal) => terminal.close()).catch(() => undefined);
  };
  const endAll = (which: (kept: Kept) => boolean): void => {
    for (const kept of [...all.values()]) if (which(kept)) end(kept);
  };

  return {
    /** Opens the one of a folder, or goes on with it: then what it printed is given again. */
    async open({
      id: folder,
      cols,
      rows,
    }: Methods["folders.terminal"]["params"]): Promise<Methods["folders.terminal"]["result"]> {
      const size = sized({ cols, rows });
      const had = [...all.values()].find((one) => one.folder === folder);
      if (had !== undefined) {
        const terminal = await had.opened;
        terminal.resize(size);
        // What waits was not said yet, and is given with the rest.
        had.waits = "";
        return { terminal: had.id, printed: had.printed };
      }
      const { computer, path, modules, before: after } = options.folder(folder);
      const { terminals, before } = options.place(computer);
      if (terminals === undefined)
        throw refusal("rejected", "{name} has no terminal.", { name: computer });
      const id = randomUUID();
      const said = (text: string) => {
        kept.printed = (kept.printed + text).slice(-MOST_KEPT);
        kept.waits += text;
        kept.timer ??= setTimeout(() => flush(kept), TOGETHER_MS);
        if (kept.stopped || kept.waits.length <= MOST_TOGETHER) return;
        kept.stopped = true;
        void kept.opened.then((terminal) => terminal.pause()).catch(() => undefined);
      };
      const kept: Kept = {
        id,
        folder,
        computer,
        printed: "",
        waits: "",
        stopped: false,
        opened: terminals.open(
          computer,
          { folder: path, prepared: { before, modules, after }, size },
          { said, ended: () => forget(kept) },
        ),
      };
      all.set(id, kept);
      try {
        await kept.opened;
      } catch (error) {
        all.delete(id);
        throw error;
      }
      const { printed } = kept;
      kept.waits = "";
      return { terminal: id, printed };
    },
    async type({ terminal, text }: Methods["folders.type"]["params"]) {
      (await of(terminal).opened).write(text);
      return {};
    },
    async resize({ terminal, cols, rows }: Methods["folders.resize"]["params"]) {
      (await of(terminal).opened).resize(sized({ cols, rows }));
      return {};
    },
    hangUp({ id }: Methods["folders.hangup"]["params"]): Record<string, never> {
      endAll(({ folder }) => folder === id);
      return {};
    },
    /** A folder was taken out of the list, or how its computer is reached changed. */
    leave: (what: { readonly folder: string } | { readonly computer: string }) =>
      endAll((kept) =>
        "folder" in what ? kept.folder === what.folder : kept.computer === what.computer,
      ),
    close: () => endAll(() => true),
  };
}
