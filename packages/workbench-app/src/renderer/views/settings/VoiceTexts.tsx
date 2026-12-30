import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useId, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { shortName } from "../../pdf/anchor";
import { PickFile } from "../../ui/PickFile";
import { Say, SetDialog } from "./page";
import { useWork } from "./useWork";
import { journalKey, journalsOf, type VoiceView } from "./voice-page";

type Own = Methods["voice.words"]["result"];
type Source = Methods["library.sources"]["result"]["rows"][number];
/** What can be learned from, and what is chosen when the question is asked. */
export interface Texts {
  readonly own: readonly Own[];
  readonly sources: readonly Source[];
  readonly chosen: ReadonlySet<string>;
}
export interface Learning {
  /** Project paths of the person's own texts. */
  readonly own: readonly string[];
  /** Ids of the articles that are not counted. */
  readonly leaveOut: readonly string[];
  /** The name of the journal that was chosen. */
  readonly journal?: string | undefined;
}

/** The most texts of the person's own that are read, and the most references of one answer. */
const MOST_OWN = 50;
const PAGE = 500;
/** What is read as prose: the server refuses any other file. */
const PROSE = "*.{tex,TEX,md,MD,markdown,MARKDOWN,txt,TXT}";

/**
 * The texts there are: the manuscripts of the project and what was learned from the last time, and the articles whose full
 * text is in the library. All of them are chosen the first time; later, those of the last time and the articles that are new.
 */
export async function voiceTexts(
  bridge: WorkbenchBridge,
  learned: VoiceView["learned"],
): Promise<Texts> {
  const before = learned?.texts.filter(({ kind }) => kind === "own").map(({ id }) => id);
  const { files } = await bridge.request("manuscript.list", {});
  const paths = [...new Set([...(before ?? []), ...files.map(({ path }) => path)])];
  const counted = await Promise.all(
    // A file that is gone, or that is not text, is nothing to learn from.
    paths
      .slice(0, MOST_OWN)
      .map((path) => bridge.request("voice.words", { path }).catch(() => undefined)),
  );
  const own = counted.filter((one): one is Own => one !== undefined && one.words > 0);
  const sources: Source[] = [];
  for (let total = 1; sources.length < total; ) {
    const page = await bridge.request("library.sources", {
      searchable: "full_text",
      offset: sources.length,
      limit: PAGE,
    });
    if (page.rows.length === 0) break;
    sources.push(...page.rows);
    total = page.total;
  }
  const leftOut = new Set(learned?.texts.filter((one) => one.leftOut).map(({ id }) => id));
  return {
    own,
    sources,
    chosen: new Set([
      ...own.map(({ path }) => path).filter((path) => before?.includes(path) ?? true),
      ...sources.map(({ qualifiedRef }) => qualifiedRef).filter((id) => !leftOut.has(id)),
    ]),
  };
}

/** Chooses the texts a voice is learned from (settings-project.html #voice-texts). */
export function VoiceTexts({
  texts,
  onLearn,
  onClose,
}: {
  texts: Texts;
  onLearn(learning: Learning): Promise<void>;
  onClose(): void;
}) {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const ids = useId();
  /** The journal whose articles are the only ones that count, by its key; none for all of them. */
  const [journal, setJournal] = useState("");
  const journals = journalsOf(texts.sources);
  const sources =
    journal === ""
      ? texts.sources
      : texts.sources.filter(({ venue }) => journalKey(venue) === journal);
  const [own, setOwn] = useState(texts.own);
  const [chosen, setChosen] = useState(texts.chosen);
  const [picking, setPicking] = useState(false);
  const { busy, problem, run } = useWork();
  const choose = (id: string, on: boolean) =>
    setChosen((all) => new Set(on ? [...all, id] : [...all].filter((other) => other !== id)));
  /** What was left out the last time does not leave out the articles of a journal that is chosen now. */
  const only = (key: string) => {
    setJournal(key);
    const its = texts.sources.filter(({ venue }) => journalKey(venue) === key);
    const mine = own.map(({ path }) => path);
    // The person's own texts count first: with them the manner would be theirs, and not that of the journal.
    setChosen((all) =>
      key === ""
        ? new Set([...all, ...mine.filter((path) => texts.chosen.has(path))])
        : new Set([
            ...[...all].filter((id) => !mine.includes(id)),
            ...its.map(({ qualifiedRef }) => qualifiedRef),
          ]),
    );
  };
  const add = (path: string) => {
    setPicking(false);
    return run(async () => {
      if (!own.some((one) => one.path === path)) {
        const counted = await bridge.request("voice.words", { path });
        setOwn((all) => [...all, counted]);
      }
      choose(path, true);
    });
  };
  const ownChosen = own.filter(({ path }) => chosen.has(path)).length;
  const count = ownChosen + sources.filter(({ qualifiedRef }) => chosen.has(qualifiedRef)).length;
  const row = (id: string, title: string, meta: ReactNode, first: boolean) => (
    <label className="choice" key={id}>
      <input
        type="checkbox"
        checked={chosen.has(id)}
        onChange={(event) => choose(id, event.target.checked)}
        {...(first ? { "data-autofocus": "" } : {})}
      />
      <span>
        <span className="row-title">{title}</span>
        <span className="meta">{meta}</span>
      </span>
    </label>
  );
  return (
    <>
      <SetDialog id="dlg-voice-texts" title={t`Learn how it is written`} onClose={onClose}>
        <p className="dlg-text">
          <Trans>Yours count first. The text you have now is kept as an earlier version.</Trans>
        </p>
        <div className="field-label" id={`${ids}-own`}>
          <Trans>Your texts</Trans>
        </div>
        {own.length > 0 && (
          // biome-ignore lint/a11y/useSemanticElements: the mockup draws the group as a div
          <div className="choices" role="group" aria-labelledby={`${ids}-own`}>
            {own.map(({ path, words }, at) => {
              const said = words.toLocaleString(i18n.locale);
              return row(
                path,
                path,
                plural(words, { one: `${said} word`, other: `${said} words` }),
                at === 0,
              );
            })}
          </div>
        )}
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          disabled={busy}
          onClick={() => setPicking(true)}
          {...(own.length === 0 && sources.length === 0 ? { "data-autofocus": "" } : {})}
        >
          <Trans>Add a text of yours…</Trans>
        </button>
        {sources.length > 0 && (
          <>
            <div className="field-label" id={`${ids}-field`}>
              <Trans>Articles of your library with their full text</Trans>
            </div>
            {journals.length > 1 && (
              <select
                className="select"
                aria-label={t`Journal`}
                value={journal}
                onChange={(event) => only(event.target.value)}
              >
                <option value="">{t`All the journals`}</option>
                {journals.map(({ key, name, articles }) => (
                  <option key={key} value={key}>
                    {`${name} (${articles})`}
                  </option>
                ))}
              </select>
            )}
            {journal !== "" && own.length > 0 && (
              <p className="meta">
                {ownChosen > 0 ? (
                  <Trans>
                    Yours count first: leave them out to write in the manner of this journal.
                  </Trans>
                ) : (
                  <Trans>Your texts are left out, to write in the manner of this journal.</Trans>
                )}
              </p>
            )}
            {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the group as a div */}
            <div
              className="choices"
              role="group"
              aria-labelledby={`${ids}-field`}
              style={{ maxHeight: "40vh", overflow: "auto" }}
            >
              {sources.map(({ qualifiedRef, title, firstAuthor, year, libraryName }, at) =>
                row(
                  qualifiedRef,
                  title,
                  shortName(
                    { authors: firstAuthor === undefined ? [] : [firstAuthor], year },
                    { title: libraryName },
                  ),
                  own.length === 0 && at === 0,
                ),
              )}
            </div>
          </>
        )}
        <Say bad>{problem}</Say>
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy || count === 0}
            aria-busy={busy}
            onClick={() =>
              void run(() =>
                onLearn({
                  own: own.map(({ path }) => path).filter((path) => chosen.has(path)),
                  leaveOut: texts.sources
                    .filter((one) => !sources.includes(one) || !chosen.has(one.qualifiedRef))
                    .map(({ qualifiedRef }) => qualifiedRef),
                  journal: journals.find(({ key }) => key === journal)?.name,
                }),
              )
            }
          >
            {plural(count, { one: "Learn from # text", other: "Learn from # texts" })}
          </button>
        </div>
      </SetDialog>
      {picking && (
        // After the dialog in the page, so that it is over it.
        <PickFile
          title={t`Add a text of yours`}
          action={t`Add`}
          only={PROSE}
          onPick={(path) => void add(path)}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}
