import { useEffect } from "react";
import { useBridge } from "../bridge/bridge";
import {
  changeAppearance,
  getAppearance,
  isScale,
  reconcileAppearance,
  SCALES,
  setPersister,
} from "./appearance";

/**
 * Keeps the person's appearance and the server's user settings the same (ADR-0065 decision 1): reads them once the bridge is
 * there, writes what the person changes, and binds Ctrl/⌘ `+`, `-` and `0` to the interface size (decision 2).
 */
export function AppearanceSync() {
  const bridge = useBridge();
  useEffect(() => {
    let alive = true;
    setPersister((key, value) => {
      void bridge.request("settings.set", { scope: "user", key, value }).catch(() => undefined);
    });
    bridge
      .request("settings.get", { scope: "user" })
      .then((answer) => {
        if (alive) reconcileAppearance(answer.values);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      setPersister(undefined);
    };
  }, [bridge]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A place with a zoom of its own (a PDF) has taken the key.
      if (event.defaultPrevented) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const step =
        event.key === "+" || event.key === "="
          ? 1
          : event.key === "-" || event.key === "_"
            ? -1
            : event.key === "0"
              ? 0
              : undefined;
      if (step === undefined) return;
      event.preventDefault();
      const { scale } = getAppearance();
      const at = SCALES.indexOf(scale);
      const next = step === 0 ? 100 : SCALES[Math.max(0, Math.min(SCALES.length - 1, at + step))];
      if (isScale(next)) changeAppearance({ scale: next });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
