/**
 * Conversations kept on disk, one JSON file per session under `<project>/.kinquiria/sessions/`, so
 * a closed app does not lose them. Only what the person saw is kept: the title, the state and the
 * trace items. The agent's own working memory is not, so a restored session starts a new agent run
 * (see `agent.ts`, which hands it the conversation so far).
 */

import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { writeWhole } from "@kinquiria/core/write-file";
import type { GroundedHit } from "@kinquiria/harness";
import type { AgentItem, AgentSession, Methods } from "./methods.js";
import type { ReadItem } from "./origins.js";

/** How the session stood when a message of the person was sent: what another way from there goes on with. */
export interface Place {
  /** The end of the agent's own file then (`PiDriver.sessionPlace`); absent before the first message. */
  readonly at?: string;
  /** How many of each it had. */
  readonly read: number;
  readonly asked: number;
  readonly used: number;
  readonly hits: number;
  /** What the message was about, told to the agent only, and what it named. */
  readonly about?: string;
  readonly mentions?: Methods["agent.prompt"]["params"]["mentions"];
}

export interface StoredSession {
  readonly id: string;
  readonly kind: AgentSession["kind"];
  readonly title: string;
  readonly createdAt: string;
  readonly state: AgentSession["state"];
  readonly message?: string;
  readonly counter: number;
  /** The program whose agent worked in it (ADR-0083): its own conversation is there. */
  readonly outside?: string;
  /** Pi's own session file for this conversation. */
  readonly piSession?: string;
  readonly items: readonly AgentItem[];
  /** By the id of each message of the person; those of before 2026-12-29 have none. */
  readonly places?: Readonly<Record<string, Place>>;
  /** A grounded session (ADR-0029): the libraries and notes it answers from. */
  readonly grounded?: { readonly libraries: readonly string[]; readonly notes: boolean };
  /** The last handle number given out in a grounded session; a reopened session goes on from it. */
  readonly handleCounter?: number;
  /** Every hit the session's searches returned, so a handle written later still resolves. */
  readonly registry?: readonly GroundedHit[];
  /** What the agent read, and the databases it asked (origins.ts). */
  readonly read?: readonly ReadItem[];
  readonly asked?: readonly string[];
  /** The model and the thinking the person chose for this session, and the models that worked in it. */
  readonly model?: AgentSession["model"];
  readonly thinking?: AgentSession["thinking"];
  readonly used?: Methods["agent.session.about"]["result"]["models"];
}

const SAFE_ID = /^s\d+$/;

export function saveSession(directory: string, session: StoredSession): void {
  if (!SAFE_ID.test(session.id)) return;
  writeWhole(join(directory, `${session.id}.json`), `${JSON.stringify(session)}\n`);
}

/** Takes a conversation away: what was kept of it here, its log, and the agent's own file of it. */
export function deleteSession(directory: string, id: string, piFile?: string): void {
  if (!SAFE_ID.test(id)) return;
  for (const name of [`${id}.json`, `${id}.log.jsonl`])
    rmSync(join(directory, name), { force: true });
  // Only a file inside our own folder: the path was read back from disk.
  if (piFile !== undefined && dirname(resolve(piFile)) === resolve(directory, "pi"))
    rmSync(piFile, { force: true });
}

/** Every readable session, oldest first. A damaged file is skipped, never fatal. */
export function loadSessions(directory: string): StoredSession[] {
  let names: string[];
  try {
    names = readdirSync(directory).filter((name) => /^s\d+\.json$/.test(name));
  } catch {
    return [];
  }
  const sessions: StoredSession[] = [];
  for (const name of names) {
    try {
      const value = JSON.parse(readFileSync(join(directory, name), "utf8")) as StoredSession;
      if (
        SAFE_ID.test(value.id) &&
        Array.isArray(value.items) &&
        typeof value.title === "string" &&
        typeof value.createdAt === "string"
      )
        sessions.push(value);
    } catch {
      // a half-written or foreign file is not a session
    }
  }
  return sessions.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

/**
 * The exact calls of a grounded session (tool name, input, result) go here and nowhere else: the transcript
 * speaks in work, not in tool identifiers (ADR-0029 decision 11). One JSON object per line, beside the session.
 */
export function appendSessionLog(directory: string, sessionId: string, entry: unknown): void {
  if (!SAFE_ID.test(sessionId)) return;
  mkdirSync(directory, { recursive: true });
  appendFileSync(join(directory, `${sessionId}.log.jsonl`), `${JSON.stringify(entry)}\n`);
}
