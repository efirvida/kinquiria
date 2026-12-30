import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { SetupItem } from "../../setup/SetupItem";
import { onlyTectonic, type Readiness } from "../../setup/setup-items";
import { useLatexChoice } from "../../setup/useLatexChoice";
import { useSetup } from "../../setup/useSetup";
import { Command } from "../../ui/Command";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { EditorSettings } from "./EditorSettings";
import { KeyboardSettings } from "./KeyboardSettings";
import { ENGINES, latexOf, type OwnLatex, ownLatexOf } from "./latex-model";
import {
  Advanced,
  Block,
  PageHead,
  Row,
  Say,
  SelectSetting,
  SetDialog,
  Subject,
  SwitchSetting,
  TextSetting,
} from "./page";
import { useSettings } from "./shared";
import { useWork } from "./useWork";

function StepsDialog({ command, onClose }: { command: string | undefined; onClose(): void }) {
  return (
    <SetDialog id="dlg-steps" title={<Trans>Install a complete LaTeX</Trans>} onClose={onClose}>
      <p className="dlg-text">
        <Trans>
          Your system installs them and may ask for the administrator’s password. The application
          does not.
        </Trans>
      </p>
      <ol className="set-steps">
        <li>
          {command === undefined ? (
            <Trans>Install TeX Live, latexmk and Biber as your system does it.</Trans>
          ) : (
            <>
              <Trans>Run this in a terminal:</Trans>
              <Command line={command} />
            </>
          )}
        </li>
        <li>
          <Trans>Come back here. The application looks again and uses what it finds.</Trans>
        </li>
      </ol>
      <p className="meta result-line">
        <Trans>It takes several GB.</Trans>
      </p>
      <div className="dialog-actions">
        <button className="btn" type="button" data-autofocus="" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

/** The two that can build, when the computer has both. */
function LatexToUse({ own, on, changed }: { own: OwnLatex; on: Readiness; changed(): void }) {
  const { t } = useLingui();
  const { use, problem } = useLatexChoice(changed);
  return (
    <Row
      label={t`LaTeX to use`}
      labelFor="latex-use"
      note={<Trans>Tectonic fetches the packages a document needs while it builds.</Trans>}
      below={<Say bad>{problem}</Say>}
    >
      <select
        className="select"
        id="latex-use"
        value={on.tex.managed === true ? "application" : "own"}
        onChange={(event) => use(event.target.value === "application" ? "application" : "own")}
      >
        <option value="own">{own.name ?? t`Your LaTeX`}</option>
        <option value="application">Tectonic</option>
      </select>
    </Row>
  );
}

function FoundRow({
  latex,
  biber,
  look,
}: {
  latex: OwnLatex;
  biber: string | undefined;
  look(): Promise<void>;
}) {
  const { t } = useLingui();
  const [looked, setLooked] = useState(false);
  const { busy, problem, run } = useWork();
  const name = latex.name ?? t`your own copy`;
  return (
    <li>
      <div className="grow">
        <p className="row-title">
          {latex.name === undefined ? "LaTeX" : <Trans>LaTeX: {latex.name}</Trans>}
        </p>
        <p className="meta">
          <Trans>Your own copy, at {latex.at}. The application never changes it.</Trans>
        </p>
        {!latex.has.has("biber") && (
          <p className="warn-line">
            <Icon name="alert" />
            <span>
              <Trans>Biber is missing, so documents that use biblatex cannot be built.</Trans>
            </span>
          </p>
        )}
        {!latex.has.has("biber") && biber !== undefined && <Command line={biber} />}
        {!latex.whole && !latex.has.has("bibtex") && (
          <p className="warn-line">
            <Icon name="alert" />
            <span>
              <Trans>BibTeX is missing, so documents that use it cannot be built.</Trans>
            </span>
          </p>
        )}
        <Say bad>{problem}</Say>
        {looked && !busy && <Say>{t`Looked now: ${name} is the one in use.`}</Say>}
      </div>
      <div className="acts">
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy}
          onClick={() => void run(look).then(setLooked)}
        >
          <Icon name="refresh" />
          <Trans>Look again</Trans>
        </button>
      </div>
    </li>
  );
}

function WordsDialog({
  words,
  onClose,
  onChanged,
}: {
  words: readonly string[];
  onClose(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { busy, problem, run } = useWork();
  const [word, setWord] = useState("");
  const input = useRef<HTMLInputElement>(null);
  return (
    <SetDialog id="dlg-words" title={<Trans>Your dictionary</Trans>} onClose={onClose}>
      {words.length > 0 && (
        <ul className="rows card" aria-label={t`Words in your dictionary`}>
          {words.map((one) => (
            <li key={one}>
              <div className="grow">
                <p className="row-title">{one}</p>
              </div>
              <div className="acts">
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  aria-label={t`Remove ${one}`}
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      bridge.request("manuscript.grammar.removeWord", { word: one }),
                    ).then(() => {
                      onChanged();
                      input.current?.focus();
                    })
                  }
                >
                  <Trans>Remove</Trans>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form
        className="adv-foot result-line"
        onSubmit={(event) => {
          event.preventDefault();
          if (word.trim() === "") return;
          void run(() => bridge.request("manuscript.grammar.addWord", { word: word.trim() })).then(
            (good) => {
              if (good) setWord("");
              onChanged();
            },
          );
        }}
      >
        <input
          className="input grow"
          type="text"
          ref={input}
          aria-label={t`Add a word`}
          placeholder={t`Add a word`}
          data-autofocus=""
          value={word}
          onChange={(event) => setWord(event.target.value)}
        />
        <button className="btn btn-sm" type="submit" disabled={busy}>
          <Trans>Add</Trans>
        </button>
      </form>
      <Say bad>{problem}</Say>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

function Dictionary() {
  const { t } = useLingui();
  const { data, error, reload } = useRequest("manuscript.grammar.words", {});
  const [open, setOpen] = useState(false);
  const words = data?.words ?? [];
  return (
    <Row
      label={t`Your dictionary`}
      note={
        error ??
        plural(words.length, {
          0: "Words you add are not marked as errors.",
          one: "# word you added is not marked as an error.",
          other: "# words you added are not marked as errors.",
        })
      }
    >
      <button
        className="btn btn-sm"
        type="button"
        disabled={data === undefined}
        onClick={() => setOpen(true)}
      >
        <Trans>See the words…</Trans>
      </button>
      {open && <WordsDialog words={words} onClose={() => setOpen(false)} onChanged={reload} />}
    </Row>
  );
}

function IgnoredDialog({
  ignored,
  onClose,
  onChanged,
}: {
  ignored: Methods["manuscript.grammar.ignored"]["result"];
  onClose(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { busy, problem, run } = useWork();
  const done = useRef<HTMLButtonElement>(null);
  const all = [
    ...ignored.here.map(({ id, rule, sentence }) => ({
      id,
      name: sentence,
      where: t`In this sentence only · ${rule}`,
    })),
    ...ignored.rules.map((rule) => ({ id: rule, name: rule, where: t`In the whole project` })),
  ];
  return (
    <SetDialog id="dlg-ignored" title={<Trans>What you ignored</Trans>} onClose={onClose}>
      {all.length > 0 && (
        <ul className="rows card" aria-label={t`What you ignored`}>
          {all.map(({ id, name, where }) => (
            <li key={id}>
              <div className="grow">
                <p className="row-title">{name}</p>
                <p className="meta">{where}</p>
              </div>
              <div className="acts">
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  aria-label={t`Mark again: ${name}`}
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      bridge.request("manuscript.grammar.markAgain", { ignored: id }),
                    ).then(() => {
                      onChanged();
                      done.current?.focus();
                    })
                  }
                >
                  <Trans>Mark again</Trans>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Say bad>{problem}</Say>
      <div className="dialog-actions">
        <button className="btn" type="button" ref={done} data-autofocus="" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

function Ignored() {
  const { t } = useLingui();
  const { data, error, reload } = useRequest("manuscript.grammar.ignored", {});
  const [open, setOpen] = useState(false);
  const count = (data?.rules.length ?? 0) + (data?.here.length ?? 0);
  return (
    <Row
      label={t`What you ignored`}
      note={
        error ??
        plural(count, {
          0: "Mistakes you ignore, in one sentence or in all the project, are kept here.",
          one: "# is not marked, in one sentence or in all the project.",
          other: "# are not marked, in one sentence or in all the project.",
        })
      }
    >
      <button
        className="btn btn-sm"
        type="button"
        disabled={count === 0 && !open}
        onClick={() => setOpen(true)}
      >
        <Trans>See them…</Trans>
      </button>
      {open && data !== undefined && (
        <IgnoredDialog ignored={data} onClose={() => setOpen(false)} onChanged={reload} />
      )}
    </Row>
  );
}

function Programs({ latex }: { latex: OwnLatex }) {
  const { t } = useLingui();
  const engines = ENGINES.filter(({ value }) => latex.has.has(value));
  const rows = [
    { name: "latexmk", what: t`Runs the other programs as many times as needed`, on: "latexmk" },
    {
      name: (engines.length > 0 ? engines : ENGINES).map(({ label }) => label).join(", "),
      what: t`Make the PDF`,
      on: engines[0]?.value ?? "",
    },
    ...(engines.length > 0 && engines.length < ENGINES.length
      ? [
          {
            name: ENGINES.filter((one) => !engines.includes(one))
              .map(({ label }) => label)
              .join(", "),
            what: t`Make the PDF`,
            on: "",
          },
        ]
      : []),
    { name: "BibTeX", what: t`Makes the bibliography`, on: "bibtex" },
    { name: "Biber", what: t`Makes the bibliography of biblatex documents`, on: "biber" },
  ];
  const missing = rows.filter(({ on }) => !latex.has.has(on)).length;
  return (
    <Subject
      id="latex-tools"
      label={t`What this LaTeX provides`}
      hint={missing === 0 ? undefined : t`${missing} not found`}
    >
      <div className="tbl">
        <table className="table is-wrap" aria-label={t`What this LaTeX provides`}>
          <colgroup>
            <col style={{ width: "230px" }} />
            <col />
            <col style={{ width: "130px" }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <Trans>Program</Trans>
              </th>
              <th scope="col">
                <Trans>What for</Trans>
              </th>
              <th scope="col">
                <Trans>State</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, what, on }) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{what}</td>
                <td>
                  {latex.has.has(on) ? (
                    <span className="st is-on">
                      <Icon name="check-circle" />
                      <Trans>Found</Trans>
                    </span>
                  ) : (
                    <span className="st is-off">
                      <Icon name="minus-circle" />
                      <Trans>Not found</Trans>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!latex.has.has("latexmk") && (
        <p className="meta">
          <Trans>Without latexmk, the application runs the engine and BibTeX in turn.</Trans>
        </p>
      )}
    </Subject>
  );
}

function Cache({ bytes, look }: { bytes: number; look(): Promise<void> }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { busy, problem, run } = useWork();
  const [cleared, setCleared] = useState(false);
  const kept = size(bytes);
  return (
    <Subject id="tectonic-cache" label={t`LaTeX packages kept by Tectonic`} hint={kept}>
      <p className="meta">
        <Trans>
          They let you build without the network. If you clear them, the next build downloads what
          it needs again.
        </Trans>
      </p>
      <Say bad>{problem}</Say>
      {cleared && <Say>{t`Cleared.`}</Say>}
      <div className="adv-foot">
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy || bytes === 0}
          onClick={() =>
            void run(async () => {
              await bridge.request("manuscript.tectonic.clearCache", {});
              await look();
            }).then(setCleared)
          }
        >
          <Icon name="trash" />
          <Trans>Clear {kept}</Trans>
        </button>
      </div>
    </Subject>
  );
}

/** Settings › Writing (settings-latex.html). */
export function Writing() {
  const { t } = useLingui();
  const bridge = useBridge();
  const { closed } = useSettings();
  const setup = useSetup();
  const first = useRequest("manuscript.toolchain", {});
  const grammar = useRequest("manuscript.ltex.status", {});
  const [seen, setSeen] = useState<Methods["manuscript.toolchain"]["result"]>();
  const [steps, setSteps] = useState(false);
  const again = setup.found.reload;
  const look = useCallback(async () => {
    setSeen(await bridge.request("manuscript.toolchain", { refresh: true }));
    again();
  }, [bridge, again]);
  useEvent("task.updated", ({ task }) => {
    if (task.kind !== "managed_tool" || task.state !== "done") return;
    if (task.tool === "tectonic") void look().catch(() => {});
  });
  const report = seen ?? first.data;
  const latex = report && latexOf(report);
  const own = report && ownLatexOf(report);
  // A LaTeX installed while the window was away is found when the person comes back.
  const none = latex?.state === "none";
  useEffect(() => {
    if (!none) return;
    const onFocus = () => void look().catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [none, look]);
  const on = setup.found.data;
  // Removing Tectonic from its row changes what a build uses.
  const managed = on?.tex.managed === true;
  const shown = latex?.state === "managed" && on !== undefined && !managed ? "none" : latex?.state;
  // The languages are those of the installed copy, or all of them while there is none.
  const checker = on?.grammar.installed;
  const { reload: readLanguages } = grammar;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a copy that came or went is the reason to ask again.
  useEffect(() => {
    readLanguages();
  }, [checker, readLanguages]);
  const languages = grammar.data?.languages ?? [];
  return (
    <>
      <PageHead title={t`Writing`}>
        <Trans>How manuscripts become a PDF, and what helps you write.</Trans>
      </PageHead>
      <Block id="pdf" title={t`PDF of your manuscripts`}>
        <Say bad>{first.error}</Say>
        <ul className="rows card" aria-label="LaTeX">
          {own !== undefined && (
            <FoundRow latex={own} biber={own.whole ? undefined : on?.system.biber} look={look} />
          )}
          {on !== undefined && shown !== undefined && (
            <SetupItem id="tectonic" title="Tectonic" on={onlyTectonic(on)} setup={setup} />
          )}
          {shown === "none" && (
            <li>
              <div className="grow">
                <p className="row-title">
                  <Trans>TeX Live or MiKTeX</Trans>
                </p>
                <p className="meta">
                  <Trans>
                    The complete ones, installed with your system. Needed for minted and other
                    special packages.
                  </Trans>
                </p>
              </div>
              <div className="acts">
                <button className="btn btn-sm" type="button" onClick={() => setSteps(true)}>
                  <Trans>Show how…</Trans>
                </button>
              </div>
            </li>
          )}
        </ul>
        <div className="card rows set-gap">
          {own !== undefined && on?.tex.kept !== undefined && (
            <LatexToUse own={own} on={on} changed={() => void look().catch(() => {})} />
          )}
          {latex?.state === "found" && !latex.whole && (
            <SelectSetting
              name="manuscript.engine"
              label={t`Engine`}
              note={<Trans>The program that makes the PDF.</Trans>}
              options={ENGINES.map(({ value, label }) => ({
                value,
                label: latex.has.has(value) ? label : t`${label} (not found)`,
                disabled: !latex.has.has(value),
              }))}
            />
          )}
          <SwitchSetting
            name="manuscript.autoBuild"
            label={t`Build the PDF when you stop typing`}
            note={
              <Trans>Your files are saved first, so the PDF always shows what is on disk.</Trans>
            }
          />
          <SelectSetting
            name="manuscript.quietSeconds"
            label={t`Wait before building`}
            note={<Trans>After the last key you press.</Trans>}
            options={[1, 2, 3, 5, 10, 20, 30].map((seconds) => ({
              value: String(seconds),
              label: `${seconds} s`,
            }))}
            write={Number}
          />
        </div>
      </Block>
      <Block id="suggestions" title={t`Suggestions while you write`}>
        <div className="card rows">
          <SwitchSetting
            name="manuscript.pieces"
            label={t`Offer pieces of LaTeX ready to fill in`}
            note={
              <Trans>
                A figure, a table, an equation: type a backslash and its name. Without them the
                commands are still offered.
              </Trans>
            }
          />
        </div>
      </Block>
      <Block id="grammar" title={t`Grammar and spelling`}>
        <ul className="rows card" aria-label={t`Grammar and spelling`}>
          {on !== undefined && <SetupItem id="ltex" title="LTeX+" on={on} setup={setup} />}
        </ul>
        {(languages.length > 0 || !closed) && (
          <div className="card rows set-gap">
            {languages.length > 0 && (
              <SelectSetting
                name="manuscript.language"
                label={t`Language of the manuscripts`}
                options={languages.map(({ code, name }) => ({ value: code, label: name }))}
              />
            )}
            {!closed && <Dictionary />}
            {!closed && <Ignored />}
          </div>
        )}
      </Block>
      <Block id="language-help" title={t`Help with the language`}>
        <div className="card rows">
          <SwitchSetting
            name="manuscript.translate"
            label={t`Let the agent translate your text`}
            note={
              <Trans>
                You accept or reject each paragraph, and your own text is kept beside it. The text
                you ask about goes to the model the agent uses.
              </Trans>
            }
          />
        </div>
      </Block>
      <Block id="signing" title={t`Working with others`}>
        <div className="card rows">
          <TextSetting
            name="person.name"
            id="sign-name"
            type="text"
            label={t`Your name`}
            note={
              <Trans>
                Others see it on your comments, your suggestions and the review copies you send.
              </Trans>
            }
            refusal={t`This name is too long, or has a sign that cannot be read. It was not saved.`}
          />
        </div>
      </Block>
      <Advanced page="writing" hint={t`Editor, keyboard, what LaTeX provides`}>
        <EditorSettings />
        <KeyboardSettings />
        {latex?.state === "found" && !latex.whole && <Programs latex={latex} />}
        {latex?.state === "managed" && shown === "managed" && (
          <Cache bytes={latex.cacheBytes} look={look} />
        )}
      </Advanced>
      {steps && <StepsDialog command={on?.system.latex} onClose={() => setSteps(false)} />}
    </>
  );
}
