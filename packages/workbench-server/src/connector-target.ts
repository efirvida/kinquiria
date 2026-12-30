/** What a person writes to say where a connector is: the command of a program, or an address (ADR-0116). */
import { refusal } from "./errors.js";
import { onThisComputer } from "./providers.js";

export type ConnectorTarget =
  | { readonly where: "web"; readonly url: URL }
  | { readonly where: "here"; readonly command: string; readonly args: readonly string[] };

/** The words of a command, as a shell would part them; nothing else of a shell is understood. */
function words(line: string): string[] {
  const found: string[] = [];
  const word = /\s*((?:"(?:\\["\\]|[^"])*"|'[^']*'|[^\s"'])+)/gy;
  let at = 0;
  for (let next = word.exec(line); next !== null; next = word.exec(line)) {
    at = word.lastIndex;
    found.push(
      (next[1] ?? "").replace(/"((?:\\["\\]|[^"])*)"|'([^']*)'/g, (_, double, single) =>
        double === undefined ? single : double.replace(/\\(["\\])/g, "$1"),
      ),
    );
  }
  if (line.slice(at).trim() !== "")
    throw refusal("rejected", "The command has a quote that does not end.");
  return found;
}

export function targetOf(text: string): ConnectorTarget {
  const said = text.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(said)) {
    if (!URL.canParse(said)) throw refusal("rejected", "That address cannot be read.");
    const url = new URL(said);
    if (url.username !== "" || url.password !== "")
      throw refusal("rejected", "Write the key in its own field, not in the address.");
    if (url.protocol !== "https:" && !(url.protocol === "http:" && onThisComputer(said)))
      throw refusal("rejected", "The address has to begin with https://.");
    return { where: "web", url };
  }
  const [command, ...args] = words(said);
  if (command === undefined || command === "")
    throw refusal("rejected", "Write the command of the program, or its address.");
  return { where: "here", command, args };
}

/** `NAME=value`, one in each line. */
export function variablesOf(text: string): Record<string, string> {
  const lines = text.split("\n").map((line) => line.trim());
  return Object.fromEntries(
    lines
      .filter((line) => line !== "")
      .map((line) => {
        const parts = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
        if (parts === null)
          throw refusal("rejected", "Write each variable as NAME=value, one in each line.");
        return [parts[1], parts[2]] as [string, string];
      }),
  );
}
