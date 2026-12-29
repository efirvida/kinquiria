import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { KernelInfo } from "../../outputs/types";
import { languageName, runtime, runtimeOf, shortVersion } from "../notebook/language";

import { type KernelAsk, KernelDialog } from "./KernelDialog";
import type { KernelSource } from "./kernelSource";
import type { Place } from "./placeMenus";
import { type RestartThen, restartRemembered } from "./restart";

/**
 * What a person does to the kernel of a notebook or of a console, with its questions: restart it, stop it, or use another
 * environment. Every restart asks first (ADR-0064), unless the person ticked "Do not ask me again"; to stop always asks.
 */
export function useKernel({
  source,
  kernel,
  running,
  onStop,
  go,
}: {
  source: KernelSource | undefined;
  kernel: KernelInfo | undefined;
  running: boolean;
  /** The kernel is about to stop: what waits to run in it does not. */
  onStop?(): void;
  /** The person said yes to a restart: `restart` does it and answers whether it was done, and what follows is the owner's. */
  go(then: RestartThen, restart: () => Promise<boolean>): Promise<void>;
}): {
  /** There is no kernel, in words. */
  none: string | undefined;
  /** Why it cannot be restarted now, in words. */
  blocked: string | undefined;
  failure: string | undefined;
  want(then: RestartThen): void;
  stop(): void;
  /** The same with no question: nothing began yet, so nothing is lost. */
  stopNow(): void;
  /** Runs in this environment from now on. */
  use(name: string): void;
  places: readonly Place[];
  /** The open question, to render. */
  dialog: ReactNode;
} {
  const { t } = useLingui();
  const bridge = useBridge();
  const [restarting, setRestarting] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [asked, setAsked] = useState<KernelAsk>();
  const remembered = useRequest("notebook.permissions.list", {});
  const environments = useRequest("environments.status", {});
  useEvent("environments.changed", () => environments.reload());
  // The environment chosen while a process was running: it is used once the person agrees to stop that process.
  const moveTo = useRef<string>(undefined);
  const latest = useRef({ source, onStop, go });
  latest.current = { source, onStop, go };

  const send = useCallback(
    async (what: "restart" | "shutdown"): Promise<boolean> => {
      const to = latest.current.source;
      if (to === undefined) return false;
      latest.current.onStop?.();
      setFailure(undefined);
      try {
        if ("console" in to) await bridge.request(`console.${what}`, to);
        else await bridge.request(`notebook.${what}`, to);
        return true;
      } catch (error) {
        setFailure(messageOf(error));
        return false;
      }
    },
    [bridge],
  );
  const restart = useCallback(async (): Promise<boolean> => {
    setRestarting(true);
    try {
      return await send("restart");
    } finally {
      setRestarting(false);
    }
  }, [send]);
  const want = useCallback(
    (then: RestartThen) => {
      if (restartRemembered(remembered.data?.permissions ?? []))
        void latest.current.go(then, restart);
      else setAsked(then);
    },
    [remembered.data, restart],
  );
  const move = async (name: string, stop: boolean) => {
    setFailure(undefined);
    try {
      await bridge.request("environments.setDefault", { name });
      if (stop) await send("shutdown");
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  const confirm = async (ask: KernelAsk, never: boolean) => {
    setAsked(undefined);
    if (ask === "stop") {
      const to = moveTo.current;
      moveTo.current = undefined;
      if (to !== undefined) await move(to, true);
      else await send("shutdown");
      return;
    }
    if (never)
      try {
        await bridge.request("notebook.permissions.grant", { kind: "restart" });
        remembered.reload();
      } catch (error) {
        setFailure(messageOf(error));
      }
    await go(ask, restart);
  };

  const missing = languageName(kernel?.missingLanguage);
  const chosen = kernel?.environment ?? "";
  const none =
    kernel?.available === true || kernel?.asksFirst === true
      ? undefined
      : kernel?.missingLanguage !== undefined
        ? t`The environment ${chosen} has no kernel for ${missing}`
        : kernel?.needsEnvironment === true || kernel === undefined
          ? t`This project has no environment`
          : (kernel.reason ?? t`There is no kernel`);
  return {
    none,
    blocked: none ?? (restarting ? t`The kernel is restarting` : undefined),
    failure,
    want,
    stop: () => setAsked("stop"),
    stopNow: () => void send("shutdown"),
    use: (name) => {
      if (name === kernel?.environment) return;
      if (kernel?.running === true) {
        moveTo.current = name;
        setAsked("stop");
      } else void move(name, false);
    },
    places: (environments.data?.environments ?? [])
      .filter((env) => env.ready)
      .map((env) => {
        const { language, version } = runtimeOf(env);
        return {
          name: env.name,
          runtime: runtime(language, version === undefined ? undefined : shortVersion(version)),
          current: env.name === kernel?.environment,
        };
      }),
    dialog:
      asked === undefined || source === undefined ? null : (
        <KernelDialog
          ask={asked}
          source={source}
          running={running}
          onCancel={() => {
            moveTo.current = undefined;
            setAsked(undefined);
          }}
          onConfirm={(never) => void confirm(asked, never)}
        />
      ),
  };
}
