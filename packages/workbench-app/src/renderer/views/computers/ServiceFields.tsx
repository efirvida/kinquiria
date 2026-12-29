import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode, Ref } from "react";
import { useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { saySentence } from "../../i18n/server-said";
import { Field } from "../../ui/Field";
import { Fold } from "../../ui/Fold";
import type { Offer, Settings } from "./types";

type FieldOf = Offer["fields"][number];

/** What a service asks for, drawn from what it says of itself (computers.html#new): SSH asks for a server, a port, a user and a key. */
export function ServiceFields({
  offer,
  written,
  first,
  beside,
  onWrite,
  onSpread,
}: {
  offer: Offer;
  written: Settings;
  first?: Ref<HTMLInputElement>;
  /** What goes after the short fields. */
  beside?: ReactNode;
  onWrite(written: Settings): void;
  /** What was pasted whole in the first field, put in each of its own; `from` is what was written then. */
  onSpread(written: Settings, from: Settings): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const spread = async () => {
    const { settings } = await bridge.request("computers.written", {
      service: offer.id,
      settings: written,
    });
    if (JSON.stringify(settings) !== JSON.stringify(written)) onSpread(settings, written);
  };
  const choose = async (id: string) => {
    const path = await desktop(bridge).request("dialog.chooseKey", {});
    if (path !== null) onWrite({ ...written, [id]: path });
  };
  const draw = ({ id: field, label, example, help, is }: FieldOf) => (
    <Field
      key={field}
      label={saySentence(label)}
      {...(help === undefined ? {} : { help: saySentence(help) })}
    >
      {(id) => {
        const needed = is === "needed";
        const input = (
          <input
            className="input mono"
            id={id}
            required={needed}
            data-autofocus={needed || undefined}
            ref={needed ? first : undefined}
            inputMode={is === "number" ? "numeric" : undefined}
            placeholder={example}
            spellCheck={false}
            autoCapitalize="none"
            value={written[field] ?? ""}
            onChange={(event) => onWrite({ ...written, [field]: event.target.value })}
            onBlur={needed ? () => void spread().catch(() => undefined) : undefined}
          />
        );
        return is === "file" ? (
          <span className="cp-key">
            {input}
            {isDesktop() && (
              <button className="btn" type="button" onClick={() => void choose(field)}>
                <Trans>Choose…</Trans>
              </button>
            )}
          </span>
        ) : (
          input
        );
      }}
    </Field>
  );
  const rare = offer.fields.filter(({ is }) => is === "rare");
  return (
    <>
      <div className="cp-pair">
        {offer.fields.filter(({ is }) => is !== "rare" && is !== "file").map(draw)}
        {beside}
      </div>
      {offer.fields.filter(({ is }) => is === "file").map(draw)}
      {rare.length > 0 && (
        <Fold
          label={<span className="label">{t`More`}</span>}
          end={<span className="meta">{saySentence(offer.rare ?? "")}</span>}
        >
          {rare.map(draw)}
        </Fold>
      )}
    </>
  );
}
