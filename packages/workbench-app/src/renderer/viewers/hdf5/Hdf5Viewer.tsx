import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Icon } from "../../ui/Icon";
import { Opening } from "../../ui/Opening";
import { formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { TablePage } from "../shared/TablePage";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

type Tree = Methods["hdf5.tree"]["result"];
type Attributes = Methods["hdf5.attributes"]["result"];
/** What was asked of the server and what it said: the answer, or why there is none, in words. */
type Asked<T> = { readonly of: string; readonly answer?: T; readonly problem?: string };

/**
 * An HDF5 file (files-media.html #dataset, #dataset-axes): the tables it holds, and the one that is chosen, a page of
 * rows and columns at a time. The server reads the file where it is; only what is on screen comes here.
 */
export default function Hdf5Viewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const { path, revision } = document;
  // The file as it is now: a change on disk is another file to ask about.
  const file = JSON.stringify([path, revision]);
  const [tree, setTree] = useState<Asked<Tree>>();
  const [chosen, setChosen] = useState<string>();
  const [about, setAbout] = useState<Asked<Attributes>>();

  useEffect(() => {
    let current = true;
    host.request("hdf5.tree", { path }).then(
      (answer) => current && setTree({ of: file, answer }),
      (error: unknown) => current && setTree({ of: file, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, file]);

  const datasets =
    tree?.of === file
      ? (tree.answer?.entries.filter((entry) => entry.kind === "dataset") ?? [])
      : [];
  const entry = datasets.find(({ path: name }) => name === chosen) ?? datasets[0];
  const dataset = entry?.path;
  const inFile = JSON.stringify([file, dataset]);
  useEffect(() => {
    if (dataset === undefined) return;
    let current = true;
    host.request("hdf5.attributes", { path, dataset }).then(
      (answer) => current && setAbout({ of: inFile, answer }),
      (error: unknown) => current && setAbout({ of: inFile, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, dataset, inFile]);

  const bytes = formatBytes(document.read.bytes);
  const count = datasets.length;
  const size =
    tree?.of === file && tree.answer !== undefined
      ? `${t`${plural(count, { one: "# table", other: "# tables" })}`}, ${bytes}`
      : bytes;

  const notShown = ({ notShown: why, type = "" }: Attributes["attributes"][number]): string => {
    switch (why) {
      case "empty":
        return t`Holds no value`;
      case "large":
        return t`Too large to be shown`;
      case "kind":
        return t`Of a kind that cannot be shown (${type})`;
      default:
        return t`Could not be read`;
    }
  };
  const facts: (readonly [string, string])[] = [];
  if (entry !== undefined) {
    facts.push([t`Table`, entry.path]);
    if (entry.type !== undefined && /^(?:u?int|float)\d+$/.test(entry.type))
      facts.push([t`Numbers`, entry.type]);
    if (about?.of === inFile) {
      for (const attribute of about.answer?.attributes ?? [])
        facts.push([attribute.name, attribute.value ?? notShown(attribute)]);
      const more = about.answer?.more ?? 0;
      if (more > 0)
        facts.push([t`Attributes`, t`${plural(more, { one: "# more", other: "# more" })}`]);
      if (about.problem !== undefined) facts.push([t`Attributes`, about.problem]);
    }
  }
  useContribution(host, { size, facts, menu: lookMenu(host) }, JSON.stringify([size, facts]));

  if (tree?.of === file && tree.problem !== undefined)
    return (
      <div className="fx-empty">
        <h2>{t`This file cannot be shown`}</h2>
        <p>{tree.problem}</p>
      </div>
    );

  if (tree?.of !== file) return <Opening path={path} />;

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the list of tables on the div */}
      <div className="data-tree" aria-label={t`What is in the file`}>
        {datasets.map(({ path: name }) => (
          <button
            key={name}
            className="btn btn-sm btn-ghost"
            type="button"
            aria-pressed={name === dataset}
            onClick={() => setChosen(name)}
          >
            <Icon name="table" />
            {name}
          </button>
        ))}
        {tree?.of === file && tree.answer?.truncated === true && (
          <p className="meta">{t`The file holds more than is named here.`}</p>
        )}
      </div>
      <TablePage
        of={inFile}
        name={dataset}
        ask={(page) => host.request("hdf5.window", { path, dataset: dataset ?? "", ...page })}
        nothing={
          tree.answer !== undefined && dataset === undefined
            ? t`This file holds no tables.`
            : undefined
        }
      />
    </div>
  );
}
