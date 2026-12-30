// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type AppearanceState,
  changeAppearance,
  clampSize,
  DEFAULTS,
  FONT_MAX,
  FONT_MIN,
  getAppearance,
  highContrast,
  LETTERS,
  type Letters,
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
  OWN_LIMIT,
  type Scheme,
  schemeOf,
} from "../../appearance/schemes";
import { readTheme } from "../../appearance/vscode-theme";
import { isLanguage, systemLocale } from "../../i18n/language";
import { Icon } from "../../ui/Icon";
import { Advanced, Block, PageHead, Row, Say, Subject, Switch } from "./page";

const THEME_LABEL = { system: msg`System`, light: msg`Light`, dark: msg`Dark` } as const;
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

/** The families that come with the application, by their own names; any other is the computer's. */
const FAMILY = { sans: "IBM Plex Sans", serif: "IBM Plex Serif" } as const;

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

/** The five of the application are named in the interface's language; the others by the name everybody knows. */
const OWN_NAMES: Record<string, ReturnType<typeof msg>> = {
  light: msg`Light`,
  dark: msg`Dark`,
  black: msg`Black`,
  "hc-dark": msg`High contrast dark`,
  "hc-light": msg`High contrast light`,
};
function useSchemeName(): (scheme: Scheme) => string {
  const { t } = useLingui();
  return ({ id, name }) => {
    const own = OWN_NAMES[id];
    return own === undefined ? name : t(own);
  };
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
  const { t } = useLingui();
  const name = useSchemeName()(s);
  const isDefault = s.id === defaultSchemeId(state.mode);
  const own = state.own.includes(s);
  const installed = !more || own || state.installed.includes(s.id);
  const id = `sch-${s.id}`;
  const picked = (state.scheme === "default" ? defaultSchemeId(state.mode) : state.scheme) === s.id;
  const lowest = s.hc
    ? t`Every colour at least 7:1`
    : t`Lowest colour ${lowestToken(s).toFixed(2)}:1`;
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
            {name}
            {isDefault && (
              <>
                {" "}
                <span className="tag tag-over">
                  <Trans>Default</Trans>
                </span>
              </>
            )}
            {s.hc && (
              <>
                {" "}
                <span className="tag">
                  <Trans>High contrast</Trans>
                </span>
              </>
            )}
          </span>
          <span className="meta">
            {s.mode === "dark" ? t`Dark background` : t`Light background`} · {lowest}
          </span>
        </span>
      </label>
      {more && (
        <div className="scheme-act">
          {installed ? (
            <>
              <span className="st st-sm is-on">
                <Icon name="check-circle" />
                <Trans>Installed</Trans>
              </span>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                aria-label={t`Remove ${name}`}
                onClick={() =>
                  changeAppearance({
                    ...(own
                      ? { own: state.own.filter((item) => item !== s) }
                      : { installed: state.installed.filter((item) => item !== s.id) }),
                    ...(state.scheme === s.id ? { scheme: "default" } : {}),
                  })
                }
              >
                <Trans>Remove</Trans>
              </button>
            </>
          ) : (
            <button
              className="btn btn-sm"
              type="button"
              aria-label={t`Install ${name}`}
              onClick={() => changeAppearance({ installed: [...state.installed, s.id] })}
            >
              <Icon name="download" />
              <Trans>Install</Trans>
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
    <Block title={t`Language`} id="language">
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
    </Block>
  );
}
function SideBarSection({ state }: { state: AppearanceState }) {
  const { t } = useLingui();
  return (
    <Block title={t`Side bar`} id="side-bar">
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
    </Block>
  );
}

/** Pages of a PDF in a dark theme (ADR-0071 decision 12). */
function PagesSection({ state }: { state: AppearanceState }) {
  const { t } = useLingui();
  return (
    <Block title={t`PDF pages`} id="pages">
      <div className="card rows">
        <div className="set-row">
          <div>
            <p className="row-title">
              <Trans>Colours of the page</Trans>
            </p>
            <p className="meta">
              <Trans>
                With a dark theme, pages turn dark too. Figures keep their colours, and so do
                exports and prints.
              </Trans>
            </p>
          </div>
          <div className="ctl">
            <div className="seg" id="pages-seg" role="group" aria-label={t`Colours of PDF pages`}>
              {(["theme", "original"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={state.pdfPages === value}
                  onClick={() => changeAppearance({ pdfPages: value })}
                >
                  {value === "theme" ? t`Follow the theme` : t`As printed`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Block>
  );
}

/** Brings the colours a person already has in VS Code: the scheme is added and chosen. */
function SchemeFile({ own }: { own: readonly Scheme[] }) {
  const { t } = useLingui();
  const picker = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string>();
  const read = async (file: File | undefined) => {
    if (file === undefined) return;
    const found = readTheme(await file.text(), file.name);
    if ("problem" in found)
      return setProblem(
        found.problem === "unreadable"
          ? t`${file.name} is not a colour theme of VS Code.`
          : t`${file.name} has no colours for the text.`,
      );
    const { scheme } = found;
    // The same one again takes the place of the one before.
    const others = own.filter(({ id }) => id !== scheme.id);
    if (others.length >= OWN_LIMIT)
      return setProblem(t`There are ${OWN_LIMIT} schemes of yours. Remove one first.`);
    setProblem(undefined);
    changeAppearance({ own: [scheme, ...others], scheme: scheme.id });
  };
  return (
    <>
      <div className="adv-foot">
        <button className="btn btn-sm" type="button" onClick={() => picker.current?.click()}>
          <Icon name="plus" />
          <Trans>Add a scheme from a file…</Trans>
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,.jsonc,application/json"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            void read(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      <p className="meta">
        <Trans>
          A colour theme of VS Code. There, the command “Developer: Generate Color Theme From
          Current Settings” writes the one you use.
        </Trans>
      </p>
      <Say bad>{problem}</Say>
    </>
  );
}

/** Settings › Appearance (settings-appearance.html). */
export function Appearance() {
  const { t } = useLingui();
  const nameOf = useSchemeName();
  const state = useAppearance();
  const { mode, scale, size } = state;
  const scheme = chosenScheme(state.scheme, mode, state.own);
  const [text, setText] = useState(String(size));
  useEffect(() => setText(String(size)), [size]);
  const commit = (value: string) => {
    const typed = Number(value);
    if (value.trim() === "" || Number.isNaN(typed)) return setText(String(size));
    const clamped = clampSize(typed);
    changeAppearance({ size: clamped });
    setText(String(clamped));
  };
  const effective = onScreen(size, scale);
  const theme = t(THEME_LABEL[state.theme]);
  const chosen = state.scheme === "default" ? undefined : schemeOf(state.scheme, state.own);
  const current = chosen === undefined ? t`Default` : nameOf(chosen);
  const shown = nameOf(scheme);
  const familyOf = (value: Letters) => (value === "system" ? t`System` : FAMILY[value]);
  const letters = familyOf(state.letters);
  return (
    <>
      <PageHead title={t`Appearance`}>
        <Trans>How the application looks, on this computer.</Trans>
      </PageHead>
      <LanguageSection state={state} />
      <Block id="theme" title={t`Theme`}>
        <div className="card rows">
          <div className="set-row">
            <div>
              <p className="row-title">
                <Trans>Colour theme</Trans>
              </p>
            </div>
            <div className="ctl">
              <div className="seg" id="theme-seg" role="group" aria-label={t`Colour theme`}>
                {THEME_ORDER.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-theme-value={value}
                    aria-pressed={state.theme === value}
                    onClick={() => changeAppearance({ theme: value })}
                  >
                    <Icon name={THEME_ICON[value]} />
                    {t(THEME_LABEL[value])}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Block>
      <SideBarSection state={state} />
      <Block id="size" title={t`Interface size`}>
        <div className="card rows">
          <div className="set-row">
            <div>
              <p className="row-title">
                <Trans>Size of the interface</Trans>
              </p>
              <p className="meta row-sub" id="sz-note">
                <Trans>
                  Text, icons and buttons of the whole window. Ctrl + and Ctrl - do the same.
                </Trans>
              </p>
            </div>
            <div className="ctl">
              <div
                className="seg"
                id="scale-seg"
                role="group"
                aria-label={t`Size of the interface`}
              >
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
          <div className="set-row">
            <div>
              <p className="row-title">
                <Trans>Letters of the interface</Trans>
              </p>
              <p className="meta row-sub">
                <Trans>Menus, lists and panels. What you read and write keeps its own.</Trans>
              </p>
            </div>
            <div className="ctl">
              <div
                className="seg"
                id="letters-seg"
                role="group"
                aria-label={t`Letters of the interface`}
              >
                {LETTERS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-letters={value}
                    aria-pressed={state.letters === value}
                    onClick={() => changeAppearance({ letters: value })}
                  >
                    {familyOf(value)}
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
              aria-label={t`Sample of the interface at the chosen size`}
            >
              <div className="sample-row">
                <Icon name="folder" />
                <span>
                  <Trans>Blade fatigue study</Trans>
                </span>
                <span className="tag">
                  <Trans>3 files</Trans>
                </span>
              </div>
              <div className="sample-row">
                <Icon name="file-text" />
                <span>manuscript.tex</span>
                <span className="btn btn-sm" aria-hidden="true">
                  <Trans>Open</Trans>
                </span>
              </div>
            </div>
          </div>
        </div>
        {scale >= 150 && (
          <p className="warn-line" id="sz-width" role="status">
            <Icon name="alert" />
            <span>
              <Trans>Little room is left at this size. Hide a panel when you need more.</Trans>
            </span>
          </p>
        )}
      </Block>
      <Block id="font" title={t`Editor font size`}>
        <div className="card rows">
          <div className="set-row">
            <div>
              <p className="row-title">
                <Trans>Size of the text in files, manuscripts and cells</Trans>
              </p>
              <p className="meta row-sub" id="fs-note">
                <Trans>
                  From {FONT_MIN} to {FONT_MAX} px.
                </Trans>
                {scale !== 100 && (
                  <>
                    {" "}
                    <Trans>With the size of the interface, {effective} px on screen.</Trans>
                  </>
                )}
              </p>
            </div>
            <div className="ctl stepper" role="group" aria-label={t`Editor font size`}>
              <button
                className="btn btn-icon"
                type="button"
                id="fs-dec"
                aria-label={t`Smaller`}
                aria-disabled={size <= FONT_MIN}
                onClick={() => size > FONT_MIN && changeAppearance({ size: size - 1 })}
              >
                <Icon name="minus" />
              </button>
              <label className="sr-only" htmlFor="fs-input">
                <Trans>Editor font size in pixels</Trans>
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
                aria-label={t`Larger`}
                aria-disabled={size >= FONT_MAX}
                onClick={() => size < FONT_MAX && changeAppearance({ size: size + 1 })}
              >
                <Icon name="plus" />
              </button>
            </div>
          </div>
        </div>
      </Block>
      <Block
        id="scheme"
        title={t`Editor colour scheme`}
        note={<Trans>Only for the text you edit, not for the panels around it.</Trans>}
      >
        <fieldset className="schemes" id="schemes-built">
          <legend className="sr-only">
            <Trans>Editor colour scheme</Trans>
          </legend>
          {[...BUILT_IN]
            .sort((x, y) => rank(x, mode) - rank(y, mode))
            .map((s) => (
              <Card key={s.id} scheme={s} more={false} state={state} />
            ))}
        </fieldset>
        <div
          className="pv"
          id="preview"
          role="img"
          aria-label={t`Preview of LaTeX and Python in the chosen scheme and size`}
          style={{ ...schemeVars(scheme), "--pv-size": `${size}px` } as React.CSSProperties}
        >
          <div className="pv-file">manuscript.tex</div>
          <Lines lines={TEX(scheme)} />
          <div className="pv-file">fit.py</div>
          <Lines lines={PY(scheme)} />
        </div>
        <p className="meta note" id="pv-note">
          {shown}, {size} px
          {scale !== 100 && (
            <>
              {" "}
              <Trans>({effective} px on screen)</Trans>
            </>
          )}
          .
        </p>
      </Block>
      <PagesSection state={state} />
      <Advanced page="appearance" hint={t`More colour schemes, high contrast, reset`}>
        <Subject
          id="more-schemes"
          label={t`More colour schemes`}
          hint={String(CLASSICS.length + state.own.length)}
        >
          <p className="meta">
            <Trans>
              Well-known schemes. Their contrast can be lower: the lowest of each is shown.
            </Trans>
          </p>
          <fieldset className="schemes" id="schemes-more">
            <legend className="sr-only">
              <Trans>More colour schemes</Trans>
            </legend>
            {[...state.own, ...CLASSICS].map((s) => (
              <Card key={s.id} scheme={s} more state={state} />
            ))}
          </fieldset>
          <SchemeFile own={state.own} />
        </Subject>
        <Subject id="contrast" label={t`Contrast of the interface`}>
          <div className="card rows">
            <Row
              label={t`High contrast`}
              labelId="hc-t"
              note={t`Stronger text and lines in the whole window, in both themes.`}
            >
              <Switch
                checked={highContrast(state.contrast)}
                labelledBy="hc-t"
                onChange={(on) => changeAppearance({ contrast: on ? "high" : "normal" })}
              />
            </Row>
          </div>
        </Subject>
        <Subject id="reset-row" label={t`Go back to the original appearance`}>
          <p className="meta" id="reset-note">
            <Trans>
              Theme, sizes, letters and colours. Now: {theme}, {scale} %, {letters}, {size} px,{" "}
              {current}.
            </Trans>
          </p>
          <div className="adv-foot">
            <button
              className="btn btn-sm"
              type="button"
              id="reset"
              onClick={() =>
                changeAppearance({
                  theme: DEFAULTS.theme,
                  contrast: DEFAULTS.contrast,
                  scale: DEFAULTS.scale,
                  letters: DEFAULTS.letters,
                  size: DEFAULTS.size,
                  scheme: DEFAULTS.scheme,
                })
              }
            >
              <Icon name="undo" />
              <Trans>Reset</Trans>
            </button>
          </div>
        </Subject>
      </Advanced>
    </>
  );
}

/** The default card first, then the others made for this mode, then the rest. */
const rank = (s: Scheme, mode: "light" | "dark"): number =>
  s.id === defaultSchemeId(mode) ? 0 : s.mode === mode ? 1 : 2;
