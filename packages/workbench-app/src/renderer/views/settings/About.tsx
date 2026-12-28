import { Trans, useLingui } from "@lingui/react/macro";
import { useRequest } from "../../bridge/bridge";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../../product";
import { HREF } from "../../route";
import { SetupItem } from "../../setup/SetupItem";
import type { Readiness, SetupId } from "../../setup/setup-items";
import { useSetup } from "../../setup/useSetup";
import { size } from "../../ui/file-size";
import { Disk } from "./Disk";
import { Advanced, Block, More, PageHead, Say, Subject } from "./page";

interface Tool {
  readonly id: SetupId;
  readonly name: string;
  readonly what: string;
  /** In More tools, where what the tool is for has to be said to who does not have it. */
  readonly offer: string;
  readonly licence: string;
  readonly source: string;
}

function useTools(): readonly Tool[] {
  const { t } = useLingui();
  return [
    {
      id: "ltex",
      name: "LTeX+",
      what: t`Grammar and spelling`,
      offer: t`Grammar and spelling`,
      licence: "MPL-2.0",
      source: "github.com",
    },
    {
      id: "pixi",
      name: "pixi",
      what: t`Environments of notebooks and scripts`,
      offer: t`Environments of notebooks and scripts`,
      licence: "BSD-3-Clause",
      source: "github.com",
    },
    {
      id: "tectonic",
      name: "Tectonic",
      what: t`Makes PDFs`,
      offer: t`Makes PDFs, for a computer without LaTeX`,
      licence: "MIT",
      source: "github.com",
    },
    {
      id: "word",
      name: "Pandoc",
      what: t`Makes Word documents`,
      offer: t`Makes Word documents from a manuscript`,
      licence: "GPL-2.0",
      source: "github.com",
    },
    {
      id: "lean",
      name: "Lean",
      what: t`Checks derivations`,
      offer: t`Checks a derivation step by step`,
      licence: "Apache-2.0",
      source: "github.com",
    },
    {
      id: "meaning",
      name: t`Search model`,
      what: t`Search by meaning`,
      offer: t`Search by meaning`,
      licence: "MIT",
      source: "huggingface.co",
    },
  ];
}

/** What the application keeps of its own, never a copy of the person's. */
const kept = (id: SetupId, on: Readiness): { here: boolean; version?: string | undefined } => {
  switch (id) {
    case "ltex":
      return { here: on.grammar.installed, version: on.grammar.version };
    case "pixi":
      return { here: on.pixi.found && on.pixi.managed === true, version: on.pixi.version };
    case "tectonic":
      return { here: on.tex.found && on.tex.managed === true, version: on.tex.version };
    case "word":
      return { here: on.word.installed, version: on.word.version };
    case "lean":
      return { here: on.lean.installed, version: on.lean.version };
    case "meaning":
      return { here: on.model.installed };
  }
};
/** Of the search model that is here, or of the one that is offered first. */
const modelBytes = ({ model }: Readiness): number | undefined =>
  (model.choices.find(({ id }) => model.installed && id === model.name) ?? model.choices[0])?.bytes;
const bytesOf = (id: SetupId, on: Readiness): number | undefined =>
  id === "meaning"
    ? modelBytes(on)
    : id === "pixi"
      ? on.pixi.release?.bytes
      : id === "tectonic"
        ? on.tex.release?.bytes
        : id === "word"
          ? on.word.release?.bytes
          : id === "lean"
            ? on.lean.release?.bytes
            : on.grammar.release?.bytes;

/** Settings › About (settings-about.html). */
export function About() {
  const { t } = useLingui();
  const setup = useSetup();
  const ltex = useRequest("manuscript.ltex.status", {});
  const latex = useRequest("manuscript.toolchain", {});
  const tools = useTools();
  const on = setup.found.data;
  const mine = on === undefined ? [] : tools.filter(({ id }) => kept(id, on).here);
  // A copy of the person's own is used as it is: the application does not offer another.
  const offered =
    on === undefined
      ? []
      : tools.filter(
          ({ id }) =>
            !kept(id, on).here &&
            !(id === "pixi" && on.pixi.found) &&
            !(id === "tectonic" && on.tex.found),
        );
  const disk = (id: SetupId): number | undefined =>
    id === "ltex"
      ? ltex.data?.diskBytes
      : id === "tectonic"
        ? latex.data?.managed?.programBytes
        : id === "meaning"
          ? on && modelBytes(on)
          : id === "word"
            ? on?.word.release?.programBytes
            : id === "lean"
              ? on?.lean.release?.programBytes
              : undefined;
  return (
    <>
      <PageHead title={t`About`}>
        <Trans>
          {PRODUCT_NAME}: from first question to scientific work. Human-led. AI-assisted.
        </Trans>
      </PageHead>
      <Block id="version" title={t`Version`}>
        <ul className="rows card" aria-label={t`Version`}>
          <li>
            <div className="grow">
              <p className="row-title">
                {PRODUCT_NAME} {PRODUCT_VERSION}
              </p>
            </div>
          </li>
        </ul>
      </Block>
      {on !== undefined && mine.length > 0 && (
        <Block
          id="tools"
          title={t`Installed tools`}
          note={
            <Trans>
              The application keeps its own copies. Packages of a notebook are in its{" "}
              <a href={HREF["settings-notebooks"]}>environment</a>.
            </Trans>
          }
        >
          <ul className="rows card" aria-label={t`Installed tools`}>
            {mine.map(({ id, name, what }) => {
              const { version } = kept(id, on);
              const bytes = disk(id);
              return (
                <li key={id}>
                  <div className="grow">
                    <p className="row-title">
                      {name} {version !== undefined && <span className="meta">{version}</span>}
                    </p>
                    <p className="meta">
                      {what}
                      {bytes !== undefined && ` · ${size(bytes)}`}
                    </p>
                    <Say bad>{setup.refused[id]}</Say>
                  </div>
                  <div className="acts">
                    <More
                      name={name}
                      rows={() => [
                        { label: t`Remove`, icon: "trash", run: () => setup.remove(id) },
                      ]}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Block>
      )}
      <Disk installed={on} />
      <Advanced page="about" hint={t`More tools, licences`}>
        {on !== undefined && offered.length > 0 && (
          <Subject id="more-tools" label={t`More tools`} hint={t`${offered.length} not installed`}>
            <ul className="rows card" aria-label={t`More tools`}>
              {offered.map(({ id, name, offer }) => {
                const bytes = bytesOf(id, on);
                const about = bytes === undefined ? undefined : size(bytes);
                return (
                  <SetupItem
                    key={id}
                    id={id}
                    title={name}
                    install={about === undefined ? offer : t`${offer} · about ${about}`}
                    on={on}
                    setup={setup}
                  />
                );
              })}
            </ul>
          </Subject>
        )}
        <Subject id="licences" label={t`Licences`}>
          <div className="tbl">
            <table className="table is-wrap" aria-label={t`Licences of the tools`}>
              <colgroup>
                <col />
                <col style={{ width: "150px" }} />
                <col style={{ width: "190px" }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">
                    <Trans>Tool</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Licence</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Source</Trans>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tools.map(({ id, name, licence, source }) => (
                  <tr key={id}>
                    <td>{name}</td>
                    <td>{licence}</td>
                    <td>{source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="meta">
            <Trans>
              Tools with a GPL licence are separate programs. They are not part of the application.
            </Trans>
          </p>
        </Subject>
      </Advanced>
    </>
  );
}
