import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { RAMP } from "./ramp";

/** A number the person writes; it is taken when they are done with it. One that is not a number is left out. */
function LimitField({
  label,
  written,
  onSet,
}: {
  label: string;
  written: string;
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
      value={text ?? written}
      style={{ width: 88 }}
      onChange={(event) => setText(event.target.value)}
      onBlur={done}
      onKeyDown={(event) => event.key === "Enter" && done()}
    />
  );
}

/** The numbers that have the first and the last colour, which the person can change, with the colours between them. */
export function Limits({
  low,
  high,
  write,
  colours = RAMP,
  onSet,
}: {
  low: number;
  high: number;
  write(value: number): string;
  colours?: readonly string[];
  onSet(low: number, high: number): void;
}) {
  const { t } = useLingui();
  return (
    <>
      <LimitField
        label={t`Darkest`}
        written={write(low)}
        onSet={(value) => value < high && onSet(value, high)}
      />
      <i
        className="ch-ramp drawn-ramp"
        style={{ backgroundImage: `linear-gradient(to right, ${colours.join(", ")})` }}
      />
      <LimitField
        label={t`Brightest`}
        written={write(high)}
        onSet={(value) => value > low && onSet(low, value)}
      />
    </>
  );
}
