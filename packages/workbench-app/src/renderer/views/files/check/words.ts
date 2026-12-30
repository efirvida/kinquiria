/** What the check before submitting says, in words (submission-check.js): the server gives the kind and the values of each finding. */

import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { MessageDescriptor } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";
import { i18n } from "../../../i18n/language";
import { DIMENSIONS } from "../../../ui/claim-words";
import { dayOf } from "../../../ui/day";
import type { IconName } from "../../../ui/Icon";

export type CheckView = Methods["submission.get"]["result"];
export type Check = NonNullable<CheckView["check"]>;
export type Section = Check["sections"][number];
export type SectionId = Section["id"];
export type Finding = Section["findings"][number];
export type Passage = Finding["passages"][number];

const say = (message: MessageDescriptor): string => i18n._(message);

export const SECTION_NAMES: Record<SectionId, ReturnType<typeof msg>> = {
  rules: msg`Rules of the journal`,
  list: msg`Checklist`,
  numbers: msg`Numbers`,
  references: msg`References`,
  claims: msg`Claims`,
  review: msg`Reviewer panel`,
};

/** Crossref and the others write their names in their own way. */
const PROVIDERS: Readonly<Record<string, string>> = {
  crossref: "Crossref",
  openalex: "OpenAlex",
  "retraction-watch": "Retraction Watch",
};
const providers = (names: string): string =>
  names
    .split(", ")
    .map((name) => PROVIDERS[name] ?? name)
    .join(", ");

export const iconOf = (finding: Pick<Finding, "state" | "aside">): readonly [IconName, string] =>
  finding.aside !== undefined
    ? ["minus-circle", ""]
    : (
        {
          look: ["alert", "is-look"],
          there: ["check", "is-there"],
          unchecked: ["circle-dashed", ""],
          na: ["minus-circle", ""],
          split: ["diff", ""],
        } as const
      )[finding.state];

/** Where a passage is: "line 15" in the manuscript itself, "methods.tex, line 12" in another of its files. */
export function placeOf(passage: Passage | undefined, main: string): string {
  if (passage?.path === undefined || passage.line === undefined) return "";
  const { line } = passage;
  const name = passage.path.slice(passage.path.lastIndexOf("/") + 1);
  return passage.path === main ? say(msg`line ${line}`) : say(msg`${name}, line ${line}`);
}

const partName = (part: string): string =>
  part === "abstract" ? say(msg`The abstract`) : part === "text" ? say(msg`The text`) : `“${part}”`;
const FIELDS: Readonly<Record<string, ReturnType<typeof msg>>> = {
  title: msg`the title differs`,
  year: msg`the year differs`,
  authors: msg`the authors differ`,
};

interface Words {
  readonly title: string;
  /** What more there is to say, under the passages and the arithmetic. */
  readonly body?: readonly string[];
}

/** Every finding in words. Nothing here says that a manuscript is right: only what was looked at. */
export function wordsOf(finding: Finding): Words {
  const v = (name: string): string => finding.values[name] ?? "";
  const n = Number(v("n"));
  switch (finding.kind) {
    case "words_over":
      return {
        title: say(
          msg`${partName(v("part"))} has ${v("words")} words; the journal takes ${v("limit")}`,
        ),
        body: [
          say(msg`${v("over")} words over.`),
          ...(v("part") === "text"
            ? [
                say(
                  msg`Counted without the abstract, the headings, the captions, the tables, the formulas and the references.`,
                ),
              ]
            : []),
        ],
      };
    case "words_within":
      return {
        title: say(msg`${partName(v("part"))}: ${v("words")} words of at most ${v("limit")}`),
        body:
          v("part") === "text"
            ? [
                say(
                  msg`Counted without the abstract, the headings, the captions, the tables, the formulas and the references.`,
                ),
              ]
            : [],
      };
    case "words_unread":
      return {
        title: say(msg`Words of the abstract: not checked`),
        body: [say(msg`No abstract was found in the text.`)],
      };
    case "count_over":
      return {
        title:
          v("what") === "tables"
            ? say(msg`There are ${v("n")} tables; the journal takes ${v("limit")}`)
            : say(msg`There are ${v("n")} figures; the journal takes ${v("limit")}`),
      };
    case "count_within":
      return {
        title:
          v("what") === "tables"
            ? say(msg`Tables: ${v("n")} of at most ${v("limit")}`)
            : say(msg`Figures: ${v("n")} of at most ${v("limit")}`),
      };
    case "section_absent":
      return {
        title: say(msg`No section “${v("name")}” was found`),
        body: [say(msg`The headings of the text were read. It may have another name.`)],
      };
    case "section_there":
      return { title: say(msg`Section “${v("name")}”: there`) };
    case "statement_absent":
      return {
        title: say(msg`No statement was found on “${v("name")}”`),
        body: [say(msg`The journal asks for one.`)],
      };
    case "statement_there":
      return {
        title: say(msg`Statement on “${v("name")}”: there`),
        body: [say(msg`Only its heading was looked for. What it says was not checked.`)],
      };
    case "style_other":
      return {
        title: say(msg`Reference style: ${v("style")}; the journal asks for ${v("wanted")}`),
      };
    case "style_same":
      return { title: say(msg`Reference style: ${v("style")}`) };
    case "style_unread":
      return {
        title: say(msg`Reference style: not checked`),
        body: [say(msg`The text does not name a style. The journal asks for ${v("wanted")}.`)],
      };
    case "format_other":
      return {
        title: plural(n, {
          one: "# figure is in a format the journal does not take",
          other: "# figures are in a format the journal does not take",
        }),
        body: [say(msg`Found: ${v("found")}. The journal takes: ${v("wanted")}.`)],
      };
    case "format_same":
      return {
        title: plural(n, {
          one: "The format of # figure is one the journal takes",
          other: "The formats of # figures are ones the journal takes",
        }),
        body: [say(msg`The journal takes: ${v("wanted")}.`)],
      };
    case "format_unread":
      return {
        title: plural(n, {
          one: "Format of # figure: not checked",
          other: "Formats of # figures: not checked",
        }),
        body: [
          say(
            msg`The text does not say the format of the file. The journal takes: ${v("wanted")}.`,
          ),
        ],
      };

    case "item_present":
      return {
        title: say(msg`${v("item")}: present`),
        body: [
          v("found") === "model"
            ? say(msg`Suggested by the agent, confirmed by ${v("by")}.`)
            : say(msg`Pointed at by ${v("by")}.`),
        ],
      };
    case "item_partial":
      return {
        title: say(msg`${v("item")}: partial`),
        body: [v("reason") === "" ? say(msg`It answers a part of the item.`) : v("reason")],
      };
    case "item_missing":
      return {
        title: say(msg`${v("item")}: missing`),
        body: [
          v("found") === "model"
            ? say(
                msg`No passage was found. The search can miss one: if it is in the text, point at it.`,
              )
            : say(msg`${v("by")} said that nothing in the text answers it.`),
        ],
      };
    case "item_na":
      return {
        title: say(msg`${v("item")}: does not apply`),
        body: [say(msg`Reason: ${v("reason")}`)],
      };
    case "item_unlooked":
      return {
        title: say(msg`${v("item")}: not checked`),
        body: [say(msg`Nobody has looked for it in the text yet.`)],
      };
    case "item_suggested":
      return {
        title: say(msg`${v("item")}: to confirm`),
        body: [
          ...(v("reason") === "" ? [] : [v("reason")]),
          say(msg`Suggested by the agent. It counts as present when you confirm it.`),
        ],
      };
    case "item_lost":
      return {
        title: say(msg`${v("item")}: its passage is not in the text any more`),
        body: [say(msg`These were its words. Point at the ones that answer the item now.`)],
      };

    case "test_differs":
      return {
        title: say(msg`The text says p ${v("reported")}; the test gives ${v("again")}`),
        body: [
          say(
            msg`Rounding of the statistic was allowed for. A test of one side is recognised only when the text says it.`,
          ),
        ],
      };
    case "tests_agree":
      return {
        title: plural(n, {
          one: "The p-value of # test is the one its statistic gives",
          other: "The p-values of # tests are the ones their statistics give",
        }),
      };
    case "mean_impossible":
      return {
        title: say(msg`A mean of ${v("mean")} is not possible with n = ${v("n")}`),
        body: [say(msg`This holds only when each answer is a whole number.`)],
      };
    case "percent_differs":
      return {
        title: say(
          msg`${v("part")} of ${v("whole")} is ${v("again")} %, and the text says ${v("written")} %`,
        ),
      };
    case "percents_agree":
      return {
        title: plural(n, {
          one: "# percentage is the one its count gives",
          other: "# percentages are the ones their counts give",
        }),
      };
    case "parts_differ":
      return {
        title: say(msg`The parts of Table ${v("table")} add up to ${v("total")} %`),
        body: [say(msg`Rounding explains at most ${v("room")}.`)],
      };
    case "sizes_differ":
      return {
        title:
          v("place") === "table"
            ? say(msg`The abstract says ${v("abstract")}, Table ${v("number")} says ${v("other")}`)
            : v("place") === "figure"
              ? say(
                  msg`The abstract says ${v("abstract")}, Figure ${v("number")} says ${v("other")}`,
                )
              : say(msg`The abstract says ${v("abstract")}, the methods say ${v("other")}`),
      };
    case "value_lost":
      return {
        title: say(msg`The value ${v("name")} is not in an accepted claim`),
        body: [
          ...(v("reason") === "" ? [] : [v("reason")]),
          say(msg`The PDF shows ?? in its place.`),
        ],
      };
    case "value_newer":
      return {
        title: say(msg`The value ${v("value")} has a newer one`),
        body: [
          v("now") === ""
            ? say(msg`Its table was kept again, and the new one does not have this number.`)
            : say(msg`Its table was kept again, and says ${v("now")}.`),
          say(msg`The text and the PDF keep ${v("value")} until you choose another.`),
        ],
      };
    case "result_newer":
      return {
        title: say(msg`${v("title")} has a newer one`),
        body: [
          v("newer") === v("title")
            ? say(msg`It was kept again since, and it is not the same.`)
            : say(msg`It was kept again since, as ${v("newer")}, and it is not the same.`),
          say(msg`The PDF shows the one the text names until you choose the newer one.`),
        ],
      };
    case "value_old_data":
      return {
        title: say(msg`The value ${v("value")} comes from data that changed`),
        body: [
          say(msg`Its table was made with an earlier version of ${v("data")}.`),
          say(
            msg`Run its analysis again and keep what comes out, to know whether it is still the same.`,
          ),
        ],
      };
    case "result_old_data":
      return {
        title: say(msg`${v("title")} was made with data that changed`),
        body: [
          say(msg`Made with an earlier version of ${v("data")}.`),
          say(
            msg`Run its analysis again and keep what comes out, to know whether it is still the same.`,
          ),
        ],
      };
    case "values_same":
      return {
        title: plural(n, {
          one: "# value is the same as in its claim",
          other: "# values are the same as in their claims",
        }),
        body: [say(msg`Values written with the claims cannot differ.`)],
      };
    case "typed_same":
      return {
        title: plural(n, {
          one: "# typed number is the same as a value of a claim",
          other: "# typed numbers are the same as values of the claims",
        }),
      };
    case "unit_differs":
      return {
        title: say(msg`${v("value")} is in ${v("unit")}, and the text says ${v("said")}`),
        body: [say(msg`Its table gives it in ${v("unit")}.`)],
      };
    case "units_same":
      return {
        title: plural(n, {
          one: "# number has in the text the unit its table gives",
          other: "# numbers have in the text the unit their table gives",
        }),
      };
    case "typed_unlinked":
      return {
        title: plural(n, {
          one: "# typed number is tied to no claim: not checked",
          other: "# typed numbers are tied to no claim: not checked",
        }),
        body: [say(msg`Nothing in the project says what they should be.`)],
      };
    case "table_image":
      return {
        title: say(msg`Table ${v("table")} is an image: its numbers were not checked`),
        body: [say(msg`The check reads text only.`)],
      };
    case "tables_kept":
      return {
        title: plural(n, {
          one: "# table comes from an analysis: its numbers were not checked",
          other: "# tables come from an analysis: their numbers were not checked",
        }),
        body: [say(msg`The text holds the name of the table and not its numbers.`)],
      };
    case "figures_unread":
      return {
        title: plural(n, {
          one: "What # figure shows: not checked",
          other: "What # figures show: not checked",
        }),
        body: [say(msg`The check reads text only.`)],
      };

    case "key_unknown":
      return {
        title: say(msg`${v("key")} is not in the library`),
        body: [say(msg`Nothing about it could be checked.`)],
      };
    case "retracted":
      return {
        title: say(msg`${v("key")} was reported as retracted`),
        body: [
          v("title"),
          v("on") === ""
            ? say(msg`Reported by ${providers(v("by"))}. Last looked up on ${dayOf(v("asked"))}.`)
            : say(
                msg`Notice of retraction: ${providers(v("by"))}, ${dayOf(v("on"))}. Last looked up on ${dayOf(v("asked"))}.`,
              ),
          ...(v("decision") === "rejected"
            ? [say(msg`Somebody in the project answered that it is not so.`)]
            : []),
        ],
      };
    case "noticed": {
      const on = v("on") === "" ? "" : ` ${dayOf(v("on"))}.`;
      const doi = v("doi") === "" ? "" : ` https://doi.org/${v("doi")}`;
      return {
        title:
          v("kind") === "correction"
            ? say(msg`${v("key")} was corrected`)
            : v("kind") === "concern"
              ? say(msg`${v("key")} has an expression of concern`)
              : say(msg`A part of ${v("key")} was retracted`),
        body: [v("title"), `${say(msg`Read the notice before you rest on it.`)}${on}${doi}`],
      };
    }
    case "retractions_none":
      return {
        title: plural(n, {
          one: "No retraction was reported for # reference",
          other: "No retraction was reported for # references",
        }),
        body: [
          say(msg`Looked up on ${dayOf(v("since"))}. What happened after that day is not known.`),
        ],
      };
    case "retractions_unasked": {
      const noDoi = Number(v("noDoi"));
      return {
        title: plural(n, {
          one: "Retraction of # reference: not checked",
          other: "Retractions of # references: not checked",
        }),
        body: [
          noDoi === n
            ? say(msg`They have no DOI, so they could not be looked up.`)
            : say(
                msg`They were never looked up. In the Library, “Complete this library” looks them up.`,
              ),
          ...(noDoi > 0 && noDoi < n
            ? [
                plural(noDoi, {
                  one: "# of them has no DOI and cannot be looked up.",
                  other: "# of them have no DOI and cannot be looked up.",
                }),
              ]
            : []),
        ],
      };
    }
    case "source_not_found":
      return {
        title: say(msg`${v("key")} was not found in any source`),
        body: [
          v("title"),
          say(msg`It may still exist: old reports and theses are often not listed.`),
        ],
      };
    case "bib_differs":
      return { title: say(msg`${v("key")}: ${say(FIELDS[v("field")] ?? msg`it differs`)}`) };
    case "bib_agrees":
      return {
        title: plural(n, {
          one: "# reference agrees with the library",
          other: "# references agree with the library",
        }),
        body: [say(msg`Title, year and authors are the same.`)],
      };
    case "bib_made":
      return {
        title: say(msg`The bibliography is made from the library`),
        body: [say(msg`Its titles, years and authors are the ones of the library.`)],
      };
    case "bib_absent":
      return {
        title: say(msg`Titles, years and authors: not checked`),
        body: [
          say(
            msg`The bibliography of the manuscript was not found. Making the PDF writes it from the library.`,
          ),
        ],
      };
    case "copies_found":
      return {
        title: plural(n, {
          one: "# word is the same as in a source",
          other: "# words are the same as in a source",
        }),
        body: [v("title"), say(msg`They are not between quotation marks.`)],
      };
    case "copies_none":
      return {
        title: say(msg`No words copied from a source were found`),
        body: [
          plural(n, {
            one: "Looked for in the full text of # reference.",
            other: "Looked for in the full texts of # references.",
          }),
        ],
      };
    case "copies_unread":
      return {
        title:
          v("sources") === "0"
            ? say(msg`Words copied from a source: not checked`)
            : say(msg`Words copied from a source: not all was checked`),
        body: [
          v("sources") === "0"
            ? say(msg`No reference of your library has its full text here.`)
            : say(msg`The text could not be compared with every reference that has its full text.`),
        ],
      };

    case "claim_unsupported":
      return { title: say(msg`${v("id")} has no passage that supports it`), body: [v("text")] };
    case "claim_mentioned":
      return {
        title: say(msg`${v("id")} is only mentioned by its passages`),
        body: [v("text"), say(msg`None of them is marked as supporting it.`)],
      };
    case "claim_against": {
      const against = Number(v("against"));
      return {
        title: plural(against, {
          one: `${v("id")} has a passage against it`,
          other: `${v("id")} has # passages against it`,
        }),
        body: [v("text"), say(msg`${v("for")} for it, ${v("against")} against.`)],
      };
    }
    case "claim_one_source":
      return { title: say(msg`${v("id")} rests on one source`), body: [v("text")] };
    case "claim_unchecked":
      return {
        title: say(msg`${v("id")}: some checks were not made`),
        body: [
          v("text"),
          say(
            msg`Not checked: ${v("dimensions")
              .split(",")
              .map((id) => {
                const known = DIMENSIONS.find((one) => one.id === id);
                return known === undefined ? id : say(known.name).toLowerCase();
              })
              .join(", ")}.`,
          ),
        ],
      };
    case "claim_unreviewed":
      return {
        title:
          v("where") === "abstract"
            ? say(msg`${v("id")} is in the abstract and no panel reviewed it`)
            : say(msg`${v("id")} is in the conclusions and no panel reviewed it`),
        body: [
          v("text"),
          say(
            msg`A panel is several AI reviewers who read the claim without seeing each other, and you answer them. Nothing starts until you say so.`,
          ),
        ],
      };
    case "claims_supported":
      return {
        title: plural(n, {
          one: "# claim has passages from two sources or more",
          other: "# claims have passages from two sources or more",
        }),
        body: [say(msg`What each one still lacks is in Claims.`)],
      };
    case "equations_proved":
      return {
        title: plural(n, {
          one: "# equation is proved by its theorem",
          other: "# equations are proved by their theorems",
        }),
      };
    case "statements_proved":
      return {
        title: plural(n, {
          one: "# statement of the text is proved by its theorem",
          other: "# statements of the text are proved by their theorems",
        }),
      };
    case "equation_differs": {
      const why = v("why");
      return {
        title:
          why === "equation"
            ? say(msg`${v("label")} changed since it was compared with its theorem`)
            : why === "other"
              ? say(msg`The theorem of ${v("label")} states something else now`)
              : say(msg`The theorem of ${v("label")} is not proved now`),
        body: [say(msg`${v("name")}, in ${v("path")}.`)],
      };
    }
    case "claims_none":
      return {
        title: say(msg`No claim of the project is used in the text: not checked`),
        body: [say(msg`A claim is known here by the values of it that the text shows.`)],
      };
    case "sentence_unlinked":
      return {
        title: say(msg`This sentence looks like a claim and is tied to none`),
        body: [say(msg`Found by the words it uses. It may not be a claim.`)],
      };

    case "review_concern":
    case "review_split":
      return {
        title: v("title"),
        body: [
          finding.kind === "review_split"
            ? say(msg`The reviewers disagree: ${v("held")} of ${v("of")} hold that it stands.`)
            : say(msg`${v("held")} of ${v("of")} reviewers.`),
          v("why"),
          say(msg`What would settle it: ${v("settles")}`),
        ],
      };
    case "review_settled":
      return {
        title: plural(n, { one: "# concern was settled", other: "# concerns were settled" }),
      };
  }
}

/** The two versions of a reference, one under the other. */
export const sumOf = (finding: Finding): string | undefined =>
  finding.kind === "bib_differs"
    ? `${say(msg`in the text`)}: ${finding.values.text}\n${say(msg`in the library`)}: ${finding.values.library}`
    : finding.sum;

/** How a section stands, for its heading: "2 to look at, 1 not checked". There is no total of the check. */
export function countOf(section: Section): string {
  const live = section.findings.filter(({ aside }) => aside === undefined);
  const of = (test: (one: Finding) => boolean) => live.filter(test).length;
  if (section.id === "list") {
    const [present, partial, missing, na, confirm] = [
      of(({ kind }) => kind === "item_present"),
      of(({ kind }) => kind === "item_partial"),
      of(({ kind }) => kind === "item_missing" || kind === "item_lost"),
      of(({ kind }) => kind === "item_na"),
      of(({ kind }) => kind === "item_suggested"),
    ];
    const unlooked = of(({ kind }) => kind === "item_unlooked");
    return [
      present > 0 && say(msg`${present} present`),
      partial > 0 && say(msg`${partial} partial`),
      missing > 0 && say(msg`${missing} missing`),
      confirm > 0 && say(msg`${confirm} to confirm`),
      na > 0 && plural(na, { one: "# does not apply", other: "# do not apply" }),
      unlooked > 0 && say(msg`${unlooked} not checked`),
    ]
      .filter((part) => part !== false)
      .join(", ");
  }
  const [look, split, unchecked] = [
    of(({ state }) => state === "look"),
    of(({ state }) => state === "split"),
    of(({ state }) => state === "unchecked"),
  ];
  return [
    look > 0 ? say(msg`${look} to look at`) : say(msg`nothing to look at`),
    split > 0 && plural(split, { one: "# disagreement", other: "# disagreements" }),
    unchecked > 0 && say(msg`${unchecked} not checked`),
  ]
    .filter((part) => part !== false)
    .join(", ");
}

/** What a section cannot see, said under its rows. */
export function limitOf(section: SectionId, check: Check): string {
  switch (section) {
    case "rules":
      return check.rules === undefined
        ? ""
        : say(
            msg`Rules change. These were taken on ${dayOf(check.rules.takenOn)} from: ${check.rules.source}.`,
          );
    case "list": {
      if (check.list === undefined) return "";
      const { name, version, doesNotCover } = check.list;
      const named = version === undefined ? name : say(msg`${name}, version ${version}`);
      return doesNotCover === undefined
        ? say(msg`${named}. Nobody wrote what it does not cover.`)
        : say(msg`${named}. It does not cover: ${doesNotCover}`);
    }
    case "numbers":
      return say(
        msg`A finding is a question, not an error. How often this check is wrong has not been measured yet.`,
      );
    case "references":
    case "claims":
      return "";
    case "review":
      return say(
        msg`The reviewers read it without seeing each other. Those that are models can share the same mistakes. They do not say accept or reject.`,
      );
  }
}

/** What each check can miss, for its question in the menu. */
export const MISSES: readonly (readonly [ReturnType<typeof msg>, ReturnType<typeof msg>])[] = [
  [
    SECTION_NAMES.rules,
    msg`Only what the set of rules says is checked. Sections and statements are looked for by their headings, and what they say is not read.`,
  ],
  [
    SECTION_NAMES.list,
    msg`The agent can miss a passage, or suggest one that does not answer the item. An item is present only when you say so.`,
  ],
  [
    SECTION_NAMES.numbers,
    msg`Numbers are read from the text by their usual form. A test, a mean or a percentage written in another way is not seen, and images are not read.`,
  ],
  [
    SECTION_NAMES.references,
    msg`Retractions are known up to the day they were last looked up, and only for works with a DOI. Copied words are looked for in the full texts of your library: eight or more together, in the same order.`,
  ],
  [
    SECTION_NAMES.claims,
    msg`A claim is known by the values of it that the text shows. Sentences that look like a claim are found by a few words, in English and in Spanish.`,
  ],
  [
    SECTION_NAMES.review,
    msg`The last review that ended is shown, and the text may have changed after it.`,
  ],
];

/** The list as a text, to keep or to send: what it says, never a grade. */
export function asText(view: CheckView, check: Check): string {
  const out = [
    say(msg`Check before submitting: ${view.path}`),
    say(
      msg`Made on ${dayOf(check.at)}. There is no score: what is ready to send is for the authors to decide.`,
    ),
    ...(check.rules === undefined
      ? []
      : [
          say(
            msg`Rules: ${check.rules.name}, taken on ${dayOf(check.rules.takenOn)} from ${check.rules.source}.`,
          ),
        ]),
  ];
  const marks = {
    look: say(msg`look`),
    there: say(msg`there`),
    unchecked: say(msg`not checked`),
    na: say(msg`does not apply`),
    split: say(msg`disagreement`),
  };
  for (const section of check.sections) {
    out.push(
      "",
      `${say(SECTION_NAMES[section.id])}: ${section.findings.length === 0 ? say(msg`not checked`) : countOf(section)}`,
    );
    for (const finding of section.findings) {
      const { title, body = [] } = wordsOf(finding);
      const mark = finding.aside === undefined ? marks[finding.state] : say(msg`set aside`);
      out.push(`- [${mark}] ${title}`);
      for (const passage of finding.passages) {
        const at = passage.from ?? placeOf(passage, view.path);
        out.push(`    “${passage.quote}”${at === "" ? "" : ` (${at})`}`);
      }
      const sum = sumOf(finding);
      if (sum !== undefined) out.push(...sum.split("\n").map((line) => `    ${line}`));
      out.push(...body.filter((line) => line !== "").map((line) => `    ${line}`));
      if (finding.aside !== undefined) out.push(`    ${say(msg`Reason: ${finding.aside.reason}`)}`);
    }
    const limit = limitOf(section.id, check);
    if (limit !== "") out.push(`  ${limit}`);
  }
  if (view.statement.text !== "")
    out.push("", say(msg`Statement on the use of AI`), view.statement.text);
  return `${out.join("\n")}\n`;
}
