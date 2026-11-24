import { type FormEvent, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import type { RunInfo } from "./types";

type Asked = NonNullable<RunInfo["input"]>;

/**
 * What a running cell asked with `input()` or `getpass()` (notebook-output.html): the prompt, a
 * field and the button that answers it. A password is never shown as typed and never echoed.
 */
export function StdinField({ runId, asked, cell }: { runId: string; asked: Asked; cell: number }) {
  const bridge = useBridge();
  const [value, setValue] = useState("");
  const [answered, setAnswered] = useState<Asked>();
  const [message, setMessage] = useState<string>();
  if (answered === asked) return null;
  const send = (event: FormEvent) => {
    event.preventDefault();
    setMessage(undefined);
    bridge.request("notebook.input", { runId, value }).then(
      () => {
        setAnswered(asked);
        setValue("");
      },
      (error: unknown) => setMessage(messageOf(error)),
    );
  };
  const id = `stdin-${runId}`;
  return (
    <>
      <form className="stdin" aria-label={`Input requested by cell ${cell}`} onSubmit={send}>
        <label className="stdin-prompt" htmlFor={id}>
          {asked.prompt === "" ? "Input:" : asked.prompt}
        </label>
        <input
          id={id}
          className="input stdin-field"
          type={asked.password ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          // biome-ignore lint/a11y/noAutofocus: the cell is waiting for this and the person just ran it
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <button className="btn btn-sm btn-primary" type="submit">
          <Icon name="corner-down" />
          Send
        </button>
      </form>
      <p className="meta nb-note">
        {message ?? "The cell is waiting for this answer. Interrupt stops it."}
      </p>
    </>
  );
}
