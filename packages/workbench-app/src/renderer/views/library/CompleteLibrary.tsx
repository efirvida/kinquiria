import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { goReference, HREF } from "../../route";
import { isoDay } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";
import { LibraryDialog } from "./LibraryDialog";
import {
  type CitationCountsTask,
  type DoiLookupTask,
  type EnrichmentTask,
  type FullTextsTask,
  isReadOnly,
  type Location,
  nameOf,
  providerName,
  type RetractionTask,
} from "./types";
import { useBackgroundPass } from "./useBackgroundPass";

type Yours = NonNullable<FullTextsTask["yours"]>[number];
const WORKS = ["details", "dois", "texts", "counts", "retractions"] as const;
export type Work = (typeof WORKS)[number];
/** The only database that is asked how often a work was cited. */
const COUNTED_BY = "openalex";
const CANCEL = {
  details: "library.enrichments.cancel",
  dois: "library.dois.cancel",
  texts: "library.fullTexts.cancel",
  counts: "library.citationCounts.cancel",
  retractions: "library.retractions.cancel",
} as const;

const percentOf = (done: number, total: number) =>
  total === 0 ? 100 : Math.round((done / total) * 100);

/**
 * Complete this library (library.html `#complete`): one action that asks again for what is missing (details, DOIs, full texts,
 * citation counts, whether a work was retracted), and one list of how far each is. It runs in the server; closing the dialog does not stop it.
 */
export function CompleteLibrary({
  libraryId,
  path,
  only,
  onClose,
}: {
  /** The library shown, or null for all of them. */
  libraryId: string | null;
  path: readonly Location[];
  /** The one work it is opened for; the others can still be chosen. */
  only?: Work | undefined;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const scope = libraryId === null ? {} : { libraryId };
  const passes = {
    details: useBackgroundPass<EnrichmentTask>("enrichment", libraryId, () =>
      bridge.request("library.enrichments.start", scope),
    ),
    dois: useBackgroundPass<DoiLookupTask>("doi_lookup", libraryId, () =>
      bridge.request("library.dois.start", scope),
    ),
    texts: useBackgroundPass<FullTextsTask>("full_texts", libraryId, () =>
      bridge.request("library.fullTexts.start", scope),
    ),
    counts: useBackgroundPass<CitationCountsTask>("citation_counts", libraryId, () =>
      bridge.request("library.citationCounts.start", scope),
    ),
    retractions: useBackgroundPass<RetractionTask>("retraction_check", libraryId, () =>
      bridge.request("library.retractions.start", scope),
    ),
  };
  const all = WORKS.map((work) => passes[work]);
  const location = path.find((entry) => entry.id === libraryId);
  const readOnly = location !== undefined && isReadOnly(location);
  const asking = readOnly ? null : scope;
  const missingDetails = useRequest("library.enrichments.preview", asking);
  const missingDois = useRequest("library.dois.preview", asking);
  const missingTexts = useRequest("library.fullTexts.preview", asking);
  const counted = useRequest("library.citationCounts.preview", asking);
  const unchecked = useRequest("library.retractions.preview", asking);
  useEvent("library.changed", () => {
    for (const preview of [missingDetails, missingDois, missingTexts, counted, unchecked])
      preview.reload();
  });
  const [chosen, setChosen] = useState<ReadonlySet<Work>>(
    new Set(only === undefined ? WORKS : [only]),
  );
  const [asked, setAsked] = useState(false);

  const running = all.some((pass) => pass.running !== undefined);
  const offline = all.some(
    ({ task, refusal }) => task?.offline === true || refusal?.code === "network_not_granted",
  );
  const refused = all.map((pass) => pass.refusal).find((refusal) => refusal !== undefined);
  const stopped = all.some(({ task }) => task?.state === "cancelled");
  const state = readOnly
    ? "read-only"
    : running
      ? "running"
      : offline
        ? "offline"
        : asked && (all.some(({ task }) => task !== undefined) || refused !== undefined)
          ? stopped
            ? "cancelled"
            : "done"
          : asked
            ? "running"
            : "ready";

  const start = async () => {
    setAsked(true);
    await Promise.all(WORKS.map((work) => chosen.has(work) && passes[work].start()));
  };
  const stop = () => {
    for (const work of WORKS) {
      const taskId = passes[work].running?.id;
      if (taskId !== undefined) void bridge.request(CANCEL[work], { taskId });
    }
    setAsked(true);
  };
  /** The references whose DOI waits for the person, one after another. */
  const confirm = async () => {
    const [first] = (await bridge.request("library.dois.list", {})).pending;
    onClose();
    if (first !== undefined) goReference(first.qualifiedRef, true);
  };

  const none = (count: number) =>
    count === 0
      ? ""
      : `; ${t`${plural(count, { one: "# cannot be looked up", other: "# cannot be looked up" })}`}`;
  const lastChecked = unchecked.data?.last && isoDay(unchecked.data.last);
  const lastCounted = counted.data?.last && isoDay(counted.data.last);
  const ready: Record<Work, string | undefined> = {
    details:
      missingDetails.data === undefined
        ? undefined
        : `${t`${plural(missingDetails.data.notEnriched, { one: "# reference no source has answered for", other: "# references no source has answered for" })}`}${none(missingDetails.data.skipped)}`,
    dois:
      missingDois.data === undefined
        ? undefined
        : t`${plural(missingDois.data.missing, { one: "# reference has none", other: "# references have none" })}`,
    counts:
      counted.data === undefined
        ? undefined
        : lastCounted === undefined
          ? t`Never read`
          : t`Read on ${lastCounted}`,
    texts:
      missingTexts.data === undefined
        ? undefined
        : `${t`${plural(missingTexts.data.missing, { one: "# reference has no PDF", other: "# references have no PDF" })}`}${none(missingTexts.data.skipped)}`,
    retractions:
      unchecked.data === undefined
        ? undefined
        : unchecked.data.never === 0 && lastChecked !== undefined
          ? t`Last checked on ${lastChecked}`
          : t`${plural(unchecked.data.never, { one: "# reference was never checked", other: "# references were never checked" })}`,
  };
  const list = (parts: readonly (string | false)[]) =>
    parts.filter((part) => part !== false).join(", ");
  const detailCounts = passes.details.task?.progress?.counts;
  const textCounts = passes.texts.task?.progress?.counts;
  const checks = passes.retractions.task?.progress?.counts;
  const doiCounts = passes.dois.task?.progress?.counts;
  const otherDois =
    doiCounts === undefined
      ? ""
      : list([
          doiCounts.not_found > 0 && t`${doiCounts.not_found} not found`,
          doiCounts.taken > 0 &&
            t`${plural(doiCounts.taken, { one: "# belongs to another reference", other: "# belong to other references" })}`,
          doiCounts.failed > 0 && t`${doiCounts.failed} failed`,
        ]);
  const read = passes.counts.task?.progress?.counts;
  const askedAbout =
    read === undefined ? 0 : read.read + read.not_found + read.failed + read.no_doi;
  const countedBy = providerName(COUNTED_BY);
  const countedToday =
    counted.data?.last !== undefined &&
    new Date(counted.data.last).toDateString() === new Date().toDateString();
  const unknown = checks === undefined ? 0 : checks.no_doi + checks.not_found;
  const found: Record<Work, ReactNode> = {
    details:
      detailCounts === undefined
        ? undefined
        : list([
            t`${detailCounts.enriched} completed`,
            detailCounts.nothing_to_add > 0 && t`${detailCounts.nothing_to_add} with nothing new`,
            detailCounts.not_found > 0 && t`${detailCounts.not_found} not in any source`,
            detailCounts.failed > 0 && t`${detailCounts.failed} failed`,
          ]),
    dois: doiCounts !== undefined && (
      <>
        {t`${doiCounts.found} found`}
        {doiCounts.by_title > 0 && (
          <>
            {". "}
            {t`${plural(doiCounts.by_title, { one: "# matches only by title:", other: "# match only by title:" })}`}{" "}
            <a
              href={HREF.library}
              onClick={(event) => {
                event.preventDefault();
                void confirm();
              }}
            >
              {t`${plural(doiCounts.by_title, { one: "confirm it", other: "confirm them" })}`}
            </a>
          </>
        )}
        {otherDois !== "" && `. ${otherDois}`}
      </>
    ),
    counts:
      read === undefined
        ? undefined
        : `${list([
            countedToday
              ? t`${read.read} of ${askedAbout} read from ${countedBy} today`
              : t`${read.read} of ${askedAbout} read from ${countedBy}`,
            read.failed > 0 && t`${read.failed} failed`,
          ])}`,
    texts:
      textCounts === undefined
        ? undefined
        : list([
            t`${textCounts.stored} stored`,
            textCounts.no_open_copy > 0 &&
              t`${plural(textCounts.no_open_copy, { one: "# has no open copy", other: "# have no open copy" })}`,
            textCounts.open_it_yourself > 0 && t`${textCounts.open_it_yourself} to open yourself`,
            textCounts.failed > 0 && t`${textCounts.failed} failed`,
          ]),
    retractions:
      checks === undefined
        ? undefined
        : `${list([
            t`${checks.checked} checked`,
            t`${checks.reported} reported`,
            checks.noticed > 0 &&
              t`${plural(checks.noticed, { one: "# with a correction or a concern", other: "# with a correction or a concern" })}`,
            checks.failed > 0 && t`${checks.failed} failed`,
          ])}${unknown === 0 ? "" : `; ${t`${plural(unknown, { one: "# cannot be looked up and stays not checked", other: "# cannot be looked up and stay not checked" })}`}`}`,
  };
  const labels: Record<Work, string> = {
    details: t`Missing details`,
    dois: t`DOIs`,
    texts: t`Full texts`,
    counts: t`Citation counts`,
    retractions: t`Retractions`,
  };
  const line = (id: Work) => {
    const label = labels[id];
    const { task } = passes[id];
    const refusal = passes[id].refusal?.message;
    if (state === "ready")
      return (
        <label className="lb-step" key={id}>
          <input
            type="checkbox"
            data-autofocus=""
            checked={chosen.has(id)}
            onChange={(event) => {
              const next = new Set(chosen);
              if (event.target.checked) next.add(id);
              else next.delete(id);
              setChosen(next);
            }}
          />
          <span className="lb-step-text">
            <b>{label}</b>
            <span className="meta">{ready[id] ?? "…"}</span>
          </span>
        </label>
      );
    const progress = task?.progress;
    const total = progress?.total ?? 0;
    const done = progress?.done ?? 0;
    const percent = percentOf(done, total);
    const live = task !== undefined && ["queued", "running"].includes(task.state);
    const icon: IconName =
      state === "offline" || task === undefined || task.state === "cancelled"
        ? "minus-circle"
        : live
          ? "clock"
          : task.state === "failed"
            ? "x-circle"
            : "check-circle";
    const words =
      state === "offline"
        ? t`Nothing was asked`
        : (refusal ??
          task?.error ??
          (task === undefined ? (ready[id] ?? t`Not started`) : found[id] || t`Waiting`));
    return (
      <div className="lb-step" key={id}>
        <Icon name={icon} />
        <span className="lb-step-text">
          <b>{label}</b>
          <span className="meta">{words}</span>
        </span>
        {live && (
          <>
            <span
              className="progress"
              role="progressbar"
              aria-label={label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <span style={{ width: `${percent}%` }} />
            </span>
            <span className="meta tnum lb-of">{t`${done} of ${total}`}</span>
          </>
        )}
      </div>
    );
  };

  const failures = all.some(({ task }) => (task?.progress?.counts.failed ?? 0) > 0);
  const settings = useRequest("settings.get", { scope: "project" });
  const lead = {
    ready:
      settings.data?.values["library.complete"]?.value === false
        ? t`This asks for what is missing. It never goes around a paywall or a robot check.`
        : t`New references with a DOI are completed automatically. This asks for what is still missing. It never goes around a paywall or a robot check.`,
    running: t`You can close this. It goes on, and For you shows how far it is.`,
    done: failures
      ? t`Finished. What failed is still missing: a service did not answer, or its answer could not be read. Do this again later to try it.`
      : t`Finished.`,
    cancelled: t`Stopped. What was found stays; running it again skips it.`,
    offline: undefined,
    "read-only": undefined,
  }[state];
  const waiting = passes.texts.running?.waiting;
  const left = libraryId === null ? path.filter(isReadOnly).map(nameOf) : [];
  const names = left.join(", ");
  return (
    <LibraryDialog
      id="fta"
      className="fta"
      icon="download"
      wide
      title={libraryId === null ? t`Complete your libraries` : t`Complete this library`}
      note={lead}
      onClose={onClose}
      actions={
        state === "ready" ? (
          <>
            <button className="btn" type="button" onClick={onClose}>
              <Trans>Cancel</Trans>
            </button>
            <button
              className="btn btn-primary"
              type="button"
              id="fta-start"
              disabled={chosen.size === 0}
              onClick={() => void start()}
            >
              <Trans>Start</Trans>
            </button>
          </>
        ) : state === "running" ? (
          <button className="btn" type="button" id="fta-cancel" onClick={stop}>
            <Trans>Stop</Trans>
          </button>
        ) : (
          <button className="btn" type="button" onClick={onClose}>
            <Trans>Close</Trans>
          </button>
        )
      }
    >
      {readOnly && location !== undefined ? (
        <p>{t`${nameOf(location)} is read-only: nothing is added to it here.`}</p>
      ) : (
        <>
          {waiting !== undefined && passes.texts.running !== undefined && (
            <div className="notice is-warn" role="status">
              <Icon name="lock" />
              <div>
                <p>
                  <b>
                    <Trans>Waiting for you.</Trans>
                  </b>{" "}
                  {t`${waiting.host} asks if you are a robot. Answer in the window that opened; ${plural(waiting.references, { one: "its reference then goes on by itself.", other: "its # references then go on by themselves." })}`}
                </p>
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={() =>
                    void bridge.request("library.fullTexts.skipSite", {
                      taskId: passes.texts.running?.id ?? "",
                      host: waiting.host,
                    })
                  }
                >
                  <Trans>Skip this site</Trans>
                </button>
              </div>
            </div>
          )}
          {state === "offline" && (
            <div className="notice is-error" role="alert">
              <Icon name="alert" />
              <p>
                <Trans>
                  The network is off for this project, so nothing was looked up.{" "}
                  <a href={HREF["settings-sources"]}>Library and sources</a>
                </Trans>
              </p>
            </div>
          )}
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div (library.js) */}
          <div className="lb-steps" role="group" aria-label={t`What is missing`}>
            {WORKS.map(line)}
          </div>
          {passes.texts.task !== undefined && state !== "ready" && (
            <OpenYourself yours={passes.texts.task.yours ?? []} />
          )}
          {state === "ready" && left.length > 0 && (
            <p className="meta">
              {t`${plural(left.length, { one: `${names} is read-only and is left out.`, other: `${names} are read-only and are left out.` })}`}
            </p>
          )}
        </>
      )}
    </LibraryDialog>
  );
}

/** The full texts only the person can open: the site wants a sign-in or a robot check. The file is attached here. */
function OpenYourself({ yours }: { yours: readonly Yours[] }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const native = desktop(bridge);
  const canNative = isDesktop();
  const [attached, setAttached] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();
  const left = yours.filter((item) => !attached.has(item.qualifiedRef));
  if (left.length === 0) return null;
  const off = canNative ? {} : { "aria-disabled": true, title: t`It needs the desktop app` };
  const attach = async (item: Yours) => {
    setError(undefined);
    const file = await native.request("dialog.chooseDocument", {});
    if (file === null) return;
    const at = item.qualifiedRef.indexOf(":");
    try {
      const result = await bridge.request("library.attachFile", {
        libraryId: item.qualifiedRef.slice(0, at),
        sourceId: item.qualifiedRef.slice(at + 1),
        path: file,
      });
      if (result.accepted) setAttached((known) => new Set([...known, item.qualifiedRef]));
      else setError(result.problems.join("; ") || t`The file was not attached.`);
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  return (
    <Fold
      className="ref-fold lb-yourself"
      label={t`Open these yourself`}
      end={<span className="meta">{left.length}</span>}
      opened
    >
      <p className="meta">
        <Trans>
          Their sites ask for a sign-in or a robot check. Open the page, then attach the file it
          gives you.
        </Trans>
      </p>
      <ul className="dialog-list">
        {left.map((item) => (
          <li key={item.qualifiedRef}>
            <span className="fta-ref">
              <span className="fta-t" title={item.title}>
                {item.title}
              </span>
              <span className="meta">
                {/sign-?\s?in|log-?\s?in|HTTP 401/i.test(item.reason) ? t`Sign-in` : t`Robot check`}
              </span>
            </span>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              {...off}
              onClick={() =>
                canNative && void native.request("shell.openExternal", { url: item.url })
              }
            >
              <Icon name="external" />
              <Trans>Open</Trans>
            </button>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              {...off}
              onClick={() => canNative && void attach(item)}
            >
              <Icon name="upload" />
              <Trans>Attach…</Trans>
            </button>
          </li>
        ))}
      </ul>
      {error !== undefined && <Failure>{error}</Failure>}
    </Fold>
  );
}
