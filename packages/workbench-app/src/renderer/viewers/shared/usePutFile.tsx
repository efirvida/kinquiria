import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Icon } from "../../ui/Icon";
import { putInManuscript } from "../../ui/into-manuscript";
import type { MenuAction } from "../../ui/Menu";
import type { HostApi } from "../types";

/**
 * "Put in the manuscript…" of a table or a picture that is a file (files-table.js and files-media.js): it is saved, a copy of it as it
 * is now is kept, and the manuscript asks where it goes. `notice` says why it could not be.
 */
export function usePutFile(
  host: HostApi,
  path: string,
  /** Why this file cannot go into a page. */
  reason?: string,
): { readonly row: MenuAction; readonly notice: ReactNode } {
  const { t } = useLingui();
  const [failure, setFailure] = useState<string>();
  const put = useCallback(async () => {
    setFailure(undefined);
    try {
      const not = await host.files.saveAll([path]);
      // Two versions of the file: the page says so over it.
      if (not !== undefined) return not.conflict ? undefined : setFailure(not.reason);
      await putInManuscript(
        host.request,
        async () => {
          const { type, reference } = await host.request("manuscript.file.keep", { path });
          return { kind: type, chosen: reference };
        },
        host.insertInto,
      );
    } catch (error) {
      setFailure(messageOf(error));
    }
  }, [host, path]);
  const label = t`Put in the manuscript…`;
  const row = useMemo<MenuAction>(
    () => ({
      label,
      icon: "file-text",
      ...(reason === undefined ? { run: () => void put() } : { reason }),
    }),
    [label, reason, put],
  );
  return {
    row,
    notice:
      failure === undefined ? null : (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      ),
  };
}
