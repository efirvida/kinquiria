import { useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/MenuButton";
import type { Subject } from "./review/review-model";
import { useSubjects } from "./review/useSubjects";

/** *New session* opens the page where a question is written; its caret says what the session answers from. */
export function NewSessionMenu({
  onNew,
  onReview,
}: {
  onNew(onlyMySources: boolean): void;
  /** Sets up a review of this; which subject it is can be changed there. */
  onReview(subject: Subject): void;
}) {
  const subject = useSubjects()[0]?.subject;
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
            {
              label: t`Have something reviewed…`,
              icon: "check-circle",
              ...(subject === undefined
                ? { blocked: t`The project has no claim and no manuscript yet.` }
                : { run: () => onReview(subject) }),
            },
          ]}
        >
          <Icon name="chevron-down" />
        </MenuButton>
      </div>
    </div>
  );
}
