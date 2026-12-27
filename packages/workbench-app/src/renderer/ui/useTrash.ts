import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { refusalOf, useRequest } from "../bridge/bridge";

/**
 * Where what is deleted goes: the trash of the computer when there is one. When it does not take something nothing is
 * deleted, and the same question then offers to delete it for good.
 */
export function useTrash() {
  const { t } = useLingui();
  const has = useRequest("app.info", {}).data?.trash === true;
  const [refused, setRefused] = useState(false);
  return {
    toTrash: has && !refused,
    action: refused ? t`Delete for good` : t`Delete`,
    params: refused ? { forGood: true as const } : {},
    failed(failure: unknown) {
      if (refusalOf(failure).code === "no_trash") setRefused(true);
    },
  };
}
