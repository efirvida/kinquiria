import { FIGURE_SIZES } from "@kinquiria/formats";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { useHasModel } from "../../../ui/AgentModel";
import { Ask } from "../../../ui/Ask";
import { dayOf } from "../../../ui/day";
import { Field } from "../../../ui/Field";
import { sizeName, sizesAsText, sizesIn } from "../../../ui/figure-sizes";
import { ChooseDialog } from "../../notes/ChooseDialog";
import { baseName } from "../types";
import type { Asking } from "./CheckPage";
import {
  given,
  givenIn,
  linesOf,
  type Pointed,
  sectionsAsText,
  sectionsIn,
  sentencesIn,
} from "./file";
import type { CheckState } from "./useCheck";
import { type CheckView, type Finding, MISSES } from "./words";

const FILE = "file";
const WRITE = "write";
const NONE = "";

/** The dialog of the check that is open, if any. */
export function CheckDialog({
  asking,
  state,
  onAsk,
}: {
  asking: Asking;
  state: CheckState;
  onAsk(asking: Asking | undefined): void;
}) {
  const { t } = useLingui();
  const close = () => onAsk(undefined);
  const { view, act } = state;
  switch (asking.kind) {
    case "misses":
      return (
        <Ask
          title={t`What each check can miss`}
          wide
          onCancel={close}
          actions={[{ label: t`Close`, focus: true, run: close }]}
        >
          <dl className="sc-misses">
            {MISSES.map(([name, misses]) => (
              <div key={name.id}>
                <dt>{t(name)}</dt>
                <dd>{t(misses)}</dd>
              </div>
            ))}
          </dl>
        </Ask>
      );
    case "aside":
      return (
        <ReasonAsk
          title={t`Set this finding aside?`}
          note={t`It stays in the list, folded, with your reason.`}
          action={t`Set aside`}
          onClose={close}
          send={(reason) => act("submission.aside", { finding: asking.finding.id, reason })}
        />
      );
    case "na":
      return (
        <ReasonAsk
          title={t`Why does this item not apply?`}
          note={asking.finding.values.item ?? ""}
          action={t`It does not apply`}
          onClose={close}
          send={(reason) =>
            act("submission.item", { ...itemOf(asking.finding, view), state: "na", reason })
          }
        />
      );
    case "point":
      return <PointAt finding={asking.finding} state={state} onClose={close} />;
    case "choose":
      return view === undefined ? null : (
        <Choose view={view} state={state} onAsk={onAsk} onClose={close} />
      );
    case "rules":
      return <WriteRules asking={asking} state={state} onAsk={onAsk} onClose={close} />;
    case "list":
      return <WriteList asking={asking} state={state} onClose={close} />;
  }
}

const itemOf = (finding: Finding, view: CheckView | undefined) => ({
  list: view?.check?.list?.id ?? "",
  item: Number(finding.values.number),
});

function ReasonAsk({
  title,
  note,
  action,
  send,
  onClose,
}: {
  title: string;
  note: string;
  action: string;
  send(reason: string): Promise<boolean>;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [reason, setReason] = useState("");
  const run = () => {
    if (reason.trim() !== "") void send(reason.trim()).then(onClose);
  };
  return (
    <Ask
      title={title}
      wide
      note={note}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        { label: action, look: "primary", busy: reason.trim() === "", run },
      ]}
    >
      <Field label={t`Reason`}>
        {(id) => (
          <input
            className="input"
            id={id}
            type="text"
            data-autofocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && run()}
          />
        )}
      </Field>
    </Ask>
  );
}

/** The sentences of the manuscript, to point at the one that answers an item. */
function PointAt({
  finding,
  state,
  onClose,
}: {
  finding: Finding;
  state: CheckState;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [query, setQuery] = useState("");
  const [sentences, setSentences] = useState<readonly Pointed[]>();
  const [failure, setFailure] = useState<string>();
  const { view, act } = state;
  const files = view?.check?.files.filter((file) => /\.tex$/i.test(file)).join("\n") ?? "";
  useEffect(() => {
    let here = true;
    Promise.all(
      files.split("\n").map(async (path) => {
        const { text } = await bridge.request("manuscript.read", { path });
        return sentencesIn(path, text);
      }),
    ).then(
      (all) => here && setSentences(all.flat()),
      (error: unknown) => here && setFailure(messageOf(error)),
    );
    return () => {
      here = false;
    };
  }, [bridge, files]);
  const rows = useMemo(() => {
    const asked = query.trim().toLocaleLowerCase();
    return (sentences ?? [])
      .filter(({ quote }) => quote.toLocaleLowerCase().includes(asked))
      .slice(0, 200)
      .map(({ quote, path, line }, index) => ({
        key: `${path}:${line}:${index}`,
        name: quote.replace(/\s+/g, " "),
        meta: t`${baseName(path)}, line ${line}`,
        quote,
      }));
  }, [sentences, query, t]);
  return (
    <ChooseDialog
      title={t`Which passage answers it?`}
      search={t`Search in the text`}
      action={t`It answers the item`}
      rows={rows}
      query={query}
      onQuery={setQuery}
      loading={sentences === undefined}
      failure={failure}
      onPick={({ quote }) =>
        void act("submission.item", { ...itemOf(finding, view), state: "present", quote })
      }
      onClose={onClose}
    />
  );
}

/** What to check against: a set of rules and a checklist, each with where it came from and when. */
function Choose({
  view,
  state,
  onAsk,
  onClose,
}: {
  view: CheckView;
  state: CheckState;
  onAsk(asking: Asking): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [rules, setRules] = useState(
    view.chosenRules ?? view.rules[0]?.id ?? (view.check === undefined ? WRITE : NONE),
  );
  const [list, setList] = useState(view.chosenList ?? NONE);
  const [refusal, setRefusal] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const group = useId();
  const check = (picked: { rules: string; list: string }) => {
    onClose();
    state.update({ earlier: undefined, picked: undefined, open: undefined });
    void state.act("submission.check", picked);
  };
  const kept = (id: string) => (id === FILE || id === WRITE ? NONE : id);
  const run = () => {
    if (rules === FILE || list === FILE) picker.current?.click();
    else if (rules === WRITE) onAsk({ kind: "rules", list });
    else if (list === WRITE) onAsk({ kind: "list", rules });
    else check({ rules, list });
  };
  const read = async (file: File | undefined) => {
    if (file === undefined) return;
    const found = givenIn(await file.text());
    if (found === undefined) return setRefusal(t`It has no rules and no checklist in it.`);
    try {
      if (found.kind === "rules") {
        const { id } = await bridge.request("submission.rules.save", found.rules);
        check({ rules: id, list: kept(list) });
      } else {
        const { id } = await bridge.request("submission.list.save", found.list);
        check({ rules: kept(rules), list: id });
      }
    } catch (error) {
      setRefusal(messageOf(error));
    }
  };
  const choices: readonly (readonly [string, string, string])[] = [
    ...view.rules.map(
      ({ id, name, source, takenOn }) =>
        [id, name, t`${source}, taken on ${dayOf(takenOn)}`] as const,
    ),
    [FILE, t`From a file…`, t`A set of rules somebody gave you`],
    [WRITE, t`Write them yourself…`, t`Words, figures, sections and statements`],
    [NONE, t`None`, t`Numbers, references and claims are checked all the same`],
  ];
  return (
    <Ask
      title={t`Rules to check against`}
      wide
      note={t`Each set of rules shows where it came from and when.`}
      error={refusal === undefined ? undefined : [t`This file cannot be used`, refusal]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        {
          label:
            rules === FILE || rules === WRITE || list === FILE || list === WRITE
              ? t`Continue`
              : t`Check`,
          look: "primary",
          focus: true,
          run,
        },
      ]}
    >
      <div className="choices">
        {choices.map(([id, name, meta]) => (
          <label className="choice" key={id}>
            <input type="radio" name={group} checked={id === rules} onChange={() => setRules(id)} />
            <span>
              <b>{name}</b>
              <span className="meta">{meta}</span>
            </span>
          </label>
        ))}
      </div>
      <Field label={t`Checklist`}>
        {(id) => (
          <select
            className="select"
            id={id}
            value={list}
            onChange={(event) => setList(event.target.value)}
          >
            <option value={NONE}>{t`None`}</option>
            {view.lists.map(({ id: one, name, version }) => (
              <option key={one} value={one}>
                {version === undefined ? name : t`${name}, version ${version}`}
              </option>
            ))}
            <option value={FILE}>{t`From a file…`}</option>
            <option value={WRITE}>{t`Write it yourself…`}</option>
          </select>
        )}
      </Field>
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          void read(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </Ask>
  );
}

const today = (): string => {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

/** The fields of a form, by name: every one is text until it is sent. */
function useFields<T extends Record<string, string>>(first: T) {
  const [fields, setFields] = useState(first);
  const text = (name: keyof T & string, more: { type?: string; focus?: boolean } = {}) => ({
    className: "input",
    type: more.type ?? "text",
    ...(more.type === "number" ? { min: 0 } : {}),
    ...(more.focus ? { "data-autofocus": "" } : {}),
    value: fields[name],
    onChange: (event: { target: { value: string } }) =>
      setFields({ ...fields, [name]: event.target.value }),
  });
  const lines = (name: keyof T & string, rows: number) => ({
    className: "textarea",
    rows,
    value: fields[name],
    onChange: text(name).onChange,
  });
  return { fields, text, lines };
}
const amountOf = (text: string): number | undefined =>
  /^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined;
const wordsIn = (text: string): string | undefined =>
  text.trim() === "" ? undefined : text.trim();

/** Keeps what was written and goes on with it; a refusal stays in the form. */
function useSave(state: CheckState, onClose: () => void) {
  const [refusal, setRefusal] = useState<string>();
  const check = (picked: { rules?: string; list?: string }) => {
    onClose();
    state.update({ earlier: undefined, picked: undefined, open: undefined });
    void state.act("submission.check", picked);
  };
  const save = async (keep: () => Promise<{ id: string }>, then: (id: string) => void) => {
    try {
      then((await keep()).id);
    } catch (error) {
      setRefusal(messageOf(error));
    }
  };
  return { refusal, save, check };
}

/** The rules of a journal, written by the person from its guide for authors. */
function WriteRules({
  asking: { from, list },
  state,
  onAsk,
  onClose,
}: {
  asking: Extract<Asking, { kind: "rules" }>;
  state: CheckState;
  onAsk(asking: Asking): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const before = [...(state.view?.rules ?? []), state.view?.check?.rules].find(
    (one) => from !== undefined && one?.id === from,
  );
  const { fields, text, lines } = useFields({
    name: before?.name ?? "",
    source: before?.source ?? "",
    takenOn: today(),
    abstractWords: String(before?.abstractWords ?? ""),
    textWords: String(before?.textWords ?? ""),
    figures: String(before?.figures ?? ""),
    tables: String(before?.tables ?? ""),
    style: before?.style ?? "",
    ...sizesAsText(before?.figureSizes),
    sections: sectionsAsText(before?.sections ?? []),
    statements: before?.statements.join("\n") ?? "",
    formats: before?.formats.join(", ") ?? "",
  });
  const { refusal, save, check } = useSave(state, onClose);
  const ready = [fields.name, fields.source, fields.takenOn].every((one) => one.trim() !== "");
  return (
    <Ask
      title={before === undefined ? t`Rules of a journal` : t`Change these rules`}
      wide
      note={
        before === undefined
          ? t`Write what its guide for authors asks for. What you leave empty is not checked.`
          : t`The rules as they are now stay with the checks that used them.`
      }
      error={refusal === undefined ? undefined : [t`The rules were not kept`, refusal]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        {
          label: t`Keep and check`,
          look: "primary",
          busy: !ready,
          run: () =>
            void save(
              () =>
                bridge.request("submission.rules.save", {
                  name: fields.name.trim(),
                  source: fields.source.trim(),
                  takenOn: fields.takenOn,
                  sections: sectionsIn(fields.sections),
                  statements: linesOf(fields.statements),
                  formats: linesOf(fields.formats.replace(/[,;]/g, "\n")),
                  ...given({
                    abstractWords: amountOf(fields.abstractWords),
                    textWords: amountOf(fields.textWords),
                    figures: amountOf(fields.figures),
                    tables: amountOf(fields.tables),
                    style: wordsIn(fields.style),
                    figureSizes: sizesIn(fields),
                  }),
                }),
              (id) =>
                list === WRITE
                  ? onAsk({ kind: "list", rules: id })
                  : check({ rules: id, ...given({ list }) }),
            ),
        },
      ]}
    >
      <div className="sc-form">
        <Field label={t`Journal`}>
          {(id) => <input id={id} {...text("name", { focus: true })} />}
        </Field>
        <Field label={t`Where the rules are from`}>
          {(id) => <input id={id} {...text("source")} placeholder={t`Guide for authors`} />}
        </Field>
        <Field label={t`Taken on`}>
          {(id) => <input id={id} {...text("takenOn", { type: "date" })} />}
        </Field>
        <div className="sc-most">
          <Field label={t`Words in the abstract`}>
            {(id) => <input id={id} {...text("abstractWords", { type: "number" })} />}
          </Field>
          <Field label={t`Words in the text`}>
            {(id) => <input id={id} {...text("textWords", { type: "number" })} />}
          </Field>
          <Field label={t`Figures`}>
            {(id) => <input id={id} {...text("figures", { type: "number" })} />}
          </Field>
          <Field label={t`Tables`}>
            {(id) => <input id={id} {...text("tables", { type: "number" })} />}
          </Field>
        </div>
        <Field
          label={t`Sections it asks for`}
          help={t`One on each line. “Discussion: 800” also limits its words.`}
        >
          {(id) => <textarea id={id} {...lines("sections", 3)} />}
        </Field>
        <Field
          label={t`Statements it asks for`}
          help={t`One on each line, as “Data availability”.`}
        >
          {(id) => <textarea id={id} {...lines("statements", 3)} />}
        </Field>
        <Field label={t`Reference style`} help={t`Its name in LaTeX, as elsarticle-num.`}>
          {(id) => <input id={id} {...text("style")} />}
        </Field>
        <Field label={t`Formats of the figures`} help={t`As pdf, eps, tiff.`}>
          {(id) => <input id={id} {...text("formats")} />}
        </Field>
        <div className="sc-most">
          {FIGURE_SIZES.map((size) => (
            <Field key={size} label={sizeName(size)}>
              {(id) => <input id={id} {...text(size, { type: "number" })} step="any" />}
            </Field>
          ))}
        </div>
      </div>
    </Ask>
  );
}

/** A reporting checklist, one item on each line. */
function WriteList({
  asking: { rules },
  state,
  onClose,
}: {
  asking: Extract<Asking, { kind: "list" }>;
  state: CheckState;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { fields, text, lines } = useFields({
    name: "",
    version: "",
    source: "",
    takenOn: today(),
    doesNotCover: "",
    items: "",
  });
  const { refusal, save, check } = useSave(state, onClose);
  const hasModel = useHasModel();
  const ready = [fields.name, fields.source, fields.takenOn, fields.items].every(
    (one) => one.trim() !== "",
  );
  return (
    <Ask
      title={t`A checklist`}
      wide
      note={
        hasModel
          ? t`Write or paste its items. The agent can look for the passage that answers each one, and you confirm it.`
          : t`Write or paste its items. You say which passage answers each one.`
      }
      error={refusal === undefined ? undefined : [t`The checklist was not kept`, refusal]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        {
          label: t`Keep and check`,
          look: "primary",
          busy: !ready,
          run: () =>
            void save(
              () =>
                bridge.request("submission.list.save", {
                  name: fields.name.trim(),
                  source: fields.source.trim(),
                  takenOn: fields.takenOn,
                  items: linesOf(fields.items),
                  ...given({
                    version: wordsIn(fields.version),
                    doesNotCover: wordsIn(fields.doesNotCover),
                  }),
                }),
              (id) => check({ list: id, ...given({ rules }) }),
            ),
        },
      ]}
    >
      <div className="sc-form">
        <Field label={t`Name`}>
          {(id) => <input id={id} {...text("name", { focus: true })} />}
        </Field>
        <Field label={t`Version`}>{(id) => <input id={id} {...text("version")} />}</Field>
        <Field label={t`Where it is from`}>{(id) => <input id={id} {...text("source")} />}</Field>
        <Field label={t`Taken on`}>
          {(id) => <input id={id} {...text("takenOn", { type: "date" })} />}
        </Field>
        <Field label={t`Items`} help={t`One on each line.`}>
          {(id) => <textarea id={id} {...lines("items", 8)} />}
        </Field>
        <Field label={t`What it does not cover`}>
          {(id) => <input id={id} {...text("doesNotCover")} />}
        </Field>
      </div>
    </Ask>
  );
}
