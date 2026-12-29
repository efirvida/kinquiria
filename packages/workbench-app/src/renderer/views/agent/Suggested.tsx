import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useContext, useId, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { goFile, goNotebook, HREF, mapHref, noteHref } from "../../route";
import { LineDiff, ProposalHead, SuggestionCheck, WordDiff } from "../../ui/Diff";
import { changeRows, codeRows } from "../../ui/diff-rows";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { clock } from "../../ui/when";
import { SuggestionChecks } from "../../viewers/manuscript/SuggestionCard";
import { differenceOf, isStale } from "../../viewers/manuscript/suggestion";
import { mapName } from "../notes/note-text";
import { AskedFiles } from "./asked-files";

type Suggestion = Methods["agent.suggestions"]["result"]["suggestions"][number];

const linesOf = (text: string): number => text.replace(/\n$/, "").split("\n").length;
const isTex = (path: string): boolean => /\.tex$/i.test(path);
const inAnalysis = (path: string): boolean => /\.(py|ipynb)$/i.test(path);

/** The file, opened in the place where a person works on it. */
function FileLink({ path }: { path: string }) {
  const analysis = inAnalysis(path);
  return (
    <a
      className="cite"
      href={analysis ? HREF.notebook : HREF.files}
      onClick={(event) => {
        event.preventDefault();
        if (analysis) goNotebook(path);
        else goFile(path);
      }}
    >
      {path}
    </a>
  );
}

/** What the person decided, in the place of the card. */
function Decided({ suggestion }: { suggestion: Suggestion }) {
  const { path, note, change, status } = suggestion;
  const accepted = status === "accepted";
  return (
    <p className="saved-line is-answer" role="status">
      <Icon name={accepted ? "check-circle" : "minus-circle"} />
      <span>
        {accepted ? (
          note !== undefined ? (
            <>
              <Trans>Added to Notes:</Trans>{" "}
              <a className="cite" href={noteHref(path)}>
                {note.title}
              </a>
            </>
          ) : change.type === "create" ? (
            <>
              <Trans>Added</Trans> <FileLink path={path} />
            </>
          ) : (
            <>
              <Trans>Changed</Trans> <FileLink path={path} />
            </>
          )
        ) : note !== undefined ? (
          <Trans>Rejected. The suggestion is kept in the history.</Trans>
        ) : change.type === "create" ? (
          <Trans>Rejected. The file was not added.</Trans>
        ) : (
          <Trans>Rejected. The file was not changed.</Trans>
        )}
      </span>
    </p>
  );
}

/** What it is, in the words after "Agent proposes". */
const Kind = ({ note, change, map }: Suggestion) =>
  map !== undefined ? (
    <Trans>a card for a map</Trans>
  ) : note !== undefined ? (
    <Trans>a note</Trans>
  ) : change.type === "create" ? (
    <Trans>a new file</Trans>
  ) : (
    <Trans>a change in a file</Trans>
  );

/** Whether an answer to reviewers has every point they made, as the server compared them. */
function Quotes({ points, missing }: NonNullable<Suggestion["quotes"]>) {
  const { t } = useLingui();
  if (missing.length === 0)
    return (
      <SuggestionCheck icon="check">
        {plural(points, {
          one: "Checked: the point of the reviewers is quoted whole.",
          other: "Checked: the # points of the reviewers are quoted whole.",
        })}
      </SuggestionCheck>
    );
  const names = missing.map(({ by, point }) =>
    by === undefined ? t`point ${point}` : t`${by}, point ${point}`,
  );
  return (
    <SuggestionCheck icon="alert" warn>
      <Trans>
        <b>Not quoted whole:</b> {names.join("; ")}.
      </Trans>
    </SuggestionCheck>
  );
}

/** The note, the file or the change itself. */
function Content({ suggestion, title }: { suggestion: Suggestion; title: string }) {
  const { t } = useLingui();
  const { path, note, change, lines, rationale, map } = suggestion;
  const mapTitle = map === undefined ? "" : mapName(map);
  const heading = (children: ReactNode) => (
    <h2 className="note-title" id={title}>
      {children}
    </h2>
  );
  if (note !== undefined)
    return (
      <>
        {heading(note.title)}
        <div className="note-body">
          <MarkdownText text={note.text} math="displayed" />
        </div>
        {note.tags.length > 0 && (
          <p className="ag-tags">
            {note.tags.map(({ name, used }) => (
              <span
                className={used ? "tag tag-solid" : "tag tag-proposed"}
                title={used ? undefined : t`A new tag`}
                key={name}
              >
                {name}
              </span>
            ))}
          </p>
        )}
        <p className="proposal-where">
          {map === undefined ? (
            <Trans>Goes to Notes, in this project</Trans>
          ) : (
            <Trans>
              Goes to Notes, and on the map{" "}
              <a className="cite" href={mapHref(map)}>
                {mapTitle}
              </a>
            </Trans>
          )}
        </p>
      </>
    );
  if (change.type === "create") {
    const count = linesOf(change.content);
    return (
      <>
        {heading(
          <Trans>
            Add <code>{path}</code>?
          </Trans>,
        )}
        <p className="note-body">
          {rationale}{" "}
          {inAnalysis(path) && (
            <Trans>It opens in Analysis, where you can run and change it.</Trans>
          )}
        </p>
        <Fold
          label={<Trans>What is in the file</Trans>}
          end={<span className="meta">{plural(count, { one: "# line", other: "# lines" })}</span>}
        >
          <pre className="ag-command">
            <code>{change.content}</code>
          </pre>
        </Fold>
      </>
    );
  }
  const difference = differenceOf(change.quote, change.replacement);
  const unchanged = lines?.unchanged ?? 0;
  return (
    <>
      {heading(
        <Trans>
          Change <code>{path}</code>?
        </Trans>,
      )}
      {!isTex(path) && rationale !== undefined && <p className="note-body">{rationale}</p>}
      {isTex(path) || lines === undefined ? (
        <WordDiff removed={difference.removed} added={difference.added} />
      ) : (
        <>
          <LineDiff
            rows={[
              ...(lines.above === undefined ? [] : codeRows(lines.above)),
              ...changeRows(lines.before, lines.after),
            ]}
            label={t`The change`}
          />
          <p className="proposal-where">
            {unchanged > 0 &&
              `${plural(unchanged, {
                one: "# more line, unchanged, is not shown.",
                other: "# more lines, unchanged, are not shown.",
              })} `}
            <Trans>The file changes only if you accept.</Trans>
          </p>
        </>
      )}
      {isTex(path) && <SuggestionChecks proposal={suggestion} />}
    </>
  );
}

/**
 * What the agent offers to accept or reject, where it was offered (ADR-0035; agent.html, `section.proposal`). The server
 * keeps it: a session opened again, or a decision taken in another place, shows it as it stands.
 */
export function Suggested({ proposalId }: { proposalId: string }) {
  const bridge = useBridge();
  const title = useId();
  const { data, error, reload } = useRequest("agent.suggestions", { ids: [proposalId] });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const asked = useContext(AskedFiles);
  useEvent("suggestions.changed", reload);
  useEvent("files.changed", reload);
  const suggestion = data?.suggestions[0];
  if (suggestion === undefined)
    return error === undefined ? null : (
      <p className="notice is-error" role="alert">
        <Icon name="alert" />
        {error}
      </p>
    );
  if (suggestion.status === "accepted" || suggestion.status === "rejected")
    return <Decided suggestion={suggestion} />;
  if (asked.has(suggestion.path)) return null;
  const stale = isStale(suggestion);
  const decide = async (decision: "accept" | "reject") => {
    setBusy(true);
    setFailure(undefined);
    try {
      await bridge.request("agent.suggestion.decide", { proposalId, decision, confirmed: true });
    } catch (problem) {
      setFailure(messageOf(problem));
    }
    setBusy(false);
    reload();
  };
  return (
    <section className="proposal" aria-labelledby={title}>
      <ProposalHead
        what={<Kind {...suggestion} />}
        end={<span className="when">{clock(suggestion.ts)}</span>}
      >
        <Trans>Agent proposes</Trans>
      </ProposalHead>
      <Content suggestion={suggestion} title={title} />
      {stale && !isTex(suggestion.path) && (
        <SuggestionCheck icon="alert" warn>
          <Trans>
            <b>Out of date:</b> the file changed after this suggestion, so it cannot be accepted as
            it is. Ask the agent for it again.
          </Trans>
        </SuggestionCheck>
      )}
      {suggestion.quotes !== undefined && <Quotes {...suggestion.quotes} />}
      {failure !== undefined && (
        <SuggestionCheck icon="alert" warn>
          {failure}
        </SuggestionCheck>
      )}
      <div className="card-actions">
        {!stale && (
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy}
            onClick={() => void decide("accept")}
          >
            <Trans>Accept</Trans>
          </button>
        )}
        {suggestion.status === "pending" && (
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => void decide("reject")}
          >
            <Trans>Reject</Trans>
          </button>
        )}
      </div>
    </section>
  );
}
