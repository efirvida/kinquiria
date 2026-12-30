import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { AtomSpec } from "3dmol";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { onRestyled } from "../../appearance/appearance";
import { Failure } from "../../ui/Failure";
import { Opening } from "../../ui/Opening";
import { baseName, formatBytes } from "../../ui/paths";
import { CannotShow } from "../shared/CannotShow";
import { DrawnTools } from "../shared/DrawnTools";
import { lookMenu } from "../shared/fileMenu";
import { pictureOf } from "../shared/picture-of";
import { RampKey } from "../shared/RampKey";
import { useWholeText } from "../shared/text/useWholeText";
import { useContribution } from "../shared/useContribution";
import { saveView, useCtrlKeys, useWheel, wheelNear } from "../shared/useDrawn";
import type { ViewerProps } from "../types";
import { type Cell, type Drawing, drawingIn } from "./drawing";
import {
  type Colouring,
  colouringsOf,
  facing,
  farFrom,
  firstLook,
  type Look,
  looksOf,
  type Structure,
  saidOf,
  structureOf,
} from "./structure";

interface Read {
  readonly of: string;
  readonly models?: readonly AtomSpec[][];
  readonly problem?: "graphics" | "empty";
}

/** What an arrow turns it, in degrees, or moves it, in points, and what a key brings it near. */
const STEP = 10;
const ASIDE = 30;
const NEAR = 1.2;

/** A molecule (files-media.html #molecule, #molecule-small): a protein as its chains, a small one as its atoms. */
export default function MoleculeViewer({ document, host }: ViewerProps) {
  const { t, i18n } = useLingui();
  const { path, revision } = document;
  const id = useId();
  const { text, instead, cut } = useWholeText(document, host);
  const place = useRef<HTMLDivElement>(null);
  const drawing = useRef<Drawing>(undefined);
  const [read, setRead] = useState<Read>();
  const [at, setAt] = useState(0);
  const [chosenLook, setLook] = useState<Look>();
  const [chosenBy, setBy] = useState<Colouring>();
  const [hydrogens, setHydrogens] = useState(true);
  const [waterChosen, setWater] = useState<boolean>();
  const [cellChosen, setCell] = useState<boolean>();
  const [over, setOver] = useState<AtomSpec>();
  /** Pressed one after another: two of them say how far they are. */
  const [pressed, setPressed] = useState<readonly AtomSpec[]>([]);
  const [problem, setProblem] = useState<string>();
  const name = baseName(path);
  const file = JSON.stringify([path, revision]);

  const ready = text !== undefined;
  useEffect(() => {
    const here = place.current;
    if (!ready || here === null) return;
    try {
      drawing.current = drawingIn(here, {
        over: setOver,
        // The same one again leaves it.
        pressed: (atom) =>
          setPressed((before) =>
            before.includes(atom)
              ? before.filter((one) => one !== atom)
              : [...(before.length === 1 ? before : []), atom],
          ),
      });
    } catch {
      setRead({ of: "", problem: "graphics" });
      return;
    }
    const restyled = onRestyled(() => drawing.current?.recolour());
    return () => {
      restyled();
      drawing.current?.end();
      drawing.current = undefined;
    };
  }, [ready]);

  const seenBefore = useRef<{ view: unknown[]; atoms: number }>(undefined);
  useEffect(() => {
    if (text === undefined) return;
    // The page says first that it is opening: one of a hundred thousand atoms takes a moment.
    const timer = setTimeout(() => {
      const on = drawing.current;
      if (on === undefined) return;
      let models: AtomSpec[][] = [];
      try {
        models = on.read(text, path.slice(path.lastIndexOf(".") + 1).toLowerCase());
      } catch {
        // It is told as one with no atoms: what it says is not what its ending promises.
      }
      setOver(undefined);
      setPressed([]);
      setAt((now) => Math.min(now, Math.max(0, models.length - 1)));
      setRead({ of: file, ...(models.length === 0 ? { problem: "empty" } : { models }) });
    });
    return () => clearTimeout(timer);
  }, [text, path, file]);

  const models = read?.of === file ? read.models : undefined;
  const atoms = models?.[at];
  const structure = useMemo(() => (atoms === undefined ? undefined : structureOf(atoms)), [atoms]);
  const cell = useMemo(
    () => (atoms === undefined ? undefined : drawing.current?.cellOf(at)),
    [atoms, at],
  );
  const looks = structure === undefined ? [] : looksOf(structure);
  const colourings = structure === undefined ? [] : colouringsOf(structure);
  const look = looks.find((one) => one === chosenLook) ?? (structure && firstLook(structure));
  const by = colourings.find((one) => one === chosenBy) ?? colourings[0];
  // A box of nothing but water is not drawn empty.
  const water = waterChosen ?? structure?.waters === structure?.atoms.length;
  const cellShown = cell !== undefined && (cellChosen ?? structure?.residues === 0);

  useEffect(() => {
    const on = drawing.current;
    if (on === undefined || structure === undefined || look === undefined || by === undefined)
      return;
    on.draw({ model: at, structure, look, by, hydrogens, water, cell: cellShown });
  }, [at, structure, look, by, hydrogens, water, cellShown]);
  // A step of a run, or a file that is written again while it is looked at, is seen from the same place; another molecule is seen whole.
  useEffect(() => {
    const on = drawing.current;
    if (on === undefined || structure === undefined) return;
    const before = seenBefore.current;
    if (before?.atoms === structure.atoms.length) on.seeAs(before.view);
    else on.fit(at, facing(structure.atoms));
    return () => {
      seenBefore.current = { view: on.view(), atoms: structure.atoms.length };
    };
  }, [structure, at]);
  useEffect(() => {
    if (structure !== undefined) drawing.current?.mark([...pressed]);
  }, [pressed, structure]);

  const fit = useCallback(() => drawing.current?.fit(at), [at]);
  useWheel(
    place,
    (event) => {
      event.stopPropagation();
      drawing.current?.near(wheelNear(NEAR, event.deltaY));
    },
    ready,
  );
  useCtrlKeys(host, { 0: fit });

  const short = (value: number) =>
    value.toLocaleString(i18n.locale, { maximumSignificantDigits: 4 });
  const written = (amount: number) => amount.toLocaleString(i18n.locale);
  const range = by === "b" ? structure?.b : undefined;
  const save = async () => {
    const png = drawing.current?.onPaper((canvas) =>
      pictureOf(
        canvas,
        range === undefined
          ? undefined
          : {
              name: colourNames.b,
              from: range.min.toLocaleString("en"),
              to: range.max.toLocaleString("en"),
            },
      ),
    );
    if (png !== undefined) setProblem(await saveView(host, path, png));
  };

  const lookNames: Readonly<Record<Look, string>> = {
    cartoon: t`Cartoon`,
    sticks: t`Sticks`,
    balls: t`Balls and sticks`,
    spheres: t`Spheres`,
    lines: t`Lines`,
  };
  const colourNames: Readonly<Record<Colouring, string>> = {
    chain: t`Chain`,
    element: t`Element`,
    structure: t`Secondary structure`,
    along: t`Place in the chain`,
    b: t`B factor`,
  };

  const bytes = formatBytes(document.read.bytes);
  const count = written(structure?.atoms.length ?? 0);
  const said =
    structure === undefined
      ? bytes
      : `${t`${plural(structure.atoms.length, { one: "# atom", other: `${count} atoms` })}`}, ${bytes}`;
  const rows = structure === undefined ? [] : factsOf(structure, cell);
  function factsOf(of: Structure, box: Cell | undefined): [string, string][] {
    const named = of.chains.filter((chain) => chain !== "");
    return [
      ...(named.length > 0 ? [[t`Chains`, named.join(", ")] as [string, string]] : []),
      ...(of.residues > 0 ? [[t`Residues`, written(of.residues)] as [string, string]] : []),
      ...(models !== undefined && models.length > 1
        ? [[t`Models`, written(models.length)] as [string, string]]
        : []),
      ...(box !== undefined
        ? [
            [
              t`Unit cell`,
              `${box.sides.map(short).join(" × ")} Å; ${box.angles.map((one) => `${short(one)}°`).join(", ")}`,
            ] as [string, string],
          ]
        : []),
    ];
  }
  const shown = structure !== undefined;
  useContribution(
    host,
    {
      size: said,
      facts: rows,
      menu: lookMenu(
        host,
        !shown
          ? []
          : [
              { label: t`Fit to the window`, keys: "Ctrl+0", run: fit },
              {
                label: t`Hydrogens`,
                checked: hydrogens && structure.hydrogens > 0,
                ...(structure.hydrogens === 0
                  ? { reason: t`This file has no hydrogens.` }
                  : { run: () => setHydrogens((now) => !now) }),
              },
              {
                label: t`Water`,
                checked: water && structure.waters > 0,
                ...(structure.waters === 0
                  ? { reason: t`This file has no water.` }
                  : { run: () => setWater(!water) }),
              },
              {
                label: t`Unit cell`,
                checked: cellShown,
                ...(cell === undefined
                  ? { reason: t`This file does not say the cell of a crystal.` }
                  : { run: () => setCell(!cellShown) }),
              },
              "-",
              { label: t`Save this view as a picture`, icon: "image", run: () => void save() },
            ],
      ),
    },
    JSON.stringify([said, rows, shown, at, hydrogens, water, cellShown, by]),
  );

  if (!ready) return instead;
  if (read?.problem === "graphics")
    return <CannotShow why={t`The graphics of this computer cannot draw in 3D here.`} />;
  const empty = read?.of === file && read.problem === "empty";

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ];
    if (arrow !== undefined) {
      const [right = 0, down = 0] = arrow;
      if (event.shiftKey) drawing.current?.move(right * ASIDE, down * ASIDE);
      else drawing.current?.turn(right * STEP, down * STEP);
    } else if (event.key === "+" || event.key === "=") drawing.current?.near(NEAR);
    else if (event.key === "-") drawing.current?.near(1 / NEAR);
    else if (event.key === "Escape" && pressed.length > 0) setPressed([]);
    else return;
    event.preventDefault();
  };
  const words = (atom: AtomSpec) => {
    const { chain } = atom;
    const one = saidOf(atom);
    return chain === undefined || chain === "" || structure?.inChain(atom) === false
      ? one
      : t`${one} · chain ${chain}`;
  };
  const [first, second = over] = pressed;
  const farAway = first === undefined || second === undefined ? 0 : farFrom(second, first);
  const distance = farAway.toLocaleString(i18n.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const lineUnder = () => {
    if (first === undefined) return over && words(over);
    const from = words(first);
    if (second === undefined) return t`${from} · press another atom to measure`;
    return farAway > 0 ? t`${words(second)} · ${distance} Å from ${from}` : from;
  };
  const under = lineUnder();

  return (
    <div className="drawn">
      {cut}
      {empty && <CannotShow why={t`It has no atoms that can be read.`} asText={host.openAsText} />}
      <div className="drawn-view" hidden={empty}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: it is a drawing that is turned with the keys, and its role says so. */}
        <div
          ref={place}
          className="stage-3d"
          role="img"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the keys turn it.
          tabIndex={0}
          aria-label={t`${name} in 3D. The arrow keys turn it, + and − bring it near and far.`}
          // The library that draws keeps the press to itself, and with it the focus the keys need.
          onPointerDown={(event) => event.currentTarget.focus({ preventScroll: true })}
          onDoubleClick={fit}
          onKeyDown={onKeyDown}
        />
        {!shown && (
          <div className="drawn-wait">
            <Opening path={path} />
          </div>
        )}
        {shown && <DrawnTools onFit={fit} onSave={() => void save()} />}
        {under !== undefined && <p className="drawn-under tnum">{under}</p>}
      </div>
      {problem !== undefined && <Failure>{problem}</Failure>}
      {shown && (
        <div className="stage-foot drawn-foot">
          <label htmlFor={`${id}-as`}>{t`Shown as`}</label>
          <select
            className="select"
            id={`${id}-as`}
            value={look}
            onChange={(event) => setLook(event.target.value as Look)}
          >
            {looks.map((one) => (
              <option key={one} value={one}>
                {lookNames[one]}
              </option>
            ))}
          </select>
          <label htmlFor={`${id}-by`}>{t`Colour`}</label>
          <select
            className="select"
            id={`${id}-by`}
            value={by}
            onChange={(event) => setBy(event.target.value as Colouring)}
          >
            {colourings.map((one) => (
              <option key={one} value={one}>
                {colourNames[one]}
              </option>
            ))}
          </select>
          {range !== undefined && <RampKey from={short(range.min)} to={short(range.max)} />}
          {models !== undefined && models.length > 1 && (
            <>
              <span className="grow" />
              <label htmlFor={`${id}-model`}>{t`Model, of ${written(models.length)}`}</label>
              <input
                className="input tnum drawn-model"
                id={`${id}-model`}
                type="number"
                min={1}
                max={models.length}
                value={at + 1}
                onChange={(event) => {
                  const to = Math.round(event.target.valueAsNumber);
                  if (to >= 1 && to <= models.length) {
                    setOver(undefined);
                    setPressed([]);
                    setAt(to - 1);
                  }
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
