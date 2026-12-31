import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  type AppearanceState,
  changeAppearance,
  getAppearance,
  subscribeAppearance,
} from "../../appearance/appearance";
import { type KeyedCommand, keyedCommands } from "../../shell/help-keys";
import type { Chord } from "../../ui/chords";
import { Icon } from "../../ui/Icon";
import { askForKeys, keysNow, keysSaid } from "../../ui/own-keys";
import { Row, SetDialog, Subject } from "./page";

/** Gives a command its keys, or its original ones back. */
function give(original: Chord, chord: Chord): void {
  const { [original]: _before, ...rest } = getAppearance().keys;
  changeAppearance({ keys: chord === original ? rest : { ...rest, [original]: chord } });
}

/** The keys that are being asked for (settings-latex.html #dlg-keys). */
function KeysDialog({
  command,
  all,
  onClose,
}: {
  command: KeyedCommand;
  all: readonly KeyedCommand[];
  onClose(): void;
}) {
  const { t } = useLingui();
  const field = useId();
  const said = useId();
  const input = useRef<HTMLInputElement>(null);
  const [chord, setChord] = useState(() => keysNow(command.keys));
  useEffect(() => {
    input.current?.focus();
    return askForKeys(setChord);
  }, []);
  const taken = all.find((one) => one.keys !== command.keys && keysNow(one.keys) === chord);
  return (
    <SetDialog id="dlg-keys" title={t`Change the keys`} onClose={onClose}>
      <p className="dlg-text">{command.name}</p>
      <label className="field-label" htmlFor={field}>
        <Trans>Press the new keys</Trans>
      </label>
      <input
        className="input mono"
        id={field}
        ref={input}
        type="text"
        value={chord}
        readOnly
        aria-describedby={said}
      />
      <p className="meta result-line" id={said} role="status">
        {taken === undefined
          ? t`No other command of the list uses them.`
          : t`“${taken.name}” uses them. Change those first, or press others.`}
      </p>
      <div className="dialog-actions">
        <button
          className="btn btn-ghost"
          type="button"
          onClick={() => {
            give(command.keys, command.keys);
            onClose();
          }}
        >
          <Trans>Use the original</Trans>
        </button>
        <button className="btn" type="button" onClick={onClose}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={taken !== undefined}
          onClick={() => {
            give(command.keys, chord);
            onClose();
          }}
        >
          <Trans>Save</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

/** Which keys do what (settings-latex.html #keys). */
export function KeyboardSettings() {
  const { t } = useLingui();
  const style = useId();
  const { keyStyle } = useSyncExternalStore(subscribeAppearance, getAppearance);
  const [query, setQuery] = useState("");
  const [changing, setChanging] = useState<KeyedCommand>();
  const all = keyedCommands();
  const wanted = query.trim().toLowerCase();
  const shown = all.filter(({ name, keys }) =>
    `${name} ${keysSaid(keys)}`.toLowerCase().includes(wanted),
  );
  return (
    <Subject id="keys" label={t`Keyboard`}>
      <div className="card rows">
        <Row
          label={t`Keys like those of`}
          labelFor={style}
          note={t`In files, manuscripts and notes. The cells of a notebook have those of Jupyter.`}
        >
          <select
            className="select"
            id={style}
            value={keyStyle}
            onChange={(event) =>
              changeAppearance({ keyStyle: event.target.value as AppearanceState["keyStyle"] })
            }
          >
            <option value="vscode">VS Code</option>
            <option value="vim">Vim</option>
            <option value="emacs">Emacs</option>
          </select>
        </Row>
      </div>
      <div className="field mem-find">
        <Icon name="search" />
        <input
          className="input"
          type="search"
          aria-label={t`Search commands`}
          placeholder={t`Search ${all.length} commands`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {shown.length === 0 ? (
        <p className="meta">
          <Trans>No command matches.</Trans>
        </p>
      ) : (
        <ul className="rows card" aria-label={t`Keyboard shortcuts`}>
          {shown.map((command) => (
            <li key={command.keys}>
              <div className="grow">
                <p className="row-title">{command.name}</p>
              </div>
              <div className="acts">
                <kbd>{keysSaid(command.keys)}</kbd>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  aria-label={t`Change the keys of ${command.name}`}
                  onClick={() => setChanging(command)}
                >
                  <Trans>Change…</Trans>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {changing && (
        <KeysDialog command={changing} all={all} onClose={() => setChanging(undefined)} />
      )}
    </Subject>
  );
}
