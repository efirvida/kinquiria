// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import {
  type AppearanceState,
  changeAppearance,
  clampSize,
  DEFAULTS,
  FONT_MAX,
  FONT_MIN,
  getAppearance,
  resolvedMode,
  SCALES,
  subscribeAppearance,
} from "../../appearance/appearance";
import {
  BUILT_IN,
  CLASSICS,
  chosenScheme,
  defaultSchemeId,
  lowestToken,
  type Scheme,
  schemeOf,
} from "../../appearance/schemes";
import { isLanguage, systemLocale } from "../../i18n/language";
import type { ThemeMode } from "../../theme";
import { Icon } from "../../ui/Icon";
import { Head, Section } from "./shared";

const THEME_LABEL: Record<ThemeMode, string> = { system: "System", light: "Light", dark: "Dark" };
const THEME_ICON = { system: "monitor", light: "sun", dark: "moon" } as const;
// The segmented control draws Light, Dark, System (appearance.html), not the menu's order.
const THEME_ORDER = ["light", "dark", "system"] as const;

/** The appearance store, and the mode on screen (it follows the operating system when the theme is System). */
function useAppearance(): AppearanceState & { mode: "light" | "dark" } {
  const state = useSyncExternalStore(subscribeAppearance, getAppearance);
  const [, again] = useState(0);
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const changed = () => again((n) => n + 1);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return { ...state, mode: resolvedMode(state.theme) };
}

const onScreen = (size: number, scale: number): string =>
  ((size * scale) / 100).toFixed(1).replace(/\.0$/, "");

function Brace({ scheme, level, children }: { scheme: Scheme; level: number; children: string }) {
  return <span style={{ color: scheme.brackets[level % scheme.brackets.length] }}>{children}</span>;
}
const K = ({ cls, children }: { cls: string; children: ReactNode }) => (
  <span className={cls}>{children}</span>
);
const schemeVars = (s: Scheme) =>
  ({
    "--pv-bg": s.bg,
    "--pv-fg": s.text,
    "--pv-ln": s.lineNumber,
    "--pv-com": s.comment,
    "--pv-cmd": s.command,
    "--pv-math": s.math,
    "--pv-str": s.string,
    "--pv-num": s.number,
    "--pv-fn": s.function,
    "--pv-ty": s.type,
  }) as React.CSSProperties;

/** The small sample on a card: three lines in real token colours. */
function Mini({ scheme: s }: { scheme: Scheme }) {
  return (
    <span className="mini" style={schemeVars(s)}>
      <span className="ml">
        <K cls="t-cmd">\section</K>
        <Brace scheme={s} level={0}>
          {"{"}
        </Brace>
        Method
        <Brace scheme={s} level={0}>
          {"}"}
        </Brace>
      </span>
      <span className="ml">
        <K cls="t-math">$\sigma_a = 3.1$</K> <K cls="t-com">% fit</K>
      </span>
      <span className="ml">
        <K cls="t-ty">def</K> <K cls="t-fn">load</K>
        <Brace scheme={s} level={0}>
          (
        </Brace>
        n
        <Brace scheme={s} level={0}>
          )
        </Brace>
        : <K cls="t-str">"B1"</K> <K cls="t-num">42</K>
      </span>
    </span>
  );
}

function Card({
  scheme: s,
  more,
  state,
}: {
  scheme: Scheme;
  more: boolean;
  state: AppearanceState & { mode: "light" | "dark" };
}) {
  const isDefault = s.id === defaultSchemeId(state.mode);
  const installed = !more || state.installed.includes(s.id);
  const id = `sch-${s.id}`;
  const picked = (state.scheme === "default" ? defaultSchemeId(state.mode) : state.scheme) === s.id;
  const lowest = s.hc
    ? "Every colour at least 7:1"
    : `Lowest colour ${lowestToken(s).toFixed(2)}:1`;
  return (
    <div className={`scheme${picked && installed ? " is-picked" : ""}`} data-scheme={s.id}>
      <label className="scheme-pick" htmlFor={id}>
        <input
          type="radio"
          name="scheme"
          id={id}
          value={s.id}
          disabled={!installed}
          checked={picked && installed}
          onChange={() =>
            changeAppearance({ scheme: s.id === defaultSchemeId(state.mode) ? "default" : s.id })
          }
        />
        <Mini scheme={s} />
        <span className="scheme-text">
          <span className="scheme-name">
            {s.name}
            {isDefault && (
              <>
                {" "}
                <span className="tag tag-over">Default</span>
              </>
            )}
            {s.hc && (
              <>
                {" "}
                <span className="tag">High contrast</span>
              </>
            )}
          </span>
          <span className="meta">
            {s.mode === "dark" ? "Dark background" : "Light background"} · {lowest}
          </span>
        </span>
      </label>
      {more && (
        <div className="scheme-act">
          {installed ? (
            <>
              <span className="st st-sm is-on">
                <Icon name="check-circle" />
                Installed
              </span>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                aria-label={`Remove ${s.name}`}
                onClick={() =>
                  changeAppearance({
                    installed: state.installed.filter((item) => item !== s.id),
                    ...(state.scheme === s.id ? { scheme: "default" } : {}),
                  })
                }
              >
                Remove
              </button>
            </>
          ) : (
            <button
              className="btn btn-sm"
              type="button"
              aria-label={`Install ${s.name}`}
              onClick={() => changeAppearance({ installed: [...state.installed, s.id] })}
            >
              <Icon name="download" />
              Install
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const TEX = (s: Scheme): ReactNode[] => [
  <K cls="t-com" key="a">
    % Fatigue life, coupon batch B1
  </K>,
  <>
    <K cls="t-cmd">\begin</K>
    <Brace scheme={s} level={0}>
      {"{"}
    </Brace>
    <K cls="t-env">equation</K>
    <Brace scheme={s} level={0}>
      {"}"}
    </Brace>
  </>,
  <>
    {"  "}
    <K cls="t-math">N_f = C\,\Delta\sigma^{"{-m}"}</K> <K cls="t-cmd">\label</K>
    <Brace scheme={s} level={0}>
      {"{"}
    </Brace>
    eq:basquin
    <Brace scheme={s} level={0}>
      {"}"}
    </Brace>
  </>,
  <>
    <K cls="t-cmd">\end</K>
    <Brace scheme={s} level={0}>
      {"{"}
    </Brace>
    <K cls="t-env">equation</K>
    <Brace scheme={s} level={0}>
      {"}"}
    </Brace>
  </>,
  <>
    See <K cls="t-cmd">\cite</K>
    <Brace scheme={s} level={0}>
      {"{"}
    </Brace>
    basquin1910
    <Brace scheme={s} level={0}>
      {"}"}
    </Brace>{" "}
    and <K cls="t-cmd">\ref</K>
    <Brace scheme={s} level={0}>
      {"{"}
    </Brace>
    eq:basquin
    <Brace scheme={s} level={0}>
      {"}"}
    </Brace>
    .
  </>,
];
const PY = (s: Scheme): ReactNode[] => [
  <K cls="t-com" key="a">
    # Fit the S-N curve
  </K>,
  <>
    <K cls="t-ty">def</K> <K cls="t-fn">fit</K>
    <Brace scheme={s} level={0}>
      (
    </Brace>
    cycles, stress
    <Brace scheme={s} level={0}>
      )
    </Brace>
    :
  </>,
  <>
    {"    "}m, c = np.<K cls="t-fn">polyfit</K>
    <Brace scheme={s} level={0}>
      (
    </Brace>
    np.<K cls="t-fn">log10</K>
    <Brace scheme={s} level={1}>
      (
    </Brace>
    cycles
    <Brace scheme={s} level={1}>
      )
    </Brace>
    , stress, <K cls="t-num">1</K>
    <Brace scheme={s} level={0}>
      )
    </Brace>
  </>,
  <>
    {"    "}
    <K cls="t-ty">return</K>{" "}
    <Brace scheme={s} level={0}>
      {"{"}
    </Brace>
    <K cls="t-str">"m"</K>: m, <K cls="t-str">"c"</K>: c, <K cls="t-str">"n"</K>:{" "}
    <K cls="t-num">42</K>
    <Brace scheme={s} level={0}>
      {"}"}
    </Brace>
  </>,
];
function Lines({ lines }: { lines: ReactNode[] }) {
  return (
    <>
      {lines.map((line, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sample whose lines never reorder
        <div className={`code-line pv-line${at === 2 ? " is-cur" : ""}`} key={at}>
          <span className="ln">{at + 1}</span>
          <span className="lc">{line}</span>
        </div>
      ))}
    </>
  );
}

/** The language of the interface (ADR-0076) and the names in the side bar (ADR-0075 decision 4). */
function LanguageSection({ state }: { state: AppearanceState }) {
  const { t } = useLingui();
  // A language is written in its own language, whichever one the interface is in.
  const names = { en: "English", es: "Español", pseudo: "Pseudo" };
  const system = names[systemLocale(navigator.languages)];
  return (
    <Section title={t`Language`} id="language">
      <div className="card rows">
        <div className="set-row">
          <div>
            <p className="row-title">
              <Trans>Language of the interface</Trans>
            </p>
            <p className="meta row-sub">
              <Trans>Your files, your sources and the agent's answers are not translated.</Trans>
            </p>
          </div>
          <div className="ctl">
            <select
              className="select"
              aria-label={t`Language of the interface`}
              value={state.language}
              onChange={({ target }) => {
                if (isLanguage(target.value)) changeAppearance({ language: target.value });
              }}
            >
              <option value="system">{t`System (${system})`}</option>
              <option value="en" lang="en">
                {names.en}
              </option>
              <option value="es" lang="es">
                {names.es}
              </option>
            </select>
          </div>
        </div>
      </div>
    </Section>
  );
}
function SideBarSection({ state }: { state: AppearanceState }) {
  const { t } = useLingui();
  return (
    <Section title={t`Side bar`} id="side-bar">
      <div className="card rows">
        <div className="set-row">
          <div>
            <p className="row-title">
              <Trans>Places in the side bar</Trans>
            </p>
            <p className="meta row-sub">
              <Trans>With icons only, the name shows when you point at one.</Trans>
            </p>
          </div>
          <div className="ctl">
            <div className="seg" id="rail-seg" role="group" aria-label={t`Places in the side bar`}>
              {[false, true].map((names) => (
                <button
                  key={String(names)}
                  type="button"
                  aria-pressed={state.sideNames === names}
                  onClick={() => changeAppearance({ sideNames: names })}
                >
                  {names ? t`Icons and names` : t`Icons`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function Appearance() {
  const state = useAppearance();
  const { mode, scale, size } = state;
  const scheme = chosenScheme(state.scheme, mode);
  const [text, setText] = useState(String(size));
  useEffect(() => setText(String(size)), [size]);
  const commit = (value: string) => {
    const typed = Number(value);
    if (value.trim() === "" || Number.isNaN(typed)) return setText(String(size));
    const clamped = clampSize(typed);
    changeAppearance({ size: clamped });
    setText(String(clamped));
  };
  const room = Math.round(1440 / (scale / 100));
  const effective = scale !== 100 ? ` (${onScreen(size, scale)} px on screen)` : "";
  const current =
    state.scheme === "default" ? "Default" : (schemeOf(state.scheme)?.name ?? "Default");
  return (
    <>
      <Head title="Appearance" locked>
        How the app looks and how large it is. These settings are yours, on this computer: a project
        never changes them.
      </Head>

      <LanguageSection state={state} />
      <Section
        title="Theme"
        description="System follows the operating system. The title bar's theme menu sets the same choice."
      >
        <div className="card rows">
          <div className="set-row">
            <div>
              <p className="row-title">Colour theme</p>
            </div>
            <div className="ctl">
              <div className="seg" id="theme-seg" role="group" aria-label="Colour theme">
                {THEME_ORDER.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-theme-value={value}
                    aria-pressed={state.theme === value}
                    onClick={() => changeAppearance({ theme: value })}
                  >
                    <Icon name={THEME_ICON[value]} />
                    {THEME_LABEL[value]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Section>

      <SideBarSection state={state} />
      <Section
        title="Interface size"
        description="Scales the whole window: text, icons, spacing and controls. The system's own menus and notifications keep the system's size."
      >
        <div className="card rows">
          <div className="set-row">
            <div>
              <p className="row-title">Size of the interface</p>
              <p className="meta row-sub" id="sz-note">
                {scale === 100 ? "100 % is the default." : `${scale} % (the default is 100 %).`}
              </p>
            </div>
            <div className="ctl">
              <div className="seg" id="scale-seg" role="group" aria-label="Size of the interface">
                {SCALES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-scale={value}
                    aria-pressed={scale === value}
                    onClick={() => changeAppearance({ scale: value })}
                  >
                    {value} %
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="sample-wrap">
            <div
              className="sample"
              id="ui-sample"
              role="group"
              aria-label="Sample of the interface at the chosen size"
            >
              <div className="sample-row">
                <Icon name="folder" />
                <span>Blade fatigue study</span>
                <span className="tag">3 files</span>
              </div>
              <div className="sample-row">
                <Icon name="file-text" />
                <span>manuscript.tex</span>
                <button className="btn btn-sm" type="button">
                  Open
                </button>
              </div>
              <p className="meta">This is how text, icons and buttons look at the chosen size.</p>
            </div>
          </div>
        </div>
        <p className="meta note" id="sz-width">
          At this size a 1440 px window has <strong>{room} px</strong> of room
          {room < 1000 ? (
            <>
              .{" "}
              <span className="warn-inline">
                <Icon name="alert" />
                Under 1000 px the panels are narrow: close the dock or the side panel when you need
                the room.
              </span>
            </>
          ) : (
            "."
          )}
        </p>
      </Section>

      <Section
        title="Editor font size"
        description="For text files, manuscript source and notebook code cells. It is counted before the interface size."
      >
        <div className="card rows">
          <div className="set-row">
            <div>
              <p className="row-title">Size of the code font</p>
              <p className="meta row-sub" id="fs-note">
                {scale === 100
                  ? `${size} px on screen`
                  : `${size} px × ${scale} % = ${onScreen(size, scale)} px on screen`}
                . Between {FONT_MIN} and {FONT_MAX} px.
              </p>
            </div>
            <div className="ctl stepper" role="group" aria-label="Editor font size">
              <button
                className="btn btn-icon"
                type="button"
                id="fs-dec"
                aria-label="Smaller"
                aria-disabled={size <= FONT_MIN}
                onClick={() => size > FONT_MIN && changeAppearance({ size: size - 1 })}
              >
                <Icon name="minus" />
              </button>
              <label className="sr-only" htmlFor="fs-input">
                Editor font size in pixels
              </label>
              <input
                className="input input-num"
                id="fs-input"
                type="text"
                inputMode="numeric"
                value={text}
                onChange={(event) => setText(event.target.value)}
                onBlur={(event) => commit(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") commit(event.currentTarget.value);
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    changeAppearance({ size: clampSize(size + 1) });
                  }
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    changeAppearance({ size: clampSize(size - 1) });
                  }
                }}
              />
              <span className="muted">px</span>
              <button
                className="btn btn-icon"
                type="button"
                id="fs-inc"
                aria-label="Larger"
                aria-disabled={size >= FONT_MAX}
                onClick={() => size < FONT_MAX && changeAppearance({ size: size + 1 })}
              >
                <Icon name="plus" />
              </button>
            </div>
          </div>
        </div>
      </Section>

      <Section
        title="Editor colour scheme"
        description="Colours the editor and code only, not the panels around it. High contrast schemes meet 7:1 for every colour on their background."
      >
        <fieldset className="schemes" id="schemes-built">
          <legend className="sr-only">Editor colour scheme</legend>
          {[...BUILT_IN]
            .sort((x, y) => rank(x, mode) - rank(y, mode))
            .map((s) => (
              <Card key={s.id} scheme={s} more={false} state={state} />
            ))}
        </fieldset>
        <h3 className="sub-title" id="more-title">
          More schemes
        </h3>
        <p className="meta more-note">
          Classic schemes. They do not promise 7:1: the lowest colour of each is shown. Install adds
          a scheme to this computer and needs no network.
        </p>
        <fieldset className="schemes" id="schemes-more">
          <legend className="sr-only">More schemes</legend>
          {CLASSICS.map((s) => (
            <Card key={s.id} scheme={s} more state={state} />
          ))}
        </fieldset>
      </Section>

      <Section title="Preview" description={`${scheme.name}, ${size} px${effective}.`}>
        <div
          className="pv"
          id="preview"
          role="img"
          aria-label="Preview of LaTeX and Python in the chosen scheme and size"
          style={{ ...schemeVars(scheme), "--pv-size": `${size}px` } as React.CSSProperties}
        >
          <div className="pv-file">manuscript.tex</div>
          <Lines lines={TEX(scheme)} />
          <div className="pv-file">fit.py</div>
          <Lines lines={PY(scheme)} />
        </div>
      </Section>

      <div className="set-foot">
        <button
          className="btn"
          type="button"
          id="reset"
          onClick={() =>
            changeAppearance({
              theme: DEFAULTS.theme,
              scale: DEFAULTS.scale,
              size: DEFAULTS.size,
              scheme: DEFAULTS.scheme,
            })
          }
        >
          <Icon name="undo" />
          Reset to defaults
        </button>
        <span className="meta" id="reset-note">
          Defaults: theme System, interface 100 %, editor 14 px, scheme Default. Now:{" "}
          {THEME_LABEL[state.theme]}, {scale} %, {size} px, {current}.
        </span>
      </div>
    </>
  );
}

/** The default card first, then the others made for this mode, then the rest. */
const rank = (s: Scheme, mode: "light" | "dark"): number =>
  s.id === defaultSchemeId(mode) ? 0 : s.mode === mode ? 1 : 2;
