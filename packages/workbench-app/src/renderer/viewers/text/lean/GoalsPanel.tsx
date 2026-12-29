import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { goNewClaim } from "../../../route";
import { SetupItem } from "../../../setup/SetupItem";
import { useSetup } from "../../../setup/useSetup";
import { copyText } from "../../../ui/clipboard";
import { Icon, type IconName } from "../../../ui/Icon";
import { Menu } from "../../../ui/Menu";
import { StatusLabel, type Tone } from "../../../ui/StatusLabel";
import { when } from "../../../ui/when";
import { type LeanCheck, type LeanTheorem, partsOf } from "./lean";
import type { Lean } from "./useLean";

const MARK: Readonly<Record<LeanTheorem["state"], readonly [IconName, Tone]>> = {
  proved: ["check-circle", "on"],
  gap: ["alert", "error"],
  rests: ["alert", "error"],
  assumes: ["alert", "error"],
  error: ["alert", "error"],
  changed: ["refresh", "off"],
  none: ["circle-dashed", "off"],
};

/** What is still to be proved at the caret, what Lean says there, and what the file proves (files-lean.html). */
export function GoalsPanel({ lean, path }: { lean: Lean; path: string }) {
  const { read, without } = lean;
  if (without?.state === "not_installed") return <Missing onInstalled={lean.act.restart} />;
  if (without?.state === "ask")
    return (
      <Asks
        text={
          <Trans>
            To read this file, Lean runs what is written in it, as a notebook does. Do it only with
            files you trust.
          </Trans>
        }
        action={<Trans>Read the files of this project</Trans>}
        onYes={() => void lean.act.allow()}
      />
    );
  if (without?.state === "unavailable")
    return (
      <Asks said text={without.reason} action={<Trans>Try again</Trans>} onYes={lean.act.restart} />
    );
  if (read === undefined)
    return (
      <p className="fx-empty" role="status">
        <Trans>Lean is reading the file. The first time takes some seconds.</Trans>
      </p>
    );
  return (
    <div className="dock-scroll" key={path}>
      <Goals lean={lean} />
      <Said lean={lean} />
      <Theorems lean={lean} path={path} />
    </div>
  );
}

/** Lean is not on this computer: what the application can download, as Settings draws it. */
function Missing({ onInstalled }: { onInstalled(): void }) {
  const setup = useSetup();
  const on = setup.found.data;
  const installed = on?.lean.installed === true;
  const told = useRef(onInstalled);
  told.current = onInstalled;
  useEffect(() => {
    if (installed) told.current();
  }, [installed]);
  return (
    <ul className="rows card ln-setup" aria-label="Lean">
      {on !== undefined && <SetupItem id="lean" title="Lean" on={on} setup={setup} />}
    </ul>
  );
}

function Asks({
  text,
  action,
  said,
  onYes,
}: {
  text: ReactNode;
  action: ReactNode;
  said?: boolean;
  onYes(): void;
}) {
  return (
    <div className="dock-scroll">
      <section className="ln-sec" aria-label="Lean">
        <p className="meta" role={said ? "status" : undefined}>
          {text}
        </p>
        <p className="ln-act">
          <button className="btn btn-sm" type="button" onClick={onYes}>
            {action}
          </button>
        </p>
      </section>
    </div>
  );
}

function Goals({ lean }: { lean: Lean }) {
  const { t } = useLingui();
  const { goals, read, caret } = lean;
  const answer = goals?.answer;
  const line = goals?.line ?? caret.line;
  // The last theorem that begins before the caret is the one it is in.
  const within = read?.theorems.findLast((theorem) => theorem.line <= line);
  const broken = within?.state === "gap" || within?.state === "error";
  return (
    <section className="ln-sec" aria-label={t`Goals`}>
      <div className="ln-head">
        <h2 className="ref-label grow">
          <Trans>To prove at line {line}</Trans>
        </h2>
      </div>
      {answer?.state === "read" && answer.goals.length > 0 ? (
        answer.goals.map((goal) => {
          const { given, target } = partsOf(goal);
          return (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the fields of a form.
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide goal is scrolled with the keyboard.
            <pre className="ln-goal" role="group" tabIndex={0} aria-label={t`Goal`} key={goal}>
              {given}
              <b>{target}</b>
            </pre>
          );
        })
      ) : (
        <p className="meta">
          {answer?.state !== "read" ? (
            <Trans>
              The cursor is not in a proof. Put it inside one, and here is what is left to prove.
            </Trans>
          ) : broken ? (
            <Trans>Nothing left to prove here.</Trans>
          ) : (
            <Trans>Nothing left: this proof is complete.</Trans>
          )}
        </p>
      )}
    </section>
  );
}

/** What Lean says of the line of the caret. */
function Said({ lean }: { lean: Lean }) {
  const { t } = useLingui();
  const here = lean.read?.messages.filter(({ line }) => line === lean.caret.line) ?? [];
  if (here.length === 0) return null;
  return (
    <section className="ln-sec" aria-label={t`What Lean says`}>
      <div className="ln-head">
        <h2 className="ref-label grow">
          <Trans>What Lean says</Trans>
        </h2>
      </div>
      {here.map(({ from, text }) => (
        <pre className="ln-goal" key={`${from} ${text}`}>
          {text}
        </pre>
      ))}
    </section>
  );
}

function Theorems({ lean, path }: { lean: Lean; path: string }) {
  const { t } = useLingui();
  const { read, checking, refused } = lean;
  const theorems = read?.theorems ?? [];
  const [menu, setMenu] = useState<{ name: string; x: number; y: number; opener: HTMLElement }>();
  return (
    <section className="ln-sec" aria-label={t`Theorems of this file`}>
      <div className="ln-head">
        <h2 className="ref-label grow">
          <Trans>Theorems of this file</Trans>
        </h2>
        {checking ? (
          <button className="btn btn-sm" type="button" onClick={() => void lean.act.stop()}>
            <Trans>Stop</Trans>
          </button>
        ) : (
          <button className="btn btn-sm" type="button" onClick={() => void lean.check()}>
            <Trans>Check</Trans>
          </button>
        )}
      </div>
      <ul className="ln-list">
        {theorems.map((theorem) => (
          <li key={theorem.name}>
            <div className="ln-top">
              <span className="mono grow">{theorem.name}</span>
              {theorem.state === "proved" && (
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  aria-haspopup="menu"
                  aria-label={t`More about ${theorem.name}`}
                  title={t`More`}
                  onClick={({ currentTarget }) => {
                    const box = currentTarget.getBoundingClientRect();
                    setMenu({
                      name: theorem.name,
                      x: box.right,
                      y: box.bottom,
                      opener: currentTarget,
                    });
                  }}
                >
                  <Icon name="more" />
                </button>
              )}
            </div>
            <State theorem={theorem} />
          </li>
        ))}
      </ul>
      <p className="meta" role="status">
        {refused ?? (checking ? <Trans>Lean checks the file…</Trans> : <Found lean={lean} />)}
      </p>
      {menu && (
        <Menu
          label={t`More about ${menu.name}`}
          at={menu}
          rows={[
            {
              label: t`Use it in a claim…`,
              icon: "target",
              run: () => goNewClaim({ path, name: menu.name }),
            },
            "-",
            { label: t`Copy its name`, icon: "copy", run: () => void copyText(menu.name) },
          ]}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) menu.opener.focus();
          }}
        />
      )}
    </section>
  );
}

function State({ theorem }: { theorem: LeanTheorem }) {
  const { t } = useLingui();
  const { state, errorLine } = theorem;
  const [icon, tone] = MARK[state];
  const words: Record<LeanTheorem["state"], string> = {
    proved: t`Proved`,
    gap: t`Has a gap`,
    rests: t`Rests on a gap`,
    assumes: t`Rests on an assumption`,
    error: t`Not proved`,
    changed: t`Changed since it was checked`,
    none: t`Not checked`,
  };
  const through = theorem.through?.join(", ") ?? "";
  const axioms = theorem.axioms?.join(", ") ?? "";
  const why =
    state === "gap"
      ? t`A line says “sorry”: this step is left without a proof.`
      : state === "rests"
        ? plural(theorem.through?.length ?? 0, {
            one: `It uses ${through}, which has a gap.`,
            other: `It uses ${through}, which have a gap.`,
          })
        : state === "assumes"
          ? t`The file takes ${axioms} as true, without a proof.`
          : state === "error"
            ? t`Lean does not accept line ${errorLine}.`
            : undefined;
  return (
    <>
      <StatusLabel tone={tone} icon={icon}>
        {words[state]}
      </StatusLabel>
      {why !== undefined && <p className="meta">{why}</p>}
    </>
  );
}

/** What the last check found, and when. */
function Found({ lean: { read, current } }: { lean: Lean }) {
  const theorems = read?.theorems ?? [];
  const check: LeanCheck | undefined = read?.check;
  if (theorems.length === 0 && check === undefined)
    return <Trans>This file has no theorems yet.</Trans>;
  if (check === undefined)
    return <Trans>Check builds the whole file and says what each theorem rests on.</Trans>;
  const at = when(check.at);
  const { lean: version, why } = check;
  if (check.current === "no" || current === undefined)
    return <Trans>Checked {at}, before the last change.</Trans>;
  if (check.state === "errors")
    return (
      <Trans>
        Checked {at}: Lean does not accept this file, so nothing in it counts as proved.
      </Trans>
    );
  if (check.state === "refused")
    return (
      <Trans>
        Checked {at}: the kernel of Lean refuses what this file builds, so nothing in it counts as
        proved.
      </Trans>
    );
  if (check.state === "failed")
    return (
      <Trans>
        The check of {at} did not end. {why}
      </Trans>
    );
  return (
    <>
      <Trans>
        Checked {at} with Lean {version} and Mathlib {version}.
      </Trans>{" "}
      {theorems.length > 0 && theorems.every(({ state }) => state === "proved") && (
        <Trans>It rests on nothing but the usual axioms of Lean.</Trans>
      )}
    </>
  );
}
