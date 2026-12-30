import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useId, useState } from "react";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { AgentButton, NeedsModel, Reason, useHasModel } from "../../../ui/AgentModel";
import { saveFile } from "../../../ui/chart-export";
import { copyText } from "../../../ui/clipboard";
import { dayOf } from "../../../ui/day";
import { Failure } from "../../../ui/Failure";
import { Icon } from "../../../ui/Icon";
import { MenuButton, type MenuRow } from "../../../ui/Menu";
import type { HostApi } from "../../../viewers/types";
import { setUpReview } from "../../agent/review/review-model";
import { baseName } from "../types";
import { changedAt } from "../when";
import { fileOf } from "./file";
import type { CheckState } from "./useCheck";
import {
  asText,
  type Check,
  type CheckView,
  countOf,
  type Finding,
  iconOf,
  limitOf,
  placeOf,
  SECTION_NAMES,
  type Section,
  type SectionId,
  wordsOf,
} from "./words";

/** A dialog of the check that is open. */
export type Asking =
  | { readonly kind: "choose" }
  | { readonly kind: "misses" }
  /** Rules are written, or changed from those of `from`; what was chosen for the other of the two is kept until the check. */
  | { readonly kind: "rules"; readonly from?: string; readonly list?: string }
  | { readonly kind: "list"; readonly rules?: string }
  | { readonly kind: "aside" | "point" | "na"; readonly finding: Finding };

/** The section that is open before the person opens one: the first with something to look at. */
const firstOpen = (check: Check | undefined): SectionId | "none" =>
  check?.sections.find(({ findings }) =>
    findings.some(({ state, aside }) => state === "look" && aside === undefined),
  )?.id ?? "none";

/** What a check adds to the row of its tab: checking again, and its "…" (submission-check.html #menu-more). */
export function CheckActions({
  state,
  onAsk: ask,
}: {
  state: CheckState;
  onAsk(asking: Asking): void;
}) {
  const { t } = useLingui();
  const rows = (): readonly MenuRow[] => {
    const { view, place, update } = state;
    const check = view?.check;
    const none = t`Nothing was checked yet.`;
    const asides =
      check?.sections.flatMap(({ findings }) => findings.filter(({ aside }) => aside)).length ?? 0;
    const others = view?.checks.filter(({ id }) => id !== check?.id) ?? [];
    return [
      { label: t`Rules to check against…`, run: () => ask({ kind: "choose" }) },
      asides === 0
        ? { label: t`Findings set aside`, reason: t`Nothing was set aside.` }
        : {
            label: t`Findings set aside`,
            hint: String(asides),
            checked: place.asides === true,
            run: () => update({ asides: place.asides !== true }),
          },
      "-",
      {
        label: t`Save the list as…`,
        ...(view === undefined || check === undefined
          ? { reason: none }
          : {
              run: () =>
                saveFile(
                  `${baseName(view.path).replace(/\.tex$/i, "")}-check.txt`,
                  asText(view, check),
                ),
            }),
      },
      others.length === 0
        ? { label: t`Earlier checks`, reason: t`There is no other check.` }
        : {
            label: t`Earlier checks`,
            sub: others.map(({ id, at }) => ({
              label: changedAt(at),
              run: () =>
                update({
                  earlier: id === view?.checks[0]?.id ? undefined : id,
                  picked: undefined,
                }),
            })),
          },
      "-",
      { label: t`What each check can miss`, run: () => ask({ kind: "misses" }) },
    ];
  };
  return (
    <>
      {state.view?.check !== undefined && (
        <button
          className="btn btn-sm"
          type="button"
          disabled={state.busy !== undefined}
          onClick={() => {
            state.update({ earlier: undefined, picked: undefined });
            void state.act("submission.check", {});
          }}
        >
          <Icon name="refresh" />
          <Trans>Check again</Trans>
        </button>
      )}
      <MenuButton
        commands={t`This check`}
        align="start"
        className="btn btn-sm btn-ghost btn-icon"
        name={t`More for this check`}
        title={t`More`}
        label={t`More for this check`}
        rows={rows}
      >
        <Icon name="more" />
      </MenuButton>
    </>
  );
}

/** The page of a check (ADR-0023, submission-check.html): a list of what to look at, by section, with no score. */
export function CheckPage({
  state,
  leaveFor,
  onAsk,
  onPick,
  onSay,
}: {
  state: CheckState;
  leaveFor: HostApi["leaveFor"];
  onAsk(asking: Asking): void;
  /** Explains a finding in the Details. */
  onPick(finding: Finding): void;
  onSay(words: string): void;
}) {
  const { t } = useLingui();
  const { view, failure, busy, place, update, act } = state;
  const name = baseName(view?.path ?? state.path);
  const said = failure !== undefined && (
    <Failure>
      <Reason text={failure} />
    </Failure>
  );
  if (view === undefined)
    return (
      <div className="sc">
        <div className="sc-in">{said}</div>
      </div>
    );
  const { check } = view;
  const running = busy === "submission.check";
  if (check === undefined && !running)
    return (
      <div className="sc">
        <div className="sc-in">
          {said}
          <div className="fx-empty">
            <Icon name="list-checks" />
            <h2>
              <Trans>Check {name} before you send it</Trans>
            </h2>
            <p>
              <Trans>
                You get a list of things to look at: rules of the journal, numbers, references and
                claims. It gives no score. What is ready is for you to decide.
              </Trans>
            </p>
            <div className="card-actions">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => onAsk({ kind: "choose" })}
              >
                <Trans>Choose the journal…</Trans>
              </button>
              <button
                className="btn"
                type="button"
                disabled={state.busy !== undefined}
                onClick={() => void state.act("submission.check", {})}
              >
                <Trans>Check without a journal</Trans>
              </button>
            </div>
          </div>
        </div>
      </div>
    );

  const open = place.open ?? firstOpen(check);
  const when = check === undefined ? "" : changedAt(check.at);
  const sections: readonly Section[] =
    check?.sections ??
    (Object.keys(SECTION_NAMES) as SectionId[]).map((id) => ({ id, findings: [] }));
  const fold = (id: SectionId | "statement") => ({
    open: open === id,
    onToggle: (now: boolean) => {
      if (now !== (open === id)) update({ open: now ? id : "none" });
    },
  });
  return (
    <div className="sc">
      <div className="sc-in">
        <h2>
          <Trans>Check before submitting</Trans>
        </h2>
        <p className="sc-lead">
          {check === undefined ? (
            <Trans>
              Things to look at in {name}. There is no score: what is ready to send is for you to
              decide.
            </Trans>
          ) : (
            <Trans>
              Things to look at in {name}, checked {when}. There is no score: what is ready to send
              is for you to decide.
            </Trans>
          )}
        </p>
        {said}
        {place.earlier !== undefined ? (
          <div className="notice is-slim" role="status">
            <Icon name="clock" />
            <p>
              <Trans>This is an earlier check. It can only be read.</Trans>
            </p>
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => update({ earlier: undefined, picked: undefined })}
            >
              <Trans>Show the last one</Trans>
            </button>
          </div>
        ) : (
          check?.changed === true &&
          !running && (
            <div className="notice is-slim is-warn" role="status">
              <Icon name="alert" />
              <p>
                <Trans>The text changed after this check. The lines may not be the same.</Trans>
              </p>
            </div>
          )
        )}
        <RulesMenu state={state} view={view} onAsk={onAsk} />
        {sections.map((section) => (
          <SectionFold
            key={section.id}
            name={t(SECTION_NAMES[section.id])}
            count={
              running
                ? t`checking…`
                : section.findings.length === 0
                  ? t`not checked`
                  : countOf(section)
            }
            {...fold(section.id)}
          >
            {running || check === undefined ? (
              <p>
                <Trans>Not ready yet.</Trans>
              </p>
            ) : (
              <SectionBody
                section={section}
                check={check}
                state={state}
                path={view.path}
                leaveFor={leaveFor}
                onAsk={onAsk}
                onPick={onPick}
              />
            )}
          </SectionFold>
        ))}
        <Statement
          view={view}
          fold={fold("statement")}
          busy={busy === "submission.statement"}
          act={act}
          fail={state.fail}
          onSay={onSay}
        />
      </div>
    </div>
  );
}

/** Which rules are checked against, and where they are from. */
function RulesMenu({
  state,
  view,
  onAsk,
}: {
  state: CheckState;
  view: CheckView;
  onAsk(asking: Asking): void;
}) {
  const { t } = useLingui();
  const { act, update, busy } = state;
  const rules = view.check?.rules ?? view.rules.find(({ id }) => id === view.chosenRules);
  const day = rules === undefined ? "" : dayOf(rules.takenOn);
  const rows = (): readonly MenuRow[] => [
    ...view.rules.map(({ id, name, takenOn }) => ({
      label: name,
      hint: dayOf(takenOn),
      radio: true,
      checked: id === rules?.id,
      run: () => {
        update({ earlier: undefined, picked: undefined, open: undefined });
        void act("submission.check", { rules: id });
      },
    })),
    ...(view.rules.length === 0 ? [] : (["-"] as const)),
    { label: t`Other rules…`, run: () => onAsk({ kind: "choose" }) },
    ...(rules === undefined
      ? []
      : [
          {
            label: t`Change these rules…`,
            run: () => onAsk({ kind: "rules", from: rules.id }),
          },
          {
            label: t`Save these rules as…`,
            run: () => saveFile(`${rules.name}.json`, fileOf({ kind: "rules", rules })),
          },
        ]),
  ];
  return (
    <div className="sc-set">
      <MenuButton
        className="btn btn-sm"
        label={t`Rules of the journal`}
        rows={rows}
        disabled={busy === undefined ? undefined : t`Something is being done now.`}
      >
        <Icon name="book-open" />
        {rules === undefined ? t`No rules chosen` : rules.name}
        <Icon name="chevron-down" size="sm" />
      </MenuButton>
      {rules !== undefined && (
        <span className="meta">
          <Trans>rules of {day}</Trans>
        </span>
      )}
    </div>
  );
}

/** A section of the page: its name, what is in it in a few words, and one open at a time. */
function SectionFold({
  name,
  count,
  open,
  onToggle,
  children,
}: {
  name: string;
  count: string;
  open: boolean;
  onToggle(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <details open={open} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary>
        <Icon name="chevron-right" size="sm" className="twisty" />
        <b>{name}</b>
        <span className="meta">{count}</span>
      </summary>
      <div className="sc-body">{children}</div>
    </details>
  );
}

function SectionBody({
  section,
  check,
  state,
  path,
  leaveFor,
  onAsk,
  onPick,
}: {
  section: Section;
  check: Check;
  state: CheckState;
  path: string;
  leaveFor: HostApi["leaveFor"];
  onAsk(asking: Asking): void;
  onPick(finding: Finding): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { place, busy, act, fail } = state;
  const { id, findings } = section;
  const hasModel = useHasModel();
  if (findings.length === 0)
    return id === "rules" ? (
      <>
        <p>
          <Trans>
            No rules of a journal were chosen. You write them, or somebody gives them to you.
          </Trans>
        </p>
        <Act label={t`Choose the journal…`} run={() => onAsk({ kind: "choose" })} />
      </>
    ) : id === "list" ? (
      <>
        <p>
          <Trans>No checklist was chosen. Many journals ask for one.</Trans>
        </p>
        <Act label={t`Choose a checklist…`} run={() => onAsk({ kind: "choose" })} />
      </>
    ) : id === "review" ? (
      <>
        <p>
          <Trans>
            Specialists read the whole manuscript without seeing each other, and you answer their
            major concerns.
          </Trans>
        </p>
        <NeedsModel />
        <Act
          agent
          label={t`Have it reviewed…`}
          run={() =>
            leaveFor(
              t`Agent`,
              () =>
                void setUpReview(bridge, { kind: "manuscript", id: path }).catch((error: unknown) =>
                  fail(messageOf(error)),
                ),
            )
          }
        />
      </>
    ) : (
      <p>
        <Trans>Nothing of this kind was found in the text.</Trans>
      </p>
    );
  const shown = findings.filter(({ aside }) => place.asides === true || aside === undefined);
  const looking = busy === "submission.look";
  const limit = limitOf(id, check);
  return (
    <>
      <ul>
        {shown.map((finding) => (
          <li key={finding.id}>
            <Row
              finding={finding}
              path={path}
              current={place.picked === finding.id}
              onPick={() => onPick(finding)}
            />
          </li>
        ))}
      </ul>
      {shown.length === 0 && (
        <p>
          <Trans>Everything here was set aside.</Trans>
        </p>
      )}
      {id === "list" &&
        hasModel &&
        place.earlier === undefined &&
        findings.some(({ kind }) => kind === "item_unlooked") && (
          <>
            <Act
              label={looking ? t`Looking…` : t`Ask the agent to look for the passages`}
              icon="sparkle"
              agent
              busy={busy !== undefined}
              run={() => void act("submission.look", {})}
            />
            <p className="sc-limit">
              <Trans>
                It reads the whole text and suggests a passage for each item. You confirm each one.
              </Trans>
            </p>
          </>
        )}
      {limit !== "" && <p className="sc-limit">{limit}</p>}
    </>
  );
}

function Act({
  label,
  icon,
  agent = false,
  busy = false,
  run,
}: {
  label: string;
  icon?: "sparkle";
  /** It needs the agent. */
  agent?: boolean;
  busy?: boolean;
  run(): void;
}) {
  const Button = agent ? AgentButton : "button";
  const hasModel = useHasModel();
  if (agent && !hasModel) return null;
  return (
    <div className="sc-acts">
      <Button className="btn btn-sm" type="button" disabled={busy} onClick={run}>
        {icon && <Icon name={icon} />}
        {label}
      </Button>
    </div>
  );
}

function Row({
  finding,
  path,
  current,
  onPick,
}: {
  finding: Finding;
  path: string;
  current: boolean;
  onPick(): void;
}) {
  const { t } = useLingui();
  const [icon, look] = iconOf(finding);
  const number = finding.values.number;
  return (
    <button
      className="sc-row"
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onPick}
    >
      <Icon name={icon} className={look} />
      <span>{wordsOf(finding).title}</span>
      <span className="meta">
        {finding.aside !== undefined
          ? t`set aside`
          : number !== undefined && finding.kind.startsWith("item_")
            ? t`item ${number}`
            : placeOf(finding.passages[0], path)}
      </span>
    </button>
  );
}

/** The statement on the use of AI: a draft made from what was recorded, which only the person confirms. */
function Statement({
  view,
  fold,
  busy,
  act,
  fail,
  onSay,
}: {
  view: CheckView;
  fold: { open: boolean; onToggle(open: boolean): void };
  busy: boolean;
  act: CheckState["act"];
  fail: CheckState["fail"];
  onSay(words: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const { statement } = view;
  const confirmed = statement.confirmed !== undefined;
  const [text, setText] = useState(statement.text);
  useEffect(() => setText(statement.text), [statement.text]);
  /** The words of the person are kept before anything is done with them. */
  const keep = (now = confirmed): Promise<boolean> =>
    text === statement.text && now === confirmed
      ? Promise.resolve(true)
      : act("submission.statement", {
          confirmed: now,
          ...(text !== statement.text || statement.edited === true ? { text } : {}),
        });
  const by = statement.confirmed?.by ?? "";
  const put = async () => {
    if (!(await keep())) return;
    try {
      await bridge.request("submission.statement.put", { path: view.path });
      onSay(t`It is a suggestion in ${baseName(view.path)} now`);
    } catch (error) {
      fail(messageOf(error));
    }
  };
  return (
    <SectionFold
      name={t`Statement on the use of AI`}
      count={
        confirmed
          ? t`confirmed by ${by}`
          : statement.text === ""
            ? t`nothing recorded`
            : t`draft, not confirmed`
      }
      {...fold}
    >
      <label className="sr-only" htmlFor={id}>
        <Trans>Statement</Trans>
      </label>
      <textarea
        className="textarea"
        id={id}
        rows={5}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => void keep()}
      />
      <p className="sc-limit">
        <Trans>
          Made from what was recorded here. Text pasted from another place is not known, so it is
          not in it.
        </Trans>
      </p>
      <label className="fx-remember">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(event) => void keep(event.target.checked)}
        />{" "}
        <Trans>I reviewed the text and I take responsibility for it</Trans>
      </label>
      <div className="sc-acts">
        <button
          className="btn btn-sm"
          type="button"
          disabled={text.trim() === ""}
          onClick={() => void put()}
        >
          <Trans>Put it in the manuscript</Trans>
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          disabled={text.trim() === ""}
          onClick={() => void copyText(text).then((done) => done && onSay(t`Copied`))}
        >
          <Trans>Copy</Trans>
        </button>
        {statement.edited === true && (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => void act("submission.statement", { confirmed: false })}
          >
            <Trans>Make it from the records again</Trans>
          </button>
        )}
      </div>
    </SectionFold>
  );
}
