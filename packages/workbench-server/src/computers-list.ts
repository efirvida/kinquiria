/** The computers that the person added, kept in the settings of the application, and how each one is reached now. */
import type { RemoteSettings } from "./computers-methods.js";
import { InvalidParams, refusal } from "./errors.js";
import type { FarPlace } from "./far-place.js";
import type { PlaceQueue } from "./places/place-queue.js";
import type { Services } from "./services/registry.js";
import type { Backend, RemoteService } from "./services/service.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

/** What is kept of each one. */
export interface Listed {
  readonly kind: string;
  readonly name: string;
  readonly folder: string;
  readonly before: string;
  readonly version: string;
  readonly settings: RemoteSettings;
}
type Written = Omit<Listed, "kind" | "settings"> & {
  readonly kind?: string;
  readonly settings?: RemoteSettings;
  /** Of before there were services: only those by SSH had it. */
  readonly connection?: Readonly<Record<string, string | number>>;
};

export function createComputersList(listFile: string, services: Services) {
  const inFile = (): Written[] => {
    const read = readConfiguration(listFile) as { computers?: unknown };
    return Array.isArray(read.computers)
      ? (read.computers as Written[]).filter(({ name }) => typeof name === "string")
      : [];
  };
  const known_ = ({ kind = "slurm" }: Written) => services.of(kind);
  const computers = (): Listed[] =>
    inFile().flatMap((one) => {
      const { kind = "slurm", connection, settings, ...rest } = one;
      const service = known_(one)?.service;
      if (service === undefined) return [];
      const said =
        settings ??
        (connection === undefined
          ? service.settingsOf?.(one.name)
          : Object.fromEntries(Object.entries(connection).map(([id, is]) => [id, String(is)])));
      return [{ ...rest, kind, settings: said ?? {} }];
    });
  /** How each one is reached now. */
  const reachedBy = new Map<string, { service: RemoteService; settings: RemoteSettings }>();
  const put = (
    name: string,
    how: { service: RemoteService; settings: RemoteSettings } | undefined,
  ) => {
    (how ?? reachedBy.get(name))?.service.use?.(name, how?.settings);
    if (how === undefined) reachedBy.delete(name);
    else reachedBy.set(name, how);
  };
  for (const { name, kind, settings } of computers()) {
    const service = services.of(kind)?.service;
    if (service !== undefined) put(name, { service, settings });
  }
  const serviceOf = (id: string): RemoteService => {
    const found = services.all.find(({ offer }) => offer.id === id);
    if (found === undefined) throw new InvalidParams("params.service: not a service");
    return found;
  };
  const isNew = (name: string, { offer }: RemoteService): void => {
    if (offer.only === name) return;
    if (
      services.all.some((one) => one.offer.only === name) ||
      inFile().some((one) => one.name === name)
    )
      throw refusal("rejected", "There is already a computer called {name}.", { name });
  };
  /** Does something with a computer reached in this way, that stays only if it goes well. */
  const reached = async <T>(
    name: string,
    service: RemoteService,
    written: RemoteSettings | undefined,
    work: () => Promise<T>,
  ): Promise<T> => {
    const before = reachedBy.get(name);
    const said = written ?? service.settingsOf?.(name) ?? {};
    const settings = service.check(service.spread?.(said) ?? said);
    put(name, { service, settings });
    try {
      return await work();
    } catch (error) {
      put(name, before);
      throw service.explain?.(error, settings) ?? error;
    }
  };
  const backendOf = (kind: string): Backend => {
    const found = services.of(kind)?.backend;
    if (found === undefined)
      throw refusal("rejected", "What this computer was reached with is not here any more.");
    return found;
  };
  /** Of one that is in the list. */
  const queueOf = (name: string): PlaceQueue => {
    const { queue } = backendOf(find(name).kind);
    if (queue === undefined) throw refusal("rejected", "{name} has no queue.", { name });
    return queue;
  };
  const placeOf = (name: string): FarPlace => backendOf(find(name).kind).place;

  const find = (name: string) => {
    const found = computers().find((one) => one.name === name);
    if (found === undefined)
      throw refusal("not_found", "The computer {name} is not in the list any more.", { name });
    return found;
  };
  /** One whose service is not here now stays as it was written. */
  const keep = (list: readonly Listed[]) =>
    writeConfiguration(listFile, {
      computers: [...list, ...inFile().filter((one) => known_(one) === undefined)],
    });

  return {
    computers,
    find,
    keep,
    /** How it is reached now. */
    way: (name: string) => reachedBy.get(name),
    put,
    reached,
    isNew,
    serviceOf,
    backendOf,
    queueOf,
    placeOf,
  };
}

export type ComputersList = ReturnType<typeof createComputersList>;
