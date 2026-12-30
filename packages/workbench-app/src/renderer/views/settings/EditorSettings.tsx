import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useId, useState, useSyncExternalStore } from "react";
import {
  type AppearanceState,
  changeAppearance,
  getAppearance,
  subscribeAppearance,
  TAB_MAX,
} from "../../appearance/appearance";
import { HREF } from "../../route";
import { Row, Subject, Switch } from "./page";

type Look = AppearanceState;
/** The names of the values that are yes or no. */
type OnOff = {
  [K in keyof Look]: Look[K] extends boolean ? K : never;
}[keyof Look];

const useLook = (): Look => useSyncExternalStore(subscribeAppearance, getAppearance);

function Choice<K extends keyof Look>({
  name,
  id,
  label,
  options,
}: {
  name: K;
  id?: string;
  /** Its name, when no words on the page are. */
  label?: string;
  options: readonly (readonly [Look[K] & string, string])[];
}) {
  return (
    <select
      className="select"
      id={id}
      aria-label={label}
      value={useLook()[name] as string}
      onChange={(event) => changeAppearance({ [name]: event.target.value })}
    >
      {options.map(([value, words]) => (
        <option key={value} value={value}>
          {words}
        </option>
      ))}
    </select>
  );
}

function OnOffRow({ name, label, note }: { name: OnOff; label: string; note?: ReactNode }) {
  const id = useId();
  return (
    <Row label={label} labelId={id} note={note}>
      <Switch
        checked={useLook()[name]}
        labelledBy={id}
        onChange={(on) => changeAppearance({ [name]: on })}
      />
    </Row>
  );
}

function TabSize() {
  const { t } = useLingui();
  const id = useId();
  const { tabSize } = useLook();
  const [text, setText] = useState(String(tabSize));
  useEffect(() => setText(String(tabSize)), [tabSize]);
  const save = () => {
    const typed = Number(text);
    if (text.trim() === "" || !Number.isFinite(typed)) return setText(String(tabSize));
    const kept = Math.max(1, Math.min(TAB_MAX, Math.round(typed)));
    setText(String(kept));
    changeAppearance({ tabSize: kept });
  };
  return (
    <Row
      label={t`Tab size`}
      labelFor={id}
      note={t`For a file with no indentation yet: another one keeps its own.`}
    >
      <input
        className="input input-num"
        id={id}
        type="text"
        inputMode="numeric"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
        }}
      />
      <span className="meta">
        <Trans>spaces</Trans>
      </span>
    </Row>
  );
}

/** How every editor of the application is drawn (settings-latex.html #editor): files, manuscripts, notes and cells. */
export function EditorSettings() {
  const { t } = useLingui();
  const font = useId();
  const height = useId();
  const caret = useId();
  return (
    <Subject id="editor" label={t`Editor`}>
      <div className="card rows">
        <Row
          label={t`Font`}
          labelFor={font}
          note={
            <Trans>
              Its size is in <a href={HREF["settings-appearance"]}>Appearance</a>.
            </Trans>
          }
        >
          <Choice
            name="codeFont"
            id={font}
            options={[
              ["plex", "IBM Plex Mono"],
              ["jetbrains", "JetBrains Mono"],
              ["fira", "Fira Code"],
              ["system", t`The system’s`],
            ]}
          />
        </Row>
        <OnOffRow
          name="ligatures"
          label={t`Join characters such as != and ->`}
          note={t`With JetBrains Mono or Fira Code: IBM Plex Mono does not join them.`}
        />
        <Row label={t`Line height`} labelFor={height}>
          <Choice
            name="lineHeight"
            id={height}
            options={[
              ["compact", t`Compact`],
              ["normal", t`Normal`],
              ["wide", t`Wide`],
            ]}
          />
        </Row>
        <TabSize />
        <OnOffRow
          name="wrap"
          label={t`Wrap long lines`}
          note={t`In manuscripts and Markdown. Alt+Z changes it in the file you are in, also in code.`}
        />
        <OnOffRow
          name="minimap"
          label={t`Show the minimap`}
          note={t`A small view of the whole file, at its right.`}
        />
        <OnOffRow name="blanks" label={t`Show spaces and tabs`} />
        <Row label={t`Cursor`} labelFor={caret}>
          <Choice
            name="caret"
            id={caret}
            options={[
              ["line", t`Line`],
              ["block", t`Block`],
              ["underline", t`Underline`],
            ]}
          />
          <select
            className="select"
            aria-label={t`Blinking of the cursor`}
            value={useLook().blinking ? "on" : "off"}
            onChange={(event) => changeAppearance({ blinking: event.target.value === "on" })}
          >
            <option value="on">{t`Blinks`}</option>
            <option value="off">{t`Does not blink`}</option>
          </select>
        </Row>
        <OnOffRow name="pastEnd" label={t`Scroll past the last line`} />
      </div>
    </Subject>
  );
}
