import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { AskDialog } from "../../ui/AskDialog";
import { Fold } from "../../ui/Fold";

type Said = Methods["columns.read"]["result"]["columns"][number];
type Written = Methods["columns.save"]["params"]["columns"][number];

/** What each column of a table is, and its unit, in the words of the person (ADR-0097). */
export function Columns({ path, names }: { path: string; names: readonly string[] }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [asking, setAsking] = useState(false);
  const read = useRequest("columns.read", { path });
  useEvent("columns.changed", (changed) => {
    if (changed.path === path) read.reload();
  });
  const here = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  if (here.length === 0) return null;
  const said = new Map(read.data?.columns.map((one) => [one.name, one]));
  const described = here.flatMap((name) => said.get(name) ?? []);
  const [count, total] = [described.length, here.length];
  return (
    <>
      <Fold
        id="fx-columns"
        label={t`Columns`}
        end={
          read.data !== undefined && (
            <span className="meta">
              {count === 0 ? t`not described` : t`${count} of ${total} described`}
            </span>
          )
        }
      >
        {read.error !== undefined && (
          <p className="notice is-error" role="alert">
            {read.error}
          </p>
        )}
        {count > 0 && (
          <dl className="fx-columns">
            {described.map(({ name, what, unit }) => (
              <div key={name}>
                <dt>
                  {name}
                  {unit !== undefined && <span className="meta">{unit}</span>}
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        )}
        <button
          className="btn btn-sm"
          type="button"
          id="describe"
          disabled={read.data === undefined}
          onClick={() => setAsking(true)}
        >
          <Trans>Describe the columns…</Trans>
        </button>
      </Fold>
      {asking && (
        <DescribeColumns
          names={here}
          said={said}
          save={(columns) => bridge.request("columns.save", { path, columns })}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

function DescribeColumns({
  names,
  said,
  save,
  onClose,
}: {
  names: readonly string[];
  said: ReadonlyMap<string, Said>;
  save(columns: Written[]): Promise<unknown>;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [written, setWritten] = useState<readonly Written[]>(() =>
    names.map((name) => ({
      name,
      what: said.get(name)?.what ?? "",
      unit: said.get(name)?.unit ?? "",
    })),
  );
  const change = (name: string, part: Partial<Written>) =>
    setWritten((all) => all.map((one) => (one.name === name ? { ...one, ...part } : one)));
  return (
    <AskDialog
      title={t`What the columns are`}
      wide
      action={t`Save`}
      act={() => save([...written])}
      onClose={onClose}
    >
      <p className="dialog-note">
        <Trans>
          The table does not change. The agent, the numbers you put in a manuscript and the package
          to deposit use what you write here.
        </Trans>
      </p>
      <table className="fx-describe">
        <thead>
          <tr>
            <th scope="col">
              <Trans>Column</Trans>
            </th>
            <th scope="col">
              <Trans>What it is</Trans>
            </th>
            <th scope="col">
              <Trans>Unit</Trans>
            </th>
          </tr>
        </thead>
        <tbody>
          {written.map(({ name, what, unit }, at) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>
                <input
                  className="input"
                  type="text"
                  maxLength={400}
                  data-autofocus={at === 0 ? "" : undefined}
                  aria-label={t`What ${name} is`}
                  value={what}
                  onChange={(event) => change(name, { what: event.target.value })}
                />
              </td>
              <td>
                <input
                  className="input"
                  type="text"
                  maxLength={40}
                  aria-label={t`Unit of ${name}`}
                  value={unit}
                  onChange={(event) => change(name, { unit: event.target.value })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </AskDialog>
  );
}
