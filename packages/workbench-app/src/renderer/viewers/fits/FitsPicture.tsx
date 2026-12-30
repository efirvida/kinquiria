import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Failure } from "../../ui/Failure";
import type { MenuRow } from "../../ui/Menu";
import { Opening } from "../../ui/Opening";
import { DrawnTools } from "../shared/DrawnTools";
import { doubles, floats } from "../shared/numbers";
import { PlaceField } from "../shared/PlaceField";
import { pictureOf } from "../shared/picture-of";
import { saveView, useCtrlKeys, useWheel, wheelNear } from "../shared/useDrawn";
import type { ViewerProps } from "../types";
import type { Part } from "./FitsViewer";
import { COLOURS, CURVES, type Curve, lit, TINTS, type Tint } from "./light";
import { placeAt, written } from "./sky";
import { type Box, brought, moved, type Size, seen, under, type View, whole } from "./view";

type Said = Methods["fits.picture"]["result"];
/** Some of the picture, as light: a box of it, and the numbers it was made of. */
interface Layer {
  readonly box: Box;
  readonly step: number;
  readonly width: number;
  readonly height: number;
  readonly values: Float32Array | Float64Array;
}
const layerOf = ({ box, step, width, height, values, exact }: Said): Layer => ({
  box,
  step,
  width,
  height,
  values: exact === true ? doubles(values) : floats(values),
});

const middle = (size: Size): Size => ({ width: size.width / 2, height: size.height / 2 });

const NEAR = 1.25;
/** What is on screen is asked for when it rests this long. */
const REST_MS = 120;

/** A number as it is said: with the figures that one of its kind has, which are 7 for a decimal number of 32 bits. */
const short = (value: number, type: string | undefined): string =>
  String(Number(value.toPrecision(/^(?:float32|u?int(?:8|16))$/.test(type ?? "") ? 7 : 15)));

/** The number under a point, in the layer that has it finest. */
function numberAt(layers: readonly (Layer | undefined)[], x: number, y: number) {
  for (const layer of layers) {
    if (layer === undefined) continue;
    const { box, step, width, values } = layer;
    const [left, up] = [x - box.x, y - box.y];
    if (left < 0 || up < 0 || left >= box.width || up >= box.height) continue;
    return { value: values[Math.floor(up / step) * width + Math.floor(left / step)], step };
  }
  return undefined;
}

/** A number the person writes; it is taken when they are done with it. One that is not a number is left out. */
function LimitField({
  label,
  value,
  type,
  onSet,
}: {
  label: string;
  value: number;
  type: string | undefined;
  onSet(value: number): void;
}) {
  const [text, setText] = useState<string>();
  const done = () => {
    const number = Number(text?.replace(",", "."));
    setText(undefined);
    if (text?.trim() && Number.isFinite(number)) onSet(number);
  };
  return (
    <input
      className="input tnum"
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={text ?? short(value, type)}
      style={{ width: 88 }}
      onChange={(event) => setText(event.target.value)}
      onBlur={done}
      onKeyDown={(event) => event.key === "Enter" && done()}
    />
  );
}

/** A picture of a FITS file: moved and brought near, with its numbers made light, and what is under the pointer. */
export function FitsPicture({
  of,
  name,
  file,
  path,
  index,
  part,
  host,
  onMenu,
}: {
  of: string;
  name: string;
  file: string;
  path: string;
  index: number;
  part: Part;
  host: ViewerProps["host"];
  onMenu(rows: { menu: readonly MenuRow[]; key: string }): void;
}) {
  const { t, i18n } = useLingui();
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [height = 1, width = 1] = part.shape.slice(-2);
  const axes = part.shape.slice(0, -2);
  const [at, setAt] = useState<readonly number[]>(() => axes.map(() => 0));
  const [screen, setScreen] = useState<Size>();
  const [view, setView] = useState<View>();
  const [plane, setPlane] = useState<{ of: string; layer: Layer; range?: Said["range"] }>();
  const [near, setNear] = useState<{ of: string; layer: Layer }>();
  const [own, setOwn] = useState<{ low: number; high: number }>();
  const [curve, setCurve] = useState<Curve>("linear");
  const [tint, setTint] = useState<Tint>("greys");
  /** Where the pointer is on the screen. */
  const [pointer, setPointer] = useState<Size>();
  const [problem, setProblem] = useState<string>();
  const asked = JSON.stringify([of, at]);
  const picture = { width, height };

  useEffect(() => {
    let current = true;
    const [, places] = JSON.parse(asked) as [string, number[]];
    const most = Math.round(1024 * Math.min(2, devicePixelRatio));
    host.request("fits.picture", { path, part: index, most, at: places }).then(
      (answer) => {
        if (!current) return;
        setProblem(undefined);
        setPlane({
          of: asked,
          layer: layerOf(answer),
          ...(answer.range !== undefined && { range: answer.range }),
        });
      },
      (error: unknown) => current && setProblem(messageOf(error)),
    );
    return () => {
      current = false;
    };
  }, [host, path, index, asked]);

  useEffect(() => {
    const element = canvas.current;
    if (element === null) return;
    const sized = new ResizeObserver(() =>
      setScreen({ width: element.clientWidth, height: element.clientHeight }),
    );
    sized.observe(element);
    return () => sized.disconnect();
  }, []);

  // Until the person moves it, it is the whole picture, whatever the size of the window.
  const shown =
    screen === undefined || screen.width === 0 ? undefined : (view ?? whole(picture, screen));
  const box = shown && screen && seen(shown, picture, screen);
  const layer = plane?.layer;
  const finest =
    shown === undefined ? 1 : Math.max(1, Math.floor(1 / (shown.scale * devicePixelRatio)));
  const detail =
    box === undefined || layer === undefined || plane?.of !== asked || finest >= layer.step
      ? undefined
      : JSON.stringify([asked, box]);
  useEffect(() => {
    if (detail === undefined) return;
    let current = true;
    const [key, part_] = JSON.parse(detail) as [string, Box];
    const [, places] = JSON.parse(key) as [string, number[]];
    const timer = setTimeout(() => {
      host.request("fits.picture", { path, part: index, most: 2048, at: places, box: part_ }).then(
        (answer) => {
          if (!current) return;
          setProblem(undefined);
          setNear({ of: key, layer: layerOf(answer) });
        },
        (error: unknown) => current && setProblem(messageOf(error)),
      );
    }, REST_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [host, path, index, detail]);

  const range = plane?.range;
  const [low, high] = own ? [own.low, own.high] : [range?.low ?? 0, range?.high ?? 1];
  const over = near?.of === plane?.of ? near?.layer : undefined;
  /** Each layer made light once for the same numbers and the same light. */
  const made = useRef(new Map<Layer, { key: string; image: HTMLCanvasElement }>());
  const { x, y, scale: large } = shown ?? { x: 0, y: 0, scale: 0 };
  const draw = useCallback(() => {
    const element = canvas.current;
    const pen = element?.getContext("2d");
    if (!element || !pen || !screen || large === 0) return;
    const dots = devicePixelRatio;
    element.width = Math.round(screen.width * dots);
    element.height = Math.round(screen.height * dots);
    const key = JSON.stringify([low, high, curve, tint]);
    const kept = new Map<Layer, { key: string; image: HTMLCanvasElement }>();
    for (const one of [layer, over]) {
      if (one === undefined) continue;
      let light = made.current.get(one);
      if (light?.key !== key) {
        const image = window.document.createElement("canvas");
        image.width = one.width;
        image.height = one.height;
        const pixels = lit(one, { low, high, curve, tint });
        image.getContext("2d")?.putImageData(new ImageData(pixels, one.width, one.height), 0, 0);
        light = { key, image };
      }
      kept.set(one, light);
      const scale = large * dots;
      const left = element.width / 2 + (one.box.x - x) * scale;
      const bottom = element.height / 2 - (one.box.y - y) * scale;
      const [wide, tall] = [one.box.width * scale, one.box.height * scale];
      pen.save();
      // The last numbers along a side may stand for fewer than the others.
      pen.beginPath();
      pen.rect(left, bottom - tall, wide, tall);
      pen.clip();
      pen.imageSmoothingEnabled = one.step * scale < 1;
      const deep = one.height * one.step * scale;
      pen.drawImage(light.image, left, bottom - deep, one.width * one.step * scale, deep);
      pen.restore();
    }
    made.current = kept;
  }, [x, y, large, screen, layer, over, low, high, curve, tint]);
  useEffect(() => {
    const frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [draw]);

  const change = useRef<(by: (view: View, screen: Size) => View) => void>(undefined);
  change.current = (by) =>
    screen !== undefined &&
    screen.width > 0 &&
    setView((now) => by(now ?? whole(picture, screen), screen));
  useWheel(canvas, ({ deltaY, offsetX, offsetY }) => {
    const place = { width: offsetX, height: offsetY };
    change.current?.((now, size) => brought(now, wheelNear(NEAR, deltaY), place, picture, size));
  });
  const fit = useCallback(() => setView(undefined), []);
  const real = useCallback(
    () =>
      change.current?.((now, size) =>
        brought(now, 1 / now.scale, middle(size), { width, height }, size),
      ),
    [width, height],
  );
  useCtrlKeys(host, { 0: fit, 1: real });

  const save = async () => {
    if (canvas.current === null) return;
    const colours = COLOURS[tint];
    const png = pictureOf(canvas.current, {
      name: `${file}, ${name}`,
      from: short(low, part.type),
      to: short(high, part.type),
      colours,
    });
    setProblem(await saveView(host, path, png));
  };
  const latest = useRef(save);
  latest.current = save;
  const least = range?.min;
  const greatest = range?.max;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` changes with the language, and the rows are said in it.
  useEffect(() => {
    onMenu({
      key: `${of} ${least} ${greatest} ${i18n.locale}`,
      menu: [
        { label: t`Fit to the window`, keys: "Ctrl+0", run: fit },
        { label: t`Real size`, keys: "Ctrl+1", run: real },
        { label: t`Scale: 99.5 %`, run: () => setOwn(undefined) },
        {
          label: t`Scale: min–max`,
          run: () =>
            least !== undefined && greatest !== undefined && setOwn({ low: least, high: greatest }),
        },
        "-",
        {
          label: t`Save this view as a picture`,
          icon: "image",
          run: () => void latest.current(),
        },
      ],
    });
  }, [onMenu, of, least, greatest, fit, real, i18n.locale]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const arrow = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
      event.key
    ];
    if (arrow !== undefined) {
      const [right = 0, down = 0] = arrow;
      change.current?.((now, size) =>
        moved(now, (right * size.width) / 10, (down * size.height) / 10, picture),
      );
    } else if (["+", "=", "-"].includes(event.key)) {
      const by = event.key === "-" ? 1 / NEAR : NEAR;
      change.current?.((now, size) => brought(now, by, middle(size), picture, size));
    } else return;
    event.preventDefault();
  };
  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const { movementX, movementY } = event;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      // As in the programs for these pictures: the second button changes the light, across which numbers and down how many.
      if (event.buttons & 2) {
        const wide = high - low;
        const middle = (low + high) / 2 - (movementX / (screen?.width || 1)) * wide;
        const half = (wide / 2) * 1.01 ** movementY;
        if (half > 0) setOwn({ low: middle - half, high: middle + half });
      } else if (event.buttons !== 0)
        change.current?.((now) => moved(now, movementX, movementY, picture));
    }
    const { offsetX, offsetY } = event.nativeEvent;
    setPointer({ width: offsetX, height: offsetY });
  };

  const said = (): string => {
    if (pointer === undefined || shown === undefined || screen === undefined) return "";
    const [right, up] = under(shown, pointer, screen);
    const [column, row] = [Math.floor(right), Math.floor(up)];
    if (column < 0 || row < 0 || column >= width || row >= height) return "";
    const found = numberAt([over, layer], column, row);
    const parts = [
      `x ${(column + 1).toLocaleString(i18n.locale)}, y ${(row + 1).toLocaleString(i18n.locale)}`,
    ];
    if (found?.value !== undefined)
      parts.push(
        Number.isNaN(found.value)
          ? t`no number`
          : `${found.step > 1 ? "≈ " : ""}${short(found.value, part.type)}`,
      );
    // The middle of the first number is at 1, and its corner at 0.5.
    if (part.sky !== undefined)
      parts.push(written(part.sky, placeAt(part.sky, right + 0.5, up + 0.5)));
    return parts.join(" · ");
  };
  const place = said();
  const curves: Record<Curve, string> = {
    linear: t`Linear`,
    sqrt: t`Square root`,
    log: t`Logarithm`,
    asinh: t`Asinh`,
  };
  const tints: Record<Tint, string> = {
    greys: t`Greys`,
    dark: t`Greys, dark on light`,
    viridis: t`Viridis`,
  };

  return (
    <div className="drawn">
      <div className="drawn-view">
        <canvas
          ref={canvas}
          className="stage-3d"
          role="img"
          tabIndex={0}
          aria-label={t`${name} of ${file}. The arrow keys move it, + and − bring it near and far.`}
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setPointer(undefined)}
          onContextMenu={(event) => event.preventDefault()}
          onDoubleClick={fit}
          onKeyDown={onKeyDown}
        />
        {layer === undefined && problem === undefined && (
          <div className="drawn-wait">
            <Opening path={name} />
          </div>
        )}
        <DrawnTools onFit={fit} onSave={() => void save()} />
        {place !== "" && <p className="drawn-under tnum">{place}</p>}
      </div>
      {problem !== undefined && <Failure>{problem}</Failure>}
      <div className="stage-foot drawn-foot">
        {axes.map((most, axis) => {
          const number = axis + 1;
          const length = most.toLocaleString(i18n.locale);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: an axis has no identity but its place
            <span key={axis} style={{ display: "contents" }}>
              <label htmlFor={`${id}-axis-${axis}`}>{t`Axis ${number}, of ${length}`}</label>
              <PlaceField
                id={`${id}-axis-${axis}`}
                value={(at[axis] ?? 0) + 1}
                max={most}
                width={72}
                onGo={(to) => setAt(at.map((one, other) => (other === axis ? to - 1 : one)))}
              />
            </span>
          );
        })}
        <label htmlFor={`${id}-light`}>{t`Scale`}</label>
        <select
          className="select"
          id={`${id}-light`}
          value={curve}
          onChange={(event) => setCurve(event.target.value as Curve)}
        >
          {CURVES.map((one) => (
            <option key={one} value={one}>
              {curves[one]}
            </option>
          ))}
        </select>
        {range !== undefined && (
          <>
            <LimitField
              label={t`Darkest`}
              value={low}
              type={part.type}
              onSet={(value) => value < high && setOwn({ low: value, high })}
            />
            <i
              className="ch-ramp drawn-ramp"
              style={{ backgroundImage: `linear-gradient(to right, ${COLOURS[tint].join(", ")})` }}
            />
            <LimitField
              label={t`Brightest`}
              value={high}
              type={part.type}
              onSet={(value) => value > low && setOwn({ low, high: value })}
            />
          </>
        )}
        <label htmlFor={`${id}-tint`}>{t`Colours`}</label>
        <select
          className="select"
          id={`${id}-tint`}
          value={tint}
          onChange={(event) => setTint(event.target.value as Tint)}
        >
          {TINTS.map((one) => (
            <option key={one} value={one}>
              {tints[one]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
