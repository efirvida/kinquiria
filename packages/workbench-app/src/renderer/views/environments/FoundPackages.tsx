// biome-ignore-all lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
import { useId, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";

export interface Found {
  readonly packages: readonly { name: string; version: string; summary?: string }[];
  /** The manifest's last dependency line, which the diff shows above the line to be added. */
  readonly lastDependency?: string;
}

/**
 * What conda-forge has for the search, under the installed list (environments-add.html): a table with an Add
 * button per row, and the confirmation of the one pressed. Nothing is downloaded until the person confirms;
 * pixi then adds the package, solves the environment again and writes a new `pixi.lock`.
 */
export function FoundPackages({
  environment,
  found,
  onAdded,
}: {
  environment: string;
  found: Found;
  onAdded(): void;
}) {
  const bridge = useBridge();
  const status = useRequest("environments.status", {});
  // What pixi prints while it works.
  useEvent("environments.changed", () => status.reload());
  const id = useId();
  const [adding, setAdding] = useState<string>();
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const open = found.packages.find((pkg) => pkg.name === adding);
  const last = status.data?.creating?.lines.at(-1);

  const add = async (name: string) => {
    setWorking(true);
    setFailure(undefined);
    try {
      // `name=*`: pixi writes `name = "*"` and the solver chooses the version that fits.
      await bridge.request("environments.add", { name: environment, packages: [`${name}=*`] });
      setAdding(undefined);
      onAdded();
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setWorking(false);
    }
  };

  return (
    <section className="pkg-found" aria-label="On conda-forge">
      <h2 className="section-label">
        On conda-forge <span className="count">{found.packages.length}</span>
      </h2>
      <div className="tbl">
        <table className="table" aria-label="Packages on conda-forge">
          <colgroup>
            <col />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Latest</th>
              <th scope="col">Summary</th>
              <th scope="col" className="r">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {found.packages.map((pkg) => (
              <tr key={pkg.name}>
                <td className="cell-title">{pkg.name}</td>
                <td className="mono">{pkg.version}</td>
                <td className="trunc">{pkg.summary}</td>
                <td className="r">
                  <button
                    className="btn btn-sm"
                    type="button"
                    aria-label={`Add ${pkg.name} to ${environment}`}
                    {...(open?.name === pkg.name ? { "aria-expanded": true } : {})}
                    disabled={working}
                    onClick={() => {
                      setFailure(undefined);
                      setAdding(pkg.name);
                    }}
                  >
                    <Icon name="plus" />
                    Add
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open !== undefined && (
        <section className="dialog is-inline" role="group" aria-labelledby={`${id}-title`}>
          <div className="dialog-head">
            <Icon name="box" size="lg" />
            <div>
              <h3 className="dialog-title" id={`${id}-title`}>
                Add {open.name} to {environment}?
              </h3>
              <p className="dialog-note">
                pixi chooses the version that fits the environment. Nothing is downloaded until you
                confirm.
              </p>
            </div>
          </div>
          <div className="proposal-where">pixi.toml · dependencies</div>
          <div className="diff">
            {found.lastDependency !== undefined && (
              <span className="ctx">
                <span className="gutter"> </span>
                {found.lastDependency}
              </span>
            )}
            {found.lastDependency !== undefined && "\n"}
            <span className="gutter gutter-add">+</span>
            <ins className="tc tc-add">{`${open.name} = "*"`}</ins>
          </div>
          <dl className="sizes">
            <div>
              <dt>Download</dt>
              <dd
                className="tnum"
                title={unavailableBecause(
                  "the size is known only after pixi solves the environment",
                )}
              >
                Not estimated
              </dd>
            </div>
            <div>
              <dt>On disk</dt>
              <dd
                className="tnum"
                title={unavailableBecause(
                  "the size is known only after pixi solves the environment",
                )}
              >
                Not estimated
              </dd>
            </div>
          </dl>
          <p className="meta">
            Adding re-solves the environment and writes a new <code>pixi.lock</code>. Runs that used
            the old digest keep it.
          </p>
          <p className="meta" role={failure === undefined ? "status" : "alert"}>
            {failure ?? (working ? `Installing${last === undefined ? "…" : `: ${last}`}` : "")}
          </p>
          <div className="dialog-actions">
            <button
              className="btn"
              type="button"
              disabled={working}
              onClick={() => setAdding(undefined)}
            >
              Cancel
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={working}
              onClick={() => void add(open.name)}
            >
              <Icon name="download" />
              Add package
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
