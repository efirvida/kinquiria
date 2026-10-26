import { useEvent, useRequest } from "../../bridge/bridge";
import { SameWork } from "./SameWork";

export function SameWorkContainer({ onOpen }: { onOpen(ref: string): void }) {
  const groups = useRequest("library.sameWork", {});
  useEvent("library.changed", groups.reload);
  return <SameWork groups={groups.data?.groups} error={groups.error} onOpen={onOpen} />;
}
