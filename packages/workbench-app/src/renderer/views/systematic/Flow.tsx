import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { goReference, HREF } from "../../route";
import { RetractionMark } from "../../ui/RetractionMark";
import { providerName } from "../library/types";
import {
  afterNumber,
  type Counts,
  type FlowPart,
  type Review,
  readInFull,
} from "./systematic-model";

/** A number of the flow: where it is drawn, and the records it counts. */
interface Picked {
  readonly slot: string;
  readonly part: FlowPart;
  readonly criterion?: string;
}

/** The flow (reviews.html#flow), counted from the records every time; every number opens its works in the dock. */
export function useFlow({
  active,
  review,
  onDetails,
}: {
  active: boolean;
  review: Review | undefined;
  onDetails(): void;
}): { main: ReactNode; details: ReactNode } {
  const { t, i18n } = useLingui();
  const [picked, setPicked] = useState<Picked>();
  const id = review?.id;
  const flow = useRequest("systematic.flow", active && id !== undefined ? { id } : null);
  const works = useRequest(
    "systematic.flow.works",
    active && id !== undefined && picked !== undefined
      ? {
          id,
          part: picked.part,
          ...(picked.criterion === undefined ? {} : { criterion: picked.criterion }),
        }
      : null,
  );
  useEvent("systematic.changed", (changed) => {
    if (changed.id !== id) return;
    flow.reload();
    works.reload();
  });
  // A work of the review was retracted, or its text arrived.
  useEvent("library.changed", () => {
    flow.reload();
    works.reload();
  });
  // What each number says now: the one selected is the title of its works.
  const texts = new Map<string, string>();
  const num = (text: string, part: FlowPart, criterion?: string, slot: string = part) => {
    const at = criterion === undefined ? slot : `${slot} ${criterion}`;
    texts.set(at, text);
    return (
      <button
        className="rv-num"
        type="button"
        aria-pressed={picked?.slot === at}
        onClick={() => {
          setPicked({ slot: at, part, ...(criterion === undefined ? {} : { criterion }) });
          onDetails();
        }}
      >
        {text}
      </button>
    );
  };
  const reasons = (counts: Counts, part: FlowPart) =>
    counts.excludedBy.length > 0 && (
      <ul>
        {counts.excludedBy.map(({ criterion, count }) => {
          const text = review?.protocol.criteria.find((one) => one.id === criterion)?.text;
          return (
            <li key={criterion}>
              {num(
                `${i18n.number(count)} ${text === undefined ? criterion : afterNumber(text)}`,
                part,
                criterion,
              )}
            </li>
          );
        })}
      </ul>
    );
  const data = flow.data;
  let main: ReactNode = null;
  if (data !== undefined) {
    const { abstract, full, agent } = data;
    const read = readInFull(full);
    const undecided = read - full.exclude - full.include;
    const changed = i18n.number(agent.changed);
    const elsewhere = data.elsewhere.reduce((sum, { count }) => sum + count, 0);
    const heard = (from: (typeof data.elsewhere)[number]["from"], n: number) =>
      ({
        references: plural(n, {
          one: "# from the references of other works",
          other: "# from the references of other works",
        }),
        person: plural(n, { one: "# that somebody suggested", other: "# that somebody suggested" }),
        other: plural(n, { one: "# from another place", other: "# from another place" }),
      })[from];
    main = (
      <>
        <div className="rv-flow">
          <div className="rv-step">
            {num(plural(data.found, { one: "# found", other: "# found" }), "found")}
            {data.bySource.length > 0 && (
              <p className="meta">
                {data.bySource
                  .map(({ provider, kept }) => `${providerName(provider)} ${i18n.number(kept)}`)
                  .join(", ")}
              </p>
            )}
          </div>
          {data.notRead.length + data.silent.length > 0 ? (
            <div className="rv-apart">
              {data.notRead.map(({ provider, returned, total }) => {
                const name = providerName(provider);
                const first = i18n.number(returned);
                const all = i18n.number(total);
                return (
                  <p className="meta" key={provider}>
                    {t`${name} gave the first ${first} of ${all} matches.`}{" "}
                    {plural(total - returned, {
                      one: "The other # was not read.",
                      other: "The other # were not read.",
                    })}
                  </p>
                );
              })}
              {data.silent.map(({ provider, detail }) => {
                const name = providerName(provider);
                return (
                  <p className="meta" key={provider}>
                    {t`${name} did not answer.`}
                    {detail !== undefined && ` ${detail}`}
                  </p>
                );
              })}
            </div>
          ) : (
            <div />
          )}
          <div className="rv-step">
            {num(
              plural(data.different, { one: "# different work", other: "# different works" }),
              "found",
              undefined,
              "different",
            )}
          </div>
          <div className="rv-apart">
            {num(plural(data.twice, { one: "# found twice", other: "# found twice" }), "twice")}
            {elsewhere > 0 && (
              <>
                <div>
                  {num(
                    plural(elsewhere, {
                      one: "# added from elsewhere",
                      other: "# added from elsewhere",
                    }),
                    "elsewhere",
                  )}
                </div>
                <ul>
                  {data.elsewhere.map(({ from, count }) => (
                    <li key={from}>{num(heard(from, count), "elsewhere", from)}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <div className="rv-step">
            {num(
              plural(data.different - abstract.todo, {
                one: "# screened by title and abstract",
                other: "# screened by title and abstract",
              }),
              "screened",
            )}
          </div>
          <div className="rv-apart">
            {num(plural(abstract.exclude, { one: "# excluded", other: "# excluded" }), "excluded")}
            {reasons(abstract, "excluded")}
            <ul>
              <li>
                {num(plural(abstract.unclear, { one: "# unclear", other: "# unclear" }), "unclear")}
              </li>
              <li>
                {num(
                  plural(abstract.todo, { one: "# not decided yet", other: "# not decided yet" }),
                  "todo",
                )}
              </li>
              <li>
                {num(
                  plural(abstract.conflict, {
                    one: "# disagreement, not settled",
                    other: "# disagreements, not settled",
                  }),
                  "conflict",
                )}
              </li>
            </ul>
          </div>
          <div className="rv-step">
            {num(
              plural(abstract.include, {
                one: "# full text to read",
                other: "# full texts to read",
              }),
              "toRead",
            )}
          </div>
          <div className="rv-apart">
            {num(
              plural(data.noText, {
                one: "# could not be obtained",
                other: "# could not be obtained",
              }),
              "noText",
            )}
          </div>
          <div className="rv-step">
            {num(plural(read, { one: "# read in full", other: "# read in full" }), "read")}
          </div>
          <div className="rv-apart">
            {num(plural(full.exclude, { one: "# excluded", other: "# excluded" }), "fullExcluded")}
            {reasons(full, "fullExcluded")}
            <ul>
              <li>
                {num(
                  plural(undecided, { one: "# not decided yet", other: "# not decided yet" }),
                  "fullTodo",
                )}
              </li>
            </ul>
          </div>
          <div className="rv-step is-last">
            {num(plural(full.include, { one: "# included", other: "# included" }), "included")}
          </div>
          {data.retracted > 0 && (
            <div className="rv-apart">
              {num(
                plural(data.retracted, {
                  one: "# retracted, or reported as retracted",
                  other: "# retracted, or reported as retracted",
                }),
                "retracted",
              )}
            </div>
          )}
        </div>
        {(agent.decisions > 0 || review?.protocol.readers === "agent") && (
          <p className="meta">
            {plural(agent.decisions, {
              one: `The agent made # decision as second reader, and you changed ${changed}.`,
              other: `The agent made # decisions as second reader, and you changed ${changed}.`,
            })}{" "}
            <Trans>
              Its accuracy on this question is <b>not measured</b>.
            </Trans>
          </p>
        )}
      </>
    );
  } else if (flow.error !== undefined) main = <p className="meta">{flow.error}</p>;

  const list = works.data;
  const shown = list?.works.length ?? 0;
  const total = list?.total ?? 0;
  const details =
    picked === undefined ? undefined : (
      <section className="ref-sec">
        <h2 className="ref-title">{texts.get(picked.slot)}</h2>
        <ul className="lb-works">
          {list?.works.map((work) => (
            <li key={work.key}>
              {work.ref === undefined ? (
                work.title
              ) : (
                <a
                  href={HREF.library}
                  onClick={(event) => {
                    event.preventDefault();
                    goReference(work.ref as string);
                  }}
                >
                  {work.title}
                </a>
              )}
              {work.retraction !== undefined && " "}
              <RetractionMark mark={work.retraction} />
              <p className="meta">{work.meta}</p>
            </li>
          ))}
        </ul>
        {list !== undefined && total > shown && (
          <p className="meta">{t`${shown} of ${total} works.`}</p>
        )}
        {works.error !== undefined && list === undefined && <p className="meta">{works.error}</p>}
      </section>
    );
  return {
    main: (
      <section className="rv-part rv-scroll" id="part-flow" aria-label={t`Flow`} hidden={!active}>
        {main}
      </section>
    ),
    details,
  };
}
