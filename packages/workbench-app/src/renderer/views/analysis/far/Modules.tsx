import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { Asking } from "../../../ui/Asking";
import { Field } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { when } from "../../../ui/when";
import type { ModulesThere } from "./useBatchHelp";
import type { Folder } from "./useFarFolders";

type Tried = Methods["folders.attempt"]["result"];
/** A centre can have thousands: the first ones that fit what is written are drawn. */
const MOST_DRAWN = 200;

/** The modules of the folder, under where the analysis is, and the way to choose them (analysis-folder.html#modules). */
export function ModulesButton({
  folder,
  onChanged,
  onKnown,
}: {
  folder: Folder;
  onChanged(): void;
  onKnown(found: ModulesThere): void;
}) {
  const [open, setOpen] = useState(false);
  const { modules, before } = folder;
  const all = [...modules, before.trim()].filter(Boolean);
  return (
    <>
      <button
        className="an-place an-mods"
        type="button"
        {...(all.length === 0 ? {} : { title: all.join(", ") })}
        onClick={() => setOpen(true)}
      >
        <Icon name="box" />
        <span className="label">
          <Trans>Modules</Trans>
        </span>
        {modules.length > 0 && <span className="meta">{modules.length}</span>}
      </button>
      {open && (
        <ChooseModules
          folder={folder}
          onKnown={onKnown}
          onClose={(saved) => {
            setOpen(false);
            if (saved) onChanged();
          }}
        />
      )}
    </>
  );
}

function ChooseModules({
  folder,
  onKnown,
  onClose,
}: {
  folder: Folder;
  onKnown(found: ModulesThere): void;
  onClose(saved: boolean): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { id, name, computer } = folder;
  const [chosen, setChosen] = useState(folder.modules);
  const [after, setAfter] = useState(folder.before);
  const [find, setFind] = useState("");
  const [known, setKnown] = useState<ModulesThere>();
  const [refused, setRefused] = useState<string>();
  const [asking, setAsking] = useState(true);
  const [trying, setTrying] = useState(false);
  const [tried, setTried] = useState<Tried>();
  const ask = useCallback(
    async (again: boolean) => {
      setAsking(true);
      setRefused(undefined);
      try {
        const found = await bridge.request("folders.modules", { id, ...(again ? { again } : {}) });
        setKnown(found);
        onKnown(found);
      } catch (error) {
        setRefused(messageOf(error));
      } finally {
        setAsking(false);
      }
    },
    [bridge, id, onKnown],
  );
  useEffect(() => {
    void ask(false);
  }, [ask]);

  const search = useRef<HTMLInputElement>(null);
  const lines = useRef<HTMLTextAreaElement>(null);
  // The field to begin in is known with the answer; who writes already is left where they are.
  useEffect(() => {
    if (known !== undefined && !document.activeElement?.matches("input, textarea"))
      (search.current ?? lines.current)?.focus();
  }, [known]);

  const all = known?.modules;
  const none = known !== undefined && all === undefined;
  const words = find.trim().toLowerCase();
  const found = useMemo(
    () =>
      (all ?? []).filter((one) =>
        words.split(/\s+/).every((word) => one.toLowerCase().includes(word)),
      ),
    [all, words],
  );
  const set = (next: string[]) => {
    setChosen(next);
    setTried(undefined);
  };
  const turn = (one: string) =>
    set(chosen.includes(one) ? chosen.filter((other) => other !== one) : [...chosen, one]);
  const attempt = async () => {
    setTrying(true);
    setTried(undefined);
    try {
      setTried(await bridge.request("folders.attempt", { id, modules: chosen, before: after }));
    } catch (error) {
      setTried({ said: messageOf(error) });
    } finally {
      setTrying(false);
    }
  };
  const count = all?.length ?? 0;
  const at = known === undefined ? "" : when(known.at);
  const more = found.length - MOST_DRAWN;
  const others = tried?.loaded?.filter((one) => !chosen.includes(one)) ?? [];
  const with_ = others.join(", ");
  return (
    <Asking
      title={t`Modules of ${name}`}
      look="an-dialog"
      note={
        none
          ? t`${computer} has no modules. The lines that you write are run before each run in this folder.`
          : t`They are loaded before each run in this folder, in this order. A batch script gets them too.`
      }
      go={t`Save`}
      onCancel={() => onClose(false)}
      onGo={async () => {
        await bridge.request("folders.prepare", { id, modules: chosen, before: after });
        onClose(true);
      }}
    >
      {!none && (
        <>
          <div className="dialog-field">
            <span className="field-label">
              <Trans>Loaded before each run</Trans>
            </span>
            {chosen.length === 0 ? (
              <p className="meta">
                <Trans>None yet. Choose them in the list.</Trans>
              </p>
            ) : (
              <ul className="fm-chosen" aria-label={t`Loaded before each run`}>
                {chosen.map((one) => (
                  <li key={one} className="chip">
                    <span>{one}</span>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      type="button"
                      aria-label={t`Take ${one} out`}
                      title={t`Take ${one} out`}
                      onClick={() => turn(one)}
                    >
                      <Icon name="x" size="sm" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Field label={t`Find a module`}>
            {(field) => (
              <input
                className="input"
                id={field}
                ref={search}
                type="search"
                spellCheck={false}
                disabled={all === undefined}
                value={find}
                onChange={(event) => setFind(event.target.value)}
              />
            )}
          </Field>
          {asking ? (
            <p className="notice" role="status">
              <Icon name="clock" />
              <span>
                <Trans>Asking {computer} which it has. The first time it can take a while.</Trans>
              </span>
            </p>
          ) : (
            <>
              {refused !== undefined && (
                <p className="notice is-error" role="alert">
                  <Icon name="alert" />
                  <span>{refused}</span>
                </p>
              )}
              {all !== undefined && (
                <ul className="an-folders is-modules" aria-label={t`Modules of ${computer}`}>
                  {found.slice(0, MOST_DRAWN).map((one) => (
                    <li key={one}>
                      <button
                        className="tree-row"
                        type="button"
                        aria-pressed={chosen.includes(one)}
                        onClick={() => turn(one)}
                      >
                        <span className="label">{one}</span>
                        {chosen.includes(one) && <Icon name="check" />}
                      </button>
                    </li>
                  ))}
                  {more > 0 && (
                    <li className="meta">
                      <Trans>And {more} more: write part of the name.</Trans>
                    </li>
                  )}
                  {found.length === 0 && (
                    <li className="meta">
                      <Trans>None has that in its name.</Trans>
                    </li>
                  )}
                </ul>
              )}
              <div className="fm-known">
                <p className="meta">
                  {all !== undefined &&
                    t`${plural(count, { one: "# module", other: "# modules" })}, asked ${at}`}
                </p>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  onClick={() => void ask(true)}
                >
                  <Trans>Ask again</Trans>
                </button>
              </div>
            </>
          )}
        </>
      )}
      <Field label={none ? t`Lines before each run` : t`Lines after them`}>
        {(field) => (
          <textarea
            className="textarea mono"
            id={field}
            ref={lines}
            rows={2}
            spellCheck={false}
            placeholder="source tools/bashrc"
            value={after}
            onChange={(event) => {
              setAfter(event.target.value);
              setTried(undefined);
            }}
          />
        )}
      </Field>
      <div className="fm-try">
        <button
          className="btn btn-sm"
          type="button"
          disabled={trying || (chosen.length === 0 && after.trim() === "")}
          onClick={() => void attempt()}
        >
          <Trans>Try them</Trans>
        </button>
      </div>
      {trying && (
        <p className="notice" role="status">
          <Icon name="clock" />
          <span>
            <Trans>Trying them on {computer}…</Trans>
          </span>
        </p>
      )}
      {tried?.said !== undefined ? (
        <div className="notice is-error" role="alert">
          <Icon name="alert" />
          <div className="conflict-body">
            <p>
              <Trans>That does not work. {computer} says:</Trans>
            </p>
            <pre className="out-text">{tried.said}</pre>
          </div>
        </div>
      ) : (
        tried !== undefined && (
          <p className="notice is-ok" role="status">
            <Icon name="check" />
            <span>
              {with_ === "" ? t`That works.` : t`That works. This is loaded too: ${with_}.`}
            </span>
          </p>
        )
      )}
    </Asking>
  );
}
