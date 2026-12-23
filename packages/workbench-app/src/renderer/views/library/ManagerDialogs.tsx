import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, type ReactNode, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { goImport, HREF } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { FolderField } from "./FolderField";
import { LibraryDialog } from "./LibraryDialog";
import { useShareLabels } from "./LibraryManager";
import { type Location, nameOf, SHARES } from "./types";
import type { LibraryManagerState } from "./useLibraryManager";

/** The dialog the page has open, for the selected library or for a new one. */
export function ManagerDialogs({ manager }: { manager: LibraryManagerState }) {
  const { dialog, selected } = manager;
  if (dialog === "new") return <NewLibrary manager={manager} />;
  if (dialog === "add") return <ExistingLibrary manager={manager} />;
  if (dialog === undefined || selected === undefined) return null;
  if (dialog === "find") return <ExistingLibrary manager={manager} finding={selected} />;
  if (dialog === "rename") return <RenameLibrary manager={manager} location={selected} />;
  if (dialog === "share") return <ShareLibrary manager={manager} location={selected} />;
  return <RemoveLibrary manager={manager} location={selected} />;
}

/** A dialog that makes one change: it closes when the change is made, and says why when it is refused. */
function ChangeDialog({
  manager,
  id,
  title,
  icon,
  note,
  confirm,
  danger = false,
  ready = true,
  act,
  children,
}: {
  manager: LibraryManagerState;
  id: string;
  title: string;
  icon: IconName;
  note?: string;
  confirm: string;
  danger?: boolean;
  ready?: boolean;
  act(): Promise<void> | void;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const close = () => manager.open(undefined);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      await act();
      close();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <LibraryDialog
      id={id}
      title={title}
      icon={icon}
      note={note}
      onClose={close}
      actions={
        <>
          <button className="btn" type="button" onClick={close}>
            <Trans>Cancel</Trans>
          </button>
          <button
            className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
            type="submit"
            form={`${id}-form`}
            disabled={!ready || busy}
          >
            {confirm}
          </button>
        </>
      }
    >
      <form id={`${id}-form`} className="lb-form" onSubmit={(event) => void submit(event)}>
        {children}
      </form>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
    </LibraryDialog>
  );
}

function RenameLibrary({
  manager,
  location,
}: {
  manager: LibraryManagerState;
  location: Location;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(nameOf(location));
  return (
    <ChangeDialog
      manager={manager}
      id="rename"
      title={t`Rename library`}
      icon="pencil"
      note={t`Everyone who uses this library sees the new name. The folder keeps its name.`}
      confirm={t`Rename`}
      ready={name.trim() !== ""}
      act={() => manager.rename(location, name.trim())}
    >
      <label className="field-label" htmlFor="new-name">
        <Trans>Name</Trans>
      </label>
      <input
        className="input lb-full"
        id="new-name"
        data-autofocus=""
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
    </ChangeDialog>
  );
}

function ShareLibrary({ manager, location }: { manager: LibraryManagerState; location: Location }) {
  const { t } = useLingui();
  const labels = useShareLabels();
  const [share, setShare] = useState(location.policy?.share ?? "never");
  const name = nameOf(location);
  return (
    <ChangeDialog
      manager={manager}
      id="share"
      title={t`Share ${name}`}
      icon="share"
      note={t`This says who it is meant for. It does not lock the folder: whoever can open the folder can read it.`}
      confirm={t`Save`}
      act={() => manager.setShare(location, share, labels[share].toLocaleLowerCase())}
    >
      <div className="choices" role="radiogroup" aria-label={t`Shared with`}>
        {SHARES.map((value) => (
          <label className="choice" key={value}>
            <input
              type="radio"
              name="share"
              value={value}
              checked={share === value}
              data-autofocus={share === value ? "" : undefined}
              onChange={() => setShare(value)}
            />
            <span>{labels[value]}</span>
          </label>
        ))}
      </div>
    </ChangeDialog>
  );
}

function RemoveLibrary({
  manager,
  location,
}: {
  manager: LibraryManagerState;
  location: Location;
}) {
  const { t } = useLingui();
  const uses = useRequest("library.uses", { libraryId: location.id });
  const name = nameOf(location);
  const { claims, manuscripts } = uses.data ?? { claims: 0, manuscripts: 0 };
  const what = [
    claims > 0 && t`${plural(claims, { one: "# claim", other: "# claims" })}`,
    manuscripts > 0 && t`${plural(manuscripts, { one: "# manuscript", other: "# manuscripts" })}`,
  ]
    .filter((part) => part !== false)
    .join(t` and `);
  return (
    <ChangeDialog
      manager={manager}
      id="remove-lib"
      title={t`Remove ${name} from this project?`}
      icon="x"
      note={t`The library and its folder stay as they are. Other projects keep using it.`}
      confirm={t`Remove`}
      danger
      act={() => manager.remove(location)}
    >
      {what !== "" && (
        <p className="lb-warn">
          <Icon name="alert" />
          <span>
            {t`${plural(claims + manuscripts, { one: `${what} of this project cites its references.`, other: `${what} of this project cite its references.` })}`}{" "}
            <Trans>They stay, but their sources cannot be opened until you add it again.</Trans>
          </span>
        </p>
      )}
    </ChangeDialog>
  );
}

function NewLibrary({ manager }: { manager: LibraryManagerState }) {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const [root, setRoot] = useState<string>();
  return (
    <ChangeDialog
      manager={manager}
      id="new-library"
      title={t`New library`}
      icon="plus"
      confirm={t`Create`}
      ready={name.trim() !== ""}
      act={() => manager.create(name.trim(), root)}
    >
      <div className="lb-field">
        <label htmlFor="nl-name">
          <Trans>Name</Trans>
        </label>
        <input
          className="input"
          id="nl-name"
          data-autofocus=""
          placeholder={t`For example: thesis`}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="lb-field">
        <span>
          <Trans>Folder</Trans>
        </span>
        <FolderField
          id="nl-folder"
          value={root ?? ""}
          empty={t`The folder of your libraries`}
          button={t`Change…`}
          onChange={(folder) => setRoot(folder === "" ? undefined : folder)}
        />
      </div>
    </ChangeDialog>
  );
}

/** Add an existing library, or find again the folder of one whose folder is gone. The folder is looked into before. */
function ExistingLibrary({
  manager,
  finding,
}: {
  manager: LibraryManagerState;
  finding?: Location;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [root, setRoot] = useState("");
  const [found, setFound] = useState<Methods["library.inspect"]["result"]>();
  const [error, setError] = useState<string>();
  const look = async (chosen: string) => {
    setRoot(chosen);
    setFound(undefined);
    setError(undefined);
    if (chosen === "") return;
    try {
      setFound(await bridge.request("library.inspect", { root: chosen }));
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  const name = found?.name ?? found?.id ?? "";
  const wanted = finding === undefined ? "" : nameOf(finding);
  const other = finding !== undefined && found?.library === true && found.id !== finding.id;
  const good = found?.library === true && !other;
  const count = found?.sourceCount ?? 0;
  return (
    <ChangeDialog
      manager={manager}
      id="add-folder"
      title={finding === undefined ? t`Add an existing library` : t`Find the folder of ${wanted}`}
      icon="folder-open"
      note={t`Choose the folder that holds the library.`}
      confirm={finding === undefined ? t`Add` : t`Use this folder`}
      ready={good}
      act={() => manager.add(root, finding)}
    >
      <FolderField
        id="folder"
        value={root}
        empty={t`No folder chosen`}
        autofocus
        onChange={(folder) => void look(folder)}
      />
      {good ? (
        <p className="st is-on" id="folder-ok" role="status">
          <Icon name="check-circle" />
          {finding === undefined
            ? t`${name}, ${plural(count, { one: "# reference.", other: "# references." })}`
            : t`This is ${name}, with ${plural(count, { one: "# reference.", other: "# references." })}`}
        </p>
      ) : (
        (found !== undefined || error !== undefined) && (
          <p className="lb-warn" id="folder-bad" role="alert">
            <Icon name="alert" />
            <span>
              {other ? (
                t`This is ${name}, not ${wanted}.`
              ) : found === undefined ? (
                error
              ) : found.pdfs ? (
                <Trans>
                  This folder has PDFs but no library. To bring them in,{" "}
                  <a
                    href={HREF.import}
                    onClick={(event) => {
                      event.preventDefault();
                      goImport(root);
                    }}
                  >
                    import the folder
                  </a>
                  .
                </Trans>
              ) : (
                t`This folder has no library.`
              )}
            </span>
          </p>
        )
      )}
    </ChangeDialog>
  );
}
