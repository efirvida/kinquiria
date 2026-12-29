/**
 * What the agent remembers, for the person to look over: list, correct, delete, and make a note of it (ADR-0024 decision
 * 5). When its store does not answer it says so, and never answers an empty list (decision 6).
 */
import {
  MEMORY_LIMITS,
  type MemoryHit,
  type MemoryOptions,
  openMemory,
  PERSON_MEMORY,
} from "@kinquiria/harness";
import { InvalidParams, MethodError, refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import { noteOrigin, writeNote } from "./notebook-notes.js";

const AGENT = "agent:harness";

export function createMemoryService(options: {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly store?: MemoryOptions;
  /** The names of the project's notes that are in a library: a new note takes none of them. */
  readonly takenNotes?: () => ReadonlySet<string>;
  /** A note was written. */
  readonly noted: (path: string) => Promise<void>;
  readonly changed: () => void;
}) {
  const open = () => openMemory(options.projectDir, options.store);
  const store = () => {
    const memory = open();
    if ("status" in memory) throw new MethodError("not_available", memory.reason);
    return memory;
  };
  const checked = <T extends { readonly status: string }>(answer: T) => {
    if (answer.status !== "ok")
      throw refusal("not_available", "Its memory did not answer. Nothing was changed.");
    return answer as Extract<T, { status: "ok" }>;
  };
  const drawn = (memory: MemoryHit) => ({
    id: memory.id,
    title: memory.title || memory.content.slice(0, MEMORY_LIMITS.titleChars) || String(memory.id),
    text: memory.content,
    // Engram writes "2026-12-24 08:07:02", in UTC, and with nine decimals when it was changed.
    updatedAt: memory.updated.replace(
      /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(\.\d{1,3})?\d*$/,
      "$1T$2$3Z",
    ),
    byYou: memory.type === PERSON_MEMORY,
  });
  return {
    async list(): Promise<Methods["agent.memory.list"]["result"]> {
      const memory = open();
      if ("status" in memory) return { available: "no", reason: "no_project" };
      const answer = await memory.list();
      return answer.status === "ok"
        ? { available: "yes", memories: answer.memories.map(drawn) }
        : { available: "no", reason: answer.missing === true ? "missing" : "not_running" };
    },
    async edit({
      id,
      title,
      text,
    }: Methods["agent.memory.edit"]["params"]): Promise<Methods["agent.memory.edit"]["result"]> {
      if (title.trim() === "" || text.trim() === "")
        throw new InvalidParams("a memory needs its words");
      if (title.trim().length > MEMORY_LIMITS.titleChars)
        throw new InvalidParams(`params.title: ${MEMORY_LIMITS.titleChars} characters at most`);
      if (text.trim().length > MEMORY_LIMITS.contentChars)
        throw new InvalidParams(`params.text: ${MEMORY_LIMITS.contentChars} characters at most`);
      checked(await store().correct(id, { title, content: text }));
      options.changed();
      return { saved: true };
    },
    async delete({
      ids,
    }: Methods["agent.memory.delete"]["params"]): Promise<
      Methods["agent.memory.delete"]["result"]
    > {
      const memory = store();
      let deleted = 0;
      try {
        for (const id of ids) {
          checked(await memory.forget(id));
          deleted += 1;
        }
      } finally {
        if (deleted > 0) options.changed();
      }
      return { deleted };
    },
    async note({
      id,
    }: Methods["agent.memory.note"]["params"]): Promise<Methods["agent.memory.note"]["result"]> {
      const { memory } = checked(await store().get(id));
      const { title, text, byYou } = drawn(memory);
      const origin = noteOrigin(options.projectDir);
      const path = await writeNote(
        options.projectDir,
        {
          title,
          text: text === title ? "" : text,
          tags: [],
          now: options.now(),
          origin: byYou ? origin : { ...origin, actor: { id: AGENT } },
          ...(byYou ? {} : { by: "agent" as const }),
          from: "agent",
        },
        options.takenNotes?.(),
      );
      await options.noted(path);
      return { path, title };
    },
  };
}
