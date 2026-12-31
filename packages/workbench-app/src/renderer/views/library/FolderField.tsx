import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { Failure } from "../../ui/Failure";
import { useShortPath } from "../../ui/useShortPath";

/**
 * A folder of the person, or a file: its path and the button that opens the system's dialog. A browser has no such dialog, so there
 * the path is typed.
 */
export function FolderField({
  id,
  value,
  empty,
  button,
  dialog = "dialog.chooseFolder",
  name,
  autofocus = false,
  asked,
  onChange,
}: {
  id: string;
  value: string;
  /** What is shown while no folder was chosen. */
  empty: string;
  /** "Choose folder…" when left out. */
  button?: string;
  /** The system's dialog that chooses it. */
  dialog?: "dialog.chooseFolder" | "dialog.chooseLibrary" | "dialog.chooseEndnote";
  /** What it is, for who does not see it: "Folder" when left out. */
  name?: string;
  autofocus?: boolean;
  /** Given when what the person pressed asks for a folder already: the dialog opens by itself, once. */
  asked?: (() => void) | undefined;
  onChange(folder: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const short = useShortPath();
  const [error, setError] = useState<string>();
  const [typed, setTyped] = useState(value);
  const choose = async () => {
    try {
      const chosen = await desktop(bridge).request(dialog, {});
      setError(undefined);
      if (chosen !== null) onChange(chosen);
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  const open = useRef(choose);
  open.current = choose;
  useEffect(() => {
    if (asked === undefined) return;
    asked();
    if (isDesktop()) void open.current();
  }, [asked]);
  if (!isDesktop())
    return (
      <span className="lb-folder">
        <input
          className="input lb-full"
          id={id}
          type="text"
          aria-label={name ?? t`Folder`}
          placeholder={empty}
          value={typed}
          data-autofocus={autofocus ? "" : undefined}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={() => typed.trim() !== value && onChange(typed.trim())}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            onChange(typed.trim());
          }}
        />
      </span>
    );
  return (
    <>
      <span className="lb-folder">
        <span className="trunc" id={id} title={value}>
          {value === "" ? empty : short(value)}
        </span>
        <button
          className="btn btn-sm"
          type="button"
          data-autofocus={autofocus ? "" : undefined}
          onClick={() => void choose()}
        >
          {button ?? <Trans>Choose folder…</Trans>}
        </button>
      </span>
      {error !== undefined && <Failure>{error}</Failure>}
    </>
  );
}
