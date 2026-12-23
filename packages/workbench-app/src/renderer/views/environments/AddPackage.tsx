// biome-ignore-all lint/a11y/useSemanticElements: the mockup draws the question as a section with role="group"
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import type { Found } from "./usePackageSearch";

/**
 * The packages that are not installed, under the installed ones (environments.html#add): each with *Add…*, which asks, and the line of the
 * one that is being added. Nothing is downloaded until the person agrees; pixi then chooses the versions again.
 */
export function AddPackage({
  environment,
  found,
  wanted,
  onAdded,
}: {
  environment: string;
  found: Found;
  /** The package another view asked for: its question is open when it is found. */
  wanted: string | undefined;
  onAdded(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const status = useRequest("environments.status", {});
  const id = useId();
  const [asked, setAsked] = useState<string | undefined>(wanted);
  const [adding, setAdding] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const open = found.packages.find((pkg) => pkg.name === asked);
  const busy = adding !== undefined || status.data?.creating !== undefined;

  const add = async (name: string) => {
    setAsked(undefined);
    setAdding(name);
    setFailure(undefined);
    try {
      // `name=*`: pixi writes `name = "*"` and the solver chooses the version that fits.
      await bridge.request("environments.add", { name: environment, packages: [`${name}=*`] });
      onAdded();
    } catch (error) {
      const words = messageOf(error);
      if (!/cancelled/i.test(words)) setFailure(words);
    } finally {
      setAdding(undefined);
    }
  };

  return (
    <section className="pkg-found" aria-label={t`Not installed`}>
      <h2 className="section-label">
        <Trans>Not installed</Trans> <span className="count">{found.packages.length}</span>
      </h2>
      <div className="tbl">
        <table className="table found-table" aria-label={t`Packages you can add`}>
          <colgroup>
            <col />
            <col />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <Trans>Name</Trans>
              </th>
              <th scope="col">
                <Trans>Version</Trans>
              </th>
              <th scope="col">
                <Trans>What it does</Trans>
              </th>
              <th scope="col">
                <Trans>From</Trans>
              </th>
              <th scope="col">
                <span className="sr-only">
                  <Trans>Add</Trans>
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {found.packages.map((pkg) => (
              <tr key={pkg.name}>
                <td className="cell-title">{pkg.name}</td>
                <td className="mono">{pkg.version}</td>
                <td className="trunc" title={pkg.summary}>
                  {pkg.summary}
                </td>
                <td>conda-forge</td>
                <td className="r">
                  <button
                    className="btn btn-sm"
                    type="button"
                    aria-label={t`Add ${pkg.name}`}
                    disabled={busy}
                    onClick={() => {
                      setFailure(undefined);
                      setAsked(pkg.name);
                    }}
                  >
                    <Trans>Add…</Trans>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open !== undefined && (
        <section className="dialog is-inline" role="group" aria-labelledby={`${id}-title`}>
          <h3 className="dialog-title" id={`${id}-title`}>
            <Trans>
              Add {open.name} to {environment}?
            </Trans>
          </h3>
          <p className="dialog-note">
            <Trans>
              The version that fits the other packages is chosen. Runs you already made keep the
              record of the versions they used.
            </Trans>
          </p>
          <div className="dialog-actions">
            <button className="btn" type="button" onClick={() => setAsked(undefined)}>
              <Trans>Cancel</Trans>
            </button>
            <button
              key={open.name}
              className="btn btn-primary"
              type="button"
              ref={focusNow}
              onClick={() => void add(open.name)}
            >
              <Trans>Add</Trans>
            </button>
          </div>
        </section>
      )}
      {adding !== undefined && (
        <p className="saved-line" role="status">
          <Icon name="clock" />
          <span>{t`Adding ${adding}. You can go on working.`}</span>{" "}
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => void bridge.request("environments.cancel", {}).catch(() => undefined)}
          >
            <Trans>Cancel</Trans>
          </button>
        </p>
      )}
      {failure !== undefined && (
        <div className="notice is-error" role="alert">
          <Icon name="alert" />
          <div className="conflict-body">
            <h3 className="conflict-title">
              <Trans>The package was not added</Trans>
            </h3>
            <p>{failure}</p>
          </div>
        </div>
      )}
    </section>
  );
}

const focusNow = (button: HTMLButtonElement | null) => button?.focus();
