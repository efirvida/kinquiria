import type { Methods } from "@kinquiria/workbench-server/protocol";

export type Read = Methods["deposit.read"]["result"];
export type Save = Methods["deposit.save"]["params"];

/** What the person just said, on what was read: the page shows it at once, and does not wait for it to be kept. */
export function withChange(read: Read, { part, file, ...said }: Save): Read {
  return {
    ...read,
    ...said,
    parts: read.parts.map((one) => ({
      ...one,
      ...(part?.id === one.id ? { goes: part.goes } : {}),
      files:
        file === undefined
          ? one.files
          : one.files.map((each) =>
              each.path === file.path ? { ...each, goes: file.goes } : each,
            ),
    })),
  };
}
