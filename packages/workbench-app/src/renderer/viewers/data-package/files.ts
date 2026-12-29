import type { CrateFile, CrateStep } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";

export type Checked = Methods["crate.check"]["result"]["files"];
/** How a file of the package is now. `web` is not in the folder, `outside` names a place the package may not name. */
export type FileState = Checked[number]["state"] | "web" | "outside" | "checking";
export interface PackageFile extends CrateFile {
  readonly state: FileState;
}

const FIRST: readonly FileState[] = ["changed", "missing", "outside"];
const place = ({ state }: PackageFile) =>
  FIRST.includes(state) ? FIRST.indexOf(state) : FIRST.length;

/** The files with how each one is, the ones to look at first and the others in the order of the package. */
export function filesWith(
  files: readonly CrateFile[],
  checked: Checked | undefined,
): PackageFile[] {
  const states = checked && new Map(checked.map(({ path, state }) => [path, state]));
  return files
    .map((file): PackageFile => ({ ...file, state: stateOf(file, states) }))
    .sort((a, b) => place(a) - place(b));
}

const stateOf = (
  file: CrateFile,
  states: ReadonlyMap<string, FileState> | undefined,
): FileState => {
  if (file.outside) return "outside";
  if (file.path === undefined) return "web";
  return states === undefined ? "checking" : (states.get(file.path) ?? "unknown");
};

export const countIn = (files: readonly PackageFile[], state: FileState): number =>
  files.filter((file) => file.state === state).length;

const namesOf = (parts: CrateStep["from"]): string => parts.map(({ name }) => name).join(", ");
/** The three parts of a step, as text; an empty one is what the package does not say. */
export const stepNames = ({ results, programs, from }: CrateStep) => ({
  results: namesOf(results),
  programs: namesOf(programs),
  from: namesOf(from),
});
