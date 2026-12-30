/**
 * A manuscript at a glance, for the agent: its parts in order with their places, and what does not add up in it. It is what
 * a person sees in the outline and after a build, without a build and without reading the text whole.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { maskHidden, scanLabels } from "@kinquiria/formats";
import type { ManuscriptOverview } from "@kinquiria/harness";
import type { Methods } from "./protocol.js";

const at = ({ file, line }: { readonly file: string; readonly line: number }) => `${file}:${line}`;
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
/** The same thing in several places is said once, with all of them. */
const byName = (uses: readonly { readonly name: string; readonly at: string }[]) => {
  const places = new Map<string, string[]>();
  for (const use of uses) places.set(use.name, [...(places.get(use.name) ?? []), use.at]);
  return [...places].map(([name, where]) => ({ name, at: where }));
};

export async function manuscriptOverview(options: {
  readonly projectDir: string;
  readonly structure: Methods["manuscript.structure"]["result"];
  readonly lacks: Methods["manuscript.lacks"]["result"];
  /** Those of these keys that no library and no bibliography of the manuscript has. */
  unknown(keys: readonly string[]): Promise<readonly string[]>;
}): Promise<ManuscriptOverview> {
  const { structure, lacks } = options;
  const { root, language, files, outline, floats, uses, labels } = structure;
  const texts = await Promise.all(
    files.map(async (file) => ({
      file,
      text: await readFile(join(options.projectDir, file), "utf8").catch(() => ""),
    })),
  );
  const cited = uses.flatMap((use) =>
    use.macro === "cite" && use.argument !== "" && !use.argument.includes("#")
      ? [{ name: use.argument, at: at(use) }]
      : [],
  );
  const unknown = new Set(await options.unknown([...new Set(cited.map(({ name }) => name))]));
  // A listing has its label among its options, and another document may have those that are not here.
  const elsewhere = new Set<string>();
  const given = new Set<string>();
  let others = false;
  /** A command of the person that writes a label from what it is given. */
  let ownLabels = false;
  /** One that refers to a label by a part of its name: `\eqref{a}` for `eq:a`. */
  let ownRefs = false;
  for (const { text } of texts) {
    const visible = maskHidden(text);
    others ||= /\\externaldocument\b/.test(visible);
    // The options of a listing are hidden with its text.
    for (const [, name = ""] of text.matchAll(/\blabel\s*=\s*\{?([^,\]{}\s]+)/g))
      elsewhere.add(name);
    ownRefs ||=
      /\\(?:re)?newcommand\*?\s*\{?\s*\\(?:eq|page|auto|name|v|[cC])?ref(?![A-Za-z])/.test(visible);
    ownLabels ||= /\\label\s*\{[^{}]*#/.test(visible);
  }
  if (ownLabels)
    for (const { text } of texts) {
      const visible = maskHidden(text).split("");
      for (const { from, to } of scanLabels(text).refs) visible.fill(" ", from, to);
      for (const [, name = ""] of visible.join("").matchAll(/\{([^{}\\]+)\}/g))
        given.add(name.trim());
    }
  const named = new Set(labels.map(({ name }) => name));
  if (ownRefs) for (const name of [...named]) named.add(name.slice(name.indexOf(":") + 1));
  const lost = others
    ? []
    : texts.flatMap(({ file, text }) =>
        scanLabels(text).refs.flatMap(({ name, line }) =>
          named.has(name) ||
          elsewhere.has(name) ||
          given.has(name) ||
          given.has(name.slice(name.indexOf(":") + 1)) ||
          /[#\\]/.test(name)
            ? []
            : [{ name, at: at({ file, line }) }],
        ),
      );
  return {
    main: root,
    ...(language === undefined ? {} : { language }),
    files,
    sections: outline.map(
      (one) =>
        `${"  ".repeat(Math.max(0, one.level))}${one.number === undefined ? "" : `${one.number} `}${flat(one.title)} (${at(one)})`,
    ),
    floats: floats.map(
      (one) =>
        `${one.kind}${one.number === undefined ? "" : ` ${one.number}`}: ${flat(one.caption ?? "no caption")} (${at(one)})`,
    ),
    notChecked: [
      ...(others ? ["referencesWithoutLabel: it uses labels of another document"] : []),
      ...(lacks.unasked ? ["packagesNotInstalled: no LaTeX was found on this computer"] : []),
      ...(lacks.unasked || lacks.files.length > 0
        ? ["commandsWithoutPackage: it is known when all its packages are installed"]
        : []),
    ],
    citations: new Set(cited.map(({ name }) => name)).size,
    problems: {
      citationsWithoutEntry: byName(cited.filter(({ name }) => unknown.has(name))),
      referencesWithoutLabel: byName(lost),
      labelsWrittenTwice: byName(labels.map((one) => ({ name: one.name, at: at(one) }))).filter(
        ({ at: places }) => places.length > 1,
      ),
      packagesNotInstalled: lacks.files.map(({ file }) => file),
      commandsWithoutPackage: lacks.notLoaded.map((one) => ({
        name: one.name,
        package: one.package,
        at: at({ file: one.path, line: one.line }),
      })),
    },
  };
}
