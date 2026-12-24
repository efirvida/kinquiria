import { useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/MenuButton";

/** *New session* opens the page where a question is written; its caret says what the session answers from. */
export function NewSessionMenu({ onNew }: { onNew(onlyMySources: boolean): void }) {
  const { t } = useLingui();
  return (
    <div className="newsess-wrap">
      <div className="newsess" data-menu-row="">
        <button className="btn btn-primary newsess-main" type="button" onClick={() => onNew(false)}>
          <Icon name="plus" />
          {t`New session`}
        </button>
        <MenuButton
          className="btn btn-primary newsess-caret"
          label={t`Choose the kind of session`}
          menuLabel={t`New session`}
          title={t`Choose the kind of session`}
          plain
          inline
          items={[
            { label: t`Research session`, icon: "flask", run: () => onNew(false) },
            { label: t`Only from my sources`, icon: "book-open", run: () => onNew(true) },
          ]}
        >
          <Icon name="chevron-down" />
        </MenuButton>
      </div>
    </div>
  );
}
