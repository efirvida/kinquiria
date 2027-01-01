import type { MethodName, Methods } from "@kinquiria/workbench-server/protocol";
import { messageOf, refusalOf } from "../../bridge/refusal.ts";
import type { OpenDocuments } from "../types";
import { type Build, fromResult, type Result } from "./build.ts";

/** How long a build that found another one running waits before it asks again. */
export const RETRY_MS = 1000;

interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(timer: unknown): void;
}
const CLOCK: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/**
 * The builds of one manuscript (ADR-0071 decisions 1 to 8). It lives as long as the project is open, so going to another file
 * or another view stops nothing. It asks the server for one build at a time; a change of the text starts a pause, and the
 * pause starts a build of everything saved; a change during a build starts exactly one more. What failed waits for the next
 * change: a build that fails is never repeated by itself.
 */
export class BuildSession {
  private now: Build = {
    result: { state: "idle" },
    phase: "still",
    stale: false,
    auto: true,
    translates: true,
    pieces: true,
    quietSeconds: 3,
    available: undefined,
    fetches: false,
    made: 0,
  };
  private files: readonly string[];
  private readonly texts = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private timer: unknown;
  private running = false;
  /** The pause ended, or the person asked, while a build was running. */
  private due = false;
  /** The state of the records that a build was last asked for. */
  private recordsBuilt: string | undefined;

  private readonly root: string;
  private readonly server: OpenDocuments;
  private readonly timers: Timers;
  private readonly time: () => Date;

  constructor(
    root: string,
    server: OpenDocuments,
    timers: Timers = CLOCK,
    time: () => Date = () => new Date(),
  ) {
    this.root = root;
    this.server = server;
    this.timers = timers;
    this.time = time;
    this.files = [root];
  }

  readonly snapshot = (): Build => this.now;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(next: Partial<Build>): void {
    this.now = { ...this.now, ...next };
    for (const listener of this.listeners) listener();
  }

  /** The files of the manuscript, saved before each build. */
  brings(files: readonly string[]): void {
    this.files = [...new Set([this.root, ...files])];
  }

  /** What the computer and the project say: asked each time a file of the manuscript is opened. */
  async learn(): Promise<void> {
    const ask = <M extends MethodName>(method: M, params: Methods[M]["params"]) =>
      this.server.request(method, params).catch(() => undefined);
    const [toolchain, settings] = await Promise.all([
      ask("manuscript.toolchain", {}),
      ask("settings.get", { scope: "project" }),
    ]);
    const values = settings?.values ?? {};
    const quiet = values["manuscript.quietSeconds"]?.value;
    this.set({
      available: toolchain === undefined ? this.now.available : toolchain.route !== undefined,
      fetches: toolchain?.managed?.inUse === true && toolchain.managed.cacheBytes === 0,
      auto: values["manuscript.autoBuild"]?.value !== false,
      translates: values["manuscript.translate"]?.value !== false,
      pieces: values["manuscript.pieces"]?.value !== false,
      ...(typeof quiet === "number" ? { quietSeconds: quiet } : {}),
    });
    if (toolchain?.route !== undefined && this.now.result.state === "unavailable")
      this.set({ result: { state: "idle" } });
  }

  /** The text of a file of the manuscript as it is on screen; a change of it, by whoever, is what a build waits for. */
  text(path: string, text: string): void {
    const before = this.texts.get(path);
    this.texts.set(path, text);
    if (before !== undefined && before !== text) this.edited();
  }

  /** The text changed, or the person chose a version of a file that had changed outside. */
  edited(): void {
    this.set({ stale: true });
    if (!this.now.auto || this.now.available === false) return;
    this.clear();
    if (!this.running) this.set({ phase: "waiting" });
    this.timer = this.timers.set(() => {
      this.timer = undefined;
      this.build();
    }, this.now.quietSeconds * 1000);
  }

  /**
   * What the project keeps is another thing than what the last build printed: a claim with a new version, a source of the
   * library, a result kept again (`manuscript.outdated`). It counts as a change of the text, once for each `state` of the
   * records: a file that cannot be written would otherwise be built again and again.
   */
  records(state: string): void {
    if (state === this.recordsBuilt) return;
    this.recordsBuilt = state;
    this.edited();
  }

  private clear(): void {
    if (this.timer !== undefined) this.timers.clear(this.timer);
    this.timer = undefined;
  }

  /** Turns the builds that start by themselves on or off, for the project. */
  setAuto(on: boolean): void {
    this.set({ auto: on });
    void this.server
      .request("settings.set", { scope: "project", key: "manuscript.autoBuild", value: on })
      .catch(() => undefined);
    if (!on) {
      this.clear();
      if (this.now.phase === "waiting") this.set({ phase: "still" });
    } else if (this.now.stale) this.edited();
  }

  /** Builds now: what the person asks for, and what a pause ends in. */
  build(): void {
    this.clear();
    if (this.running) {
      this.due = true;
      return;
    }
    void this.run();
  }

  private async run(): Promise<void> {
    this.running = true;
    this.due = false;
    this.set({ phase: "building" });
    const blocked = await this.server.saveAll(this.files);
    if (blocked?.conflict === true) {
      this.running = false;
      this.set({ phase: "stopped", blockedBy: blocked.path });
      return;
    }
    // What is typed from here on is not in this build.
    this.set({ stale: this.timer !== undefined });
    const result: Result = blocked === undefined ? await this.ask() : notStarted(blocked.reason);
    this.running = false;
    this.set({
      result,
      phase: this.timer === undefined ? "still" : "waiting",
      ...(result.state === "built"
        ? { made: this.now.made + 1, madeAt: this.time(), fetches: false }
        : {}),
    });
    if (this.due) this.build();
  }

  /** The server builds one manuscript at a time and refuses a second request: it is asked again until the first one ends. */
  private async ask(): Promise<Result> {
    for (;;) {
      try {
        return fromResult(await this.server.request("manuscript.build", { path: this.root }));
      } catch (error) {
        if (refusalOf(error).code !== "conflict") return notStarted(messageOf(error));
        await new Promise<void>((resolve) => this.timers.set(resolve, RETRY_MS));
      }
    }
  }
}

const notStarted = (message: string): Result => ({
  state: "failed",
  cause: "not_started",
  message,
  exit: null,
  errors: [],
  log: "",
  logTruncated: false,
});

const sessions = new WeakMap<OpenDocuments, Map<string, BuildSession>>();
/** The builds of the manuscript `root` of an open project: always the same ones. */
export function sessionOf(files: OpenDocuments, root: string): BuildSession {
  let own = sessions.get(files);
  if (own === undefined) {
    own = new Map();
    sessions.set(files, own);
  }
  let session = own.get(root);
  if (session === undefined) {
    session = new BuildSession(root, files);
    own.set(root, session);
  }
  return session;
}
