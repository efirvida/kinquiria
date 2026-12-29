import { useLingui } from "@lingui/react/macro";
import { AgentButton, useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import type { Subject } from "./review/review-model";
import { useSubjects } from "./review/useSubjects";

interface Props {
  onNew(onlyMySources: boolean): void;
  /** Sets up a review of this; which subject it is can be changed there. */
  onReview(subject: Subject): void;
}

/** *New session* opens the page where a question is written; its caret says what the session answers from. Not drawn with no model. */
export function NewSessionMenu(props: Props) {
  return useHasModel() ? <Kinds {...props} /> : null;
}

function Kinds({ onNew, onReview }: Props) {
  const subject = useSubjects()[0]?.subject;
  const { t } = useLingui();
  return (
    <div className="newsess-wrap">
      <div className="newsess" data-menu-row="">
        <AgentButton
          className="btn btn-primary newsess-main"
          type="button"
          onClick={() => onNew(false)}
        >
          <Icon name="plus" />
          {t`New session`}
        </AgentButton>
        <MenuButton
          commands={t`Agent`}
          className="btn btn-primary newsess-caret"
          name={t`Choose the kind of session`}
          label={t`New session`}
          title={t`Choose the kind of session`}
          rows={[
            { label: t`Research session`, icon: "flask", agent: true, run: () => onNew(false) },
            {
              label: t`Only from my sources`,
              icon: "book-open",
              agent: true,
              run: () => onNew(true),
            },
            {
              label: t`Have something reviewed…`,
              icon: "check-circle",
              agent: true,
              ...(subject === undefined
                ? { reason: t`The project has no claim and no manuscript yet.` }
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
