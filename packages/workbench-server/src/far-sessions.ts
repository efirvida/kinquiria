/**
 * The kernel of an environment that is on another computer (ADR-0108): it is sent there as a job is, with the lines and the
 * environment that it needs, and goes on alone. What is started is written down, so that it can be given back whatever
 * happens here.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createFarLink } from "./far-link.js";
import type { FarPlace, Parcel, PlaceJob } from "./far-place.js";
import { nameThere, OPENED } from "./far-script.js";
import { type KernelLink, kernelHostPath, kernelWorkerPath } from "./kernel.js";

/** What a session asks of its computer. */
export interface FarSession {
  readonly computer: string;
  readonly place: FarPlace;
  /** The folder of the application there. */
  readonly folder: string;
  /** The folder that the code runs in, there. */
  readonly work: string;
  readonly queue: string;
  readonly maxSeconds: number;
  readonly cores: number;
  readonly memoryGb: number;
  readonly gpus: number;
  /** The lines that load what it needs. */
  readonly before: string;
  /** The packed environment that is there for it. */
  readonly lock?: string;
  readonly idleSeconds: number;
  /** The kernel of the environment, when it is not the one of its Python. */
  readonly kernelName?: string;
}

/** The number of one that may have got there; nothing when nobody there knows it. */
export async function numberThere(
  place: FarPlace,
  computer: string,
  one: { readonly job: PlaceJob; readonly folder: string },
  now: Date,
  signal: AbortSignal,
): Promise<string | undefined> {
  const found = await place.ask(computer, [one], now, undefined, signal);
  const name = nameThere(one.job.id);
  return found.numberOf.get(name) ?? found.jobs.find((job) => job.name === name)?.number;
}

export function startFarSession(
  session: FarSession,
  options: {
    /** Where what is sent is put together. */
    readonly ownDir: string;
    readonly now: () => Date;
    onChange?(): void;
    /** It goes there, and then it is there with this number (before, with none): whoever knows it can give it back. */
    onTaken?(taken: {
      readonly computer: string;
      readonly job: PlaceJob;
      readonly number: string;
      readonly folder: string;
    }): void;
    /** It was given back. */
    onGiven?(job: string): void;
    /** For the tests. */
    readonly pausesMs?: readonly number[];
  },
): KernelLink {
  const { computer, place, before, queue, maxSeconds, cores, memoryGb, gpus, lock } = session;
  const id = `J-${randomUUID().slice(0, 8)}`;
  const folder = `${session.folder}/${id}`;
  if (place.session === undefined) throw new Error("no sessions there");
  const there = place.session;
  const job: PlaceJob = {
    id,
    computer,
    path: basename(kernelHostPath()),
    name: nameThere(id),
    state: "sending",
    at: options.now().toISOString(),
    queue,
    maxSeconds,
    cores,
    memoryGb,
    gpus,
    before,
    sent: [],
    files: [],
    brought: [],
  };
  /** Its number there, once it is known; nothing when it did not get there. */
  let delivered: Promise<string | undefined> = Promise.resolve(undefined);

  let refused = false;

  async function deliver(signal: AbortSignal): Promise<string> {
    mkdirSync(options.ownDir, { recursive: true });
    const own = mkdtempSync(join(options.ownDir, "session-"));
    try {
      const parcel: Parcel = {
        job,
        folder,
        packs: [kernelHostPath(), kernelWorkerPath()].map((path) => ({
          from: dirname(path),
          files: [basename(path)],
        })),
        own,
        file: basename(kernelHostPath()),
        args: [
          "host",
          `/tmp/${nameThere(id)}`,
          String(session.idleSeconds),
          session.work,
          `${folder}/${OPENED}`,
          "--",
          ...["-I", "-B", "-u", `${folder}/work/${basename(kernelWorkerPath())}`],
          ...(session.kernelName === undefined ? [] : ["--kernel", session.kernelName]),
        ],
        runsIn: "",
        ...(lock === undefined ? {} : { environment: { id, folder: session.folder, lock } }),
      };
      const answer = await place.deliver(computer, parcel, signal);
      if (answer !== undefined && "refused" in answer) {
        refused = true;
        throw new Error(answer.refused);
      }
      if (answer !== undefined) return answer.number;
      // The connection fell in between: it is there if the queue knows its name, and is never sent twice.
      const number = await numberThere(place, computer, { job, folder }, options.now(), signal);
      if (number === undefined) throw new Error(`${computer} does not answer`);
      return number;
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  }

  let number = "";
  return createFarLink({
    async start(signal, waits) {
      // What is on its way is not cut in the middle: it would be there with nobody that knows it.
      options.onTaken?.({ computer, job, number: "", folder });
      const sending = deliver(AbortSignal.timeout(180_000));
      delivered = sending.catch(() => undefined);
      number = await sending;
      options.onTaken?.({ computer, job, number, folder });
      // It is there; the reason of a wait comes later.
      waits("");
      // The first question is short, so that the reason is known soon.
      for (let seconds = 2; ; seconds = 20) {
        signal.throwIfAborted();
        const found = await there.look(computer, id, number, folder, seconds, signal);
        if (found.state === "open") return;
        if (found.state === "ended") throw new Error(found.said || "it ended before it began");
        waits(found.why);
      }
    },
    attach: (signal) => there.join(computer, number, folder, signal),
    async stop() {
      const sent = await delivered;
      const signal = AbortSignal.timeout(120_000);
      const mine =
        sent ??
        (refused
          ? undefined
          : await numberThere(place, computer, { job, folder }, options.now(), signal));
      if (mine !== undefined) await place.stop(computer, job, mine, folder, signal);
      await place.discard?.(computer, id, folder, signal);
      options.onGiven?.(id);
    },
    ...(options.onChange === undefined ? {} : { onChange: options.onChange }),
    ...(options.pausesMs === undefined ? {} : { pausesMs: options.pausesMs }),
  });
}
