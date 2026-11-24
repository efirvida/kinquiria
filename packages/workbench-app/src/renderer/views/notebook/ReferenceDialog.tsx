import { useId, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { type KeptArtifact, shortHash } from "./keeping";

/** What the Source field says of a kept artifact: its file, its run, its environment and its hash. */
export const sourceOf = (artifact: KeptArtifact): string =>
  [
    artifact.file,
    artifact.executionCount === undefined ? undefined : `Run ${artifact.executionCount}`,
    artifact.environment === undefined
      ? undefined
      : [artifact.environment, artifact.lockDigest].filter(Boolean).join(" "),
    shortHash(artifact.hash),
  ]
    .filter((part) => part !== undefined)
    .join(" · ");

/**
 * Making a reference from a kept output (notebook-note-artifact.html, ADR-0063): a note with no words, anchored
 * on the artifact, its run and its environment, that a manuscript can cite. It lives in the project's Notes.
 * Making it is not a claim: nothing is added to the ledger.
 */
export function ReferenceDialog({
  notebook,
  cellIndex,
  what,
  artifact,
  project,
  onCancel,
  onMade,
}: {
  notebook: string;
  cellIndex: number;
  what: "figure" | "table";
  artifact: KeptArtifact;
  project: string | undefined;
  onCancel(): void;
  onMade(made: { title: string; path: string }): void;
}) {
  const bridge = useBridge();
  const id = useId();
  const name = notebook.replace(/^.*\//, "").replace(/\.ipynb$/i, "");
  const [title, setTitle] = useState(`${name}, cell ${cellIndex + 1} ${what}`);
  const [failure, setFailure] = useState<string>();
  const [working, setWorking] = useState(false);

  const create = async () => {
    setWorking(true);
    setFailure(undefined);
    try {
      const made = await bridge.request("references.create", {
        from: "notebook",
        title: title.trim(),
        text: "",
        tags: [],
        anchor: { notebook, cellIndex, output: artifact.output, artifact: artifact.name },
      });
      onMade({ title: title.trim(), path: made.path });
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
    <section className="dialog is-inline" role="group" aria-labelledby={`${id}-title`}>
      <div className="dialog-head">
        <Icon name="book-open" size="lg" />
        <div>
          <h3 className="dialog-title" id={`${id}-title`}>
            Make a reference from this {what}
          </h3>
          <p className="dialog-note">
            The kept artifact becomes a reference in Notes
            {project === undefined ? "" : ` · ${project}`}, with the file as its source. Edit it
            freely.
          </p>
        </div>
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-name`}>
          Title
        </label>
        <input
          className="input"
          id={`${id}-name`}
          value={title}
          disabled={working}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-source`}>
          Source
        </label>
        <input className="input" id={`${id}-source`} value={sourceOf(artifact)} readOnly />
      </div>
      <p className="dialog-note">
        The reference records the artifact, its run and its environment. Making it is not a claim:
        nothing is added to the ledger.
      </p>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" disabled={working} onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={working || title.trim() === ""}
          onClick={() => void create()}
        >
          <Icon name="check" />
          Create reference
        </button>
      </div>
    </section>
  );
}
