import { plural, t } from "@lingui/core/macro";
import { size } from "../../ui/file-size";
import { limit } from "../computers/words";
import type { OpenDialog } from "./types";

/** What a permission asks, in the person's language when it says what it is about; else as the tool wrote it. */
export function permissionWords({
  title,
  message,
  permission,
}: Extract<OpenDialog["request"], { kind: "confirm" }>): { title: string; note: string } {
  if (permission === undefined) return { title, note: message };
  if (permission.kind === "site") {
    const { site } = permission;
    return {
      title: t`May the agent connect to ${site}?`,
      note: t`The calculation it wants to run next needs it.`,
    };
  }
  if (permission.kind === "connector") {
    const { name, tool } = permission;
    return {
      title: t`May the agent use ${tool} of ${name}?`,
      note: t`It is another program: this is what goes to it, and what it answers is marked as coming from outside.`,
    };
  }
  if (permission.kind === "analyses") {
    const analyses = permission.analyses.join(", ");
    return {
      title: t`May the agent run your analyses again?`,
      note: t`It runs ${analyses} from the beginning, in a copy of the project, and compares what comes out with your kept results. It changes none of your files.`,
    };
  }
  if (permission.kind === "job") {
    const { computer, path, queue, cores, memoryGb, gpus, runsOn, holder } = permission;
    const file = path.replace(/^.*\//, "");
    const asks = [
      plural(cores, { one: "# core", other: "# cores" }),
      t`${memoryGb} GB of memory`,
      ...(gpus === 0 ? [] : [plural(gpus, { one: "# GPU", other: "# GPUs" })]),
    ].join(", ");
    const most = limit(permission.maxSeconds);
    const { name = "", bytes } = permission.environment ?? {};
    const large = size(bytes ?? 0);
    const packages =
      name === ""
        ? ""
        : bytes === undefined
          ? t`It takes the packages of this project (${name}).`
          : t`It takes the packages of this project (${name}), about ${large} the first time.`;
    return {
      title: t`May the agent send a job to ${computer}?`,
      note: [
        runsOn === "own-machines"
          ? t`It runs ${file} on a machine of ${holder}, ${queue}, for ${most} at most. The files that are sent go to ${holder}, with your ${holder} account.`
          : runsOn === "machine"
            ? t`It runs ${file} at once, with ${plural(cores, { one: "# core", other: "# cores" })}, for ${most} at most. It runs with your account there, and nothing closes it off.`
            : t`It runs ${file} in the queue ${queue}, with ${asks}, for ${most} at most. It runs with your account there, and nothing closes it off.`,
        packages,
        permission.fresh === true ? t`The script is added to the project first.` : "",
      ]
        .filter((one) => one !== "")
        .join(" "),
    };
  }
  if (permission.kind === "line") {
    const { computer, folder } = permission;
    const modules = permission.modules.join(", ");
    return {
      title: t`May the agent run this on ${computer}?`,
      note: [
        modules === ""
          ? t`It runs in ${folder}.`
          : t`It runs in ${folder}, with ${modules} loaded.`,
        t`It runs with your account there, and nothing closes it off.`,
      ].join(" "),
    };
  }
  if (permission.kind === "copy") {
    const { computer, path, to, files } = permission;
    const much = `${plural(files, { one: "# file", other: "# files" })}, ${size(permission.bytes)}`;
    if (permission.there)
      return {
        title: t`May the agent copy this to ${computer}?`,
        note: t`It copies ${path} from the project to ${to}: ${much}. Nothing of there is written over.`,
      };
    return {
      title: t`May the agent copy this to the project?`,
      note: t`It copies ${path} from ${computer} to ${to}: ${much}. Nothing of the project is written over.`,
    };
  }
  const { seconds, reads, writes, sites } = permission;
  const minutes = Math.ceil(seconds / 60);
  const longest =
    seconds < 60
      ? plural(seconds, { one: "# second", other: "# seconds" })
      : plural(minutes, { one: "# minute", other: "# minutes" });
  const read = reads.join(", ");
  const written = writes.join(", ");
  const reached = sites.join(", ");
  return {
    title: t`May the agent run this calculation?`,
    note: [
      t`It runs closed off from the rest of the computer, for ${longest} at most.`,
      reads.length > 0 ? t`It reads ${read}.` : "",
      writes.length > 0 ? t`It can change ${written}.` : t`It changes none of your files.`,
      sites.length > 0 ? t`It connects to ${reached}.` : t`No network.`,
    ]
      .filter((line) => line !== "")
      .join(" "),
  };
}

/** What was allowed or not, once it is answered: the thing itself, as the person saw it in the question. */
export function permissionSubject({
  title,
  permission,
}: Extract<OpenDialog["request"], { kind: "confirm" }>): string {
  switch (permission?.kind) {
    case undefined:
      return title;
    case "site":
      return permission.site;
    case "connector": {
      const { name, tool } = permission;
      return t`${tool} of ${name}`;
    }
    case "command":
      return permission.command;
    case "analyses":
      return permission.analyses.join(", ");
    case "line":
      return permission.line;
    case "job":
    case "copy":
      return permission.path;
  }
}
