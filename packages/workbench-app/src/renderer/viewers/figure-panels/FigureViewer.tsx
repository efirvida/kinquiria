import "../../styles/chart-data.css";
import "../../styles/figure-panels.css";
import {
  type FigureFile,
  layoutFigure,
  MAX_PANELS,
  measureFigure,
  panelsOf,
  parseFigure,
  serializeFigure,
} from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { mainManuscript } from "../../route";
import { Icon } from "../../ui/Icon";
import { PickFile } from "../../views/notes/PickFile";
import { lookMenu } from "../shared/fileMenu";
import { Line, LookTools, lookKey } from "../shared/parts";
import { useContribution } from "../shared/useContribution";
import { usePast } from "../shared/usePast";
import type { ViewerProps } from "../types";
import { CaptionStep } from "./CaptionStep";
import { FigurePage, type Look } from "./FigurePage";
import { shortNumber } from "./facts";
import { addPanel, changePanel } from "./figure-edit";
import { PanelsStep } from "./PanelsStep";
import { type Made, PictureStep } from "./PictureStep";
import { SizesStep } from "./SizesStep";
import { useFigurePictures } from "./useFigurePictures";
import { useJournalSizes } from "./useJournalSizes";

type Step = "panels" | "sizes" | "caption" | "picture";

/** What a panel can be. */
const PICTURES = "*.{png,PNG,jpg,JPG,jpeg,JPEG,svg,SVG}";

/** With no change for this long, the file is saved. */
const PAUSE_MS = 1000;

/** A figure of several panels (figure-panels.html, ADR-0088): the figure as it is printed, and four steps in the dock. */
export default function FigureViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const text = document.text;
  const parsed = useMemo(() => (text === undefined ? undefined : parseFigure(text)), [text]);
  if (parsed === undefined || "problem" in parsed)
    return (
      <div className="fx-empty">
        <Icon name="columns" />
        <h2>{t`This figure cannot be shown`}</h2>
        <p>{parsed?.problem ?? document.read.limit?.reason}</p>
      </div>
    );
  return <Figure key={document.path} figure={parsed} document={document} host={host} />;
}

function Figure({ figure, document, host }: ViewerProps & { figure: FigureFile }) {
  const { t } = useLingui();
  const { path } = document;
  const placed = panelsOf(figure);
  const empty = placed.length === 0;
  const pictures = useFigurePictures(
    host,
    placed.map((panel) => panel.path),
  );
  const journal = useJournalSizes(host);
  const [chosen, setStep] = useState<Step>("panels");
  const step = empty ? "panels" : chosen;
  const [selected, setCurrent] = useState(0);
  const current = Math.min(selected, placed.length - 1);
  const [look, setLook] = useState<Look>("");
  const [zoom, setZoom] = useState<number>();
  /** A picture is being chosen: for a panel that is there, for a row, or for a new one. */
  const [picking, setPicking] = useState<{ row?: number; panel?: number }>();
  const [failure, setFailure] = useState<string>();
  const [byHand, setByHand] = useState<string>();
  /** The pictures that were written, and the figure they are of. */
  const [saved, setSaved] = useState<Made & { of: string }>();
  const [working, setWorking] = useState<"picture" | "words">();
  const page = useRef<HTMLDivElement>(null);

  // ---- changes, and back ----
  const latest = useRef({ figure, document });
  latest.current = { figure, document };
  const past = usePast(
    () => serializeFigure(latest.current.figure),
    (text) => {
      const next = parseFigure(text);
      if ("problem" in next) return;
      // What was written of the pictures is not undone with the figure: they are still there.
      const { made } = latest.current.figure;
      const { made: _, ...rest } = next;
      setFailure(undefined);
      setByHand(undefined);
      latest.current.document.setText(serializeFigure(made ? { ...rest, made } : rest));
    },
  );
  const typing = useRef<string>(undefined);
  const { change: write } = past;
  /** `field`: what is being typed in, whose letters are undone together. */
  const change = useCallback(
    (next: FigureFile, field?: string) => {
      write(serializeFigure(next), field !== undefined && typing.current === field);
      typing.current = field;
    },
    [write],
  );
  const back = (go: () => boolean) => () => {
    typing.current = undefined;
    if (working === undefined) go();
  };
  const [undo, redo] = [back(past.undo), back(past.redo)];

  // The file is saved after a pause: a figure has no Save button.
  const { text, dirty } = document;
  const waits =
    dirty && document.conflict === undefined && document.failure === undefined && !working;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change of the text begins the pause again.
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => void latest.current.document.save(), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [waits, text]);

  // ---- what is measured ----
  const look1 = (one: string) => {
    const picture = pictures.get(one);
    return picture && !("failure" in picture) ? picture : undefined;
  };
  const layout = layoutFigure(figure, look1);
  const read = placed.every((panel) => pictures.has(panel.path));
  const missing = layout.panels
    .filter((panel) => look1(panel.path) === undefined)
    .map(({ name }) => name);
  const { made: _, ...drawn } = figure;
  const now = JSON.stringify(drawn);
  const made = saved?.of === now ? saved : undefined;

  /** Does something with the file as it is saved; nothing is changed until it is done. */
  const withSaved = async (what: "picture" | "words", run: () => Promise<void>) => {
    if (working !== undefined) return;
    setWorking(what);
    setFailure(undefined);
    try {
      const not = await host.files.saveAll([path]);
      if (not === undefined) await run();
      // Two versions of the file: the page says so over the figure.
      else if (!not.conflict) setFailure(not.reason);
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setWorking(undefined);
    }
  };
  const makePicture = (replace: boolean) =>
    withSaved("picture", async () => {
      const { changed, ...files } = await host.request("figures.make", {
        path,
        ...(replace ? { replace: true } : {}),
      });
      setByHand(changed);
      setSaved(changed === undefined ? { ...files, of: now } : undefined);
    });
  const toManuscript = () =>
    withSaved("picture", async () => {
      const manuscript = mainManuscript(await host.request("manuscript.list", {}));
      if (manuscript === undefined) return setFailure(t`This project has no manuscript yet.`);
      const { reference } = await host.request("figures.keep", { path });
      host.insertInto(manuscript, "figure", reference);
    });
  const askWords = () =>
    withSaved("words", async () => {
      const { leftOut, ...words } = await host.request("figures.words", { path });
      change({
        ...latest.current.figure,
        proposed: { ...words, ...(leftOut > 0 && { leftOut }) },
      });
    });
  const pick = async (picked: string) => {
    const where = picking;
    setPicking(undefined);
    setFailure(undefined);
    try {
      const { hash } = await host.request("figures.panel", { path: picked });
      const { figure: before } = latest.current;
      if (where?.panel !== undefined)
        return change(changePanel(before, where.panel, { path: picked, hash }));
      if (panelsOf(before).length >= MAX_PANELS)
        return setFailure(t`A figure has ${MAX_PANELS} panels at most.`);
      const next = addPanel(before, where?.row, { path: picked, hash, share: 1 });
      change(next.figure);
      setCurrent(next.at);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };

  // ---- the dock ----
  const steps: readonly (readonly [Step, string])[] = [
    ["panels", t`Panels`],
    ["sizes", t`Sizes`],
    ["caption", t`Caption`],
    ["picture", t`Picture`],
  ];
  const go = (next: Step) => {
    typing.current = undefined;
    setFailure(undefined);
    setStep(next);
  };
  const next = (to: Step, label: string) => (
    <button className="btn btn-primary" type="button" disabled={empty} onClick={() => go(to)}>
      {label}
    </button>
  );
  const foot = {
    panels: () => next("sizes", t`Next: sizes`),
    sizes: () => next("caption", t`Next: caption`),
    caption: () => next("picture", t`Next: picture`),
    picture: () =>
      byHand !== undefined ? (
        <button
          className="btn btn-primary"
          type="button"
          disabled={working !== undefined}
          onClick={() => void makePicture(true)}
        >
          <Trans>Write it over the changed picture</Trans>
        </button>
      ) : (
        <button
          className="btn btn-primary"
          type="button"
          disabled={working !== undefined || made !== undefined}
          aria-busy={working === "picture" || undefined}
          onClick={() => void makePicture(false)}
        >
          <Trans>Make the picture</Trans>
        </button>
      ),
  }[step]();
  const wrong = failure ?? document.failure;
  const panel = (
    <>
      <div className="cd-steps">
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the steps as the other groups of buttons */}
        <div className="seg" role="group" aria-label={t`Steps`}>
          {steps.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={step === id}
              disabled={empty && id !== "panels"}
              onClick={() => go(id)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="dock-scroll" inert={working !== undefined}>
        {wrong !== undefined && (
          <Line icon="alert" look="warn">
            {wrong}
          </Line>
        )}
        {step === "panels" ? (
          <PanelsStep
            figure={figure}
            placed={layout.panels}
            pictures={pictures}
            current={current}
            onSelect={setCurrent}
            onAdd={(row) => setPicking(row === undefined ? {} : { row })}
            onReplace={() => setPicking({ panel: current })}
            change={change}
          />
        ) : step === "sizes" ? (
          <SizesStep
            figure={figure}
            layout={layout}
            measured={read ? measureFigure(layout, look1) : undefined}
            missing={missing}
            journal={journal}
            onJournal={host.openCheck}
            change={change}
          />
        ) : step === "caption" ? (
          <CaptionStep
            figure={figure}
            recorded={read ? placed.some((one) => look1(one.path)?.recorded) : undefined}
            asking={working === "words"}
            onAsk={() => void askWords()}
            change={change}
          />
        ) : (
          <PictureStep
            figure={figure}
            layout={layout}
            saved={made}
            byHand={byHand}
            onOpen={(picture) => host.openAt(picture, 1)}
            onManuscript={() => void toManuscript()}
            change={change}
          />
        )}
      </div>
      <div className="cd-foot">{foot}</div>
    </>
  );
  const count = placed.length;
  const kind = empty
    ? t`Figure, no panels`
    : t`Figure, ${plural(count, { one: "# panel", other: "# panels" })}`;
  useContribution(
    host,
    {
      savesItself: true,
      work: { label: t`Figure`, icon: "columns", panel },
      kind: { text: kind },
      menu: lookMenu(host),
    },
    kind,
    [
      figure,
      pictures,
      journal,
      step,
      current,
      byHand,
      saved,
      working,
      wrong,
      // `made` is of the figure as it is now.
      made,
    ],
  );

  // ---- the page ----
  const larger = (by: number | undefined) =>
    setZoom(
      by === undefined
        ? undefined
        : Math.min(6000, Math.max(120, (zoom ?? page.current?.clientWidth ?? 600) * by)),
    );
  const looks: readonly (readonly [Look, string])[] = [
    ["", t`As it is`],
    ["is-grey", t`Without colour`],
    ["is-red-green", t`Red-green colour blindness`],
  ];
  const size = [layout.width, layout.height].map((mm) => shortNumber(mm)).join(" × ");
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the page, whichever of its buttons has the focus
    <div className="cd-page" onKeyDown={(event) => lookKey(event, { undo, redo, zoom: larger })}>
      <div className="cd-bar" role="toolbar" aria-label={t`Tools for the picture`}>
        <LookTools onUndo={undo} {...(!empty && { onZoom: larger })} />
        {!empty && (
          // biome-ignore lint/a11y/useSemanticElements: the mockup draws the looks as the other groups of buttons
          <div className="seg" role="group" aria-label={t`Look at the colours`}>
            {looks.map(([id, name]) => (
              <button key={id} type="button" aria-pressed={look === id} onClick={() => setLook(id)}>
                {name}
              </button>
            ))}
          </div>
        )}
        <span className="cd-where">{!empty && read && missing.length === 0 && `${size} mm`}</span>
      </div>
      <div className="cd-stage">
        {empty ? (
          <div className="fx-empty">
            <Icon name="columns" />
            <h2>
              <Trans>This figure has no panels yet</Trans>
            </h2>
            <p>
              <Trans>Add a picture of the project: PNG, JPEG or SVG.</Trans>
            </p>
            <div className="card-actions">
              <button className="btn btn-primary" type="button" onClick={() => setPicking({})}>
                <Icon name="plus" />
                <Trans>Add a picture…</Trans>
              </button>
            </div>
          </div>
        ) : (
          <FigurePage
            figure={figure}
            layout={layout}
            pictures={pictures}
            current={current}
            look={look}
            width={zoom}
            page={page}
            onSelect={(at) => {
              setCurrent(at);
              if (step !== "panels") go("panels");
            }}
          />
        )}
      </div>
      {picking && (
        <PickFile
          title={t`Add a picture`}
          action={t`Add`}
          only={PICTURES}
          note={t`PNG, JPEG or SVG. A PDF cannot be a panel: save it as SVG or PNG first.`}
          onPick={(file) => void pick(file)}
          onClose={() => setPicking(undefined)}
        />
      )}
    </div>
  );
}
