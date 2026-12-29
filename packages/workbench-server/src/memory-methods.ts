/** What the agent remembers of the project, as the person sees and corrects it (ADR-0024 decisions 5 and 6). Browser-safe. */
import { TASK_STATES } from "./common-schemas.js";
import { array, bool, int, lit, nonEmpty, object, oneOf, str, variants } from "./schema.js";

export const MEMORY_METHODS = {
  // The newest first. `missing`: its program, Engram, is not on this computer; `not_running`: it does not answer;
  // `no_project`: the project has no identity yet.
  "agent.memory.list": {
    params: object({}),
    result: variants("available", {
      yes: object({
        memories: array(
          object(
            {
              id: int(),
              title: nonEmpty(),
              text: str(),
              updatedAt: str(),
              // The person wrote these words: the agent never changes them.
              byYou: bool(),
              // What a whole session came to, as the agent wrote it.
              ofSession: bool(),
            },
            // The title of the later one that took its place: it does not hold any more.
            { replacedBy: nonEmpty() },
          ),
        ),
      }),
      no: object({ reason: oneOf(["missing", "not_running", "no_project"] as const) }),
    }),
  },
  // Words of the person: every session begins with them.
  "agent.memory.add": {
    params: object({ title: nonEmpty(), text: str() }),
    result: object({ id: int() }),
  },
  // How it was before each of its changes, the last one first.
  "agent.memory.versions": {
    params: object({ id: int() }),
    result: object({ versions: array(object({ title: str(), text: str(), until: str() })) }),
  },
  // The person's own words from now on.
  "agent.memory.edit": {
    params: object({ id: int(), title: nonEmpty(), text: str() }),
    result: object({ saved: lit(true) }),
  },
  // For good. No agent's tool reaches it.
  "agent.memory.delete": {
    params: object({ ids: array(int()) }),
    result: object({ deleted: int() }),
  },
  // A note with the same words; whose words they are stays with it.
  "agent.memory.note": {
    params: object({ id: int() }),
    result: object({ path: nonEmpty(), title: nonEmpty() }),
  },
  // The program that keeps it: fetched with the person's yes. Whether it is here is in `startup.readiness`.
  "memory.engram.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "memory.engram.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  // Removes the program. What the agent remembers stays in the application's folder.
  "memory.engram.remove": { params: object({}), result: object({}) },
} as const;
