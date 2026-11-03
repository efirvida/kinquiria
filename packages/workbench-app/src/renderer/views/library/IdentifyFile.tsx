import { type ReactNode, useId, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { alreadyTyped, type Decision, declinedBecause, identification } from "./outcomes";

/** Send one decision about a file: busy while it is out, the refusal (or the failure) kept for the row. */
export function useDecision(onDecided: (decision: Decision) => void) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const decide = async (send: () => Promise<Decision>): Promise<Decision | undefined> => {
    if (busy) return undefined;
    setBusy(true);
    setRefusal(undefined);
    try {
      const decision = await send();
      setRefusal(declinedBecause(decision));
      onDecided(decision);
      return decision;
    } catch (error) {
      setRefusal(messageOf(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, refusal, decide };
}

/**
 * The DOI or title of a file kept as file only (folder-import.html, `.id-field`): typed by a person, stored
 * unresolved on the source. Enter or *Identify* sends it; a refusal says why under the field.
 */
export function IdentifyFile({
  libraryId,
  path,
  sourceId,
  typed,
  link,
  onDecided,
}: {
  libraryId: string;
  path: string;
  sourceId: string;
  /** Who typed a value for this source and when; the field then refuses a second one, as the server does. */
  typed: { actor: string; ts: string } | undefined;
  /** The source's own reference, when the row has one. */
  link: ReactNode;
  onDecided(decision: Decision): void;
}) {
  const bridge = useBridge();
  const message = useId();
  const [value, setValue] = useState("");
  const [local, setLocal] = useState<string>();
  const { busy, refusal, decide } = useDecision(onDecided);
  const shown = local ?? refusal;
  const submit = async () => {
    const refused =
      typed !== undefined
        ? alreadyTyped(typed.actor, typed.ts)
        : value.trim() === ""
          ? "Nothing typed."
          : undefined;
    setLocal(refused);
    if (refused !== undefined) return;
    const decision = await decide(() =>
      bridge.request("import.folder.identify", {
        libraryId,
        path,
        sourceId,
        ...identification(value),
      }),
    );
    if (decision?.accepted) setValue("");
  };
  return (
    <>
      <div className="rev-acts">
        <div className="id-field">
          <label className="sr-only" htmlFor={`ident-${path}`}>
            DOI or title for {path.slice(path.lastIndexOf("/") + 1)}
          </label>
          <input
            className="input"
            id={`ident-${path}`}
            type="text"
            placeholder="DOI or title"
            value={value}
            disabled={busy}
            aria-describedby={message}
            aria-invalid={shown !== undefined ? true : undefined}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
          />
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => void submit()}
          >
            Identify
          </button>
        </div>
        {link}
      </div>
      <p className="field-msg" id={message} role="alert" hidden={shown === undefined}>
        {shown !== undefined && (
          <>
            <Icon name="alert" />
            <span>{shown}</span>
          </>
        )}
      </p>
    </>
  );
}
