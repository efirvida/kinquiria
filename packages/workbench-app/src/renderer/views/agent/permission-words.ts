import { plural, t } from "@lingui/core/macro";
import { size } from "../../ui/file-size";
import { COLAB, NO_QUEUE } from "../computers/types";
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
  if (permission.kind === "analyses") {
    const analyses = permission.analyses.join(", ");
    return {
      title: t`May the agent run your analyses again?`,
      note: t`It runs ${analyses} from the beginning, in a copy of the project, and compares what comes out with your kept results. It changes none of your files.`,
    };
  }
  if (permission.kind === "job") {
    const { computer, path, queue, cores, memoryGb, gpus } = permission;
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
        computer === COLAB
          ? t`It runs ${file} on a machine of Google, ${queue}, for ${most} at most. The files that are sent go to Google, with your Google account.`
          : queue === NO_QUEUE
            ? t`It runs ${file} at once, with ${plural(cores, { one: "# core", other: "# cores" })}, for ${most} at most. It runs with your account there, and nothing closes it off.`
            : t`It runs ${file} in the queue ${queue}, with ${asks}, for ${most} at most. It runs with your account there, and nothing closes it off.`,
        packages,
        permission.fresh === true ? t`The script is added to the project first.` : "",
      ]
        .filter((one) => one !== "")
        .join(" "),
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
