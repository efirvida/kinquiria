import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode, Ref } from "react";
import { useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { Field } from "../../ui/Field";
import { Fold } from "../../ui/Fold";
import { spread, type Written } from "./connection";

/** How a computer is reached by SSH (computers.html#new): its server, its port, the user and the key. */
export function ConnectionFields({
  written,
  server,
  beside,
  onWrite,
}: {
  written: Written;
  server?: Ref<HTMLInputElement>;
  /** What goes beside the user. */
  beside?: ReactNode;
  onWrite(written: Written): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const input = (
    id: string,
    name: keyof Written,
    more: { placeholder?: string; first?: boolean; numeric?: boolean } = {},
  ) => (
    <input
      className="input mono"
      id={id}
      required={more.first}
      data-autofocus={more.first}
      ref={more.first ? server : undefined}
      inputMode={more.numeric ? "numeric" : undefined}
      placeholder={more.placeholder}
      spellCheck={false}
      autoCapitalize="none"
      value={written[name]}
      onChange={(event) => onWrite({ ...written, [name]: event.target.value })}
      onBlur={() => {
        const apart = more.first ? spread(written) : written;
        if (JSON.stringify(apart) !== JSON.stringify(written)) onWrite(apart);
      }}
    />
  );
  const choose = async () => {
    const key = await desktop(bridge).request("dialog.chooseKey", {});
    if (key !== null) onWrite({ ...written, key });
  };
  return (
    <>
      <div className="cp-pair">
        <Field label={t`Server`}>
          {(id) => input(id, "host", { placeholder: "login.example.org", first: true })}
        </Field>
        <Field label={t`Port`}>
          {(id) => input(id, "port", { placeholder: "22", numeric: true })}
        </Field>
        <Field label={t`User`}>{(id) => input(id, "user")}</Field>
        {beside}
      </div>
      <Field
        label={t`Key file`}
        help={t`What you leave empty is taken from the ssh settings of this computer. The key is not read or copied here.`}
      >
        {(id) => (
          <span className="cp-key">
            {input(id, "key", { placeholder: "~/.ssh/id_ed25519" })}
            {isDesktop() && (
              <button className="btn" type="button" onClick={() => void choose()}>
                <Trans>Choose…</Trans>
              </button>
            )}
          </span>
        )}
      </Field>
      <Fold
        label={<span className="label">{t`More`}</span>}
        end={<span className="meta">{t`through another server`}</span>}
      >
        <Field
          label={t`Go through this server first`}
          help={t`For a computer that is only reached from inside its network.`}
        >
          {(id) => input(id, "through", { placeholder: "user@gateway.example.org" })}
        </Field>
      </Fold>
    </>
  );
}
