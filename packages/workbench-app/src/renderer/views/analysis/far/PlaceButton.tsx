import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Asking } from "../../../ui/Asking";
import { Icon } from "../../../ui/Icon";
import { MenuButton, type MenuRow } from "../../../ui/Menu";
import { useCloseAsk } from "../../files/useCloseAsk";
import { ChooseFolder } from "./ChooseFolder";
import type { FarFolders } from "./useFarFolders";

/** `another`: a machine in the place of the one that ended. */
type Asks = "choose" | "take-out" | "another";
const OF_THIS: readonly Asks[] = ["take-out", "another"];

/** What is asked about where the analysis is. What takes a folder away settles first what is not saved in it. */
export function usePlaceAsks(far: FarFolders, onChosen?: () => void) {
  const { t } = useLingui();
  const [asks, setAsks] = useState<Asks>();
  const [at, setAt] = useState<string>();
  const closeAsk = useCloseAsk();
  const { session, machines } = far;
  const folder = session?.folder;
  const isMachine = machines.some(({ computer }) => computer === folder?.computer);
  /** `computer`: the one whose folder is chosen, when it is known. */
  const ask = (next: Asks, computer?: string) => {
    setAt(computer);
    const losing =
      session !== undefined && OF_THIS.includes(next) ? far.unsavedIn(session.folder.id) : [];
    if (losing.length === 0) return setAsks(next);
    closeAsk.begin({ documents: losing, proceed: () => setAsks(next) });
  };
  const dialogs = (
    <>
      {(asks === "choose" || asks === "another") && (
        <ChooseFolder
          computers={far.computers}
          machines={machines}
          from={at ?? folder?.computer}
          onClose={(added) => {
            setAsks(undefined);
            if (added === undefined) return;
            // What was open in the machine that ended is not anywhere.
            if (asks === "another" && folder !== undefined && folder.id !== added)
              far.forget(folder.id);
            far.reload();
            far.choose(added);
            onChosen?.();
          }}
        />
      )}
      {asks === "take-out" && folder !== undefined && (
        <Asking
          title={
            isMachine
              ? t`Give the machine back to Google?`
              : t`Take ${folder.name} out of the list?`
          }
          alert
          look="an-dialog"
          note={
            isMachine
              ? t`Its files are deleted, and what runs there ends. What you copied to the project stays.`
              : t`Nothing changes on ${folder.computer}: its files stay there.`
          }
          go={isMachine ? t`Give it back` : t`Take it out`}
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
  return { ask, dialogs, isMachine };
}

/** Where the analysis is, over its files, and the way to another place (analysis-folder.html#menu-place). */
export function PlaceButton({
  far,
  asks,
}: {
  far: FarFolders;
  asks: ReturnType<typeof usePlaceAsks>;
}) {
  const { t } = useLingui();
  const { session, folders } = far;
  const folder = session?.folder;
  const stays = t`The settings of this project keep it on this computer.`;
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
    {
      label: t`A folder of another computer…`,
      icon: "monitor",
      ...(far.stays ? { reason: stays } : { run: () => asks.ask("choose") }),
    },
    ...(far.stays ? [{ note: stays }] : []),
    ...(folder === undefined
      ? []
      : [
          {
            label: asks.isMachine
              ? t`Give the machine back…`
              : t`Take ${folder.name} out of the list…`,
            icon: "trash" as const,
            run: () => asks.ask("take-out"),
          },
        ]),
  ];
  return (
    <>
      <MenuButton
        commands={t`Analysis`}
        look="analysis"
        align="start"
        className="an-place"
        label={t`Where the analysis is`}
        title={
          folder?.path ?? t`Where the files are: this project, or a folder of a server or a cluster`
        }
        rows={rows}
      >
        <Icon name={folder === undefined ? "folder" : "monitor"} />
        <span className="label">{folder?.name ?? t`This project`}</span>
        {folder !== undefined && <span className="meta">{folder.computer}</span>}
        <Icon name="chevron-down" size="sm" />
      </MenuButton>
      {asks.dialogs}
    </>
  );
}
