import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { PRODUCT_NAME } from "../../product";
import { Failure } from "../../ui/Failure";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { ChangeDialog } from "./ChangeDialog";
import { FolderField } from "./FolderField";
import { type Location, nameOf } from "./types";
import type { LibraryManagerState } from "./useLibraryManager";

type Articles = Methods["library.file.make"]["params"]["articles"];

/** A whole library in one file, for another person who uses the application (ADR-0112 decision 6). */
export function ExportLibrary({
  manager,
  location,
}: {
  manager: LibraryManagerState;
  location: Location;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const holds = useRequest("library.file.read", { libraryId: location.id });
  const [articles, setArticles] = useState<Articles>("none");
  const [chosen, setChosen] = useState<string>();
  const folder = chosen ?? holds.data?.folder ?? "";
  const name = nameOf(location);
  const { open, all, deleted } = holds.data ?? {
    open: { count: 0, bytes: 0 },
    all: { count: 0, bytes: 0 },
    deleted: 0,
  };
  const theirs = all.count - open.count;
  const [openSize, allSize] = [size(open.bytes), size(all.bytes)];
  const ways: { value: Articles; label: string; note: string }[] = [
    {
      value: "none",
      label: t`None`,
      note: t`Only the references. Each person finds their own copies.`,
    },
  ];
  if (open.count > 0)
    ways.push({
      value: "open",
      label: t`${plural(open.count, { one: "The one that anybody can read", other: "The # that anybody can read" })}`,
      note: t`${openSize}. Look at the licence of each before you share it.`,
    });
  if (theirs > 0)
    ways.push({
      value: "all",
      label: t`All ${all.count}`,
      note: t`${allSize}. ${plural(theirs, { one: "# of them belongs to who published it: share it", other: "# of them belong to who published them: share them" })} only with who may have them.`,
    });
  return (
    <ChangeDialog
      manager={manager}
      id="export-lib"
      title={t`Export ${name}`}
      icon="file-down"
      note={t`One file that another person opens in ${PRODUCT_NAME} as a library: its references with their history, themes and keywords. For another program, export a list from References.`}
      confirm={t`Export`}
      doing={t`Exporting…`}
      ready={holds.data !== undefined && folder !== ""}
      act={() => manager.exportTo(location, folder, articles)}
      onStop={() => void bridge.request("library.file.stop", {})}
    >
      <div className="lb-field">
        <span id="articles-l">
          <Trans>Articles</Trans>
        </span>
        <div className="choices" role="radiogroup" aria-labelledby="articles-l">
          {ways.map(({ value, label, note }) => (
            <label className="choice" key={value}>
              <input
                type="radio"
                name="articles"
                value={value}
                checked={articles === value}
                data-autofocus={value === "none" ? "" : undefined}
                onChange={() => setArticles(value)}
              />
              <span>
                <b>{label}</b>
                <span className="meta">{note}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="lb-field">
        <span>
          <Trans>Keep it in</Trans>
        </span>
        <FolderField
          key={holds.data?.folder}
          id="export-folder"
          value={folder}
          empty={t`No folder chosen`}
          button={t`Change…`}
          onChange={setChosen}
        />
      </div>
      <p className="meta">
        {deleted === 0
          ? t`Also goes: who made each change. Stays here: your notes, your claims and the names of your folders.`
          : t`Also goes: who made each change, and ${plural(deleted, { one: "the reference that was deleted", other: "the # references that were deleted" })}. Stays here: your notes, your claims and the names of your folders.`}
      </p>
      {holds.error !== undefined && <Failure>{holds.error}</Failure>}
    </ChangeDialog>
  );
}

/** Opens the file that somebody gave as a library of this person. What it says it is, is shown before. */
export function OpenExported({ manager }: { manager: LibraryManagerState }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [file, setFile] = useState("");
  const [found, setFound] = useState<Methods["library.file.look"]["result"]>();
  const [error, setError] = useState<string>();
  const look = async (chosen: string) => {
    setFile(chosen);
    setFound(undefined);
    setError(undefined);
    if (chosen === "") return;
    try {
      setFound(await bridge.request("library.file.look", { file: chosen }));
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  const { name = "", references = 0, articles = 0 } = found ?? {};
  const has = t`${plural(references, { one: "# reference", other: "# references" })}`;
  return (
    <ChangeDialog
      manager={manager}
      id="open-lib"
      title={t`Open an exported library`}
      icon="file-down"
      note={t`Choose the .kqlibrary file that somebody gave you. It becomes a library of yours: what you change is not changed in theirs.`}
      confirm={t`Open`}
      doing={t`Opening…`}
      ready={found !== undefined}
      act={() => manager.openFile(file)}
      onStop={() => void bridge.request("library.file.stop", {})}
    >
      <FolderField
        id="lib-file"
        dialog="dialog.chooseLibrary"
        name={t`File`}
        value={file}
        empty={t`No file chosen`}
        button={t`Choose file…`}
        autofocus
        onChange={(chosen) => void look(chosen)}
      />
      {found !== undefined && (
        <p className="st is-on" id="file-ok" role="status">
          <Icon name="check-circle" />
          {articles === 0
            ? t`${name}, ${has}.`
            : t`${name}, ${has} and ${plural(articles, { one: "# article", other: "# articles" })}.`}
        </p>
      )}
      {error !== undefined && (
        <p className="lb-warn" id="file-bad" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </p>
      )}
      {found?.known === true && (
        <p className="meta">
          <Trans>
            You have this library already. Yours stays as it is, and this one is added beside it.
          </Trans>
        </p>
      )}
    </ChangeDialog>
  );
}
