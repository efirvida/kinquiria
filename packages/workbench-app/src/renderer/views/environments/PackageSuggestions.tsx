import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { LineDiff, ProposalHead } from "../../ui/Diff";
import { changeRows } from "../../ui/diff-rows";
import { Fold } from "../../ui/Fold";
import { size } from "../../ui/file-size";
import { relativeTime } from "../../ui/relativeTime";

type Suggestion = Methods["environments.suggestions"]["result"]["suggestions"][number];
type Preview = Methods["environments.suggestion.preview"]["result"];
/** What the person did with one in this window: the line that stays in its place. */
type Answer = "installing" | "installed" | "rejected";

const nameOf = (spec: string): string => spec.split(/[<>=!~]/)[0] ?? spec;
const total = (packages: Preview["added"]): number =>
  packages.reduce((sum, { sizeBytes = 0 }) => sum + sizeBytes, 0);

/** The packages the agent suggests: the ones that wait, and the ones answered here, which keep their place. */
export function usePackageSuggestions() {
  const bridge = useBridge();
  const list = useRequest("environments.suggestions", {});
  useEvent("environments.changed", list.reload);
  useEvent("agent.state", list.reload);
  const [answered, setAnswered] = useState<
    readonly { readonly suggestion: Suggestion; readonly answer: Answer }[]
  >([]);
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map());

  const answerOf = ({ id, installing }: Suggestion): Answer | undefined =>
    answered.find(({ suggestion }) => suggestion.id === id)?.answer ??
    (installing === true ? "installing" : undefined);
  const here = list.data?.suggestions ?? [];
  const cards = [
    ...here,
    ...answered
      .map(({ suggestion }) => suggestion)
      .filter(({ id }) => !here.some((one) => one.id === id)),
  ]
    .sort((a, b) => a.ts.localeCompare(b.ts))
    .map((suggestion) => ({
      suggestion,
      answer: answerOf(suggestion),
      failure: failures.get(suggestion.id),
    }));

  const say = (suggestion: Suggestion, answer?: Answer) =>
    setAnswered((all) => [
      ...all.filter((one) => one.suggestion.id !== suggestion.id),
      ...(answer === undefined ? [] : [{ suggestion, answer }]),
    ]);
  const decide = async (suggestion: Suggestion, accept: boolean) => {
    const { id } = suggestion;
    setFailures((all) => new Map([...all].filter(([key]) => key !== id)));
    say(suggestion, accept ? "installing" : "rejected");
    try {
      if (accept) await bridge.request("environments.suggestion.accept", { id });
      else await bridge.request("environments.suggestion.reject", { id });
      if (accept) say(suggestion, "installed");
    } catch (error) {
      say(suggestion);
      setFailures((all) => new Map(all).set(id, messageOf(error)));
    }
  };
  return {
    cards,
    waiting: cards.filter(({ answer }) => answer === undefined).length,
    decide: (suggestion: Suggestion, accept: boolean) => void decide(suggestion, accept),
  };
}

/** The dock's Review panel of Environments (environments.html): each suggestion with what would change, and the person's answer. */
export function PackageSuggestions({
  cards,
  decide,
}: Pick<ReturnType<typeof usePackageSuggestions>, "cards" | "decide">) {
  const { t } = useLingui();
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls is reached with the keyboard
    <section className="dock-scroll" tabIndex={0} aria-label={t`Suggestions`}>
      {cards.map(({ suggestion, answer, failure }) =>
        answer === undefined ? (
          <Card
            key={suggestion.id}
            suggestion={suggestion}
            failure={failure}
            onDecide={(accept) => decide(suggestion, accept)}
          />
        ) : (
          <p className="saved-line" role="status" key={suggestion.id}>
            {answer === "rejected"
              ? t`Rejected.`
              : answer === "installed"
                ? t`Accepted. It is installed.`
                : t`Accepted. It is being installed; the bell shows how far it is.`}
          </p>
        ),
      )}
    </section>
  );
}

function Card({
  suggestion,
  failure,
  onDecide,
}: {
  suggestion: Suggestion;
  failure: string | undefined;
  onDecide(accept: boolean): void;
}) {
  const { t } = useLingui();
  const { id, environment, exists, packages, reason, ts } = suggestion;
  const preview = useRequest("environments.suggestion.preview", { id });
  const what = packages.join(", ");
  return (
    <article
      className="proposal"
      aria-label={exists ? t`Suggestion: add ${what}` : t`Suggestion: create ${environment}`}
    >
      <ProposalHead end={<span className="when">{relativeTime(ts)}</span>}>
        <Trans>The agent suggests</Trans>
      </ProposalHead>
      <p className="prop-text">
        {exists ? (
          <Trans>
            Add <b>{what}</b> to {environment}.
          </Trans>
        ) : (
          <Trans>
            Create the environment <b>{environment}</b>, with {what}.
          </Trans>
        )}{" "}
        <Reason text={reason} />
      </p>
      <p className="meta">
        {preview.error ??
          (preview.data === undefined ? (
            t`Working out what would change…`
          ) : (
            <Cost {...preview.data} />
          ))}
      </p>
      {preview.data !== undefined && (
        <Fold label={t`Details`}>
          <Details preview={preview.data} asked={packages.map(nameOf)} />
        </Fold>
      )}
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          {failure}
        </p>
      )}
      <div className="card-actions">
        <button className="btn btn-sm btn-primary" type="button" onClick={() => onDecide(true)}>
          <Trans>Accept</Trans>
        </button>
        <button className="btn btn-sm" type="button" onClick={() => onDecide(false)}>
          <Trans>Reject</Trans>
        </button>
      </div>
    </article>
  );
}

/** The agent's sentence as plain text; only the names between backticks are drawn as code. */
const Reason = ({ text }: { text: string }) =>
  text
    .split("`")
    // biome-ignore lint/suspicious/noArrayIndexKey: the pieces are a fixed rendering of one sentence
    .map((piece, at) => (at % 2 === 1 ? <code key={at}>{piece}</code> : piece));

/** How much is downloaded and what else moves, in one line. */
function Cost({ exists, added, changed, removed }: Preview) {
  const { t } = useLingui();
  const count = added.length;
  const bytes = size(total(added));
  const others = changed.length + removed.length;
  if (!exists)
    return t`${plural(count, { one: "# package", other: "# packages" })}, ${bytes} to download.`;
  if (count + others === 0) return t`Nothing changes: it has this already.`;
  return [
    ...(count === 0
      ? []
      : [t`${plural(count, { one: "# package", other: "# packages" })}, ${bytes}.`]),
    ...(others === 0
      ? []
      : [
          t`${plural(others, { one: "# of its packages changes.", other: "# of its packages change." })}`,
        ]),
    t`Runs you already made keep the record of the versions they used.`,
  ].join(" ");
}

/** The line of pixi.toml, and every package that comes, changes or goes. */
function Details({ preview, asked }: { preview: Preview; asked: readonly string[] }) {
  const { t } = useLingui();
  const { exists, manifest, added, changed, removed } = preview;
  const named = added.filter(({ name }) => asked.includes(name));
  const needed = added.filter(({ name }) => !asked.includes(name));
  const rows = [
    ...(exists
      ? []
      : named.map((pkg) => ({ what: `${pkg.name} ${pkg.version}`, how: sizeOf(pkg) }))),
    ...(needed.length === 0
      ? []
      : [
          {
            what: t`${plural(needed.length, { one: "# package they need", other: "# packages they need" })}`,
            how: size(total(needed)),
          },
        ]),
    ...changed.map(({ name, from, to }) => ({ what: name, how: `${from} → ${to}` })),
    ...removed.map((name) => ({ what: name, how: t`removed` })),
  ];
  return (
    <>
      {exists && (
        <LineDiff
          rows={changeRows(manifest.before, manifest.after)}
          label={t`The change to pixi.toml`}
        />
      )}
      {rows.length > 0 && (
        <ul className="dialog-list">
          {rows.map(({ what, how }) => (
            <li key={what}>
              <span>{what}</span>
              <span className="year">{how}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
const sizeOf = ({ sizeBytes }: Preview["added"][number]): string => size(sizeBytes);
