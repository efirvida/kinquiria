import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import { refusalOf, useBridge, useRequest } from "../../bridge/bridge";
import { sayHere } from "../../i18n/server-said";
import { MenuButton } from "../../ui/Menu";
import { shortDay } from "../../ui/relativeTime";
import { Block, Row, Say, Subject } from "./page";
import { SavedText } from "./SavedText";
import { useWork } from "./useWork";
import { type Learning, type Texts, VoiceTexts, voiceTexts } from "./VoiceTexts";
import {
  heldFor,
  isWritten,
  type Part,
  partOf,
  SECTIONS,
  savePart,
  textsOf,
  type VoiceView,
} from "./voice-page";

/** When a version was saved: "Dec 20, 16:40"; with the seconds when another one was saved in the same minute. */
function whenSaved(iso: string, all: readonly { readonly at: string }[]): string {
  const at = new Date(iso);
  const minute = iso.slice(0, 16);
  const alone = all.filter((one) => one.at.slice(0, 16) === minute).length === 1;
  const two = (part: number) => String(part).padStart(2, "0");
  const time = [at.getHours(), at.getMinutes(), ...(alone ? [] : [at.getSeconds()])].map(two);
  return `${shortDay(at)}, ${time.join(":")}`;
}

/**
 * How the texts of the project are written (settings-project.html #written, ADR-0080): a text the person reads and edits,
 * which can be learned by counting in their texts and in the articles of the library.
 */
export function Voice() {
  const { t } = useLingui();
  const bridge = useBridge();
  /** The manuscript that is chosen, none for all of them; its text is on the page when it has been read. */
  const [chosen, setChosen] = useState<string>();
  const [manuscript, setManuscript] = useState<string>();
  const about = manuscript === undefined ? {} : { manuscript };
  const request = useRequest("voice.get", chosen === undefined ? {} : { manuscript: chosen });
  const listed = useRequest("manuscript.list", {});
  const [answered, setAnswered] = useState<VoiceView>();
  // The last answer is the one to draw, whether it came from reading or from saving.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new answer is that of what is chosen
  useEffect(() => {
    setAnswered(request.data);
    setManuscript(chosen);
  }, [request.data]);
  const showFor = (path: string | undefined) => {
    setWriting(false);
    setChosen(path);
  };
  // Another window can have saved it.
  useEffect(() => {
    window.addEventListener("focus", request.reload);
    return () => window.removeEventListener("focus", request.reload);
  }, [request.reload]);
  /** The person began to write here: the texts stay on the page also while all of them are empty. */
  const [writing, setWriting] = useState(false);
  const [choosing, setChoosing] = useState<Texts>();
  const { busy, problem, run } = useWork();
  const view = answered ?? request.data;
  const learned = view?.learned;
  const few = learned !== undefined && !learned.own.enough && !learned.field.enough;

  // The button is not disabled meanwhile: the keyboard stays on it, and comes back to it when the dialog closes.
  const choose = () => {
    if (!busy) void run(async () => setChoosing(await voiceTexts(bridge, learned)));
  };
  const learn = async ({ own, leaveOut, journal }: Learning) => {
    const counted = await bridge.request("voice.learn", {
      own: [...own],
      leaveOut: [...leaveOut],
      ...(journal !== undefined && { journal }),
    });
    const draft = await bridge.request("voice.draft", {});
    // The text there was is kept by the server as an earlier version.
    const after =
      draft.from === "none"
        ? counted
        : await bridge.request("voice.save", {
            ...textsOf(draft, sayHere),
            ...about,
            base: counted.version,
          });
    setAnswered(after);
    if (draft.from !== "none") setWriting(true);
    setChoosing(undefined);
  };

  const learnButton = (
    <button className="btn btn-sm" type="button" aria-busy={busy} onClick={choose}>
      <Trans>Learn from texts…</Trans>
    </button>
  );
  const least = learned?.field.least ?? 0;
  const articles = learned?.field.texts ?? 0;
  const tooFew = {
    title: t`Too few texts to say how it is written`,
    note: plural(articles, {
      one: `There is # article with its full text; at least ${least} are needed, or one text of yours.`,
      other: `There are # articles with their full text; at least ${least} are needed, or one text of yours.`,
    }),
  };
  const canLearn = (
    <Trans>
      It can be learned by counting in your texts and in the articles of your library. Learning
      sends nothing out of this computer.
    </Trans>
  );
  /** What the voice was learned from, for the row under its texts. */
  const source = (): { title?: string; note: ReactNode } => {
    if (learned === undefined) return { note: canLearn };
    if (few) return tooFew;
    const day = shortDay(new Date(learned.at));
    const { journal } = learned;
    if (!learned.own.enough)
      return {
        title:
          journal !== undefined
            ? plural(articles, {
                one: `Learned from # article of ${journal}`,
                other: `Learned from # articles of ${journal}`,
              })
            : plural(articles, {
                one: "Learned from # article of your library",
                other: "Learned from # articles of your library",
              }),
        note: t`${day}.`,
      };
    return {
      title: plural(learned.own.texts, {
        one: "Learned from # text of yours",
        other: "Learned from # texts of yours",
      }),
      note:
        articles === 0
          ? t`${day}.`
          : plural(articles, {
              one: `${day}. There is also # article of your library, counted apart.`,
              other: `${day}. There are also # articles of your library, counted apart.`,
            }),
    };
  };
  const saved = view === undefined ? undefined : heldFor(view, manuscript);
  // One that begins empty is kept when something is written in it: an empty text is none.
  const held = saved ?? (view !== undefined && writing ? { text: "", sections: {} } : undefined);
  const text = (part: Part, label: string, lines: number, focused = false) =>
    held !== undefined && (
      <SavedText
        key={`${manuscript ?? ""}:${part}`}
        stored={partOf(held, part)}
        label={label}
        lines={lines}
        focused={focused}
        write={async (written, was) => {
          const { view: after, ...answer } = await savePart(
            { part, text: written, was, manuscript },
            {
              read: () => bridge.request("voice.get", about),
              save: (content, base) =>
                bridge
                  .request("voice.save", { ...content, ...about, base })
                  .catch((error: unknown) => {
                    if (refusalOf(error).code === "conflict") return undefined;
                    throw error;
                  }),
            },
          );
          setAnswered(after);
          return answer;
        }}
      />
    );
  const names = {
    introduction: t`Introduction`,
    methods: t`Methods`,
    results: t`Results`,
    discussion: t`Discussion`,
  };

  const texts = (
    <>
      {text("whole", t`The whole text`, 5, writing)}
      <Subject
        id="written-sections"
        label={t`By section`}
        hint={t`Introduction, methods, results, discussion`}
      >
        {SECTIONS.map((part) => text(part, names[part], 2))}
      </Subject>
    </>
  );
  const own = view?.manuscripts ?? [];
  const paths = [
    ...new Set([...(listed.data?.files ?? []).map(({ path }) => path), ...own]),
  ].sort();
  // With one manuscript, the text of all of them is its own.
  const usedFor = (paths.length > 1 || own.length > 0) && (
    <Row
      label={t`Used for`}
      labelFor="voice-for"
      note={t`A manuscript for another journal, or in another language, can have a text of its own.`}
    >
      <select
        className="select"
        id="voice-for"
        value={chosen ?? ""}
        onChange={(event) => showFor(event.target.value || undefined)}
      >
        <option value="">{t`All the manuscripts`}</option>
        {paths.map((path) => (
          <option key={path} value={path}>
            {own.includes(path) ? t`${path} (its own)` : path}
          </option>
        ))}
      </select>
    </Row>
  );
  /** Gives the manuscript a text of its own, which begins as that of all of them, or takes it away. */
  const setOwn = (content: Pick<VoiceView, "text" | "sections">, base: number) => {
    const empty = content.text === "" && Object.keys(content.sections).length === 0;
    if (empty && saved === undefined) return setWriting(!writing);
    void run(async () => {
      setAnswered(await bridge.request("voice.save", { ...content, ...about, base }));
      setWriting(!empty);
    });
  };

  let card = <Say bad>{request.error}</Say>;
  if (view !== undefined && manuscript !== undefined)
    card = (
      <div className="card rows">
        {usedFor}
        {held !== undefined && texts}
        <Row
          label={
            held === undefined
              ? t`This manuscript follows the text of all the manuscripts`
              : t`This manuscript has its own text`
          }
          below={<Say bad>{problem}</Say>}
        >
          {learnButton}
          {held === undefined ? (
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              aria-busy={busy}
              onClick={() => setOwn({ text: view.text, sections: view.sections }, view.version)}
            >
              <Trans>Write one of its own</Trans>
            </button>
          ) : (
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              aria-busy={busy}
              onClick={() => setOwn({ text: "", sections: {} }, view.version)}
            >
              <Trans>Use the text of all the manuscripts</Trans>
            </button>
          )}
        </Row>
      </div>
    );
  else if (view !== undefined && !writing && !isWritten(view))
    card = (
      <div className="card rows">
        {usedFor}
        <Row
          label={few ? tooFew.title : t`Nothing is written here yet`}
          note={few ? tooFew.note : canLearn}
          below={<Say bad>{problem}</Say>}
        >
          {learnButton}
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setWriting(true)}>
            <Trans>Write it yourself</Trans>
          </button>
        </Row>
      </div>
    );
  else if (view !== undefined) {
    const { title, note } = source();
    card = (
      <div className="card rows">
        {usedFor}
        {texts}
        <div className="set-row">
          <div>
            {title !== undefined && <p className="row-title">{title}</p>}
            <p className="meta">{note}</p>
            <Say bad>{problem}</Say>
          </div>
          <div className="ctl">
            {learnButton}
            {view.versions.length > 0 && (
              <div className="menu-anchor">
                <MenuButton
                  className="btn btn-ghost btn-sm"
                  label={t`Earlier versions`}
                  rows={view.versions.map(({ version, at }) => ({
                    label: whenSaved(at, view.versions),
                    run: () =>
                      void run(async () =>
                        setAnswered(await bridge.request("voice.restore", { version })),
                      ),
                  }))}
                >
                  <Trans>Earlier versions</Trans>
                </MenuButton>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
  return (
    <Block
      id="written"
      title={t`How the texts are written`}
      note={
        <Trans>
          The agent follows it when it writes for you: the manner, never the sentences of anybody,
          and never what is claimed.
        </Trans>
      }
    >
      {card}
      {choosing !== undefined && (
        <VoiceTexts texts={choosing} onLearn={learn} onClose={() => setChoosing(undefined)} />
      )}
    </Block>
  );
}
