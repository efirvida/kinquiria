import { useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { ConflictCard } from "../../ui/ConflictCard";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { type Build, BuildPane } from "./BuildPane";
import { DecideDialog } from "./DecideDialog";
import { Editor, type EditorHandle } from "./Editor";
import { Proposals } from "./Proposals";
import { SidePanel } from "./SidePanel";
import type { Decision, Proposal } from "./types";
import { baseName } from "./types";
import { useManuscript } from "./useManuscript";

/** The Manuscripts activity: the files and outline, the source beside the PDF, and the agent's proposals in the dock. */
export function ManuscriptShell() {
  const bridge = useBridge();
  const doc = useManuscript();
  const editor = useRef<EditorHandle>(null);
  const [build, setBuild] = useState<Build>({ state: "idle" });
  const [deciding, setDeciding] = useState<{ proposal: Proposal; decision: Decision }>();
  const [deciderBusy, setDeciderBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [leaving, setLeaving] = useState<string>();

  const proposals = useRequest(
    "manuscript.proposals",
    doc.path === undefined ? null : { path: doc.path },
  );
  const { reload: reloadProposals } = proposals;
  useEvent("manuscript.changed", ({ path }) => {
    if (path === doc.path) reloadProposals();
  });

  const select = (path: string) => {
    if (path === doc.path) return;
    if (doc.dirty) setLeaving(path);
    else doc.select(path);
  };

  /** A button that disables itself drops the focus; the editor is where the person was writing. */
  const saveAndReturn = async (overwrite?: string) => {
    editor.current?.focus();
    await doc.save(overwrite);
  };

  const runBuild = async () => {
    if (doc.path === undefined) return;
    setBuild({ state: "building" });
    try {
      const result = await bridge.request("manuscript.build", { path: doc.path });
      setBuild({ state: "unavailable", reason: result.reason });
    } catch (error) {
      setBuild({ state: "failed", message: messageOf(error) });
    }
  };

  const decide = async () => {
    if (!deciding) return;
    setDeciderBusy(true);
    try {
      const result = await bridge.request("manuscript.decide", {
        proposalId: deciding.proposal.id,
        decision: deciding.decision,
        confirmed: true,
      });
      setNotice(
        result.status === "stale"
          ? "The file changed since it was proposed, so nothing was applied."
          : undefined,
      );
    } catch (error) {
      setNotice(messageOf(error));
    } finally {
      setDeciderBusy(false);
      setDeciding(undefined);
      reloadProposals();
    }
  };

  const name = doc.path === undefined ? undefined : baseName(doc.path);
  return (
    <>
      <SidePanel
        files={doc.files.data?.files}
        active={doc.path}
        outline={doc.outline}
        error={doc.files.error}
        onSelect={select}
        onGoTo={(line) => editor.current?.goToLine(line)}
      />
      <main className="main" aria-label="Editor">
        {doc.path === undefined ? (
          <p className="empty">
            {doc.files.loading ? "Loading…" : "Add a .tex file to the project to write it here."}
          </p>
        ) : (
          <div className="split">
            <section className="pane" aria-label="LaTeX source">
              <div className="pane-head">
                <span className="path">{doc.path}</span>
                {doc.dirty && (
                  <span
                    className="mod-dot"
                    title="Unsaved changes"
                    role="img"
                    aria-label="Unsaved changes"
                  />
                )}
                <span className="grow" />
                <button
                  className="btn btn-sm btn-primary"
                  type="button"
                  disabled={!doc.dirty || doc.saving}
                  onClick={() => void saveAndReturn()}
                >
                  <Icon name="check" />
                  Save
                </button>
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={build.state === "building"}
                  onClick={() => void runBuild()}
                >
                  <Icon name="flask" />
                  Build
                </button>
              </div>
              {doc.failure !== undefined && (
                <p className="notice is-error" role="alert">
                  <Icon name="alert" />
                  {doc.failure}
                </p>
              )}
              {doc.conflict && (
                <ConflictCard
                  busy={doc.saving}
                  onReload={() => {
                    editor.current?.focus();
                    void doc.reload();
                  }}
                  onOverwrite={() => void saveAndReturn(doc.conflict?.revision)}
                />
              )}
              <div className="pane-body editor-pane">
                <Editor
                  source={doc.source}
                  onChange={doc.setText}
                  onSave={() => void doc.save()}
                  handle={editor}
                />
              </div>
            </section>
            <BuildPane file={name ?? ""} build={build} />
          </div>
        )}
      </main>
      <aside className="dock" aria-label="Dock">
        <Proposals
          proposals={proposals.data?.proposals}
          error={proposals.error}
          notice={notice}
          onDecide={(proposal, decision) => setDeciding({ proposal, decision })}
        />
      </aside>
      {deciding && (
        <DecideDialog
          proposal={deciding.proposal}
          decision={deciding.decision}
          busy={deciderBusy}
          onConfirm={() => void decide()}
          onCancel={() => setDeciding(undefined)}
        />
      )}
      {leaving !== undefined && (
        <Modal title="Leave without saving?" alert onCancel={() => setLeaving(undefined)}>
          <p className="dialog-message">
            {name} has changes that are not saved. Opening another file discards them.
          </p>
          <div className="dialog-actions">
            <button
              className="btn"
              type="button"
              data-autofocus
              onClick={() => setLeaving(undefined)}
            >
              Keep editing
            </button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => {
                doc.select(leaving);
                setLeaving(undefined);
              }}
            >
              Discard changes
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
