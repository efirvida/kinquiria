import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF, themeHref } from "../../route";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { ActNotice } from "./RemoveReference";

/** The themes a reference is in, and adding it to another one from where it is read. */
export function Themes({
  reference,
  libraryId,
  readOnly,
}: {
  reference: string;
  libraryId: string;
  readOnly: boolean;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const list = useRequest("taxonomy.reference", { ref: reference });
  useEvent("taxonomy.changed", list.reload);
  const [failed, setFailed] = useState<string>();
  if (list.data === undefined) return null;
  const { themes, others } = list.data;
  const add = (themeId: string) =>
    void bridge.request("taxonomy.assign.add", { ref: reference, themeId, libraryId }).then(
      () => setFailed(undefined),
      (failure) => setFailed(messageOf(failure)),
    );
  return (
    <Fold label={t`Themes`} end={<span className="meta">{themes.length}</span>}>
      {themes.length === 0 ? (
        <p className="muted">
          <Trans>In no theme.</Trans>
        </p>
      ) : (
        <ul className="keywords" aria-label={t`Themes`}>
          {themes.map(({ id, label, state }) => (
            <li key={id}>
              <a
                className="chip"
                href={themeHref(libraryId, id)}
                title={state === "proposed" ? t`Suggested: nobody has confirmed it yet` : undefined}
              >
                {state === "proposed" && <Icon name="help-circle" />}
                {label}
              </a>
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <MenuButton
          className="btn btn-sm"
          label={t`Add to a theme`}
          rows={
            others.length === 0
              ? [{ label: t`New theme…`, icon: "plus", href: HREF.taxonomy }]
              : others.map(({ id, label }) => ({ label, run: () => add(id) }))
          }
        >
          <Icon name="plus" />
          <Trans>Add to a theme</Trans>
          <Icon name="chevron-down" size="sm" />
        </MenuButton>
      )}
      {failed !== undefined && <ActNotice tone="error">{failed}</ActNotice>}
    </Fold>
  );
}
