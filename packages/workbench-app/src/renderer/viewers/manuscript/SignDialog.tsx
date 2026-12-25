import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Ask } from "../../ui/Ask";
import type { HostApi } from "../types";

/** The name that others see on what the person writes (manuscript-history.html #your-name). */
export function SignDialog({
  host,
  onClose,
  onSigned = onClose,
}: {
  host: HostApi;
  onClose(): void;
  /** The name was kept; without it, the window only closes. */
  onSigned?(): void;
}) {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const value = name.trim();
  const save = () => {
    if (value === "" || busy) return;
    setBusy(true);
    host
      .request("settings.set", { scope: "user", key: "person.name", value })
      .then(onSigned, (error: unknown) => {
        setFailure(messageOf(error));
        setBusy(false);
      });
  };
  return (
    <Ask
      title={t`How do you sign?`}
      wide
      note={
        <Trans>Your comments and suggestions carry this name. You can change it in Settings.</Trans>
      }
      error={failure === undefined ? undefined : [t`It was not saved`, failure]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        { label: t`Save`, look: "primary", busy: busy || value === "", run: save },
      ]}
    >
      <label className="field">
        <Trans>Name</Trans>
        <input
          className="input"
          value={name}
          data-autofocus=""
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
          }}
        />
      </label>
    </Ask>
  );
}
