import { Trans, useLingui } from "@lingui/react/macro";
import { lazy, Suspense, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { PRODUCT_NAME } from "../../product";
import { HREF } from "../../route";
import { SetupItem } from "../../setup/SetupItem";
import { found, type Readiness, releaseOf, type SetupId, versionOf } from "../../setup/setup-items";
import { useSetup } from "../../setup/useSetup";
import { size } from "../../ui/file-size";
import { Disk } from "./Disk";
import { Advanced, Block, More, PageHead, Say, Subject } from "./page";
import { Version } from "./Version";

/** Their texts are half a megabyte, read when a person asks for them. */
const ComponentLicences = lazy(() => import("./ComponentLicences"));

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
      id: "memory",
      name: "Engram",
      what: t`The agent remembers what you told it`,
      offer: t`The agent remembers what you told it`,
      licence: "MIT",
      source: "github.com",
    },
    {
      id: "meaning",
      name: t`Search model`,
      what: t`Search by meaning`,
      offer: t`Search by meaning`,
      // Each model has its own (`licenceOf`): none is said until it is known which one is here or offered.
      licence: "",
      source: "huggingface.co",
    },
  ];
}

/** The search model that is here, or the one that is offered first. */
const modelOf = ({ model }: Readiness) =>
  model.choices.find(({ id }) => model.installed && id === model.name) ?? model.choices[0];
const modelBytes = (on: Readiness): number | undefined => modelOf(on)?.bytes;
/** The licence of a tool; of the search model, the one of the model itself: they are not all under the same one. */
const licenceOf = ({ id, licence }: Tool, on: Readiness | undefined): string =>
  (id === "meaning" && on !== undefined ? modelOf(on)?.licence : undefined) ?? licence;
const bytesOf = (id: SetupId, on: Readiness): number | undefined =>
  id === "meaning" ? modelBytes(on) : releaseOf(id, on)?.bytes;

/** Settings › About (settings-about.html). */
export function About() {
  const { t } = useLingui();
  const setup = useSetup();
  const [reading, setReading] = useState(false);
  const ltex = useRequest("manuscript.ltex.status", {});
  const latex = useRequest("manuscript.toolchain", {});
  const tools = useTools();
  const on = setup.found.data;
  // Only its own copies are listed. One of the person's is used as it is, and the application does not offer another.
  const mine = on === undefined ? [] : tools.filter(({ id }) => found(id, on) === "ready");
  const offered = on === undefined ? [] : tools.filter(({ id }) => found(id, on) === undefined);
  const disk = (id: SetupId): number | undefined =>
    id === "ltex"
      ? ltex.data?.diskBytes
      : id === "tectonic"
        ? latex.data?.managed?.programBytes
        : id === "meaning"
          ? on && modelBytes(on)
          : on && releaseOf(id, on)?.programBytes;
  return (
    <>
      <PageHead title={t`About`}>
        <Trans>
          {PRODUCT_NAME}: from first question to scientific work. Human-led. AI-assisted.
        </Trans>
      </PageHead>
      <Version />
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
              const version = versionOf(id, on);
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
                {tools.map((tool) => {
                  const { id, name, source } = tool;
                  return (
                    <tr key={id}>
                      <td>{name}</td>
                      <td>{licenceOf(tool, on)}</td>
                      <td>{source}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="meta">
            <Trans>
              Tools with a GPL licence are separate programs. They are not part of the application.
            </Trans>
          </p>
          <div className="adv-foot">
            <button className="btn btn-sm" type="button" onClick={() => setReading(true)}>
              <Trans>Licences of the components inside…</Trans>
            </button>
          </div>
          {reading && (
            <Suspense>
              <ComponentLicences onClose={() => setReading(false)} />
            </Suspense>
          )}
        </Subject>
      </Advanced>
    </>
  );
}
