import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
import type { EditorDiagnostics, EditorFix, EditorMarker } from "../../ui/TextEditor";
import type { StatusItem } from "../types";

/** What `manuscript.grammar.check` answered. */
export type GrammarAnswer = Methods["manuscript.grammar.check"]["result"];
export type Finding = Extract<GrammarAnswer, { state: "checked" }>["findings"][number];

/** What the editor knows of its manuscript's grammar and spelling: the state of the checker, and the findings of a text. */
export type GrammarView =
  /** A check is wanted or under way and no answer has come yet. */
  | { readonly kind: "checking" }
  /** The findings of `text`, exactly the text that was checked. */
  | { readonly kind: "found"; readonly findings: readonly Finding[]; readonly text: string }
  | { readonly kind: "not_installed" }
  /** LTeX+ cannot run (it stopped too many times, took too long, or the text is too long); `reason` says so. */
  | { readonly kind: "unavailable"; readonly reason: string };

/** The wait after the last keystroke before the text is sent to be checked. */
export const CHECK_DEBOUNCE_MS = 700;

/**
 * The view an answer makes. A superseded answer is not a view: the check that replaced it will answer. `text` is the text
 * the answer is about.
 */
export function viewOf(answer: GrammarAnswer, text: string): GrammarView | undefined {
  switch (answer.state) {
    case "checked":
      return { kind: "found", findings: answer.findings, text };
    case "not_installed":
      return { kind: "not_installed" };
    case "unavailable":
      return { kind: "unavailable", reason: answer.reason };
    case "superseded":
      return undefined;
  }
}

/** The finding that holds `offset` (the end of a word counts: the caret after it), the first when several do. */
export function findingAt(findings: readonly Finding[], offset: number): Finding | undefined {
  return findings.find((finding) => offset >= finding.from && offset <= finding.to);
}

/** The findings that touch the range from `from` to `to` (a caret is an empty range). */
export function findingsIn(findings: readonly Finding[], from: number, to: number): Finding[] {
  return findings.filter((finding) => finding.from <= to && finding.to >= from);
}

/** What the editor draws for a finding: where, what it says, and who found it. */
export const markerOf = (finding: Finding): EditorMarker => ({
  from: finding.from,
  to: finding.to,
  message: finding.message,
  source: `LTeX+ · ${finding.rule}`,
});

/** At most as many replacements as the menu has room for: it holds eight rows, and five are not replacements. */
export const MAX_SUGGESTIONS = 3;

/** The words LTeX+ suggests for a finding, as the menu and the quick fixes offer them. */
export const suggestionsOf = (finding: Finding): string[] =>
  finding.replacements.slice(0, MAX_SUGGESTIONS);

/** What "Add to dictionary" would add: the one word under a finding, or nothing when it covers more than a word. */
export function wordOf(finding: Finding, text: string): string | undefined {
  const covered = text.slice(finding.from, finding.to);
  return /^[^\s:+-][^\s]*$/.test(covered) && covered.length <= 100 ? covered : undefined;
}

export interface FixActions {
  /** Adds a word to the project's dictionary. */
  addWord(word: string): void;
  /** Stops reporting a rule in the project. */
  ignoreRule(rule: string): void;
}

/** The quick fixes of Ctrl+. for the findings a range touches: each replacement, then the dictionary and the rule. */
export function fixesFor(findings: readonly Finding[], text: string, act: FixActions): EditorFix[] {
  const fixes: EditorFix[] = [];
  for (const finding of findings) {
    for (const word of suggestionsOf(finding))
      fixes.push({
        title: i18n._(msg`Replace with “${{ word }}”`),
        replace: { from: finding.from, to: finding.to, text: word },
      });
    const word = wordOf(finding, text);
    if (word !== undefined && finding.kind === "spelling")
      fixes.push({
        title: i18n._(msg`Add “${{ word }}” to the dictionary`),
        run: () => act.addWord(word),
      });
    fixes.push({
      title: i18n._(msg`Ignore this rule in the project`),
      run: () => act.ignoreRule(finding.rule),
    });
  }
  return fixes;
}

/**
 * The editor's diagnostics for a view. The markers are the findings' (and none while there are no findings); the fixes are
 * offered only while the editor still shows the text that was checked (`current`), because the offsets of a finding mean
 * nothing in another text.
 */
export function diagnosticsOf(
  view: GrammarView,
  act: FixActions,
  current: () => string,
): EditorDiagnostics {
  if (view.kind !== "found") return { markers: [], fixes: () => [] };
  return {
    markers: view.findings.map(markerOf),
    fixes: ({ from, to }) =>
      view.text === current() ? fixesFor(findingsIn(view.findings, from, to), view.text, act) : [],
  };
}

/** What the Writing tab lists of a text: its findings, each with its line and the words it is about. */
export function writingOf(view: GrammarView): {
  readonly key: string;
  readonly line: number;
  readonly words: string;
  readonly fix?: string;
  readonly message: string;
}[] {
  if (view.kind !== "found") return [];
  return view.findings.map((finding) => {
    const fix = finding.replacements[0];
    return {
      key: `${finding.from}:${finding.to}:${finding.rule}`,
      line: view.text.slice(0, finding.from).split("\n").length,
      words: view.text.slice(finding.from, finding.to),
      ...(fix === undefined ? {} : { fix }),
      message: finding.message,
    };
  });
}

/** Why the checker does not answer, as a sentence: that its program ended is said in the words of the page. */
function spoken(reason: string): string {
  if (/language server ended/.test(reason)) return i18n._(msg`The checker ended.`);
  const said = reason.charAt(0).toUpperCase() + reason.slice(1);
  return /[.!?]$/.test(said) ? said : `${said}.`;
}

/** What the status bar says of the spelling and the grammar; nothing when there is nothing wrong. */
export function grammarStatus(
  view: GrammarView,
  act: { open(): void; again(): void; readonly settings: string },
): StatusItem | undefined {
  switch (view.kind) {
    case "found": {
      const count = view.findings.length;
      return count === 0
        ? undefined
        : {
            icon: "alert",
            text: i18n._(msg`${{ count }} in spelling and grammar`),
            title: i18n._(msg`Spelling and grammar`),
            run: act.open,
          };
    }
    case "checking":
      return { icon: "refresh", text: i18n._(msg`Checking the spelling…`), title: "", plain: true };
    case "not_installed":
      return {
        icon: "alert",
        text: i18n._(msg`No spelling check`),
        title: i18n._(msg`The checker is not installed. Set it up in Settings, Writing.`),
        href: act.settings,
      };
    case "unavailable": {
      const times = /(\d+) times in a row/.exec(view.reason)?.[1];
      return {
        icon: "alert",
        text: i18n._(msg`Spelling check stopped`),
        title:
          times === undefined
            ? `${spoken(view.reason)} ${i18n._(msg`Press to start it again.`)}`
            : i18n._(msg`The checker ended ${{ times }} times in a row. Press to start it again.`),
        run: act.again,
      };
    }
  }
}
