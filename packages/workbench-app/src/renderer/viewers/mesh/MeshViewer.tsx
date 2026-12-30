import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { onRestyled } from "../../appearance/appearance";
import { messageOf } from "../../bridge/refusal";
import { Failure } from "../../ui/Failure";
import { Opening } from "../../ui/Opening";
import { baseName, formatBytes } from "../../ui/paths";
import { CannotShow } from "../shared/CannotShow";
import { DrawnTools } from "../shared/DrawnTools";
import { lookMenu } from "../shared/fileMenu";
import { Limits } from "../shared/Limits";
import { floats } from "../shared/numbers";
import { pictureOf } from "../shared/picture-of";
import { useContribution } from "../shared/useContribution";
import { saveView, useCtrlKeys, useWheel, wheelNear } from "../shared/useDrawn";
import type { ViewerProps } from "../types";
import { along, axesOf, type Camera, first, moved, nearer, turned, type Vector } from "./camera";
import {
  cornersOf,
  type Drawing,
  drawingIn,
  endsOf,
  type Scene,
  type Shape,
  shapeOf,
} from "./drawing";

type Facts = Methods["mesh.open"]["result"]["facts"];
type Field = Methods["mesh.values"]["params"]["field"];
type Range = NonNullable<Methods["mesh.values"]["result"]["range"]>;
const AXES = ["x", "y", "z"] as const;
type Axis = (typeof AXES)[number];

interface Open {
  readonly of: string;
  readonly facts?: Facts;
  readonly shape?: Shape;
  readonly problem?: string;
}

/** What an arrow turns it, in radians, and what a key or a step of the wheel brings it near. */
const STEP = Math.PI / 18;
const NEAR = 1.2;
/** The plane is asked for when the slider rests this long. */
const REST_MS = 60;

/** A number as it is said under the drawing: four figures are enough to read it. */
function short(value: number, locale: string): string {
  const size = Math.abs(value);
  return size !== 0 && (size >= 1e6 || size < 1e-4)
    ? value.toExponential(2)
    : value.toLocaleString(locale, { maximumSignificantDigits: 4 });
}

/** The limits of the colours, with the 7 figures that a number of 32 bits has: two runs are compared by them. */
const plain = (value: number): string => String(Number(value.toPrecision(7)));

/** A mesh (files-media.html #mesh, #mesh-cut, #mesh-plain): it is turned, coloured by its numbers, and cut across an axis. */
export default function MeshViewer({ document, host }: ViewerProps) {
  const { t, i18n } = useLingui();
  const { path, revision } = document;
  const id = useId();
  const file = JSON.stringify([path, revision]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Drawing>(undefined);
  const scene = useRef<Scene>(undefined);
  const [open, setOpen] = useState<Open>();
  const [camera, setCamera] = useState<Camera>();
  const [chosen, setChosen] = useState<string>();
  const [range, setRange] = useState<{ of: string; range?: Range }>();
  /** The numbers of the first and the last colour that the person wrote: two runs are compared with the same ones. */
  const [own, setOwn] = useState<{ of: string | undefined; range: Range }>();
  const [sides, setSides] = useState(true);
  const [cut, setCut] = useState<{ axis: Axis; at: number }>();
  const [cannot, setCannot] = useState(false);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    let current = true;
    host.request("mesh.open", { path }).then(
      ({ facts, shape }) => {
        if (!current) return;
        const [low, high] = [facts.low, facts.high];
        const size = AXES.map((_, axis) => (high[axis] ?? 0) - (low[axis] ?? 0));
        setOpen({ of: file, facts, shape: shapeOf(shape) });
        // A file that is written again while it is looked at, by a run, is seen from the same place.
        setCamera((before) => before ?? first(size as unknown as Vector));
      },
      (error: unknown) => current && setOpen({ of: file, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, file]);

  const here = open?.of === file ? open : undefined;
  const { facts, shape } = here ?? {};

  /** Each number that it can be coloured by: of a vector, its size and each of its parts. */
  const choices = useMemo(() => {
    if (facts === undefined) return [];
    return facts.fields.flatMap(({ name, on, components }) => {
      // The same numbers, of the points and of the cells, are told apart.
      const twice = facts.fields.some((other) => other.name === name && other.on !== on);
      const said = twice && on === "cells" ? t`${name}, of the cells` : name;
      const field: Field = { name, on };
      if (components === 1) return [{ key: `${on} ${name}`, label: said, field }];
      return [
        { key: `${on} ${name}`, label: t`${said}, size`, field },
        ...Array.from({ length: components }, (_, component) => ({
          key: `${on} ${name} ${component}`,
          label: `${said}, ${components <= 3 ? AXES[component] : component + 1}`,
          field: { ...field, component },
        })),
      ];
    });
  }, [facts, t]);
  const choice =
    chosen === "" ? undefined : (choices.find(({ key }) => key === chosen) ?? choices[0]);
  const field = choice?.field;
  const middle = useMemo(
    () => AXES.map((_, axis) => ((facts?.low[axis] ?? 0) + (facts?.high[axis] ?? 0)) / 2),
    [facts],
  );
  const size = AXES.map((_, axis) => (facts?.high[axis] ?? 0) - (facts?.low[axis] ?? 0));
  const radius = Math.hypot(...size) / 2;
  const asked = JSON.stringify([file, choice?.key]);

  const draw = useCallback((onPaper = false) => {
    const view = canvas.current;
    if (view === null || scene.current === undefined) return;
    const { clientWidth, clientHeight } = view;
    if (clientWidth === 0 || clientHeight === 0) return;
    const scale = devicePixelRatio;
    drawing.current?.draw(
      scene.current,
      Math.round(clientWidth * scale),
      Math.round(clientHeight * scale),
      onPaper,
    );
  }, []);

  const ready = shape !== undefined;
  // The canvas is there once the file is read.
  useEffect(() => {
    const view = canvas.current;
    if (!ready || view === null) return;
    drawing.current = drawingIn(view);
    setCannot(drawing.current === undefined);
    const sized = new ResizeObserver(() => draw());
    sized.observe(view);
    const again = () => {
      drawing.current?.recolour();
      draw();
    };
    const restyled = onRestyled(again);
    return () => {
      sized.disconnect();
      restyled();
      drawing.current?.end();
      drawing.current = undefined;
    };
  }, [ready, draw]);

  useEffect(() => {
    if (shape === undefined) return;
    let current = true;
    const put = (values?: { numbers: Float32Array; on: Field["on"] }) => {
      drawing.current?.put("corners", cornersOf(shape, values));
      drawing.current?.put("ends", endsOf(shape, values), shape.lines.length === 0);
    };
    if (field === undefined) {
      put();
      setRange({ of: asked });
      return;
    }
    host.request("mesh.values", { path, field }).then(
      ({ values, range: found }) => {
        if (!current) return;
        setProblem(undefined);
        put({ numbers: floats(values), on: field.on });
        setRange({ of: asked, ...(found !== undefined && { range: found }) });
      },
      (error: unknown) => current && setProblem(messageOf(error)),
    );
    return () => {
      current = false;
    };
  }, [host, path, shape, field, asked]);

  const axis = cut?.axis;
  const at = cut?.at ?? 0;
  const solid = facts?.solid === true;
  const [cutDrawn, setCutDrawn] = useState(0);
  const cutting = useRef<Promise<void>>(undefined);
  useEffect(() => {
    if (axis === undefined || !solid || shape === undefined) {
      drawing.current?.put("cut", undefined);
      setCutDrawn((n) => n + 1);
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      // One at a time: a slider that moves on would leave behind it many that nobody waits for.
      await cutting.current;
      if (!current) return;
      const asking = host.request("mesh.cut", {
        path,
        axis,
        at,
        ...(field !== undefined && { field }),
      });
      cutting.current = asking.then(
        () => undefined,
        () => undefined,
      );
      asking.then(
        ({ shape: said, values }) => {
          if (!current) return;
          setProblem(undefined);
          const numbers =
            values === undefined || field === undefined
              ? undefined
              : { numbers: floats(values), on: field.on };
          drawing.current?.put("cut", cornersOf(shapeOf(said), numbers));
          setCutDrawn((n) => n + 1);
        },
        (error: unknown) => current && setProblem(messageOf(error)),
      );
    }, REST_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [host, path, shape, solid, axis, at, field]);

  const found = range?.of === asked ? range.range : undefined;
  const known = found !== undefined && own?.of === choice?.key ? own?.range : found;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cutDrawn` says that there is something new to draw.
  useEffect(() => {
    if (camera === undefined) return;
    const on = axis === undefined ? 0 : AXES.indexOf(axis);
    scene.current = {
      camera,
      radius,
      range: known,
      sides: sides && facts?.less !== true,
      ...(axis !== undefined && { cut: { axis: on as 0 | 1 | 2, at: at - (middle[on] ?? 0) } }),
    };
    const frame = requestAnimationFrame(() => draw());
    return () => cancelAnimationFrame(frame);
  }, [camera, radius, known, sides, facts, axis, at, middle, draw, cutDrawn, range]);

  const change = useCallback(
    (by: (camera: Camera) => Camera) => setCamera((now) => (now === undefined ? now : by(now))),
    [],
  );
  const fit = useCallback(() => change((now) => ({ ...now, near: 1, aside: [0, 0] })), [change]);
  const look = (from: 0 | 1 | 2) => change(() => ({ turn: along(from), near: 1, aside: [0, 0] }));

  useWheel(canvas, ({ deltaY }) => change((now) => nearer(now, wheelNear(NEAR, deltaY))), ready);
  useCtrlKeys(host, { 0: fit });

  const save = async () => {
    const view = canvas.current;
    if (view === null) return;
    draw(true);
    const png = pictureOf(
      view,
      choice === undefined || known === undefined
        ? undefined
        : { name: choice.label, from: plain(known.min), to: plain(known.max) },
    );
    draw();
    setProblem(await saveView(host, path, png));
  };

  const bytes = formatBytes(document.read.bytes);
  const written = (amount: number) => amount.toLocaleString(i18n.locale);
  const cells = facts?.cells ?? 0;
  const count = written(cells);
  const said =
    facts === undefined
      ? bytes
      : `${t`${plural(cells, { one: "# cell", other: `${count} cells` })}`}, ${bytes}`;
  const rows: [string, string][] =
    facts === undefined
      ? []
      : [
          [t`Points`, written(facts.points)],
          [t`Box`, size.map((one) => short(one, i18n.locale)).join(" × ")],
          ...(facts.fields.length === 0
            ? []
            : [
                [t`Numbers`, [...new Set(facts.fields.map(({ name }) => name))].join("; ")] as [
                  string,
                  string,
                ],
              ]),
          ...(facts.less
            ? [[t`Detail`, t`Drawn with fewer triangles than it has`] as [string, string]]
            : []),
        ];
  useContribution(
    host,
    {
      size: said,
      facts: rows,
      menu: lookMenu(
        host,
        !ready || cannot
          ? []
          : [
              { label: t`Fit to the window`, keys: "Ctrl+0", run: fit },
              ...AXES.map((one, index) => ({
                label: t`Look along ${one}`,
                run: () => look(index as 0 | 1 | 2),
              })),
              {
                label: t`Sides of the cells`,
                checked: sides && facts?.less !== true,
                ...(facts?.less === true
                  ? { reason: t`It has too many cells to draw their sides.` }
                  : { run: () => setSides((now) => !now) }),
              },
              ...(found === undefined
                ? []
                : [{ label: t`Scale: min–max`, run: () => setOwn(undefined) }]),
              "-",
              { label: t`Save this view as a picture`, icon: "image", run: () => void save() },
            ],
      ),
    },
    JSON.stringify([said, rows, ready, cannot, sides, found === undefined]),
  );

  if (here?.problem !== undefined) return <CannotShow why={here.problem} />;
  if (facts === undefined || shape === undefined) return <Opening path={path} />;
  if (cannot) return <CannotShow why={t`The graphics of this computer cannot draw in 3D here.`} />;

  const name = baseName(path);
  const drag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const view = event.currentTarget;
    if (event.buttons === 0 || !view.hasPointerCapture(event.pointerId)) return;
    const least = Math.min(view.clientWidth, view.clientHeight);
    const [right, down] = [event.movementX, event.movementY];
    // As in the programs for meshes: the first button turns, the middle one or Shift moves, the second brings near.
    if (event.buttons & 4 || event.shiftKey)
      change((now) => moved(now, (2 * right) / least, (-2 * down) / least));
    else if (event.buttons & 2) change((now) => nearer(now, 1.01 ** -down));
    else change((now) => turned(now, (right / least) * Math.PI, (down / least) * Math.PI));
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ];
    if (arrow !== undefined) {
      const [side = 0, down = 0] = arrow;
      change((now) =>
        event.shiftKey
          ? moved(now, side * 0.1, -down * 0.1)
          : turned(now, side * STEP, down * STEP),
      );
    } else if (event.key === "+" || event.key === "=") change((now) => nearer(now, NEAR));
    else if (event.key === "-") change((now) => nearer(now, 1 / NEAR));
    else return;
    event.preventDefault();
  };
  const cutAcross = (value: string) => {
    const index = AXES.indexOf(value as Axis);
    setCut(index < 0 ? undefined : { axis: value as Axis, at: middle[index] ?? 0 });
  };
  const cutOn = axis === undefined ? 0 : AXES.indexOf(axis);
  const [low, high] = [facts.low[cutOn] ?? 0, facts.high[cutOn] ?? 0];

  return (
    <div className="drawn">
      <div className="drawn-view">
        <canvas
          ref={canvas}
          className="stage-3d"
          role="img"
          tabIndex={0}
          aria-label={t`${name} in 3D. The arrow keys turn it, + and − bring it near and far.`}
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={drag}
          onContextMenu={(event) => event.preventDefault()}
          onDoubleClick={fit}
          onKeyDown={onKeyDown}
        />
        {camera !== undefined && <Axes camera={camera} />}
        <DrawnTools onFit={fit} onSave={() => void save()}>
          {AXES.map((one, index) => (
            <button
              key={one}
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={t`Look along ${one}`}
              title={t`Look along ${one}`}
              onClick={() => look(index as 0 | 1 | 2)}
            >
              {one}
            </button>
          ))}
        </DrawnTools>
      </div>
      {problem !== undefined && <Failure>{problem}</Failure>}
      <div className="stage-foot drawn-foot">
        {choices.length > 0 && (
          <>
            <label htmlFor={`${id}-by`}>{t`Colour`}</label>
            <select
              className="select"
              id={`${id}-by`}
              value={choice?.key ?? ""}
              onChange={(event) => setChosen(event.target.value)}
            >
              {choices.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
              <option value="">{t`None`}</option>
            </select>
            {known !== undefined && (
              <Limits
                low={known.min}
                high={known.max}
                write={plain}
                onSet={(min, max) => setOwn({ of: choice?.key, range: { min, max } })}
              />
            )}
          </>
        )}
        <span className="grow" />
        <label htmlFor={`${id}-cut`}>{t`Cutting plane`}</label>
        <select
          className="select"
          id={`${id}-cut`}
          value={axis ?? ""}
          onChange={(event) => cutAcross(event.target.value)}
        >
          <option value="">{t`None`}</option>
          {AXES.map((one) => (
            <option key={one} value={one}>
              {t`Across ${one}`}
            </option>
          ))}
        </select>
        {axis !== undefined && (
          <>
            <input
              type="range"
              min={low}
              max={high}
              step={(high - low) / 200 || 1}
              value={at}
              aria-label={t`Where it is cut`}
              onChange={(event) => setCut({ axis, at: Number(event.target.value) })}
            />
            <span className="tnum drawn-at">{short(at, i18n.locale)}</span>
          </>
        )}
      </div>
    </div>
  );
}

/** Where each axis of the file goes, as the mesh is turned now. */
function Axes({ camera }: { camera: Camera }) {
  return (
    <svg className="mesh-axes" viewBox="-32 -32 64 64" aria-hidden="true">
      {axesOf(camera).map(([right, up], axis) => (
        <g key={AXES[axis]}>
          <path className={`is-${AXES[axis]}`} d={`M0 0 ${right * 22} ${-up * 22}`} />
          {Math.hypot(right, up) > 0.2 && (
            <text x={right * 28} y={-up * 28}>
              {AXES[axis]}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
