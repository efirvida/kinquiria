import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Modal } from "../../ui/Modal";
import { NoteEnd } from "../../ui/NoteFields";

/**
 * Making a reference from a kept output (ADR-0063): a note with no words, anchored
 * on the artifact, its run and its environment, that a manuscript can cite. It lives in the project's Notes.
 * Making it is not a claim: nothing is added to the ledger.
 */
export function ReferenceDialog({
  notebook,
  cellIndex,
  what,
  output,
  keep,
  onCancel,
  onMade,
}: {
  notebook: string;
  cellIndex: number;
  what: "figure" | "table";
  output: number;
  /** Keeps the output, or finds it kept already: the name of the kept file. */
  keep(output: number): Promise<string | undefined>;
  onCancel(): void;
  onMade(made: { title: string; path: string }): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const name = notebook.replace(/^.*\//, "").replace(/\.ipynb$/i, "");
  const number = cellIndex + 1;
  const [title, setTitle] = useState(() =>
    what === "figure" ? t`${name}, figure of cell ${number}` : t`${name}, table of cell ${number}`,
  );
  const [failure, setFailure] = useState<string>();
  const [working, setWorking] = useState(false);

  const create = async () => {
    setWorking(true);
    setFailure(undefined);
    try {
      const artifact = await keep(output);
      if (artifact === undefined) throw new Error(t`The output could not be kept.`);
      const made = await bridge.request("references.create", {
        from: "notebook",
        title: title.trim(),
        text: "",
        tags: [],
        anchor: { notebook, cellIndex, output, artifact },
      });
      onMade({ title: title.trim(), path: made.path });
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };

  return (
    <Modal
      title={
        what === "figure"
          ? t`Make a reference from this figure`
          : t`Make a reference from this table`
      }
      className="an-dialog"
      onCancel={onCancel}
    >
      <p className="dialog-note">
        <Trans>
          The kept file becomes a reference in Notes, which a manuscript can cite. It records the
          run and its environment.
        </Trans>
      </p>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-name`}>
          <Trans>Title</Trans>
        </label>
        <input
          className="input"
          id={`${id}-name`}
          data-autofocus
          value={title}
          disabled={working}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <NoteEnd
        words={{ title, failure, working }}
        make={t`Create reference`}
        onCancel={onCancel}
        onMake={() => void create()}
      />
    </Modal>
  );
}
