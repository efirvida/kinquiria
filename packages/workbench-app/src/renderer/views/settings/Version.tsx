import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../../product";
import { useNewestVersion } from "../../shell/useNewestVersion";
import { Icon } from "../../ui/Icon";
import { Block, Say, SwitchSetting } from "./page";
import { useWork } from "./useWork";

/** The version that is running, and whether there is a newer one: what an installed application found, or what it answers now. */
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
  const { data: known } = useNewestVersion();
  // What was asked just now says more than what was found before.
  const found = looked === undefined ? known?.newest : looked;
  const newer = looked === undefined || looked.state === "newer" ? found?.version : undefined;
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
                href={found?.page}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Trans>Get it…</Trans>
              </a>
            )}
          </div>
        </li>
      </ul>
      <div className="card rows">
        <SwitchSetting
          name="updates.look"
          label={t`Look for a new version every day`}
          note={
            <Trans>
              GitHub is asked which one is the newest. Nothing of you or your projects is sent, and
              nothing is installed: you are told in <em>For you</em>.
            </Trans>
          }
        />
      </div>
    </Block>
  );
}
