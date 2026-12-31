import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where a file for the person is put when they have not said: their folder of documents, by the name it has on this computer, or their home. */
export async function documentsFolder(
  home: string = homedir(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  // On Linux its name is in the person's language (`Documentos`), and this file says it.
  const names = await readFile(
    join(env.XDG_CONFIG_HOME || join(home, ".config"), "user-dirs.dirs"),
    "utf8",
  ).catch(() => "");
  const said = /^\s*XDG_DOCUMENTS_DIR="(.+)"\s*$/m
    .exec(names)?.[1]
    ?.replace(/^\$HOME(?=\/|$)/, home);
  for (const folder of [said, join(home, "Documents")])
    if (folder !== undefined && (await stat(folder).catch(() => undefined))?.isDirectory())
      return folder;
  return home;
}
