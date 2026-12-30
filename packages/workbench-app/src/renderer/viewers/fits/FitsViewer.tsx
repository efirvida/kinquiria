import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Icon } from "../../ui/Icon";
import type { MenuRow } from "../../ui/Menu";
import { Opening } from "../../ui/Opening";
import { baseName, formatBytes } from "../../ui/paths";
import { CannotShow } from "../shared/CannotShow";
import { lookMenu } from "../shared/fileMenu";
import { TablePage } from "../shared/TablePage";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";
import { FitsPicture } from "./FitsPicture";

type Opened = Methods["fits.open"]["result"];
export type Part = Opened["parts"][number];

/** A picture of at least two axes is seen as one; a list of numbers, as a table. */
const isPicture = ({ kind, shape }: Part) => kind === "image" && shape.length > 1;
const ICONS = { image: "image", table: "table", none: "file" } as const;

/** A FITS file (files-media.html #fits, #fits-table): its parts, and the one that is chosen, a picture or a table. */
export default function FitsViewer({ document, host }: ViewerProps) {
  const { t, i18n } = useLingui();
  const { path, revision } = document;
  const file = JSON.stringify([path, revision]);
  const [open, setOpen] = useState<{ of: string; answer?: Opened; problem?: string }>();
  const [chosen, setChosen] = useState<number>();
  const [rows, setRows] = useState<{ menu: readonly MenuRow[]; key: string }>();

  useEffect(() => {
    let current = true;
    host.request("fits.open", { path }).then(
      (answer) => current && setOpen({ of: file, answer }),
      (error: unknown) => current && setOpen({ of: file, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, file]);

  const here = open?.of === file ? open : undefined;
  const parts = here?.answer?.parts ?? [];
  // The first part is often only a header: what it speaks of comes after it.
  const first = Math.max(
    0,
    parts.findIndex(({ kind }) => kind !== "none"),
  );
  const index = chosen !== undefined && chosen < parts.length ? chosen : first;
  const part = parts[index];
  const nameOf = (one: Part, at: number): string => {
    if (one.name === "") return t`Part ${at + 1}`;
    const twice = parts.some((other, n) => n !== at && other.name === one.name);
    return twice ? `${one.name}, ${one.version ?? at + 1}` : one.name;
  };
  const name = part === undefined ? "" : nameOf(part, index);

  const bytes = formatBytes(document.read.bytes);
  const written = (amount: number) => amount.toLocaleString(i18n.locale);
  const count = part?.shape[0] ?? 0;
  const long = written(count);
  const size =
    part === undefined || part.kind === "none"
      ? bytes
      : isPicture(part)
        ? `${part.shape.slice(-2).reverse().map(written).join(" × ")}, ${bytes}`
        : `${t`${plural(count, { one: "# row", other: `${long} rows` })}`}, ${bytes}`;
  const facts: (readonly [string, string])[] = [];
  if (part !== undefined) {
    if (part.type !== undefined) facts.push([t`Numbers`, part.type]);
    if (part.skyNotRead === true)
      facts.push([
        t`Place in the sky`,
        t`Its header gives it in a way that is not read here, so it is not said under the pointer.`,
      ]);
    for (const card of part.cards) facts.push([card.name, card.value]);
    const more = part.moreCards;
    if (more > 0) facts.push([t`Header`, t`${plural(more, { one: "# more", other: "# more" })}`]);
  }
  const picture = part !== undefined && isPicture(part);
  useContribution(
    host,
    { size, facts, menu: lookMenu(host, picture ? (rows?.menu ?? []) : []) },
    JSON.stringify([size, facts, picture, rows?.key]),
  );

  if (here?.problem !== undefined) return <CannotShow why={here.problem} />;
  if (here === undefined || part === undefined) return <Opening path={path} />;

  const of = JSON.stringify([file, index]);
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the list of parts on the div */}
      <div className="data-tree" aria-label={t`What is in the file`}>
        {parts.map((one, at) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: a part has no identity but its place
            key={at}
            className="btn btn-sm btn-ghost"
            type="button"
            aria-pressed={at === index}
            onClick={() => setChosen(at)}
          >
            <Icon name={ICONS[one.kind]} />
            {nameOf(one, at)}
          </button>
        ))}
        {here.answer?.more === true && (
          <p className="meta">{t`The file holds more than is named here.`}</p>
        )}
      </div>
      {picture ? (
        <FitsPicture
          key={index}
          of={of}
          name={name}
          file={baseName(path)}
          path={path}
          index={index}
          part={part}
          host={host}
          onMenu={setRows}
        />
      ) : (
        <TablePage
          of={of}
          name={part.kind === "none" ? undefined : name}
          ask={(page) => host.request("fits.window", { path, part: index, ...page })}
          nothing={
            part.kind === "none"
              ? t`This part has no numbers. What its header says is in Details.`
              : undefined
          }
        />
      )}
    </div>
  );
}
