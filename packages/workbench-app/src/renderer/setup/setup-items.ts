import type { Methods, Task } from "@kinquiria/workbench-server/protocol";
import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../i18n/language.ts";
import { size as formatSize } from "../ui/file-size.ts";

/** What the application can download for a person (setup-items.js of the mockups): its state on this computer, in words. */
export type Readiness = Methods["startup.readiness"]["result"];
export type SetupId = "pixi" | "tectonic" | "ltex" | "word" | "lean" | "memory" | "meaning";
export type SetupState =
  "missing" | "downloading" | "failed" | "mismatch" | "offline" | "ready" | "own";
type Release = NonNullable<Readiness["pixi"]["release"]>;

type ToolName = Extract<Task, { kind: "managed_tool" }>["tool"];
const methods = <P extends string>(prefix: P) =>
  ({
    download: `${prefix}.download`,
    cancel: `${prefix}.cancel`,
    remove: `${prefix}.remove`,
  }) as const;

/** The methods behind each item. A new tool is a line here, in `TOOL` and in `ON`, and its words below. */
export const METHODS_OF = {
  pixi: methods("environments.pixi"),
  tectonic: methods("manuscript.tectonic"),
  ltex: methods("manuscript.ltex"),
  word: methods("manuscript.pandoc"),
  lean: methods("proofs.lean"),
  memory: methods("memory.engram"),
  meaning: {
    download: "settings.index.model.download",
    cancel: "settings.index.embed.cancel",
    remove: "settings.index.model.remove",
  },
} as const;
/** How its download is told apart in the list of tasks, by the name of the program. */
const TOOL = {
  pixi: { tool: "pixi", name: "pixi" },
  tectonic: { tool: "tectonic", name: "Tectonic" },
  ltex: { tool: "ltex-plus", name: "LTeX+" },
  word: { tool: "pandoc", name: "Pandoc" },
  lean: { tool: "lean", name: "Lean" },
  memory: { tool: "engram", name: "Engram" },
} as const satisfies Record<Exclude<SetupId, "meaning">, { tool: ToolName; name: string }>;

/** The item that a download is of, with the name of the program. */
export function itemOf(tool: ToolName): { id: keyof typeof TOOL; name: string } {
  const ids = Object.keys(TOOL) as (keyof typeof TOOL)[];
  const id = ids.find((one) => TOOL[one].tool === tool) as keyof typeof TOOL;
  return { id, name: TOOL[id].name };
}

export type SetupTask = Extract<Task, { kind: "managed_tool" | "embedding" }>;
export const isTaskOf = (id: SetupId, task: Task): task is SetupTask =>
  id === "meaning"
    ? task.kind === "embedding" && task.phase === "downloading_model"
    : task.kind === "managed_tool" && task.tool === TOOL[id].tool;

interface OnThisComputer {
  readonly found: boolean;
  /** Absent when the application only knows of its own. */
  readonly managed?: boolean | undefined;
  readonly version?: string | undefined;
  readonly release?: Release | undefined;
}
const ownOnly = (tool: Readiness["lean"]): OnThisComputer => ({ ...tool, found: tool.installed });
const ON: Readonly<Record<SetupId, (on: Readiness) => OnThisComputer>> = {
  pixi: ({ pixi }) => ({ ...pixi, managed: pixi.managed === true }),
  tectonic: ({ tex }) => ({ ...tex, managed: tex.managed === true }),
  ltex: ({ grammar }) => ownOnly(grammar),
  word: ({ word }) => ownOnly(word),
  lean: ({ lean }) => ownOnly(lean),
  memory: ({ memory }) => ownOnly(memory),
  meaning: ({ model }) => ({ found: model.installed }),
};

/** Whether the thing is on this computer, and whose copy it is. */
export function found(id: SetupId, on: Readiness): "ready" | "own" | undefined {
  const here = ON[id](on);
  return here.found ? (here.managed === false ? "own" : "ready") : undefined;
}
export const versionOf = (id: SetupId, on: Readiness): string | undefined => ON[id](on).version;
export const releaseOf = (id: SetupId, on: Readiness): Release | undefined => ON[id](on).release;

/** The state of an item: a download that runs wins, then what is on the computer, then how the last download ended. */
export function setupState(id: SetupId, on: Readiness, task: SetupTask | undefined): SetupState {
  if (task?.state === "queued" || task?.state === "running") return "downloading";
  const here = found(id, on);
  if (here !== undefined) return here;
  if (task?.state !== "failed") return "missing";
  if (task.offline === true) return "offline";
  return task.kind === "managed_tool" && task.mismatch === true ? "mismatch" : "failed";
}

/** How much of the download has arrived, in whole percent. */
export function percentOf(task: SetupTask | undefined): number {
  const { done = 0, total = 0 } = task?.progress ?? {};
  return total <= 0 ? 0 : Math.min(100, Math.floor((done / total) * 100));
}

export interface SetupChoice {
  readonly id: string;
  readonly name: string;
  /** What it is good for. */
  readonly why: string;
  /** How it did in our test, its size and its licence. */
  readonly meta: string;
  readonly size: string;
  /** It is the one on this computer. */
  readonly here: boolean;
}

export interface SetupWords {
  readonly title: string;
  /** Its name inside a sentence: "Download pixi?". */
  readonly name: string;
  readonly need: string;
  readonly what: string;
  /** What works without it. */
  readonly without: string;
  readonly after?: string;
  /** What is said of a copy that is here. */
  readonly here: string;
  /** What there is to choose from, the best first; the first is chosen until the person says another. */
  readonly choices?: readonly SetupChoice[];
  /** Where a download comes from and how big it is; absent when there is none for this computer. */
  readonly facts?: { readonly from: string; readonly size: string; readonly disk?: string };
}

const keptText = (what: string) => i18n._(msg`${{ what }} · in the application’s folder`);
const ownText = (what: string) =>
  i18n._(msg`${{ what }} · your own copy, never changed by the application`);

/** The models of the search by meaning, by their names, and what we saw of each. */
const MODELS: Readonly<Record<string, { name: string; why: MessageDescriptor }>> = {
  "onnx-community/embeddinggemma-300m-ONNX": {
    name: "EmbeddingGemma 300m",
    why: msg`Finds best. The slowest to prepare a library.`,
  },
  "Xenova/multilingual-e5-small": {
    name: "Multilingual E5 small",
    why: msg`The lightest and the fastest. For an older computer or a very large library.`,
  },
};
const choicesOf = ({ model }: Readiness): SetupChoice[] =>
  model.choices.map(({ id, bytes, licence, found }) => {
    const { name, why } = MODELS[id] ?? { name: id, why: undefined };
    const size = formatSize(bytes);
    return {
      id,
      name,
      why: why === undefined ? "" : i18n._(why),
      meta: i18n._(msg`${{ found }} of 100 answers found · ${{ size }} · ${{ licence }}`),
      size,
      here: model.installed && model.name === id,
    };
  });

export function setupWords(id: SetupId, on: Readiness): SetupWords {
  const release = releaseOf(id, on);
  const facts =
    id === "meaning"
      ? {
          from: on.model.host,
          size: formatSize(on.model.choices[0]?.bytes ?? 0),
        }
      : release && {
          from: id === "lean" ? i18n._(msg`github.com and the store of Mathlib`) : release.host,
          size: formatSize(release.bytes),
          ...(release.programBytes === undefined ? {} : { disk: formatSize(release.programBytes) }),
        };
  const given = facts === undefined ? {} : { facts };
  switch (id) {
    case "pixi": {
      const what = ["pixi", on.pixi.version].filter(Boolean).join(" ");
      return {
        title: i18n._(msg`Environments`),
        name: "pixi",
        need: i18n._(
          msg`Notebooks and scripts need pixi, a free program that makes their environments.`,
        ),
        what: i18n._(
          msg`pixi makes the environments your notebooks and scripts run in: Python, R or Julia, with the packages you choose.`,
        ),
        without: i18n._(msg`Until then, notebooks open but cannot run.`),
        after: i18n._(msg`If you install your own pixi later, the application uses yours.`),
        here: on.pixi.managed === true ? keptText(what) : ownText(what),
        ...given,
      };
    }
    case "tectonic": {
      const what =
        on.tex.managed === true
          ? ["Tectonic", on.tex.version].filter(Boolean).join(" ")
          : (on.tex.distribution ?? on.tex.tool ?? "LaTeX");
      return {
        title: i18n._(msg`PDF of your manuscripts`),
        name: "Tectonic",
        need: i18n._(msg`Making a PDF needs LaTeX. Tectonic is a small one.`),
        what: i18n._(
          msg`Tectonic turns a manuscript into a PDF. It fetches the LaTeX packages a document needs while it builds, so the first builds need the network.`,
        ),
        without: i18n._(msg`Until then, you can write but not make a PDF.`),
        after: i18n._(msg`You can use a LaTeX of your own instead.`),
        here: on.tex.managed === true ? keptText(what) : ownText(what),
        ...given,
      };
    }
    case "ltex": {
      const what = ["LTeX+", on.grammar.version].filter(Boolean).join(" ");
      return {
        title: i18n._(msg`Grammar and spelling`),
        name: "LTeX+",
        need: i18n._(
          msg`LTeX+ checks your manuscripts as you write. It works without the network.`,
        ),
        what: i18n._(
          msg`LTeX+ checks grammar and spelling on this computer. None of your text is sent anywhere. The download includes the Java it needs.`,
        ),
        without: i18n._(msg`Until then, manuscripts are not checked.`),
        here: i18n._(msg`${{ what }} · works without the network`),
        ...given,
      };
    }
    case "word": {
      const what = ["Pandoc", on.word.version].filter(Boolean).join(" ");
      return {
        title: i18n._(msg`Word documents`),
        name: "Pandoc",
        need: i18n._(msg`Making a Word document needs Pandoc, a free program.`),
        what: i18n._(
          msg`Pandoc turns a manuscript into a Word document. It runs on this computer; none of your text is sent anywhere.`,
        ),
        without: i18n._(msg`Until then, a manuscript cannot be exported to Word.`),
        here: keptText(what),
        ...given,
      };
    }
    case "lean": {
      const what = ["Lean", on.lean.version].filter(Boolean).join(" ");
      return {
        title: i18n._(msg`Proofs`),
        name: "Lean",
        need: i18n._(
          msg`Checking a derivation needs Lean and Mathlib, its library of mathematics.`,
        ),
        what: i18n._(
          msg`Lean checks a derivation step by step, from the hypotheses you write to the conclusion. It says nothing about whether the hypotheses hold for your data.`,
        ),
        without: i18n._(msg`Until then, Lean files open as text.`),
        here: keptText(i18n._(msg`${{ what }} with Mathlib`)),
        ...given,
      };
    }
    case "memory": {
      const what = ["Engram", on.memory.version].filter(Boolean).join(" ");
      return {
        title: i18n._(msg`Memory of the agent`),
        name: "Engram",
        need: i18n._(
          msg`To remember what you told it in earlier sessions, the agent needs Engram, a small free program.`,
        ),
        what: i18n._(
          msg`Engram keeps short reminders of what you tell the agent: what you prefer, what you decided and what did not work. Each project has its own. They stay on this computer.`,
        ),
        without: i18n._(msg`Until then, the agent begins each session without them.`),
        after: i18n._(msg`What it remembers stays if you take Engram away.`),
        here: keptText(what),
        ...given,
      };
    }
    case "meaning":
      return {
        title: i18n._(msg`Search by meaning`),
        name: i18n._(msg`the search model`),
        need: i18n._(
          msg`Finds passages that say the same in other words, or in another language. Without it, search matches words only.`,
        ),
        what: i18n._(
          msg`The model finds passages that say the same thing in other words, and across languages. It runs on this computer; no text leaves it. Your library is prepared while you work.`,
        ),
        without: i18n._(msg`Until then, search matches words only.`),
        here: on.model.installed
          ? keptText(MODELS[on.model.name]?.name ?? on.model.name)
          : i18n._(msg`In the application’s folder`),
        choices: choicesOf(on),
        ...given,
      };
  }
}

/** The heading of a download that did not end well, and the sentence under every title. */
export function setupText(
  state: SetupState,
  words: SetupWords,
  task: SetupTask | undefined,
): string {
  const { name, without } = words;
  const from =
    (task?.kind === "managed_tool" ? task.host : undefined) ??
    words.facts?.from ??
    i18n._(msg`the server`);
  switch (state) {
    case "missing":
      return words.need;
    case "downloading":
      return percentOf(task) === 100
        ? i18n._(msg`All of it is here, and it is being unpacked. You can go on working.`)
        : i18n._(msg`Downloading from ${{ from }}. You can go on working.`);
    case "failed":
      // A transfer that broke has its sentence; any other failure is said as it was reported.
      return task?.error === undefined || /^The connection to \S+ closed/.test(task.error)
        ? `${i18n._(msg`The connection to ${{ from }} closed. Nothing was installed.`)} ${without}`
        : `${task.error.replace(/(?<![.!?])$/, ".").replace(/ Nothing was installed\.$/, "")} ${i18n._(msg`Nothing was installed.`)} ${without}`;
    case "mismatch":
      return `${i18n._(msg`The file is not the one expected, so it was deleted.`)} ${without}`;
    case "offline":
      return `${i18n._(msg`There is no network, so ${{ name }} cannot be downloaded now.`)} ${without}`;
    case "ready":
    case "own":
      return words.here;
  }
}

/** The same computer seen without the person's own LaTeX: the row of Tectonic beside it. */
export const onlyTectonic = (on: Readiness): Readiness => {
  const { kept, release } = on.tex;
  return {
    ...on,
    tex: {
      found: kept !== undefined,
      ...(kept === undefined ? {} : { managed: true, ...kept }),
      ...(release === undefined ? {} : { release }),
    },
  };
};

/** What is needed to begin; the rest is optional and waits folded while something needed is missing. */
export const NEEDED: readonly SetupId[] = ["pixi", "tectonic"];
/** What Welcome shows. The rest is offered where it is needed. */
export const START_IDS: readonly SetupId[] = ["pixi", "tectonic", "ltex", "meaning", "memory"];
export const SETUP_IDS: readonly SetupId[] = [...START_IDS, "word", "lean"];

/** Where each row of "Getting ready" goes: in view, folded as optional, or folded as ready (welcome.js, `sort`). */
export function sortSetup(
  states: Readonly<Record<SetupId, SetupState>>,
  agent: boolean,
  isolated: boolean,
) {
  const ready = (id: SetupId) => states[id] === "ready" || states[id] === "own";
  const needs = !agent || !isolated || NEEDED.some((id) => !ready(id));
  const later = START_IDS.filter((id) => needs && !NEEDED.includes(id) && states[id] === "missing");
  return {
    needs,
    missing: START_IDS.filter((id) => !ready(id) && !later.includes(id)),
    later,
    done: START_IDS.filter(ready),
  };
}
