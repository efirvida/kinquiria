/**
 * What the agent remembers, for the person to look over: list, correct, delete, and make a note of it (ADR-0024 decision
 * 5). When its store does not answer it says so, and never answers an empty list (decision 6).
 */
import {
  CONVERSATION_MEMORY,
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
  // Engram writes "2026-12-24 08:07:02", in UTC, and with nine decimals when it was changed.
  const dated = (at: string) =>
    at.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(\.\d{1,3})?\d*$/, "$1T$2$3Z");
  const titled = ({ id, title, content }: MemoryHit) =>
    title || content.slice(0, MEMORY_LIMITS.titleChars) || String(id);
  const drawn = (memory: MemoryHit) => ({
    id: memory.id,
    title: titled(memory),
    text: memory.content,
    updatedAt: dated(memory.updated),
    byYou: memory.type === PERSON_MEMORY,
    ofSession: memory.type === CONVERSATION_MEMORY,
  });
  const fits = (title: string, text: string) => {
    if (title.trim().length > MEMORY_LIMITS.titleChars)
      throw new InvalidParams(`params.title: ${MEMORY_LIMITS.titleChars} characters at most`);
    if (text.trim().length > MEMORY_LIMITS.contentChars)
      throw new InvalidParams(`params.text: ${MEMORY_LIMITS.contentChars} characters at most`);
  };
  return {
    async list(): Promise<Methods["agent.memory.list"]["result"]> {
      const memory = open();
      if ("status" in memory) return { available: "no", reason: "no_project" };
      const answer = await memory.list();
      if (answer.status !== "ok")
        return { available: "no", reason: answer.missing === true ? "missing" : "not_running" };
      const titles = new Map(answer.memories.map((one) => [one.id, titled(one)]));
      return {
        available: "yes",
        memories: answer.memories.map((one) => {
          const by = one.replacedBy === undefined ? undefined : titles.get(one.replacedBy);
          return { ...drawn(one), ...(by === undefined ? {} : { replacedBy: by }) };
        }),
      };
    },
    async add({
      title,
      text,
    }: Methods["agent.memory.add"]["params"]): Promise<Methods["agent.memory.add"]["result"]> {
      if (title.trim() === "") throw new InvalidParams("a memory needs its words");
      fits(title, text);
      const { id } = checked(await store().tell({ title, content: text }));
      options.changed();
      return { id };
    },
    async versions({
      id,
    }: Methods["agent.memory.versions"]["params"]): Promise<
      Methods["agent.memory.versions"]["result"]
    > {
      const { versions } = checked(await store().versions(id));
      return {
        versions: versions.map(({ title, content, at }) => ({
          title,
          text: content,
          until: dated(at),
        })),
      };
    },
    async edit({
      id,
      title,
      text,
    }: Methods["agent.memory.edit"]["params"]): Promise<Methods["agent.memory.edit"]["result"]> {
      if (title.trim() === "" || text.trim() === "")
        throw new InvalidParams("a memory needs its words");
      fits(title, text);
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
