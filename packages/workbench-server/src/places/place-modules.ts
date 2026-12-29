/**
 * The modules of a computer (ADR-0108, decision 19): which there are, and whether some of them load together. Lmod and
 * Environment Modules answer to the same words, so both are this. A listing can take many seconds there: who asks keeps it.
 */
import { refusal } from "../errors.js";
import { quoted } from "../far-script.js";
import type { RemoteShell } from "../remote-shell.js";
import { answerOf } from "../ssh-asks.js";

export interface Prepared {
  /** Of the computer, of any work there. */
  readonly before: string;
  /** Loaded in this order. */
  readonly modules: readonly string[];
  /** The lines after them. */
  readonly after: string;
}
export type Tried = { readonly loaded: readonly string[] } | { readonly said: string };
export interface PlaceModules {
  /** Nothing when it has no modules. */
  list(name: string, signal: AbortSignal): Promise<readonly string[] | undefined>;
  attempt(name: string, folder: string, prepared: Prepared, signal: AbortSignal): Promise<Tried>;
}

const NAME = /^[\w.@][\w.+@=~/-]*$/;
export const isModule = (name: string): boolean => NAME.test(name) && !name.endsWith("/");

/** What is run before a line, each part on its own, so that one that fails is not hidden by the next. */
export const partsBefore = ({ before, modules, after }: Prepared): string[] => {
  if (!modules.every(isModule)) throw new Error("not the name of a module");
  return [
    before.replaceAll("\r", ""),
    modules.length === 0 ? "" : `module load ${modules.join(" ")}`,
    after.replaceAll("\r", ""),
  ].filter((part) => part.trim() !== "");
};

/** `module -t avail`: folders end with `:`, a family with `/`, and some have a mark of what they are after their name. */
export const modulesOf = (lines: readonly string[]): string[] => {
  const found = lines.flatMap((line) => {
    const name = line.trim().replace(/\s*(\([\w,]*\)|<[\w,]*>)$/, "");
    return line.trim().endsWith(":") || !isModule(name) ? [] : [name];
  });
  return [...new Set(found)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
};

export function modulesBySsh(shell: RemoteShell): PlaceModules {
  // As in a terminal of there: what a person has set up decides which modules there are.
  const inLogin = (text: string) =>
    `echo @@kinquiria\necho @@modules\nprintf %s ${quoted(text)} | bash -l 2>&1\n`;
  const ask = async (name: string, text: string, signal: AbortSignal) =>
    (await answerOf(shell, name, inLogin(text), signal)).get("modules") ?? [];
  return {
    async list(name, signal) {
      const lines = await ask(
        name,
        "type module > /dev/null 2>&1 || { echo '@none'; exit; }\necho '@list'\nmodule -t avail 2>&1\n",
        signal,
      );
      if (lines.includes("@none")) return undefined;
      const from = lines.indexOf("@list");
      if (from < 0) throw refusal("rejected", "{name} does not answer.", { name });
      return modulesOf(lines.slice(from + 1));
    },
    async attempt(name, folder, prepared, signal) {
      const text = `echo '@begin'
cd ${quoted(folder)} || exit 1
${partsBefore(prepared)
  .map((part) => `{\n${part}\n} || exit 1\n`)
  .join("")}echo '@loaded'
type module > /dev/null 2>&1 && module -t list 2>&1
`;
      const lines = await ask(name, text, signal);
      const begin = lines.indexOf("@begin");
      const end = lines.lastIndexOf("@loaded");
      const said = lines
        .slice(begin + 1, end < 0 ? undefined : end)
        .join("\n")
        .trim();
      // The older of the two says that it could not, and ends as if it had.
      if (end < 0 || /\bERROR:|error has occurred|Unable to locate/i.test(said))
        return { said: said.slice(0, 2000) || "?" };
      return {
        loaded: lines.slice(end + 1).flatMap((line) => {
          const one = line.trim().replace(/\s*\([\w,]*\)$/, "");
          return isModule(one) ? [one] : [];
        }),
      };
    },
  };
}
