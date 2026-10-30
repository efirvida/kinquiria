import { useEffect, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { SameWork } from "./SameWork";
import type { SameWorkGroup, SourceDetail } from "./types";

export function SameWorkContainer({
  groups,
  error: groupsError,
  onOpen,
}: {
  groups: readonly SameWorkGroup[] | undefined;
  error: string | undefined;
  onOpen(ref: string): void;
}) {
  const bridge = useBridge();
  const [details, setDetails] = useState<Record<string, SourceDetail>>({});
  const [error, setError] = useState<string>();
  useEffect(() => {
    let current = true;
    setDetails({});
    setError(undefined);
    const refs = [
      ...new Set(
        groups?.flatMap((group) => group.records.map((record) => record.qualifiedRef)) ?? [],
      ),
    ];
    Promise.all(
      refs.map((qualifiedRef) => bridge.request("library.source", { qualifiedRef })),
    ).then(
      (records) => {
        if (current)
          setDetails(Object.fromEntries(records.map((record) => [record.qualifiedRef, record])));
      },
      (failure) => {
        if (current) setError(messageOf(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, groups]);
  return (
    <SameWork groups={groups} details={details} error={groupsError ?? error} onOpen={onOpen} />
  );
}
