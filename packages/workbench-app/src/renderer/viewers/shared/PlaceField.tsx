import { useEffect, useRef, useState } from "react";

/**
 * A place typed as a number, from 1. The page moves when the person is done with it (Enter, an arrow, leaving the
 * field) and not at every figure: that is the `change` event of the browser, which React does not give.
 */
export function PlaceField(props: {
  id: string;
  value: number;
  max?: number;
  width: number;
  onGo(value: number): void;
}) {
  const { id, value, max, width } = props;
  const [written, setWritten] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const input = field.current;
    const done = () => {
      const { max: most = Number.MAX_SAFE_INTEGER, onGo } = latest.current;
      const asked = Math.trunc(Number(input?.value));
      setWritten(undefined);
      if (input?.value) onGo(Math.min(most, Math.max(1, asked)));
    };
    input?.addEventListener("change", done);
    return () => input?.removeEventListener("change", done);
  }, []);
  return (
    <input
      ref={field}
      className="input tnum"
      id={id}
      type="number"
      min={1}
      max={max}
      value={written ?? value}
      style={{ width }}
      onChange={(event) => setWritten(event.currentTarget.value)}
      onBlur={() => setWritten(undefined)}
    />
  );
}
