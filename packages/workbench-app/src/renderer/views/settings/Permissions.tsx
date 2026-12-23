import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";

const ISOLATE = `${HREF["settings-permissions"]}/isolate`;

function IsolateSteps({ onClose }: { onClose(): void }) {
  return (
    <Modal
      title=""
      labelledBy="dlg-isolate-t"
      className="is-modal set-dialog"
      id="dlg-isolate"
      onCancel={onClose}
    >
      <h2 className="dialog-title" id="dlg-isolate-t">
        <Trans>Let the agent’s commands run isolated</Trans>
      </h2>
      <p className="dlg-text">
        <Trans>
          The application needs bubblewrap, a small program your system installs. In a terminal, for
          example:
        </Trans>
      </p>
      <ol className="set-steps">
        <li>
          <Trans>Install it:</Trans>
          <code className="mono">sudo dnf install bubblewrap</code>
          <code className="mono">sudo apt install bubblewrap</code>
        </li>
        <li>
          <Trans>Come back here. The application checks again by itself.</Trans>
        </li>
      </ol>
      <div className="dialog-actions">
        <button className="btn" type="button" data-autofocus="" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </Modal>
  );
}

/** Whether the agent's commands run isolated on this computer, looked at again when the window comes back to the front. */
function Isolation() {
  const { t } = useLingui();
  const found = useRequest("startup.readiness", {});
  const [asked, setAsked] = useState(false);
  const [steps, setSteps] = useState(() => window.location.hash === ISOLATE);
  const { reload, loading } = found;
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  const isolated = found.data?.sandbox.available;
  return (
    <section className="set-section" id="isolation" aria-labelledby="isolation-title">
      <div className="sec-head">
        <div className="grow">
          <h2 className="sec-title" id="isolation-title">
            <Trans>Isolation</Trans>
          </h2>
        </div>
      </div>
      <ul className="rows card" aria-label={t`Isolation`}>
        {isolated === true && (
          <li>
            <div className="grow">
              <p className="row-title">
                <Trans>The agent’s commands run isolated</Trans>
              </p>
              <p className="meta">
                <Trans>
                  They reach only the folders and hosts below. Notebook cells run with your own
                  rights, whoever wrote them.
                </Trans>
              </p>
            </div>
            <div className="acts">
              <span className="st is-on">
                <Icon name="check-circle" />
                <Trans>On</Trans>
              </span>
            </div>
          </li>
        )}
        {isolated === false && (
          <li>
            <div className="grow">
              <p className="row-title">
                <Trans>The agent’s commands cannot run isolated here</Trans>
              </p>
              <p className="warn-line">
                <Icon name="alert" />
                <span>
                  <Trans>
                    So the agent does not run commands. Everything else works. Notebook cells run
                    with your own rights.
                  </Trans>
                </span>
              </p>
              {asked && !loading && (
                <p className="say" role="status">
                  <Trans>Checked now: bubblewrap is still not installed.</Trans>
                </p>
              )}
            </div>
            <div className="acts">
              <button className="btn btn-sm" type="button" onClick={() => setSteps(true)}>
                <Trans>Show how to fix it…</Trans>
              </button>
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                onClick={() => {
                  setAsked(true);
                  reload();
                }}
              >
                <Trans>Check again</Trans>
              </button>
            </div>
          </li>
        )}
        {isolated === undefined && (
          <li>
            <p className="meta" role="status">
              {found.error ?? <Trans>Looking at this computer…</Trans>}
            </p>
          </li>
        )}
      </ul>
      {steps && isolated !== true && (
        <IsolateSteps
          onClose={() => {
            setSteps(false);
            if (window.location.hash === ISOLATE)
              window.history.replaceState(null, "", HREF["settings-permissions"]);
          }}
        />
      )}
    </section>
  );
}

/** Settings › Permissions (settings.html). */
export function Permissions() {
  return (
    <>
      <header className="set-head">
        <h1>
          <Trans>Permissions</Trans>
        </h1>
        <p className="muted">
          <Trans>
            What the agent may do on its own. What you run yourself is not limited here.
          </Trans>
        </p>
      </header>
      <Isolation />
    </>
  );
}
