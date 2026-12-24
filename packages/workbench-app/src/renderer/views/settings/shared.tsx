import type { Methods } from "@kinquiria/workbench-server/protocol";
import { createContext, type ReactNode, useContext, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";

export type Scope = "user" | "project";
export type SettingValue = NonNullable<Methods["settings.set"]["params"]["value"]>;
export type Provider = Methods["providers.list"]["result"]["providers"][number];
export const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const Context = createContext<{
  scope: Scope;
  values: Methods["settings.get"]["result"]["values"];
  /** The same settings for all projects: what "Go back to …" says. */
  all: Methods["settings.get"]["result"]["values"];
  /** No project is open. */
  closed: boolean;
  busy: boolean;
  set(key: string, value?: SettingValue): Promise<void>;
  /** Reads the settings again, after a change made another way. */
  reload(): void;
} | null>(null);

export function SettingsValues({
  scope,
  closed,
  children,
}: {
  scope: Scope;
  closed: boolean;
  children: ReactNode;
}) {
  const bridge = useBridge();
  const request = useRequest("settings.get", { scope });
  const shared = useRequest("settings.get", { scope: "user" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const reload = () => {
    request.reload();
    shared.reload();
  };
  const set = async (key: string, value?: SettingValue) => {
    setBusy(true);
    try {
      await bridge.request("settings.set", {
        scope,
        key,
        ...(value === undefined ? { reset: true } : { value }),
      });
      setError(undefined);
      reload();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Context.Provider
      value={{
        scope,
        values: request.data?.scope === scope ? request.data.values : {},
        all: shared.data?.values ?? {},
        closed,
        busy: busy || request.loading,
        set,
        reload,
      }}
    >
      {(error ?? request.error) && (
        <p role="alert" className="notice is-error">
          {error ?? request.error}
        </p>
      )}
      {children}
    </Context.Provider>
  );
}
export function useSettings() {
  const value = useContext(Context);
  if (!value) throw new Error("SettingsValues is required");
  return value;
}
