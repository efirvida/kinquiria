/**
 * The connectors of the person (ADR-0116): programs of others whose tools the agent can use. The list is a setting of the
 * person, for all the projects; what lets them in there is kept apart, in a file only they can read. A program runs only
 * from its first use to a while after the last one.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import type { ConnectorsPort } from "@kinquiria/harness";
import type { Access, Connection } from "./connector-client.js";
import { type Account, accountHolder, NeedsSignIn, waitForBrowser } from "./connector-sign-in.js";
import { targetOf, variablesOf } from "./connector-target.js";
import type { ConnectorRow } from "./connectors-methods.js";
import { MethodError, refusal } from "./errors.js";
import type { Methods, WorkbenchEvent } from "./protocol.js";
import { onThisComputer } from "./providers.js";
import { configurationPath, readConfiguration, writeConfiguration } from "./settings-store.js";
import { unlessOver } from "./unless-over.js";

/** What speaks with them, loaded with the first one: a project without connectors is opened without it. */
const client = () => import("./connector-client.js");

const { version: VERSION } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };
const IDLE_MS = 5 * 60_000;

type Kept = Omit<ConnectorRow, "hasKey" | "where">;
/** What lets the person in: never sent to the page, nor to the agent. */
interface Secret {
  readonly key?: string;
  readonly variables?: Readonly<Record<string, string>>;
  readonly account?: Account;
}
type Tried = Methods["connectors.add"]["result"];

export interface ConnectorsOptions {
  readonly configDir: string;
  readonly secretsPath: string;
  readonly online: () => boolean;
  readonly emit: (event: WorkbenchEvent) => void;
  readonly idleMs?: number;
}

/** One that is started, or starting. */
interface Open {
  readonly connection: Promise<Connection>;
  /** Ends one that has not finished starting. */
  readonly over: AbortController;
  /** How many calls wait for their answer. */
  using: number;
  idle?: NodeJS.Timeout;
}

export function createConnectors(options: ConnectorsOptions) {
  const { emit, secretsPath } = options;
  const path = join(options.configDir, "connectors.json");
  const open = new Map<string, Open>();
  let signing: { cancel(): void } | undefined;

  const all = (): Kept[] => {
    const { connectors } = readConfiguration(path) as { connectors?: Kept[] };
    return Array.isArray(connectors) ? connectors : [];
  };
  const keep = (rows: readonly Kept[]) => writeConfiguration(path, { connectors: rows });
  const secrets = (): Record<string, Secret> => {
    configurationPath(secretsPath);
    return existsSync(secretsPath) ? JSON.parse(readFileSync(secretsPath, "utf8")) : {};
  };
  const keepSecret = (id: string, secret: Secret | undefined) => {
    const { [id]: _, ...others } = secrets();
    const next =
      secret === undefined || Object.keys(secret).length === 0
        ? others
        : { ...others, [id]: secret };
    configurationPath(secretsPath);
    writeWhole(secretsPath, jsonText(next), { mode: 0o600, folderMode: 0o700 });
  };
  const rowOf = (kept: Kept, have = secrets()): ConnectorRow => ({
    ...kept,
    where: targetOf(kept.target).where,
    hasKey: have[kept.id] !== undefined,
  });
  const find = (id: string): Kept => {
    const kept = all().find((one) => one.id === id);
    if (kept === undefined) throw refusal("not_found", "There is no such connector.");
    return kept;
  };
  /** The list as it is after what was heard of one, when that says something new. */
  const heard = (id: string, news: Pick<Kept, "tools" | "problem">) => {
    const rows = all();
    const next = rows.map((one) =>
      one.id === id ? { id, name: one.name, target: one.target, ...news } : one,
    );
    if (jsonText(rows) === jsonText(next)) return;
    keep(next);
    emit({ event: "connectors.changed", data: {} });
  };

  const accessOf = (id: string, secret: Secret): Access => ({
    ...(secret.key === undefined ? {} : { key: secret.key }),
    ...(secret.variables === undefined ? {} : { variables: secret.variables }),
    ...(secret.account === undefined
      ? {}
      : {
          account: accountHolder(secret.account, (account) => {
            // Removed while the service renewed it: it does not come back.
            if (all().some((one) => one.id === id)) keepSecret(id, { ...secrets()[id], account });
          }),
        }),
  });
  const reach = async (target: string, access: Access, gone?: () => void, over?: AbortSignal) => {
    const to = targetOf(target);
    if (to.where === "web" && !onThisComputer(target) && !options.online())
      throw refusal("offline", "There is no network, and this connector is on the web.");
    return (await client()).connect(to, access, VERSION, gone, over);
  };

  const drop = (id: string) => {
    const one = open.get(id);
    if (one === undefined) return;
    open.delete(id);
    clearTimeout(one.idle);
    // One that is still starting, which may take minutes, is not waited for.
    one.over.abort();
    void one.connection.then((connection) => connection.close()).catch(() => undefined);
  };
  /** Why it cannot be used, for who asked and in the list of the person. */
  const failedWith = (id: string, error: unknown): unknown => {
    const told =
      error instanceof NeedsSignIn
        ? refusal(
            "rejected",
            "It asks you to sign in again: choose Test in its menu, in Settings, Library and sources.",
          )
        : error;
    if (told instanceof MethodError)
      heard(id, {
        tools: all().find((one) => one.id === id)?.tools ?? [],
        problem: told.message,
      });
    return told;
  };
  /** It is closed when nobody has used it for a while. */
  const rest = (id: string, mine: Open): void => {
    clearTimeout(mine.idle);
    mine.idle = setTimeout(() => {
      if (open.get(id) !== mine) return;
      if (mine.using > 0) rest(id, mine);
      else drop(id);
    }, options.idleMs ?? IDLE_MS);
    mine.idle.unref();
  };
  const connected = async (
    id: string,
  ): Promise<{ readonly connection: Connection; readonly mine: Open }> => {
    const { target } = find(id);
    let one = open.get(id);
    if (one === undefined) {
      const over = new AbortController();
      const mine: Open = {
        over,
        using: 0,
        connection: Promise.resolve().then(() =>
          reach(
            target,
            accessOf(id, secrets()[id] ?? {}),
            () => {
              if (open.get(id) === mine) open.delete(id);
            },
            over.signal,
          ),
        ),
      };
      one = mine;
      open.set(id, mine);
    }
    const mine = one;
    clearTimeout(mine.idle);
    try {
      const connection = await mine.connection;
      heard(id, { tools: connection.tools.map(({ name }) => name) });
      rest(id, mine);
      return { connection, mine };
    } catch (error) {
      if (open.get(id) === mine) open.delete(id);
      throw mine.over.signal.aborted ? error : failedWith(id, error);
    }
  };

  /** Opens the page where the person signs in, and goes on when they come back from it. */
  async function signIn(url: URL, done: (account: Account) => Promise<void>): Promise<string> {
    signing?.cancel();
    const browser = await waitForBrowser();
    const mine = { cancel: () => browser.close() };
    signing = mine;
    const holder = accountHolder({ redirect: browser.redirect });
    browser.expect(holder.nonce);
    const transport = (await client()).webTransport(url, { account: holder });
    try {
      await transport.start();
      // Any message makes the service say where the person signs in.
      await transport.send({ jsonrpc: "2.0", id: 0, method: "ping" }).catch(() => undefined);
      const page = holder.page();
      if (page === undefined || targetOf(page.href).where !== "web")
        throw refusal(
          "rejected",
          "{site} asks for an account and does not say where to sign in. A key may work.",
          {
            site: url.host,
          },
        );
      void browser.back
        .then(async (params) => {
          if (params.get("error") !== null)
            throw refusal("rejected", "{site} did not let you in.", { site: url.host });
          await transport.finishAuth(params);
          await done(holder.kept());
        })
        .then(
          () => emit({ event: "connectors.changed", data: { signedIn: true } }),
          (error: unknown) => {
            // The person left it, or began again.
            if (signing !== mine) return;
            const problem =
              error instanceof MethodError
                ? error.message
                : "The sign-in did not finish. Try it again.";
            emit({ event: "connectors.changed", data: { signedIn: false, problem } });
          },
        )
        .finally(() => {
          if (signing === mine) signing = undefined;
          browser.close();
          void transport.close().catch(() => undefined);
        });
      return page.href;
    } catch (error) {
      if (signing === mine) signing = undefined;
      browser.close();
      await transport.close().catch(() => undefined);
      throw error;
    }
  }

  /** Asks it for its tools and keeps it; or gives the page to sign in, and keeps it when the person did. */
  async function attempt(row: Omit<Kept, "tools">, secret: Secret): Promise<Tried> {
    const store = async (access: Secret) => {
      const connection = await reach(row.target, accessOf(row.id, access));
      const tools = connection.tools.map(({ name }) => name);
      await connection.close();
      const kept: Kept = { id: row.id, name: row.name, target: row.target, tools };
      const rows = all();
      keepSecret(row.id, access);
      keep(
        rows.some(({ id }) => id === row.id)
          ? rows.map((one) => (one.id === row.id ? kept : one))
          : [...rows, kept],
      );
      drop(row.id);
      return kept;
    };
    try {
      const kept = await store(secret);
      emit({ event: "connectors.changed", data: {} });
      return { state: "ready", connector: rowOf(kept) };
    } catch (error) {
      const target = targetOf(row.target);
      if (!(error instanceof NeedsSignIn) || target.where !== "web") throw error;
      const url = await signIn(target.url, async (account) => void (await store({ account })));
      return { state: "sign-in", url };
    }
  }

  const port: Omit<ConnectorsPort, "known"> = {
    read: (signal) =>
      Promise.all(
        all().map(async ({ id, name }) => {
          try {
            const { tools } = (await unlessOver(connected(id), signal)).connection;
            return { id, name, tools: tools.map(({ name, about }) => ({ name, about })) };
          } catch (error) {
            signal?.throwIfAborted();
            return { id, name, tools: [], problem: error instanceof Error ? error.message : "" };
          }
        }),
      ),
    async tool(connector, tool) {
      const kept = all().find(({ id }) => id === connector);
      if (kept === undefined) return undefined;
      const found = (await connected(connector)).connection.tools.find(({ name }) => name === tool);
      return found === undefined
        ? undefined
        : { name: kept.name, about: found.about, takes: found.takes };
    },
    async call(connector, tool, given, signal) {
      const { connection, mine } = await unlessOver(connected(connector), signal);
      mine.using++;
      try {
        return await connection.call(tool, given, signal);
      } catch (error) {
        // What the tool says of its own failure is for who asked; any other is of the connection, which is not used again.
        if (!(error instanceof NeedsSignIn || error instanceof MethodError)) throw error;
        if (open.get(connector) === mine) drop(connector);
        throw failedWith(connector, error);
      } finally {
        mine.using--;
        if (open.get(connector) === mine) rest(connector, mine);
      }
    },
  };

  return {
    handlers: {
      "connectors.list": () => {
        const have = secrets();
        return { connectors: all().map((one) => rowOf(one, have)) };
      },
      "connectors.add": async (params: Methods["connectors.add"]["params"]): Promise<Tried> => {
        const name = params.name.trim();
        const target = params.target.trim();
        const { where } = targetOf(target);
        const key = params.key?.trim() ?? "";
        const variables = variablesOf(params.variables ?? "");
        if (name === "") throw refusal("rejected", "Write a name.");
        if (all().some((one) => one.name.toLowerCase() === name.toLowerCase()))
          throw refusal("rejected", "There is already a connector named {name}.", { name });
        const slug = name
          .toLowerCase()
          .normalize("NFKD")
          .replace(/[^a-z0-9]+/g, "-");
        // The same place has the same id, and another one does not inherit what the person allowed to the first.
        const mark = createHash("sha256").update(target).digest("hex").slice(0, 6);
        const id = `${slug.replace(/^-|-$/g, "").slice(0, 30) || "connector"}-${mark}`;
        if (all().some((one) => one.id === id))
          throw refusal("rejected", "There is already a connector named {name}.", { name });
        return attempt(
          { id, name, target },
          {
            ...(where === "web" && key !== "" ? { key } : {}),
            ...(where === "here" && Object.keys(variables).length > 0 ? { variables } : {}),
          },
        );
      },
      "connectors.test": async ({ id }: Methods["connectors.test"]["params"]): Promise<Tried> => {
        const kept = find(id);
        drop(id);
        try {
          return await attempt(kept, secrets()[id] ?? {});
        } catch (error) {
          if (error instanceof MethodError)
            heard(id, { tools: kept.tools, problem: error.message });
          throw error;
        }
      },
      "connectors.cancel": () => {
        const going = signing;
        signing = undefined;
        going?.cancel();
        return {};
      },
      "connectors.remove": ({ id }: Methods["connectors.remove"]["params"]) => {
        const rows = all();
        const left = rows.filter((one) => one.id !== id);
        drop(id);
        keepSecret(id, undefined);
        keep(left);
        emit({ event: "connectors.changed", data: {} });
        return { removed: left.length < rows.length };
      },
    },
    /** What the agent can use; nothing while the person has added none. */
    port: (): ConnectorsPort | undefined => {
      const known = all().map(({ name, tools }) => ({ name, tools }));
      return known.length === 0 ? undefined : { ...port, known };
    },
    async close(): Promise<void> {
      signing?.cancel();
      const going = [...open.values()];
      for (const id of [...open.keys()]) drop(id);
      await Promise.allSettled(going.map(({ connection }) => connection));
    },
  };
}
