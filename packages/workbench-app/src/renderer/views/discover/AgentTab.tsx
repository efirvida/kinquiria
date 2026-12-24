import { Trans, useLingui } from "@lingui/react/macro";
import { useEvent, useRequest } from "../../bridge/bridge";
import { Fold } from "../../ui/Fold";
import { SessionTranscript } from "../agent/SessionTranscript";
import { type AgentContext, LibraryAgent } from "../library/LibraryAgent";
import { yearsWords } from "./found";
import type { RunResult } from "./types";

/** What the person set when asking (*What the agent looks for…*): it applies to every run of the search. */
function Criteria({
  sessionId,
  opened,
  nameOf,
}: {
  sessionId: string;
  opened: boolean;
  nameOf(id: string): string;
}) {
  const { t, i18n } = useLingui();
  const read = useRequest("discover.session", { sessionId });
  useEvent("discover.changed", read.reload);
  useEvent("agent.state", read.reload);
  const c = read.data;
  const number = (n: number) => n.toLocaleString(i18n.locale);
  const used = number(c?.screened ?? 0);
  const limit = c?.screenLimit;
  const unset = t`Not set`;
  return (
    <Fold
      id="run-criteria"
      label={<Trans>What the agent looks for</Trans>}
      opened={opened}
      end={<span className="meta">{c !== undefined && <Trans>{used} read</Trans>}</span>}
    >
      {c === undefined ? (
        <p className="ref-line">{read.error}</p>
      ) : (
        <>
          <dl className="ref-dl is-wide">
            {(
              [
                [t`Relevant if`, c.include ?? unset],
                [t`Not relevant if`, c.exclude ?? unset],
                [
                  t`The agent reads`,
                  limit
                    ? t`${number(limit)} works at most, ${used} until now`
                    : t`every work, ${used} until now`,
                ],
                [t`Sources`, c.providers?.map(nameOf).join(", ") || unset],
                [t`Years`, yearsWords(c.yearFrom, c.yearTo) ?? unset],
              ] as const
            ).map(([label, value]) => (
              <div className="ref-dl-row" key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="meta">
            <Trans>
              Set when you asked. It applies to every run of this search and cannot be changed here.
            </Trans>
          </p>
        </>
      )}
    </Fold>
  );
}

const add = (values: readonly number[]) => values.reduce((all, value) => all + value, 0);

/** What was done with what the sources sent: merged, checked and read. */
function Steps({ runs }: { runs: readonly RunResult[] }) {
  const { t, i18n } = useLingui();
  const number = (n: number) => n.toLocaleString(i18n.locale);
  const works = runs.flatMap(({ results }) => results);
  const suggested = works.flatMap(({ relevance }) => {
    const { packet, model } = relevance.by === "agent" ? relevance : (relevance.proposal ?? {});
    return packet === undefined ? [] : [{ packet, model }];
  });
  const checks = runs.flatMap(({ run }) => run.doiChecks ?? []);
  const hits = add(runs.map(({ run }) => run.hits));
  const found = add(runs.map(({ run }) => run.found));
  const titles = suggested.filter(({ packet }) => packet === "titles_only").length;
  const models = [...new Set(suggested.flatMap(({ model }) => model ?? []))].join(", ");
  const requested = number(add(checks.map((c) => c.requested)));
  const checked = number(add(checks.map((c) => c.checked)));
  const cached = number(add(checks.map((c) => c.cached)));
  const skipped = number(add(checks.map((c) => c.skipped)));
  const unverified = number(add(checks.map((c) => c.unverified)));
  return (
    <Fold id="run-details" label={<Trans>How the list was made</Trans>}>
      <dl className="ref-dl is-wide">
        {[
          [
            t`Merged`,
            t`${number(found)} works from ${number(hits)} records: ${number(Math.max(0, hits - found))} were repeated`,
          ],
          [
            t`DOI checks`,
            checks.length === 0
              ? t`This search did not record them`
              : t`${requested} asked for: ${checked} checked, ${cached} known, ${skipped} skipped, ${unverified} without an answer`,
          ],
          ...(suggested.length === 0
            ? []
            : [
                [
                  t`Read by the agent`,
                  t`${number(suggested.length)} works: ${number(titles)} from the title only, ${number(suggested.length - titles)} with the abstract`,
                ],
                [t`Model`, models],
              ]),
        ].map(([label, value]) => (
          <div className="ref-dl-row" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Fold>
  );
}

/** The Agent tab: the conversation of the search the agent made, or a question about the work selected. */
export function AgentTab({
  sessionId,
  runs,
  criteriaOpen,
  about,
  nameOf,
}: {
  sessionId: string | undefined;
  runs: readonly RunResult[];
  /** The person asked to see what the agent looks for. */
  criteriaOpen: boolean;
  about: AgentContext | undefined;
  nameOf(id: string): string;
}) {
  const steps = runs.length > 0 && <Steps runs={runs} />;
  if (sessionId === undefined) return <LibraryAgent about={about}>{steps}</LibraryAgent>;
  return (
    <SessionTranscript key={sessionId} sessionId={sessionId}>
      <Criteria sessionId={sessionId} opened={criteriaOpen} nameOf={nameOf} />
      {steps}
    </SessionTranscript>
  );
}
