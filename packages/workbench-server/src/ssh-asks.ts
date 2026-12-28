/** What is the same for every computer that is reached by the `ssh` of this one (ADR-0087): asking, and the files. */
import { refusal } from "./errors.js";
import type { FarPlace } from "./far-place.js";
import { discardScript, filesOf, folderScript, partsOf, quoted, stageOf } from "./far-script.js";
import { isHost, lastWords, type RemoteAnswer, type RemoteShell } from "./remote-shell.js";

export type Parts = ReadonlyMap<string, readonly string[]>;

/** Runs a text there and answers its parts, or says what `ssh` said. */
export async function answerOf(
  shell: RemoteShell,
  name: string,
  script: string,
  signal: AbortSignal,
): Promise<Parts> {
  if (!isHost(name))
    throw refusal("rejected", "Write only what goes after ssh: a name, or user@computer.");
  let answer: RemoteAnswer;
  try {
    answer = await shell.run(name, script, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw refusal("rejected", "This computer has no ssh. Install OpenSSH and try again.");
    throw refusal("rejected", "{name} does not answer.", { name });
  }
  const parts = partsOf(answer.out);
  if (parts === undefined || answer.code === 255) {
    const said = lastWords(answer);
    throw said === ""
      ? refusal("rejected", "{name} does not answer.", { name })
      : refusal("rejected", "ssh says: {said}", { said });
  }
  return parts;
}

/** What the folders of the jobs say, of an answer with `foldersPart` and `usedPart`. */
export function foldersOf(parts: Parts) {
  const kilobytes = Number(parts.get("used")?.[0]);
  return {
    stage: (id: string) => stageOf(parts.get(`stage ${id}`)),
    printed: (id: string) => (parts.get(`printed ${id}`) ?? []).join("\n").replace(/\n$/, ""),
    files: (id: string) => filesOf(parts.get(`files ${id}`)),
    ...(kilobytes > 0 ? { bytes: kilobytes * 1024 } : {}),
  };
}

export const filesBySsh = (
  shell: RemoteShell,
): Pick<FarPlace, "mostSentBytes" | "makeFolder" | "bring" | "discard"> => ({
  mostSentBytes: 2 * 1024 ** 3,
  makeFolder: async (name, folder, signal) =>
    (await answerOf(shell, name, folderScript(folder), signal)).get("folder")?.[0] === "yes",
  discard: async (name, id, folder, signal) =>
    (await answerOf(shell, name, discardScript(id, folder), signal)).get("folder")?.[0] === "gone",
  async bring(name, _job, folder, paths, into, signal) {
    const answer = await shell.bring(
      name,
      `cd ${quoted(folder)}/work && tar -cf - -- ${paths.map((path) => quoted(`./${path}`)).join(" ")}`,
      into,
      signal,
    );
    return answer.code === 0 ? undefined : lastWords(answer) || "?";
  },
});
