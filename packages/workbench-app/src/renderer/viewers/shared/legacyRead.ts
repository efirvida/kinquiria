import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect, useState } from "react";
import type { TextHost } from "../types";

/** The old `kind`-tagged read, kept by the server until the byte stream (S3) replaces it. */
export type LegacyRead = Methods["files.read"]["result"];

/**
 * What `files.read2` does not carry yet: a text above what it offers, the bytes of an image. It is asked again when the
 * file's revision changes, and a late answer for another file is dropped.
 */
export function useLegacyRead(
  host: TextHost,
  path: string,
  revision: string,
  enabled = true,
  maxBytes?: number,
): { read: LegacyRead | undefined; error: string | undefined } {
  const [answer, setAnswer] = useState<{
    key: string;
    read?: LegacyRead;
    error?: string;
  }>();
  const key = `${path}\0${revision}`;
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    host.request("files.read", { path, ...(maxBytes === undefined ? {} : { maxBytes }) }).then(
      (read) => current && setAnswer({ key, read }),
      (failure: unknown) =>
        current &&
        setAnswer({
          key,
          error: (failure instanceof Error ? failure.message : String(failure)).replace(
            /^[a-z_]+: /,
            "",
          ),
        }),
    );
    return () => {
      current = false;
    };
  }, [host, path, key, enabled, maxBytes]);
  const mine = answer?.key === key ? answer : undefined;
  return { read: mine?.read, error: mine?.error };
}
