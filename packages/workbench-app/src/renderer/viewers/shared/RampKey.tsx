import { RAMP } from "./ramp";

/** What the colours of the numbers say: from the least to the greatest. */
export function RampKey({ from, to }: { from: string; to: string }) {
  return (
    <span className="tnum">
      {from}
      <i
        className="ch-ramp drawn-ramp"
        style={{ backgroundImage: `linear-gradient(to right, ${RAMP.join(", ")})` }}
      />
      {to}
    </span>
  );
}
