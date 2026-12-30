import { plural, t } from "@lingui/core/macro";
import { listOf } from "../../i18n/list";
import type { Item } from "./types";

type Work = Extract<Item, { kind: "work" }>;
type Tool = Extract<Item, { kind: "tool" }>;
type Done = NonNullable<Work["did"]>[number];

/** One kind of thing a helper did, once or many times. */
function did({ kind, count, places }: Done): string {
  switch (kind) {
    case "read": {
      if (places === undefined)
        return plural(count, { one: "Read a file.", other: "Read # files." });
      const files = places.join(", ");
      return t`Read ${files}.`;
    }
    case "files":
      return t`Looked through the project’s files.`;
    case "libraries":
      return t`Looked in your libraries.`;
    case "notes":
      return t`Looked in your notes.`;
    case "online":
      return plural(count, { one: "Searched online.", other: "Searched online # times." });
    case "ledger":
      return t`Looked in your claims and checks.`;
    case "quotation":
      return plural(count, { one: "Checked a quotation.", other: "Checked # quotations." });
    case "change-cell":
      return plural(count, {
        one: "Changed a notebook cell.",
        other: "Changed notebook cells # times.",
      });
    case "change-script":
      return plural(count, { one: "Changed a script.", other: "Changed scripts # times." });
    case "suggest":
      return plural(count, {
        one: "Suggested a change to the manuscript.",
        other: "Suggested # changes to the manuscript.",
      });
    case "run-cell":
      return plural(count, { one: "Ran a notebook cell.", other: "Ran notebook cells # times." });
    case "run-script":
      return plural(count, { one: "Ran a script.", other: "Ran scripts # times." });
    case "proof":
      return plural(count, {
        one: "Checked a proof with Lean.",
        other: "Checked proofs with Lean # times.",
      });
    case "jobs":
      return t`Looked at the jobs on other computers.`;
    case "send-job":
      return plural(count, {
        one: "Proposed a job for another computer.",
        other: "Proposed # jobs for another computer.",
      });
    case "outside":
      return plural(count, {
        one: "Used a tool of another program.",
        other: "Used tools of other programs # times.",
      });
    case "build":
      return plural(count, { one: "Built a draft.", other: "Built # drafts." });
  }
}

/** Why work ended without a result: the application's own reasons in the person's language, a model's as it gave it. */
function why(reason: string): string {
  switch (reason) {
    case "It was stopped.":
      return t`It was stopped.`;
    case "The model took too long to answer.":
      return t`The model took too long to answer.`;
    case "The model did not finish its answer.":
      return t`The model did not finish its answer.`;
    case "This model is not available in this session.":
      return t`This model is not available in this session.`;
    case "The material does not fit in what this model can read at once.":
      return t`The material does not fit in what this model can read at once.`;
    case "Its report did not have the expected form.":
      return t`Its result did not have the expected form.`;
    default:
      return reason;
  }
}

/** The steps of a piece of work, one line each. */
export const doneWords = (item: Work): readonly string[] =>
  item.did === undefined
    ? (item.detail?.split(/(?<=\.) (?=\p{Lu})/u) ?? [])
    : [...item.did.map(did), ...(item.reason === undefined ? [] : [why(item.reason)])];

/** A search of the person's sources: what was looked for and where, and what was found. */
export function lookedWords({ looked, summary, detail, state }: Tool): readonly string[] {
  if (looked === undefined)
    return detail === undefined ? [summary] : [summary.replace(/ · [^·]*$/, "."), detail];
  const { library, query, found } = looked;
  const place =
    library !== undefined ? library : looked.notes === true ? t`your notes` : t`your libraries`;
  const what = query === "" ? place : t`${place} for “${query}”`;
  if (state === "error") return [t`Could not search ${what}.`];
  if (found === undefined) return [t`Searching ${what}`];
  const head = t`Searched ${what}.`;
  if (found.passages + found.inNotes === 0)
    return [
      head,
      t`Nothing in ${place} matched. That is not proof that the sources lack the topic.`,
    ];
  const passages = plural(found.passages, { one: "# passage", other: "# passages" });
  const sources = plural(found.sources, { one: "# source", other: "# sources" });
  const libraries = listOf(found.libraries);
  const inNotes = plural(found.inNotes, { one: "# passage", other: "# passages" });
  const parts = listOf([
    ...(found.passages > 0 ? [t`${passages} from ${sources} in ${libraries}`] : []),
    ...(found.inNotes > 0 ? [t`${inNotes} from your notes`] : []),
  ]);
  return [
    head,
    found.meaning
      ? t`${parts}, matched on the words and the meaning of your question. They were found, not checked against any claim.`
      : t`${parts}, matched on the words of your question. They were found, not checked against any claim.`,
  ];
}
