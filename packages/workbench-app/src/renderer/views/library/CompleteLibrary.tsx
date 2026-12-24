import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { HREF } from "../../route";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";
import { LibraryDialog } from "./LibraryDialog";
import {
  type EnrichmentTask,
  type FullTextsTask,
  isReadOnly,
  type Location,
  nameOf,
  type RetractionTask,
} from "./types";
import { useBackgroundPass } from "./useBackgroundPass";

type Yours = NonNullable<FullTextsTask["yours"]>[number];
type Work = "details" | "texts" | "retractions";

const percentOf = (done: number, total: number) =>
  total === 0 ? 100 : Math.round((done / total) * 100);

/**
 * Complete this library (library.html `#complete`): one action that asks again for what is missing (details, full texts,
 * whether a work was retracted), and one list of how far each is. It runs in the server; closing the dialog does not stop it.
 */
export function CompleteLibrary({
  libraryId,
  path,
  onClose,
}: {
  /** The library shown, or null for all of them. */
  libraryId: string | null;
  path: readonly Location[];
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const scope = libraryId === null ? {} : { libraryId };
  const details = useBackgroundPass<EnrichmentTask>("enrichment", libraryId, () =>
    bridge.request("library.enrichments.start", scope),
  );
  const texts = useBackgroundPass<FullTextsTask>("full_texts", libraryId, () =>
    bridge.request("library.fullTexts.start", scope),
  );
  const retractions = useBackgroundPass<RetractionTask>("retraction_check", libraryId, () =>
    bridge.request("library.retractions.start", scope),
  );
  const passes = [details, texts, retractions];
  const location = path.find((entry) => entry.id === libraryId);
  const readOnly = location !== undefined && isReadOnly(location);
  const missingDetails = useRequest("library.enrichments.preview", readOnly ? null : scope);
  const missingTexts = useRequest("library.fullTexts.preview", readOnly ? null : scope);
  const unchecked = useRequest("library.retractions.preview", readOnly ? null : scope);
  useEvent("library.changed", missingDetails.reload);
  useEvent("library.changed", unchecked.reload);
  useEvent("library.changed", missingTexts.reload);
  const [chosen, setChosen] = useState<ReadonlySet<Work>>(
    new Set(["details", "texts", "retractions"]),
  );
  const [asked, setAsked] = useState(false);

  const running = passes.some((pass) => pass.running !== undefined);
  const offline = passes.some(
    ({ task, refusal }) => task?.offline === true || refusal?.code === "network_not_granted",
  );
  const refused = passes.map((pass) => pass.refusal).find((refusal) => refusal !== undefined);
  const stopped = passes.some(({ task }) => task?.state === "cancelled");
  const state = readOnly
    ? "read-only"
    : running
      ? "running"
      : offline
        ? "offline"
        : asked && (passes.some(({ task }) => task !== undefined) || refused !== undefined)
          ? stopped
            ? "cancelled"
            : "done"
          : asked
            ? "running"
            : "ready";

  const start = async () => {
    setAsked(true);
    await Promise.all([
      chosen.has("details") ? details.start() : undefined,
      chosen.has("texts") ? texts.start() : undefined,
      chosen.has("retractions") ? retractions.start() : undefined,
    ]);
  };
  const stop = () => {
    if (details.running !== undefined)
      void bridge.request("library.enrichments.cancel", { taskId: details.running.id });
    if (texts.running !== undefined)
      void bridge.request("library.fullTexts.cancel", { taskId: texts.running.id });
    if (retractions.running !== undefined)
      void bridge.request("library.retractions.cancel", { taskId: retractions.running.id });
    setAsked(true);
  };

  const none = (count: number) =>
    count === 0
      ? ""
      : `; ${t`${plural(count, { one: "# cannot be looked up", other: "# cannot be looked up" })}`}`;
  const lastChecked = unchecked.data?.last?.slice(0, 10);
  const ready: Record<Work, string | undefined> = {
    details:
      missingDetails.data === undefined
        ? undefined
        : `${t`${plural(missingDetails.data.notEnriched, { one: "# reference no source has answered for", other: "# references no source has answered for" })}`}${none(missingDetails.data.skipped)}`,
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
  const detailCounts = details.task?.progress?.counts;
  const textCounts = texts.task?.progress?.counts;
  const checks = retractions.task?.progress?.counts;
  const unknown = checks === undefined ? 0 : checks.no_doi + checks.not_found;
  const found: Record<Work, string | undefined> = {
    details:
      detailCounts === undefined
        ? undefined
        : list([
            t`${detailCounts.enriched} completed`,
            detailCounts.nothing_to_add > 0 && t`${detailCounts.nothing_to_add} with nothing new`,
            detailCounts.not_found > 0 && t`${detailCounts.not_found} not in any source`,
            detailCounts.failed > 0 && t`${detailCounts.failed} failed`,
          ]),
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
            checks.failed > 0 && t`${checks.failed} failed`,
          ])}${unknown === 0 ? "" : `; ${t`${plural(unknown, { one: "# cannot be looked up and stays not checked", other: "# cannot be looked up and stay not checked" })}`}`}`,
  };
  const works: readonly {
    id: Work;
    label: string;
    task: EnrichmentTask | FullTextsTask | RetractionTask | undefined;
    refusal: string | undefined;
  }[] = [
    {
      id: "details",
      label: t`Missing details`,
      task: details.task,
      refusal: details.refusal?.message,
    },
    { id: "texts", label: t`Full texts`, task: texts.task, refusal: texts.refusal?.message },
    {
      id: "retractions",
      label: t`Retractions`,
      task: retractions.task,
      refusal: retractions.refusal?.message,
    },
  ];
  const line = ({ id, label, task, refusal }: (typeof works)[number]) => {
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
          (task === undefined ? t`Not started` : (found[id] ?? t`Waiting`)));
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

  const lead = {
    ready: t`New references are completed by themselves when they arrive. This asks again for what is still missing. It never goes around a paywall or a robot check.`,
    running: t`You can close this. It goes on, and For you shows how far it is.`,
    done: t`Finished.`,
    cancelled: t`Stopped. What was found stays; running it again skips it.`,
    offline: undefined,
    "read-only": undefined,
  }[state];
  const waiting = texts.running?.waiting;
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
          {waiting !== undefined && texts.running !== undefined && (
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
                      taskId: texts.running?.id ?? "",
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
            {works.map(line)}
          </div>
          {texts.task !== undefined && state !== "ready" && (
            <OpenYourself yours={texts.task.yours ?? []} />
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
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
    </Fold>
  );
}
