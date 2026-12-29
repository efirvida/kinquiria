import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { browserPage } from "../../bridge/native";
import { Field } from "../../ui/Field";
import { Icon } from "../../ui/Icon";

/**
 * Signs in to the account of a service (computers.html#new-colab-out, #new-colab-code): its page opens in the browser of the
 * person, and shows a code that is pasted here. The code is given to the program of the service, and is not kept.
 */
export function SignIn({ service, onDone }: { service: string; onDone(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [code, setCode] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  // What had the keyboard is not there any more: it goes to what is done next.
  useEffect(() => {
    if (open) field.current?.focus();
    else if (refused !== undefined && !busy) again.current?.focus();
  }, [open, refused, busy]);
  // What waits for the code ends with this.
  useEffect(
    () => () => void bridge.request("computers.signInCancel", { service }).catch(() => undefined),
    [bridge, service],
  );
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setRefused(undefined);
    try {
      await work();
    } catch (error) {
      setRefused(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const begin = () => {
    const page = browserPage(bridge);
    void attempt(async () => {
      setCode("");
      try {
        const { url } = await bridge.request("computers.signIn", { service });
        if (url === undefined) {
          page.drop();
          return onDone();
        }
        page.go(url);
        setOpen(true);
      } catch (error) {
        page.drop();
        throw error;
      }
    });
  };
  const finish = (event: FormEvent) => {
    event.preventDefault();
    void attempt(async () => {
      try {
        await bridge.request("computers.signInCode", { service, code });
      } catch (error) {
        // Each page takes one code.
        setOpen(false);
        throw error;
      }
      onDone();
    });
  };
  return (
    <form className="cp-sign" onSubmit={finish}>
      {open && (
        <Field label={t`The code of the page`}>
          {(id) => (
            <span className="cp-key">
              <input
                className="input mono"
                id={id}
                ref={field}
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
              <button className="btn" type="submit" disabled={busy || code.trim() === ""}>
                <Trans>Sign in</Trans>
              </button>
            </span>
          )}
        </Field>
      )}
      {refused !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <span>{refused}</span>
        </p>
      )}
      <button className="btn" type="button" ref={again} disabled={busy} onClick={begin}>
        <Icon name="external" />
        {open || refused !== undefined ? t`Open the page again` : t`Continue in the browser`}
      </button>
    </form>
  );
}
