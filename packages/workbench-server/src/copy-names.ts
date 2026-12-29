/** The names that a copy beside a file can have, the first that is free: `name-copy.ext`, `name-copy-2.ext`. */
export function* copyNames(name: string): Generator<string> {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 1; n <= 999; n++) yield `${stem}-copy${n === 1 ? "" : `-${n}`}${ext}`;
}
