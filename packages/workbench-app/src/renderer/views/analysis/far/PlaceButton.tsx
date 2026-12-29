import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Asking } from "../../../ui/Asking";
import { Icon } from "../../../ui/Icon";
import { MenuButton, type MenuRow } from "../../../ui/Menu";
import { filesUnsaved } from "../../files/unsaved";
import { useCloseAsk } from "../../files/useCloseAsk";
import { ChooseFolder } from "./ChooseFolder";
import type { FarFolders } from "./useFarFolders";

/** Where the analysis is, over its files, and the way to another place (analysis-folder.html#menu-place). */
export function PlaceButton({ far }: { far: FarFolders }) {
  const { t } = useLingui();
  const [asks, setAsks] = useState<"choose" | "take-out">();
  const closeAsk = useCloseAsk();
  const { session, folders } = far;
  const folder = session?.folder;
  const takeOut = () => {
    if (session === undefined) return;
    const losing = session.documents.dirtyPaths(session.tabs);
    if (losing.length === 0) return setAsks("take-out");
    closeAsk.begin({
      documents: filesUnsaved(session.documents, losing),
      proceed: () => setAsks("take-out"),
    });
  };
  const rows = (): readonly MenuRow[] => [
    {
      label: t`This project`,
      checked: folder === undefined,
      radio: true,
      run: () => far.choose(undefined),
    },
    ...folders.map((one) => ({
      label: one.name,
      hint: one.computer,
      checked: one.id === folder?.id,
      radio: true as const,
      run: () => far.choose(one.id),
    })),
    "-",
    { label: t`A folder of another computer…`, icon: "monitor", run: () => setAsks("choose") },
    ...(folder === undefined
      ? []
      : [
          {
            label: t`Take ${folder.name} out of the list…`,
            icon: "trash" as const,
            run: takeOut,
          },
        ]),
  ];
  return (
    <>
      <MenuButton
        look="analysis"
        align="start"
        className="an-place"
        label={t`Where the analysis is`}
        {...(folder === undefined ? {} : { title: folder.path })}
        rows={rows}
      >
        <Icon name={folder === undefined ? "folder" : "monitor"} />
        <span className="label">{folder?.name ?? t`This project`}</span>
        {folder !== undefined && <span className="meta">{folder.computer}</span>}
        <Icon name="chevron-down" size="sm" />
      </MenuButton>
      {asks === "choose" && (
        <ChooseFolder
          computers={far.computers}
          from={folder?.computer}
          onClose={(added) => {
            setAsks(undefined);
            if (added === undefined) return;
            far.reload();
            far.choose(added);
          }}
        />
      )}
      {asks === "take-out" && folder !== undefined && (
        <Asking
          title={t`Take ${folder.name} out of the list?`}
          alert
          look="an-dialog"
          note={t`Nothing changes on ${folder.computer}: its files stay there.`}
          go={t`Take it out`}
          onCancel={() => setAsks(undefined)}
          onGo={async () => {
            await far.remove(folder.id);
            far.choose(undefined);
            setAsks(undefined);
          }}
        >
          {null}
        </Asking>
      )}
      {closeAsk.dialog}
    </>
  );
}
