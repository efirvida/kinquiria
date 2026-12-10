import type { Methods } from "@kinquiria/workbench-server/protocol";
import { HREF } from "../../route";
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

/** At most as many replacements as the menu of context-menus.html draws and the checker offers. */
export const MAX_SUGGESTIONS = 5;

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
        title: `Replace with “${word}”`,
        replace: { from: finding.from, to: finding.to, text: word },
      });
    const word = wordOf(finding, text);
    if (word !== undefined && finding.kind === "spelling")
      fixes.push({ title: `Add “${word}” to the dictionary`, run: () => act.addWord(word) });
    fixes.push({ title: "Ignore this rule", run: () => act.ignoreRule(finding.rule) });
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

/** Which grammar item the status bar draws (files-manuscript-grammar.html, as files-manuscript.html draws the first). */
export function grammarStatus(
  view: GrammarView,
): StatusItem & { readonly href?: string; readonly iconClass?: string } {
  switch (view.kind) {
    case "found": {
      const n = view.findings.length;
      return {
        icon: "alert",
        text: `${n} grammar`,
        title:
          n === 0
            ? "Grammar and spelling findings (LTeX+): none"
            : "Grammar and spelling findings (LTeX+)",
      };
    }
    case "checking":
      return {
        icon: "refresh",
        iconClass: "spin",
        text: "grammar: checking",
        title:
          "Grammar and spelling (LTeX+): checking the text. The first check starts LTeX+ and takes about ten seconds.",
      };
    case "not_installed":
      return {
        icon: "alert",
        text: "grammar: not installed",
        title: "LTeX+ is not installed. Set it up in Settings, Editor and LaTeX.",
        href: HREF["settings-latex"],
      };
    case "unavailable":
      return {
        icon: "alert",
        text: "grammar: stopped",
        title: `LTeX+ stopped and is not checking this manuscript: ${view.reason}`,
      };
  }
}
