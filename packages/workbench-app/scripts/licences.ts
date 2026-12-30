/**
 * The licences of what the application carries inside (ADR-0069): the packages the window was built from and those the server
 * loads, each with the text it comes with. They ask that their notices travel with every copy, and a bundled package leaves
 * its own behind, so the list is a piece of the interface that is read when a person opens it (Settings, About).
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import type { Plugin } from "vite";
import type { Components } from "../src/renderer/views/settings/components.ts";

interface Package {
  readonly name: string;
  readonly version?: string;
  readonly private?: boolean;
  readonly license?: string | { readonly type?: string };
  readonly licenses?: readonly { readonly type?: string }[];
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}
const packageIn = (folder: string): Package | undefined => {
  const file = join(folder, "package.json");
  if (!existsSync(file)) return undefined;
  const read = JSON.parse(readFileSync(file, "utf8")) as Partial<Package>;
  return typeof read.name === "string" ? (read as Package) : undefined;
};

/** Where a package finds another: in the `node_modules` beside it or in one over it. */
function found(from: string, name: string): string | undefined {
  for (let at = from; ; at = dirname(at)) {
    const folder = join(at, "node_modules", name);
    if (existsSync(folder)) return realpathSync(folder);
    if (dirname(at) === at) return undefined;
  }
}

/** The folders of a package and of all it needs; one that is not on this system is not in its copy either. */
export function withDependencies(root: string, all = new Set<string>()): Set<string> {
  const read = packageIn(root);
  if (read === undefined || all.has(root)) return all;
  all.add(root);
  for (const name of Object.keys({ ...read.dependencies, ...read.optionalDependencies })) {
    const folder = found(root, name);
    if (folder !== undefined) withDependencies(folder, all);
  }
  return all;
}

/** The folder of the package a module of the bundle comes from. */
export function packageOf(module: string): string | undefined {
  const path = (module.replace(/^\0/, "").split("?")[0] ?? "").split("/").join(sep);
  const inside = `${sep}node_modules${sep}`;
  const at = path.lastIndexOf(inside);
  if (at < 0) return undefined;
  const [first = "", second = ""] = path.slice(at + inside.length).split(sep);
  return path.slice(0, at + inside.length) + (first.startsWith("@") ? join(first, second) : first);
}

const NOTICE = /^(?:licen[cs]e|copying|notice|unlicense)(?:[-.][\w.-]+)?$/i;
const textOf = (folder: string): string =>
  readdirSync(folder, { withFileTypes: true })
    .filter((file) => file.isFile() && NOTICE.test(file.name))
    .map((file) => readFileSync(join(folder, file.name), "utf8").trim())
    .join("\n\n");

/** What a package with no notice of its own says about its licence in its README, which is where some name their authors. */
function saidInReadme(folder: string): string {
  const name = readdirSync(folder).find((file) => /^readme(?:\.md)?$/i.test(file));
  if (name === undefined) return "";
  const lines = readFileSync(join(folder, name), "utf8").split("\n");
  const from = lines.findIndex((line) => /^#+\s.*licen[cs]/i.test(line));
  if (from < 0) return "";
  const level = /^#+/.exec(lines[from] ?? "")?.[0].length ?? 1;
  const length = lines
    .slice(from + 1)
    .findIndex((line) => new RegExp(`^#{1,${level}}\\s`).test(line));
  return lines
    .slice(from, length < 0 ? undefined : from + 1 + length)
    .join("\n")
    .trim();
}

/** The standard text of a licence, for a package that names it and does not bring it. */
function standardText(licence: string): string {
  for (const id of licence.match(/[\w.-]+/g) ?? []) {
    const file = join(import.meta.dirname, "licence-texts", `${id}.txt`);
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
  }
  return "";
}

/** What the interface reads: each text once, for many packages have the same one. */
export function componentsOf(folders: Iterable<string>): Components {
  const texts: string[] = [];
  const all = new Map<string, Components["all"][number]>();
  for (const folder of folders) {
    const read = packageIn(folder);
    if (read === undefined || read.private === true || read.name.startsWith("@kinquiria/"))
      continue;
    const { license, licenses } = read;
    const named =
      (typeof license === "string" ? license : license?.type) ??
      licenses?.map(({ type }) => type).join(" OR ") ??
      "";
    const text =
      textOf(folder) ||
      [saidInReadme(folder), standardText(named)].filter((part) => part !== "").join("\n\n");
    if (text !== "" && !texts.includes(text)) texts.push(text);
    all.set(`${read.name} ${read.version}`, {
      name: read.name,
      version: read.version ?? "",
      licence: named,
      ...(text === "" ? {} : { text: texts.indexOf(text) }),
    });
  }
  return {
    texts,
    all: [...all.values()].sort(
      (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
    ),
  };
}

/** The packages that are taken as the file that they publish built. */
const BUILT: ReadonlySet<string> = new Set(["3dmol"]);
const NAME = "virtual:components";
const PLACE = "__COMPONENTS__";

/** `virtual:components`: the list, which is known only when the bundle is made. */
export function components(root: string): Plugin {
  return {
    name: "components",
    resolveId: (id) => (id === NAME ? `\0${NAME}` : undefined),
    load: (id) => (id === `\0${NAME}` ? `export default JSON.parse("${PLACE}");` : undefined),
    generateBundle(_options, bundle) {
      // The letters and pictures that a stylesheet names are files and not modules.
      const files = Object.values(bundle).flatMap((one) =>
        one.type === "asset"
          ? one.originalFileNames.map((name) => join(root, "src", "renderer", name))
          : [],
      );
      const bundled = [...this.getModuleIds(), ...files]
        .map(packageOf)
        .filter((folder) => folder !== undefined)
        // What comes built has inside the packages it needs, and only it is seen here.
        .flatMap((folder) =>
          BUILT.has(basename(folder)) ? [...withDependencies(folder)] : folder,
        );
      const electron = found(root, "electron");
      const list = componentsOf(
        new Set([
          ...withDependencies(root),
          ...bundled,
          ...(electron === undefined ? [] : [electron]),
        ]),
      );
      let put = 0;
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk" || !chunk.code.includes(PLACE)) continue;
        // The minifier chooses the quotes.
        chunk.code = chunk.code.replace(new RegExp(`(["'\`])${PLACE}\\1`), () => {
          put++;
          return JSON.stringify(JSON.stringify(list));
        });
      }
      if (put !== 1) this.error(`the licences of the components were written ${put} times`);
    },
  };
}
