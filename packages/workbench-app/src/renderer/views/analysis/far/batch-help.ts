import type { Methods } from "@kinquiria/workbench-server/protocol";
import { secondsOf } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../../i18n/language.ts";
import type { EditorCompletions, EditorMarker } from "../../../ui/TextEditor";

/** What helps to write a batch script (ADR-0108, decision 19): what its queue takes, and what this computer has of it. */

type Words = NonNullable<Methods["folders.words"]["result"]["words"]>;
type Queue = Words["queues"][number];
type Option = Words["options"][number];
type Item = EditorCompletions["items"][number];
export interface BatchKnown {
  readonly computer: string;
  /** What its options are for is already in the person's language. */
  readonly words: Words | undefined;
  readonly modules: readonly string[] | undefined;
  /** Those that the folder loads before each run. */
  readonly loaded: readonly string[];
  /** When it was asked, in words. */
  readonly asked: string;
  /** A length of time, in words. */
  readonly inWords: (seconds: number) => string;
}

/** Of `#SBATCH --time=2:00:00`: the option, and its value with where it begins in the line. */
interface Asked {
  readonly option: Option;
  readonly value: string;
  readonly from: number;
}
const spaced = (write: string): string[] =>
  write.endsWith("=") ? [write, `${write.slice(0, -1)} `] : [write];

/** Where what is asked begins in a line that asks the queue for something. */
function afterMark(line: string, mark: string): number | undefined {
  if (!line.startsWith(mark)) return undefined;
  const rest = line.slice(mark.length);
  const blank = /^\s+/.exec(rest)?.[0].length ?? 0;
  return blank === 0 ? undefined : mark.length + blank;
}
function askedIn(line: string, words: Words): Asked | undefined {
  const at = afterMark(line, words.mark);
  if (at === undefined) return undefined;
  const text = line.slice(at);
  for (const option of words.options)
    for (const form of [...spaced(option.write), ...option.also])
      if (text.startsWith(form)) {
        const value = text.slice(form.length);
        const blank = /^\s*/.exec(value)?.[0].length ?? 0;
        return {
          option,
          // What follows a space is a remark, or another option.
          value: /^\S*/.exec(value.slice(blank))?.[0] ?? "",
          from: at + form.length + blank,
        };
      }
  return undefined;
}

/** The lines that ask the queue, and those that it does not read, for coming after the first command. */
function readScript(source: string, words: Words) {
  const asks: (Asked & { readonly line: number })[] = [];
  const late: { readonly from: number; readonly to: number }[] = [];
  let at = 0;
  let header = true;
  for (const line of source.split("\n")) {
    if (afterMark(line, words.mark) !== undefined) {
      const found = askedIn(line, words);
      if (!header) late.push({ from: at, to: at + line.trimEnd().length });
      else if (found !== undefined) asks.push({ ...found, line: at });
    } else if (line.trim() !== "" && !line.trimStart().startsWith("#")) header = false;
    at += line.length + 1;
  }
  return { asks, late };
}

/** The queues it goes to: those that it says, or the one of who says none. */
function queuesOf(asks: readonly Asked[], words: Words): readonly Queue[] {
  const said = asks.filter(({ option }) => option.value === "queue").at(-1)?.value;
  const names = said === undefined || said === "" ? [words.first] : said.split(",");
  return words.queues.filter(({ name }) => names.includes(name));
}

const aboutQueue = ({ maxSeconds, cores, gpus }: Queue, inWords: BatchKnown["inWords"]): string =>
  [
    ...(maxSeconds === undefined ? [] : [i18n._(msg`up to ${{ time: inWords(maxSeconds) }}`)]),
    i18n._(msg`${{ cores }} cores in each node`),
    ...(gpus > 0 ? [i18n._(msg`with GPUs`)] : []),
  ].join(" · ");

function valuesOf(
  { option }: Asked,
  asks: readonly Asked[],
  words: Words,
  inWords: BatchKnown["inWords"],
): readonly Item[] {
  const own = queuesOf(asks, words);
  switch (option.value) {
    case "queue":
      return words.queues.map((queue) => ({
        label: queue.name,
        kind: "text",
        detail: aboutQueue(queue, inWords),
      }));
    case "account":
      return words.accounts.map((label) => ({ label, kind: "text" }));
    case "time": {
      const longest = own.filter(({ maxSeconds }) => maxSeconds !== undefined);
      return longest.map(({ name, longest: label = "" }) => ({
        label,
        kind: "text",
        detail: i18n._(msg`the longest of ${{ name }}`),
      }));
    }
    case "gpus": {
      const here = words.cards.filter(({ queue }) => own.some(({ name }) => name === queue));
      return (here.length > 0 ? here : words.cards).map(({ write, queue, most }) => ({
        label: write,
        kind: "text",
        detail: i18n._(msg`${{ queue }} has ${{ most }} in each node`),
      }));
    }
    default:
      return (option.offers ?? []).map((label) => ({ label, kind: "text" }));
  }
}

const LOADS = /^\s*(?:module\s+(?:load|add|try-load)|ml(?:\s+load)?)\s+/;

/** What can be written where the caret is; nothing when that is no line of the queue or of the modules. */
export function completeBatch(
  source: string,
  cursor: number,
  { words, modules, inWords }: BatchKnown,
): EditorCompletions | undefined {
  const start = source.lastIndexOf("\n", cursor - 1) + 1;
  const line = source.slice(start, cursor);
  if (modules !== undefined && LOADS.test(line)) {
    const typed = /\S*$/.exec(line)?.[0] ?? "";
    return {
      from: cursor - typed.length,
      items: modules.map((label) => ({ label, kind: "text" })),
    };
  }
  if (words === undefined || !line.startsWith("#")) return undefined;
  const { mark, options } = words;
  if (mark.startsWith(line) && line.length > 1)
    return {
      from: start,
      items: [{ label: `${mark} `, kind: "keyword", detail: "", more: true }],
    };
  const at = afterMark(line, mark);
  if (at === undefined) return undefined;
  const { asks } = readScript(source, words);
  const found = askedIn(line, words);
  if (found !== undefined) {
    // After its value there is nothing more to offer; of a list, only the last one is being written.
    if (/\s/.test(line.slice(found.from))) return undefined;
    const last = found.option.value === "queue" ? found.value.lastIndexOf(",") + 1 : 0;
    return { from: start + found.from + last, items: valuesOf(found, asks, words, inWords) };
  }
  if (/\s/.test(line.slice(at))) return undefined;
  const used = new Set(asks.filter((one) => one.line !== start).map(({ option }) => option.write));
  return {
    from: start + at,
    items: options
      .filter(({ write }) => !used.has(write))
      .map(({ write, about, value, offers }) => ({
        label: write,
        kind: "property",
        detail: about,
        more: value !== undefined || offers !== undefined,
      })),
  };
}

/** What this computer would not take, or would leave waiting for ever. What is not known for sure is not said. */
export function checkBatch(source: string, known: BatchKnown): EditorMarker[] {
  const { words, modules, computer, loaded, asked } = known;
  const found: EditorMarker[] = [];
  const say = (from: number, length: number, message: string, error = true) =>
    found.push({ from, to: from + length, message, source: asked, error });
  if (words !== undefined) {
    const { asks, late } = readScript(source, words);
    for (const { from, to } of late)
      say(
        from,
        to - from,
        i18n._(msg`The queue does not read this line, because it comes after a command.`),
        false,
      );
    const own = queuesOf(asks, words);
    const names = own.map(({ name }) => name).join(", ");
    const most = (of: (queue: Queue) => number | undefined): number | undefined => {
      const all = own.map(of);
      return all.length === 0 || all.includes(undefined)
        ? undefined
        : Math.max(...(all as number[]));
    };
    for (const { option, value, from, line } of asks) {
      if (value === "") continue;
      const at = line + from;
      switch (option.value) {
        case "queue": {
          let begin = at;
          for (const name of value.split(",")) {
            if (name !== "" && words.queues.every((queue) => queue.name !== name))
              say(
                begin,
                name.length,
                i18n._(msg`${{ computer }} has no queue ${{ name }} for you.`),
              );
            begin += name.length + 1;
          }
          break;
        }
        case "account":
          if (words.accounts.length > 0 && !words.accounts.includes(value))
            say(
              at,
              value.length,
              i18n._(msg`You have no account ${{ value }} on ${{ computer }}.`),
            );
          break;
        case "time": {
          const seconds = secondsOf(value);
          const longest = most(({ maxSeconds }) => maxSeconds);
          if (seconds === undefined || longest === undefined || seconds <= longest) break;
          const time = known.inWords(longest);
          say(
            at,
            value.length,
            i18n._(msg`${{ names }} gives ${{ time }} at most. The job would never start.`),
          );
          break;
        }
        case "cores": {
          const cores = most((queue) => queue.cores);
          if (cores !== undefined && cores > 0 && Number(value) > cores)
            say(at, value.length, i18n._(msg`A node of ${{ names }} has ${{ cores }} cores.`));
          break;
        }
        case "gpus":
          if (/^gpu\b/.test(value) && most(({ gpus }) => gpus) === 0)
            say(at, value.length, i18n._(msg`${{ names }} has no GPUs.`));
          break;
      }
    }
  }
  if (modules === undefined) return found;
  let at = 0;
  // One module can bring others that are not in the list: after the first one, nothing is known.
  let first = loaded.length === 0;
  for (const line of source.split("\n")) {
    const loads = LOADS.exec(line);
    if (loads !== null) {
      let begin = at + loads[0].length;
      for (const word of (line.slice(loads[0].length).split("#")[0] ?? "").split(/(\s+)/)) {
        if (
          first &&
          /^[\w.][\w.+/-]*$/.test(word) &&
          !modules.some((one) => one === word || one.startsWith(`${word}/`))
        )
          say(begin, word.length, i18n._(msg`${{ computer }} has no module ${{ word }}.`));
        begin += word.length;
      }
      first = false;
    } else if (/^\s*module\s+(use|purge)\b|^\s*(source|\.)\s/.test(line)) first = false;
    at += line.length + 1;
  }
  return found;
}
