import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../../product";
import { Icon } from "../../ui/Icon";
import { Block, Say } from "./page";
import { useWork } from "./useWork";

/** The version that is running, and whether there is a newer one, asked only when the person wants to know. */
export function Version() {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const [looked, setLooked] = useState<Methods["app.versions.look"]["result"] & { at: Date }>();
  const { busy, problem, run } = useWork();
  const look = () =>
    void run(async () => {
      const found = await bridge.request("app.versions.look", { have: PRODUCT_VERSION });
      setLooked({ ...found, at: new Date() });
    });
  const newer = looked?.state === "newer" ? looked.version : undefined;
  const time = looked?.at.toLocaleTimeString(i18n.locale, { hour: "2-digit", minute: "2-digit" });
  return (
    <Block id="version" title={t`Version`}>
      <ul className="rows card" aria-label={t`Version`}>
        <li>
          <div className="grow">
            <p className="row-title">
              {newer === undefined ? (
                `${PRODUCT_NAME} ${PRODUCT_VERSION}`
              ) : (
                <Trans>
                  {PRODUCT_NAME} {newer} is out
                </Trans>
              )}
            </p>
            <p className="meta" role="status">
              {looked?.state === "latest" && (
                <Trans>There is no newer version. Checked at {time}.</Trans>
              )}
              {newer !== undefined && (
                <Trans>
                  You have {PRODUCT_VERSION}. Its page says what is new. Your projects stay as they
                  are.
                </Trans>
              )}
              {looked?.state === "unanswered" && (
                <span className="warn-line">
                  <Icon name="alert" />
                  <Trans>Could not look for updates: GitHub did not answer.</Trans>
                </span>
              )}
            </p>
            <Say bad>{problem}</Say>
          </div>
          <div className="acts">
            {newer === undefined ? (
              <button className="btn btn-sm" type="button" aria-busy={busy} onClick={look}>
                <Icon name="refresh" />
                {looked?.state === "unanswered" ? t`Try again` : t`Check for updates`}
              </button>
            ) : (
              <a
                className="btn btn-sm btn-primary"
                href={looked?.page}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Trans>Get it…</Trans>
              </a>
            )}
          </div>
        </li>
      </ul>
    </Block>
  );
}
