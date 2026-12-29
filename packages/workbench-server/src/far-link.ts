/**
 * The kernel's worker when it is on another computer (ADR-0108 decision 4). A program of ours, `kernel_host.py`, keeps it
 * there with nobody connected; this attaches to it, and attaches again when the connection falls. Both sides count the
 * lines that they got, so what was lost on the way is sent again and nothing is done twice.
 */
import { EventEmitter } from "node:events";
import { PassThrough, type Readable, type Writable } from "node:stream";
import { MethodError } from "./errors.js";
import type { KernelLink } from "./kernel.js";
import type { RemoteAnswer } from "./remote-shell.js";

/** What `attach` ends with when there is nothing there to join. */
const NOTHING_THERE = 3;
/** How long it waits before it tries again, each time a little more. */
const PAUSES_MS = [500, 1000, 2000, 5000, 10_000, 30_000];
/** What was started takes this long at most to open, once it has where to run. */
const OPENS_IN_MS = 90_000;
const SAY_AFTER_LINES = 50;
const SAY_AFTER_MS = 2000;

export interface Joined {
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly ended: Promise<RemoteAnswer>;
}

export interface FarLinkOptions {
  /** Starts the host there; resolves when it can be joined. `waits` says for what it waits. */
  start(signal: AbortSignal, waits: (forWhat: string | undefined) => void): Promise<void>;
  /** Joins it: the pipes of `kernel_host.py attach`. */
  attach(signal: AbortSignal): Promise<Joined>;
  /** Gives back what was started, also when it never began or has already ended. */
  stop(): Promise<void>;
  /** It answers again, or does not any more, or waits for something else. */
  onChange?(): void;
  /** For the tests. */
  readonly pausesMs?: readonly number[];
}

export function createFarLink(options: FarLinkOptions): KernelLink {
  const events = new EventEmitter();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const over = new AbortController();
  const pauses = options.pausesMs ?? PAUSES_MS;
  /** The lines that the host has not said that it has, and the number of the first of them. */
  const sent: string[] = [];
  let first = 0;
  let received = 0;
  let told = 0;
  let joined: Writable | undefined;
  let awaySince: string | undefined;
  let waitsFor: string | undefined;
  let failures = 0;
  /** Until when there may be nothing there yet; nothing once it answered. */
  let opensBy: number | undefined;
  let ended = false;
  let telling: NodeJS.Timeout | undefined;

  const changed = () => options.onChange?.();
  const finish = (code: number | null, said = "") => {
    if (ended) return;
    ended = true;
    clearTimeout(telling);
    if (said !== "") stderr.write(said);
    stdout.end();
    stderr.end();
    awaySince = undefined;
    over.abort();
    // What it had there is given back, also when it ended by itself.
    void options.stop().catch(() => undefined);
    events.emit("exit", code, null);
  };
  const tell = () => {
    clearTimeout(telling);
    telling = undefined;
    if (joined === undefined || told === received) return;
    told = received;
    joined.write(`{"have":${received}}\n`);
  };
  const have = (count: number) => {
    sent.splice(0, count - first);
    first = Math.max(first, count);
  };

  /** One line of the host; false when it was the last. */
  function take(line: string): boolean {
    received += 1;
    if (line.startsWith('{"gone"')) {
      const { gone, errors } = JSON.parse(line) as { gone: number; errors?: string };
      tell();
      finish(gone, errors);
      return false;
    }
    stdout.write(`${line}\n`);
    if (received - told >= SAY_AFTER_LINES) tell();
    else telling ??= setTimeout(tell, SAY_AFTER_MS).unref();
    return true;
  }

  function join(): void {
    options.attach(over.signal).then(
      (there) => {
        if (!ended) talk(there);
      },
      (error: unknown) => {
        // The computer itself is not there any more: nothing is waited for.
        if (error instanceof MethodError && error.code === "machine_ended")
          finish(null, error.message);
        else left(255);
      },
    );
  }
  /** The connection fell, or there was none: it is tried again. */
  function left(code: number | null, said = ""): void {
    if (ended) return;
    if (code === NOTHING_THERE && (opensBy === undefined || Date.now() > opensBy)) {
      finish(null, said || "the session there has ended");
      return;
    }
    if (code !== NOTHING_THERE && awaySince === undefined) {
      awaySince = new Date().toISOString();
      changed();
    }
    const pause = pauses[Math.min(failures, pauses.length - 1)] ?? 1000;
    failures += 1;
    setTimeout(() => !ended && join(), pause).unref();
  }

  function talk(there: Joined): void {
    let rest = "";
    let greeted = false;
    there.stdin.on("error", () => undefined);
    there.stdin.write(`{"have":${received}}\n`);
    there.stdout.setEncoding("utf8");
    there.stdout.on("data", (chunk: string) => {
      rest += chunk;
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (ended) return;
        if (greeted) {
          if (!take(line)) return;
          continue;
        }
        // A centre may greet first.
        if (!line.startsWith('{"have"')) continue;
        const { have: got, from } = JSON.parse(line) as { have: number; from: number };
        greeted = true;
        failures = 0;
        opensBy = undefined;
        received = from;
        told = from;
        have(got);
        joined = there.stdin;
        for (const waiting of sent) joined.write(waiting);
        awaySince = undefined;
        changed();
      }
    });
    const over = (code: number | null, said = "") => {
      if (joined === there.stdin) joined = undefined;
      left(code, said);
    };
    there.ended.then(
      ({ code, err }) => over(code, err),
      () => over(255),
    );
  }

  options
    .start(over.signal, (forWhat) => {
      waitsFor = forWhat;
      changed();
    })
    .then(
      () => {
        waitsFor = undefined;
        opensBy = Date.now() + OPENS_IN_MS;
        if (!ended) join();
      },
      (error: unknown) => {
        waitsFor = undefined;
        if (!ended) finish(1, error instanceof Error ? error.message : String(error));
      },
    );

  return {
    stdin: {
      write(text) {
        if (ended) return;
        sent.push(text);
        joined?.write(text);
      },
    },
    stdout,
    stderr,
    once: (event: "exit" | "error", then: (...args: never[]) => void) =>
      events.once(event, then as (...args: unknown[]) => void),
    end: () => finish(0),
    far: {
      get awaySince() {
        return awaySince;
      },
      get waitsFor() {
        return waitsFor;
      },
    },
  };
}
