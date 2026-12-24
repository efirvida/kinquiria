import { useLingui } from "@lingui/react/macro";
import { Icon, type IconName } from "../../ui/Icon";
import type { Mark } from "./found";

export const MARK_ICON: Record<Mark, IconName> = {
  relevant: "check-circle",
  unclear: "help-circle",
  none: "circle-dashed",
  not: "ban",
};
/** The four states of a work, in words. */
export function useMarkWords(): Record<Mark, string> {
  const { t } = useLingui();
  return {
    relevant: t`Relevant`,
    unclear: t`Unclear`,
    none: t`Not assessed`,
    not: t`Not relevant`,
  };
}
export function VerdictMark({ mark }: { mark: Mark }) {
  const words = useMarkWords();
  return (
    <span className={`verdict v-${mark}`}>
      <Icon name={MARK_ICON[mark]} />
      <span>{words[mark]}</span>
    </span>
  );
}
