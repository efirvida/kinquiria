import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, useEffect, useState } from "react";
import { Ask } from "../../../ui/Ask";
import { Choice } from "../../../ui/Choice";
import { Icon } from "../../../ui/Icon";
import { MenuButton, type MenuRow } from "../../../ui/Menu";
import { formatBytes } from "../../../ui/paths";
import type { HostApi } from "../../types";
import { NOW, type VersionRow, type Versions } from "./useVersions";

/** What is asked about a version: a name for the text of now or for one of the list, going back to one, or the space of all. */
export type VersionAsk =
  | { readonly kind: "name"; readonly row?: VersionRow }
  | { readonly kind: "back"; readonly row: VersionRow }
  | { readonly kind: "space" };

/** The Versions tab of the dock (ADR-0086, manuscript-history.html). */
export function VersionsPanel({
  versions,
  onAsk,
}: {
  versions: Versions;
  onAsk(ask: VersionAsk): void;
}) {
  const { t } = useLingui();
  const { days, onlyNamed, compared, problem, notKept } = versions;
  const trouble =
    problem ??
    (notKept === undefined
      ? undefined
      : t`The last save has no version: the folder of the project could not be written (${notKept}).`);
  const alert = trouble !== undefined && (
    <div className="notice is-error" role="alert">
      <Icon name="alert" />
      <p>{trouble}</p>
    </div>
  );
  if (!versions.loaded) return alert || null;
  if (versions.empty)
    return (
      <>
        {alert}
        <p className="fx-empty">
          <Trans>
            Each time you save, the text of that moment is kept here. You can compare it and go back
            to it.
          </Trans>
        </p>
      </>
    );
  const rowsOf = (row: VersionRow): readonly MenuRow[] => [
    { label: t`What changed since then`, run: () => versions.pick(row) },
    { label: t`Open it beside the text`, run: () => versions.open(row, true) },
    { label: t`Open it in another tab`, run: () => versions.open(row) },
    {
      label: row.named ? t`Change its name…` : t`Give it a name…`,
      icon: "pencil",
      run: () => onAsk({ kind: "name", row }),
    },
    "-",
    { label: t`Go back to it…`, run: () => onAsk({ kind: "back", row }) },
    ...(row.own ? [{ label: t`Remove the name`, run: () => void versions.unname(row.id) }] : []),
  ];
  const current = compared?.row.id ?? NOW;
  return (
    <>
      {alert}
      <div className="hs-head">
        <button className="btn btn-sm" type="button" onClick={() => onAsk({ kind: "name" })}>
          <Icon name="plus" />
          <Trans>Name this version…</Trans>
        </button>
        <span className="grow" />
        <MenuButton
          className="btn btn-sm btn-ghost"
          label={t`Which versions`}
          rows={() => [
            {
              label: t`Show all`,
              radio: true,
              checked: !onlyNamed,
              run: () => versions.setOnlyNamed(false),
            },
            {
              label: t`With a name`,
              radio: true,
              checked: onlyNamed,
              run: () => versions.setOnlyNamed(true),
            },
            "-",
            { label: t`Space they use…`, run: () => onAsk({ kind: "space" }) },
          ]}
        >
          {onlyNamed ? <Trans>With a name</Trans> : <Trans>Show all</Trans>}
          <Icon name="chevron-down" size="sm" />
        </MenuButton>
      </div>
      {days.map((day) => (
        <Fragment key={day.name}>
          <h3 className="hs-day">{day.name}</h3>
          <ul className="hs-list" aria-label={day.name}>
            {day.rows.map((row) => (
              <li className="hs-row" key={row.id} aria-current={row.id === current}>
                <button type="button" onClick={() => versions.pick(row)}>
                  <span className="t">
                    {row.named && <Icon name="bookmark" size="sm" />}
                    {row.title}
                  </span>
                  <span className="meta">{row.meta}</span>
                </button>
                {row.id !== NOW && (
                  <MenuButton
                    className="btn btn-sm btn-ghost btn-icon"
                    label={t`More for ${row.title}`}
                    name={t`More for ${row.title}`}
                    title={t`More`}
                    rows={() => rowsOf(row)}
                  >
                    <Icon name="more" />
                  </MenuButton>
                )}
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
      <p className="meta hs-foot">
        <Trans>
          Every save is kept; those within ten minutes are one version. After a day, one for each
          hour; after a week, one for each day. Those with a name stay.
        </Trans>
      </p>
    </>
  );
}

/** The windows of the versions, over the text. */
export function VersionDialog({
  ask,
  versions,
  host,
  path,
  onClose,
  say,
}: {
  ask: VersionAsk;
  versions: Versions;
  host: HostApi;
  path: string;
  onClose(): void;
  say(what: string): void;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(ask.kind === "name" && ask.row?.own ? ask.row.title : "");
  const [covers, setCovers] = useState<Methods["history.covers"]["result"]>();
  const [space, setSpace] = useState<Methods["history.space"]["result"]>();
  const [removeOld, setRemoveOld] = useState(false);
  const [busy, setBusy] = useState(false);
  const ofNow = ask.kind === "name" && ask.row === undefined;
  useEffect(() => {
    // What it says of the files is a help: without it the window works the same.
    if (ofNow) void host.request("history.covers", { path }).then(setCovers, () => undefined);
    if (ask.kind === "space")
      void host.request("history.space", {}).then(setSpace, () => undefined);
  }, [ask.kind, ofNow, host, path]);
  const run = (work: Promise<boolean>, said: string) => {
    setBusy(true);
    void work.then((done) => {
      if (done) say(said);
      onClose();
    });
  };

  if (ask.kind === "back") {
    const { row } = ask;
    return (
      <Ask
        title={t`Go back to “${row.title}”?`}
        note={
          <Trans>
            The text becomes what it was then. The text of now stays in the list as one more
            version, so you can return to it.
          </Trans>
        }
        onCancel={onClose}
        actions={[
          { label: t`Cancel`, run: onClose },
          {
            label: t`Go back`,
            look: "primary",
            focus: true,
            busy,
            run: () => run(versions.goBack(row.id), t`The text is what it was then`),
          },
        ]}
      />
    );
  }
  if (ask.kind === "space") {
    const old = space?.old.versions ?? 0;
    return (
      <Ask
        title={t`Space the versions use`}
        wide
        note={
          space &&
          t`${plural(space.versions, { one: "# version", other: "# versions" })} of ${plural(space.files, { one: "# file", other: "# files" })} take ${formatBytes(space.bytes)} in this project.`
        }
        onCancel={onClose}
        actions={[
          { label: t`Close`, run: onClose, focus: true },
          {
            label: t`Remove`,
            look: "danger",
            busy: busy || !removeOld,
            run: () =>
              run(
                host.request("history.clear", {}).then(
                  () => true,
                  () => false,
                ),
                t`The old versions are gone`,
              ),
          },
        ]}
      >
        <div className="choices">
          <Choice
            checked={removeOld}
            disabled={old === 0}
            onChange={setRemoveOld}
            label={<Trans>Remove those without a name older than 30 days</Trans>}
          >
            {space === undefined
              ? ""
              : old === 0
                ? t`There are none.`
                : t`${plural(old, { one: "# version", other: "# versions" })}, ${formatBytes(space.old.bytes)}. The ${space.named} with a name stay.`}
          </Choice>
        </div>
      </Ask>
    );
  }
  const typed = name.trim();
  const save = () =>
    typed !== "" && run(versions.name(typed, ask.row?.id), t`This version has a name now`);
  // A script or a note is its own text and no more.
  const alone =
    covers === undefined
      ? !/\.(tex|md)$/i.test(path)
      : covers.texts <= 1 && covers.bibliographies + covers.figures === 0;
  const parts = covers && [
    plural(covers.texts, { one: "# text file", other: "# text files" }),
    ...(covers.bibliographies > 0
      ? [plural(covers.bibliographies, { one: "the bibliography", other: "# bibliographies" })]
      : []),
    ...(covers.figures > 0
      ? [plural(covers.figures, { one: "# figure", other: "# figures" })]
      : []),
  ];
  const all = parts && new Intl.ListFormat(document.documentElement.lang || "en").format(parts);
  return (
    <Ask
      title={t`Name this version`}
      wide
      note={
        !ofNow
          ? t`It is never thinned out.`
          : alone
            ? t`It keeps this text as it is now. It is never thinned out.`
            : all === undefined
              ? t`It keeps the whole manuscript as it is now. It is never thinned out.`
              : t`It keeps the whole manuscript as it is now: ${all}. It is never thinned out.`
      }
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        { label: t`Save the name`, look: "primary", busy: busy || typed === "", run: save },
      ]}
    >
      <label className="field">
        <Trans>Name</Trans>
        <input
          className="input"
          value={name}
          data-autofocus=""
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
          }}
        />
      </label>
    </Ask>
  );
}
