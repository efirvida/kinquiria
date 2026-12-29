import { Trans, useLingui } from "@lingui/react/macro";
import { useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { type DetailActions, ReferenceDetail } from "./ReferenceDetail";
import { ActNotice } from "./RemoveReference";
import type { ReferenceActions } from "./useReferenceActions";

/**
 * The reference that is open, read from `library.source`, with its "…" and what the last action did. The Library dock, the
 * reference window and the reader's dock all show this.
 */
export function ReferenceBody({
  qualifiedRef,
  actions,
  ask,
  openClaim,
  inReader = false,
  roomy = false,
}: {
  qualifiedRef: string | undefined;
  actions: ReferenceActions;
  ask?: DetailActions["ask"];
  openClaim?: DetailActions["openClaim"];
  inReader?: boolean;
  /** A window of its own: nothing is cut or folded away that a person opened it to read. */
  roomy?: boolean;
}) {
  const { t } = useLingui();
  const detail = useRequest("library.source", qualifiedRef === undefined ? null : { qualifiedRef });
  useEvent("library.changed", detail.reload);
  if (qualifiedRef === undefined)
    return (
      <p className="muted">
        <Trans>Select a reference to see it here.</Trans>
      </p>
    );
  const notice = actions.noticeOf(qualifiedRef);
  if (detail.error !== undefined)
    // An excluded or deleted reference is not in the library any more: say so, and leave the notice with its Undo.
    return (
      <div className="ref-sec">
        {notice}
        {/^unknown source:/i.test(detail.error) ? (
          <p className="muted">
            <Trans>This reference is no longer in the library.</Trans>
          </p>
        ) : (
          <ActNotice tone="error">{detail.error}</ActNotice>
        )}
      </div>
    );
  // The answer to the previous selection stays until the new one arrives, so the dock does not blink.
  if (detail.data === undefined) return null;
  return (
    <ReferenceDetail
      detail={detail.data}
      actions={{ ...actions, ask, openClaim }}
      notice={notice}
      inReader={inReader}
      roomy={roomy}
      menu={
        <MenuButton
          commands={t`This reference`}
          id="ref-more"
          name={t`More for this reference`}
          title={t`More`}
          label={t`This reference`}
          rows={() => (inReader ? actions.readerItems(qualifiedRef) : actions.items(qualifiedRef))}
        />
      }
      remove={
        inReader && (
          <MenuButton
            commands={t`This reference`}
            id="ref-remove"
            className="btn btn-sm"
            label={t`Remove`}
            rows={() => actions.removeItems(qualifiedRef)}
          >
            <Trans>Remove…</Trans>
            <Icon name="chevron-down" size="sm" />
          </MenuButton>
        )
      }
    />
  );
}
