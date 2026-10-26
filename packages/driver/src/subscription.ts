import { dirname } from "node:path";
import { pluginRuntime } from "./plugins.js";

async function runtime(authPath: string, plugins: PluginSpec | undefined) {
  return (
    await pluginRuntime({
      paths: plugins?.paths ?? [],
      agentDir: plugins?.agentDir ?? dirname(authPath),
      cwd: plugins?.cwd ?? dirname(authPath),
      authPath,
    })
  ).modelRuntime;
}

/** Plugin packages whose providers must be known while signing in. */
export interface PluginSpec {
  paths: readonly string[];
  agentDir: string;
  cwd: string;
}

/** Browser sign-in. `onUrl` receives the address the person opens; the callback server answers on
 * loopback. The manual-code prompt is never answered: the callback is the only way in.
 */
export async function subscriptionSignIn(options: {
  authPath: string;
  provider: string;
  plugins?: PluginSpec;
  onUrl: (url: string) => void;
  signal: AbortSignal;
}): Promise<void> {
  const id = options.provider;
  const models = await runtime(options.authPath, options.plugins);
  const never = (signal?: AbortSignal) =>
    new Promise<string>((_, reject) => {
      const stop = () => reject(new Error("Sign-in was cancelled."));
      for (const s of [signal, options.signal])
        s?.aborted ? stop() : s?.addEventListener("abort", stop, { once: true });
    });
  await models.login(id, "oauth", {
    signal: options.signal,
    prompt: async (prompt) => (prompt.type === "select" ? "browser" : never(prompt.signal)),
    notify(event) {
      if (event.type === "auth_url") options.onUrl(event.url);
    },
  });
}

export async function subscriptionSignedIn(
  authPath: string,
  provider: string,
  plugins?: PluginSpec,
): Promise<boolean> {
  const id = provider;
  return (await (await runtime(authPath, plugins)).listCredentials()).some(
    (c) => c.providerId === id && c.type === "oauth",
  );
}

export async function subscriptionSignOut(
  authPath: string,
  provider: string,
  plugins?: PluginSpec,
): Promise<void> {
  await (await runtime(authPath, plugins)).logout(provider);
}
