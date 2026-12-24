import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { listOf } from "../../i18n/list";
import { size } from "../environments/format";
import { Block, Say, SetDialog } from "./page";
import { useWork } from "./useWork";

/**
 * What the application takes on this computer, and the way to give back what it can download again (settings-about.html).
 * `installed` changes when a tool comes or goes.
 */
export function Disk({ installed }: { installed: unknown }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { data, reload } = useRequest("disk.status", {});
  const [asking, setAsking] = useState(false);
  const { busy, problem, run } = useWork();
  useEvent("environments.changed", reload);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a tool that came or went changes what is taken
  useEffect(reload, [installed]);
  if (data === undefined) return null;
  const kept = data.downloads.filter(({ bytes }) => bytes > 0);
  const freed = kept.reduce((total, { bytes }) => total + bytes, 0);
  const used = data.environments + data.tools + freed;
  // Nothing was installed yet.
  if (used === 0) return null;
  const [all, environments, tools, downloads] = [used, data.environments, data.tools, freed].map(
    size,
  );
  const parts = [
    { id: "environments", name: t`Environments`, bytes: data.environments },
    { id: "tools", name: t`Tools`, bytes: data.tools },
    { id: "downloads", name: t`Downloads kept`, bytes: freed },
  ];
  const files = listOf(
    kept.map(({ what, bytes }) => {
      const each = size(bytes);
      return what === "packages"
        ? t`${each} of packages for environments`
        : t`${each} of LaTeX packages`;
    }),
  );
  const clean = async () => {
    if (await run(() => bridge.request("disk.clean", { consent: true }))) setAsking(false);
    reload();
  };
  return (
    <Block id="disk" title={t`Disk`}>
      <div className="card disk-card">
        <div className="disk-top">
          <p className="grow">
            <span className="row-title">
              <Trans>{all} used by the application</Trans>
            </span>
          </p>
          {freed > 0 && (
            <button className="btn btn-sm" type="button" onClick={() => setAsking(true)}>
              <Trans>Clean up {downloads}…</Trans>
            </button>
          )}
        </div>
        <div
          className="diskbar"
          role="img"
          aria-label={t`Environments ${environments}, tools ${tools}, downloads kept ${downloads}`}
        >
          {parts.map(({ id, bytes }) => (
            <span key={id} style={{ width: `${(100 * bytes) / used}%` }} />
          ))}
        </div>
        <div className="disk-legend">
          {parts.map(({ id, name, bytes }) => (
            <span key={id}>
              <i />
              {name} <b>{size(bytes)}</b>
            </span>
          ))}
        </div>
        {data.ownPixi && (
          <p className="meta">
            <Trans>
              The pixi of this computer keeps its own downloads in another folder. They are not
              counted here.
            </Trans>
          </p>
        )}
      </div>
      {asking && (
        <SetDialog
          id="dlg-clean"
          title={<Trans>Clean up {downloads}?</Trans>}
          onClose={() => setAsking(false)}
        >
          <p className="dlg-text">
            <Trans>
              The files kept from earlier downloads are deleted: {files}. Environments, tools and
              your projects are not touched. What is needed again is downloaded again, and for that
              you need a network.
            </Trans>
          </p>
          <Say bad>{problem}</Say>
          <div className="dialog-actions">
            <button className="btn" type="button" onClick={() => setAsking(false)}>
              <Trans>Cancel</Trans>
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy || freed === 0}
              onClick={() => void clean()}
            >
              <Trans>Clean up</Trans>
            </button>
          </div>
        </SetDialog>
      )}
    </Block>
  );
}
