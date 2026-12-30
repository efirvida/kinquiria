/**
 * How the programs the application does not download are installed on this computer (ADR-0090): one command of the system's
 * own installer, for the person to run. Nothing is run here. A system whose package names were not checked gets no command:
 * the page then names the programs and leaves the way to the person.
 */
import { readFileSync } from "node:fs";
import { posix } from "node:path";

export type SystemFamily = "fedora" | "debian" | "arch" | "linux" | "macos" | "windows";

export interface SystemName {
  readonly family: SystemFamily;
  /** As the system calls itself: "Fedora Linux 44". */
  readonly name: string;
}

const FAMILIES = {
  fedora: "fedora",
  rhel: "fedora",
  centos: "fedora",
  debian: "debian",
  ubuntu: "debian",
  arch: "arch",
} as const satisfies Record<string, SystemFamily>;

/** The system from its platform and, on Linux, from the text of `/etc/os-release`. */
export function systemFrom(platform: string, osRelease = ""): SystemName {
  if (platform === "darwin") return { family: "macos", name: "macOS" };
  if (platform === "win32") return { family: "windows", name: "Windows" };
  const field = (key: string): string =>
    new RegExp(`^${key}=(.*)$`, "m")
      .exec(osRelease)?.[1]
      ?.trim()
      .replace(/^(["'])(.*)\1$/, "$2") ?? "";
  const ids = [field("ID"), ...field("ID_LIKE").split(/\s+/)];
  const known = ids.find((id): id is keyof typeof FAMILIES => Object.hasOwn(FAMILIES, id));
  const name = [field("NAME"), field("VERSION_ID")].filter(Boolean).join(" ");
  return { family: known === undefined ? "linux" : FAMILIES[known], name: name || "Linux" };
}

/** `WORKBENCH_OS_RELEASE` names another file than the system's own, for the tests. */
export function thisSystem(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: string = process.platform,
): SystemName {
  if (platform !== "linux") return systemFrom(platform);
  try {
    return systemFrom(
      platform,
      readFileSync(env.WORKBENCH_OS_RELEASE ?? "/etc/os-release", "utf8"),
    );
  } catch {
    return systemFrom(platform);
  }
}

/** The collections of TeX Live that hold what papers usually need beyond the basic one. */
const COLLECTIONS = {
  debian: "texlive-latex-extra texlive-bibtex-extra texlive-science texlive-publishers",
  arch: "texlive-latexextra texlive-bibtexextra texlive-mathscience texlive-publishers",
  tlmgr:
    "collection-latexextra collection-bibtexextra collection-mathscience collection-publishers",
} as const;

/** What holds fonts, which is large and only some documents need. */
const FONTS = {
  debian: "texlive-fonts-extra",
  arch: "texlive-fontsextra",
  tlmgr: "collection-fontsextra",
} as const;
/** The collection of each language file of babel, as TeX Live groups them (read from its packages, 2026-12-30). */
const LANGUAGE_FILES: Readonly<Record<string, string>> = {
  cyrillic: "belarusian bulgarian russian serbian serbianc ukrainian",
  czechslovak: "czech slovak",
  european:
    "albanian bosnian breton croatian danish dutch estonian finnish friulan hungarian magyar icelandic irish kurmanji latin latvian lithuanian macedonian norsk nynorsk norwegian occitan piedmontese romanian romansh samin scottish slovene slovenian swedish turkish welsh",
  french: "basque french",
  german: "austrian german germanb naustrian ngerman nswissgerman swissgerman",
  greek: "greek",
  italian: "italian",
  japanese: "japanese",
  other:
    "azerbaijani esperanto georgian hebrew indonesian bahasai interlingua lsorbian usorbian malay bahasam thai vietnamese",
  polish: "polish",
  portuguese: "brazil brazilian portuges portuguese",
  spanish: "catalan galician spanish",
};
const LANGUAGES: ReadonlyMap<string, string> = new Map(
  Object.entries(LANGUAGE_FILES).flatMap(([collection, names]) =>
    names.split(" ").map((name) => [`${name}.ldf`, collection] as const),
  ),
);
type Manager = keyof typeof COLLECTIONS;
const PREFIX = { debian: "texlive-lang-", arch: "texlive-lang", tlmgr: "collection-lang" } as const;

/**
 * The collections where these files are looked for: nothing on a computer says which one a file is in. A language that babel
 * does not have is a name written wrong, and nothing installs it.
 */
function collectionsFor(manager: Manager, files: readonly string[]): string | undefined {
  const languages = files.flatMap((file) => LANGUAGES.get(file) ?? []);
  const others = files.some((file) => !file.endsWith(".ldf"));
  const all = [
    ...(others ? [COLLECTIONS[manager], FONTS[manager]] : []),
    ...[...new Set(languages)].map((language) => `${PREFIX[manager]}${language}`),
  ];
  return all.length === 0 ? undefined : all.join(" ");
}

/** A whole LaTeX, with latexmk and Biber. */
export function installLatex({ family }: SystemName): string | undefined {
  switch (family) {
    case "fedora":
      return "sudo dnf install texlive-scheme-medium latexmk biber";
    case "debian":
      return `sudo apt install ${COLLECTIONS.debian} texlive-xetex texlive-luatex latexmk biber`;
    case "arch":
      return `sudo pacman -S texlive-basic texlive-latexrecommended texlive-fontsrecommended texlive-xetex texlive-luatex texlive-binextra ${COLLECTIONS.arch} biber`;
    case "macos":
      return "brew install --cask mactex-no-gui";
    case "windows":
      return "winget install MiKTeX.MiKTeX";
    case "linux":
      return undefined;
  }
}

/** What isolates the agent’s commands, on Linux only: all three are asked for, or nothing runs isolated. */
export function installBubblewrap({ family }: SystemName): string | undefined {
  switch (family) {
    case "fedora":
      return "sudo dnf install bubblewrap socat ripgrep";
    case "debian":
      return "sudo apt install bubblewrap socat ripgrep";
    case "arch":
      return "sudo pacman -S --needed bubblewrap socat ripgrep";
    default:
      return undefined;
  }
}

/** The person's own LaTeX: where its programs are, and which distribution it says it is. */
export interface OwnTex {
  readonly path: string;
  readonly distribution?: string;
}

/** Whether TeX Live's own manager keeps this copy: the one a Linux system installed is the system's to change. */
const byTlmgr = ({ family }: SystemName, tex: OwnTex): boolean =>
  family === "windows"
    ? tex.distribution === "TeX Live"
    : family === "macos" || !/^\/(?:usr\/)?bin$/.test(posix.dirname(tex.path));

const tlmgr = ({ family }: SystemName, what: string): string =>
  `${family === "windows" ? "" : "sudo "}tlmgr install ${what}`;

/** Biber, for the LaTeX the person has. */
export function installBiber(system: SystemName, tex?: OwnTex): string | undefined {
  if (tex !== undefined && byTlmgr(system, tex)) return tlmgr(system, "biber");
  switch (system.family) {
    case "fedora":
      return "sudo dnf install biber";
    case "debian":
      return "sudo apt install biber";
    case "arch":
      return "sudo pacman -S biber";
    case "macos":
      return "brew install biber";
    default:
      return undefined;
  }
}

/** A file name that can be written in a command without a doubt about what the shell reads. */
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * The LaTeX files a build did not find. Fedora names its packages by the files they hold; elsewhere the collections that
 * papers use are installed, as no installer there finds a package by a file of it. MiKTeX fetches what it lacks by itself.
 */
export function installTexFiles(
  system: SystemName,
  tex: OwnTex,
  files: readonly string[],
): string | undefined {
  const named = (manager: Manager, command: (collections: string) => string) => {
    const collections = collectionsFor(manager, files);
    return collections === undefined ? undefined : command(collections);
  };
  if (byTlmgr(system, tex)) return named("tlmgr", (names) => tlmgr(system, names));
  switch (system.family) {
    case "fedora": {
      const plain = files.filter((file) => PLAIN.test(file));
      return plain.length === 0
        ? undefined
        : // One that no package holds must not stop the others from being installed.
          `sudo dnf install ${plain.length > 1 ? "--setopt=strict=0 " : ""}${plain.map((file) => `'tex(${file})'`).join(" ")}`;
    }
    case "debian":
      return named("debian", (names) => `sudo apt install ${names}`);
    case "arch":
      return named("arch", (names) => `sudo pacman -S ${names}`);
    default:
      return undefined;
  }
}
