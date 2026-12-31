import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { NOW, useVersions } from "../../viewers/shared/versions/useVersions";
import {
  type VersionAsk,
  VersionDialog,
  VersionsPanel,
} from "../../viewers/shared/versions/VersionsPanel";
import type { DocumentHandle, HostApi } from "../../viewers/types";
import type { Against } from "./Compare";

const some = ({ versions, named }: Methods["history.list"]["result"]) =>
  versions.length > 1 || named.some(({ own }) => own !== "as-came");

/** Whether a text has versions to go back to. One that has none yet is not told of them. */
export function useHasVersions(path: string | undefined): boolean {
  const { data, reload } = useRequest("history.list", path === undefined ? null : { path });
  useEvent(
    "history.changed",
    ({ paths }) => path !== undefined && paths.includes(path) && reload(),
  );
  return data !== undefined && some(data);
}

/**
 * The Versions tab of a text whose viewer has none of its own (ADR-0086): the same list as in a manuscript. What changed is
 * read where a text is compared with another one.
 */
export function FileVersions({
  document,
  host,
  against,
  onCompare,
  say,
}: {
  document: DocumentHandle;
  host: HostApi;
  against: Against | undefined;
  onCompare(against: Against | undefined): void;
  say(words: string): void;
}) {
  const [asked, setAsked] = useState<VersionAsk>();
  const kept = useVersions(host, document, "");
  const shown = typeof against === "object" && "version" in against ? against.version : undefined;
  const rows = kept.days.flatMap((day) => day.rows);
  const row = rows.find(({ id }) => id === shown);
  const versions = {
    ...kept,
    compared: row && { row, was: "" },
    pick: ({ id, title }: (typeof rows)[number]) =>
      onCompare(id === NOW ? undefined : { version: id, name: title }),
    goBack: async (id: string) => {
      const done = await kept.goBack(id);
      if (done) onCompare(undefined);
      return done;
    },
  };
  return (
    <>
      <VersionsPanel versions={versions} onAsk={setAsked} />
      {asked !== undefined && (
        <VersionDialog
          ask={asked}
          versions={versions}
          host={host}
          path={document.path}
          onClose={() => setAsked(undefined)}
          say={say}
        />
      )}
    </>
  );
}
