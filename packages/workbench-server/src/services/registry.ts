/** The remote services that there are (ADR-0108 decision 13). To add one is to add its line in `remoteServices`. */
import { COLAB } from "../colab-place.js";
import type { FarJob } from "../computers-methods.js";
import { NO_QUEUE } from "../ssh-place.js";
import { colabService } from "./colab.js";
import type { Backend, RemoteService } from "./service.js";
import { sshService } from "./ssh.js";

export interface Services {
  readonly all: readonly RemoteService[];
  /** The service and the backend of what was kept with this kind; nothing when its plugin is not here any more. */
  of(kind: string): { readonly service: RemoteService; readonly backend: Backend } | undefined;
}

export function servicesOf(all: readonly RemoteService[]): Services {
  const byKind = new Map(
    all.flatMap((service) =>
      service.backends.map((backend) => [backend.kind, { service, backend }] as const),
    ),
  );
  return { all, of: (kind) => byKind.get(kind) };
}

/** Google's program does not run on Windows: there Colab is not offered. */
export const remoteServices = (options: {
  readonly ssh: Parameters<typeof sshService>[0];
  readonly colab: Parameters<typeof colabService>[0];
}): Services =>
  servicesOf([
    sshService(options.ssh),
    ...(process.platform === "win32" ? [] : [colabService(options.colab)]),
  ]);

/** The kind of a job of before it was kept with each one. */
export const kindOfOld = ({ computer, queue }: Pick<FarJob, "computer" | "queue">): string =>
  computer === COLAB ? "colab" : queue === NO_QUEUE ? "ssh" : "slurm";
