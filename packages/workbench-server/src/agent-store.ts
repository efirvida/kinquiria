/**
 * Conversations kept on disk, one JSON file per session under `<project>/.workbench/sessions/`, so
 * a closed app does not lose them. Only what the person saw is kept: the title, the state and the
 * trace items. The agent's own working memory is not, so a restored session starts a new agent run
 * (see `agent.ts`, which hands it the conversation so far).
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentItem, AgentSession } from "./methods.js";

export interface StoredSession {
  readonly id: string;
  readonly kind: AgentSession["kind"];
  readonly title: string;
  readonly createdAt: string;
  readonly state: AgentSession["state"];
  readonly message?: string;
  readonly counter: number;
  /** Pi's own session file for this conversation. */
  readonly piSession?: string;
  readonly items: readonly AgentItem[];
}

const SAFE_ID = /^s\d+$/;

export function saveSession(directory: string, session: StoredSession): void {
  if (!SAFE_ID.test(session.id)) return;
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${session.id}.json`);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(session)}\n`);
  renameSync(temp, path);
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
