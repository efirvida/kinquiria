import { useLingui } from "@lingui/react/macro";
import { useKept } from "../../ui/useKept";
import { ToolBar } from "../shared/ToolBar";
import type { InsertKind } from "./InsertDialog";
import { INSERT_KINDS } from "./insertKinds";

/** Whether the bar is shown, remembered on this computer. */
export const useInsertBar = () => useKept("gs-insert-bar");

/** What only this application puts into a text, over the text: each button opens the window of Insert. */
export function InsertBar({ onInsert }: { onInsert(kind: InsertKind): void }) {
  const { t, i18n } = useLingui();
  return (
    <ToolBar
      named
      label={t`Insert from the project`}
      groups={[
        INSERT_KINDS.map(({ kind, icon, name, tip }) => ({
          id: kind,
          icon,
          name: i18n._(name),
          tip: i18n._(tip),
          run: () => onInsert(kind),
        })),
      ]}
    />
  );
}
