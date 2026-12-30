/**
 * The two ends of a confirmation that offers "Don't ask again" (ADR-0052), kept apart from Pi so they can be
 * tested alone. Pi's own `ui.confirm(title, message, options)` answers a boolean, but it hands our `options` to
 * the UI context the driver supplies and returns whatever that context returns; so a tool that wants the
 * person's remember choice passes `remember` in the options and reads the richer answer back.
 */
import type {
  ConfirmDecision,
  DialogAnswer,
  PermissionOffer,
  RememberOffer,
  RememberScope,
} from "./types.js";

const SCOPES: readonly string[] = ["notebook", "project", "everywhere"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function scriptLines(value: unknown): RememberOffer["script"] {
  if (!isRecord(value) || typeof value.lines !== "number") return undefined;
  const { lines, from, to, fresh } = value;
  return {
    lines,
    ...(typeof from === "number" && typeof to === "number" ? { from, to } : {}),
    ...(fresh === true ? { fresh } : {}),
  };
}

/** The offer a tool put in the confirm options, or `undefined` when there is none or it is malformed. */
export function rememberOffer(options: unknown): RememberOffer | undefined {
  const offer = isRecord(options) ? options.remember : undefined;
  if (!isRecord(offer)) return undefined;
  const { kind, notebook, cell, before, after, script, leftOut, moved, there } = offer;
  if (kind !== "run" && kind !== "edit") return undefined;
  if (typeof notebook !== "string" || typeof cell !== "string" || typeof after !== "string")
    return undefined;
  if (before !== undefined && typeof before !== "string") return undefined;
  const lines = scriptLines(script);
  if (script !== undefined && lines === undefined) return undefined;
  const { folder, computer, path } = isRecord(there) ? there : {};
  const isThere =
    typeof folder === "string" && typeof computer === "string" && typeof path === "string";
  if (there !== undefined && !isThere) return undefined;
  return {
    kind,
    notebook,
    ...(lines === undefined ? {} : { script: lines }),
    cell,
    ...(before === undefined ? {} : { before }),
    after,
    ...(typeof leftOut === "number" && leftOut > 0 ? { leftOut } : {}),
    ...(moved === true ? { moved: true } : {}),
    ...(isThere ? { there: { folder, computer, path } } : {}),
  };
}

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === "string");

function environmentOffer(value: unknown) {
  if (!isRecord(value) || typeof value.name !== "string" || typeof value.lock !== "string")
    return undefined;
  const { name, lock, bytes } = value;
  return { name, lock, ...(typeof bytes === "number" ? { bytes } : {}) };
}

const RUNS_ON = ["queues", "machine", "own-machines"] as const;

function jobOffer(offer: Record<string, unknown>): PermissionOffer | undefined {
  const { computer, path, queue, before, code, holder } = offer;
  const runsOn = RUNS_ON.find((one) => one === offer.runsOn);
  const { maxSeconds, cores, memoryGb, gpus, files, leftOut, moved, fresh, environment } = offer;
  if (
    typeof computer !== "string" ||
    typeof path !== "string" ||
    typeof queue !== "string" ||
    typeof before !== "string" ||
    typeof code !== "string" ||
    typeof holder !== "string" ||
    runsOn === undefined ||
    typeof maxSeconds !== "number" ||
    typeof cores !== "number" ||
    typeof memoryGb !== "number" ||
    typeof gpus !== "number" ||
    !Array.isArray(files)
  )
    return undefined;
  const sent = files.flatMap((file: unknown) =>
    isRecord(file) && typeof file.path === "string" && typeof file.bytes === "number"
      ? [{ path: file.path, bytes: file.bytes }]
      : [],
  );
  const packages = environmentOffer(environment);
  // What cannot be shown is not sent without being seen.
  if (sent.length !== files.length || (environment !== undefined && packages === undefined))
    return undefined;
  const asks = { computer, path, queue, maxSeconds, cores, memoryGb, gpus, before, runsOn, holder };
  return {
    kind: "job",
    ...asks,
    files: sent,
    code,
    ...(typeof leftOut === "number" && leftOut > 0 ? { leftOut } : {}),
    ...(moved === true ? { moved: true } : {}),
    ...(fresh === true ? { fresh } : {}),
    ...(packages === undefined ? {} : { environment: packages }),
  };
}

function lineOffer(offer: Record<string, unknown>): PermissionOffer | undefined {
  const { computer, folder, path, line, modules, code, leftOut, moved } = offer;
  if (
    typeof computer !== "string" ||
    typeof folder !== "string" ||
    typeof path !== "string" ||
    typeof line !== "string" ||
    typeof code !== "string" ||
    !strings(modules)
  )
    return undefined;
  return {
    kind: "line",
    computer,
    folder,
    path,
    line,
    modules,
    code,
    ...(typeof leftOut === "number" && leftOut > 0 ? { leftOut } : {}),
    ...(moved === true ? { moved } : {}),
  };
}

function copyOffer(offer: Record<string, unknown>): PermissionOffer | undefined {
  const { computer, path, to, files, bytes, there, moved } = offer;
  return typeof computer === "string" &&
    typeof path === "string" &&
    typeof to === "string" &&
    typeof files === "number" &&
    typeof bytes === "number"
    ? {
        kind: "copy",
        computer,
        path,
        to,
        files,
        bytes,
        ...(there === true ? { there } : {}),
        ...(moved === true ? { moved } : {}),
      }
    : undefined;
}

function connectorOffer(offer: Record<string, unknown>): PermissionOffer | undefined {
  const { connector, name, tool, sent, leftOut } = offer;
  return typeof connector === "string" &&
    typeof name === "string" &&
    typeof tool === "string" &&
    typeof sent === "string"
    ? {
        kind: "connector",
        connector,
        name,
        tool,
        sent,
        ...(typeof leftOut === "number" && leftOut > 0 ? { leftOut } : {}),
      }
    : undefined;
}

/** What a tool said its permission is about, or `undefined` when it said nothing or it is malformed. */
export function permissionOffer(options: unknown): PermissionOffer | undefined {
  const offer = isRecord(options) ? options.permission : undefined;
  if (!isRecord(offer)) return undefined;
  if (offer.kind === "site")
    return typeof offer.site === "string" ? { kind: "site", site: offer.site } : undefined;
  if (offer.kind === "analyses")
    return strings(offer.analyses) ? { kind: "analyses", analyses: offer.analyses } : undefined;
  if (offer.kind === "job") return jobOffer(offer);
  if (offer.kind === "line") return lineOffer(offer);
  if (offer.kind === "copy") return copyOffer(offer);
  if (offer.kind === "connector") return connectorOffer(offer);
  const { kind, command, seconds, reads, writes, sites } = offer;
  if (kind !== "command" || typeof command !== "string" || typeof seconds !== "number")
    return undefined;
  if (!strings(reads) || !strings(writes) || !strings(sites)) return undefined;
  return { kind, command, seconds, reads, writes, sites };
}

/** What the person decided. Anything but an explicit approval is a refusal; an unknown scope is dropped. */
export function confirmDecision(answer: DialogAnswer): ConfirmDecision {
  if (answer === true) return { approved: true };
  if (!isRecord(answer) || answer.approved !== true) return { approved: false };
  const scope = isRecord(answer.remember) ? answer.remember.scope : undefined;
  return typeof scope === "string" && SCOPES.includes(scope)
    ? { approved: true, remember: { scope: scope as RememberScope } }
    : { approved: true };
}

/** Whether two answers are the same, a decision being compared by what it says and not by identity. */
export function sameAnswer(a: DialogAnswer, b: DialogAnswer): boolean {
  if (isRecord(a) && isRecord(b))
    return JSON.stringify(confirmDecision(a)) === JSON.stringify(confirmDecision(b));
  return a === b;
}
