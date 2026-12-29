import { useLingui } from "@lingui/react/macro";
import { saySentence } from "../../i18n/server-said";
import { Command } from "../../ui/Command";
import { Icon } from "../../ui/Icon";
import { SignIn } from "./SignIn";
import type { Need } from "./types";

/** What has to be on this computer before a service can be used (computers.html#new-colab): each line is run by the person. */
export function ServiceNeeds({
  service,
  needs,
  onSigned,
}: {
  service: string;
  needs: readonly Need[];
  onSigned(): void;
}) {
  const { t } = useLingui();
  return (
    <ol className="cp-steps" aria-label={t`What it needs`}>
      {needs.map(({ title, done, note, lines, signIn }) => (
        <li key={title} className={done ? "is-done" : undefined}>
          <Icon name={done ? "check-circle" : "circle-dashed"} />
          <div>
            <p className="cp-step">{saySentence(title)}</p>
            <p className="meta">{saySentence(note.text, note.values)}</p>
            {lines.map((line) => (
              <Command key={line} line={line} />
            ))}
            {signIn === true && <SignIn service={service} onDone={onSigned} />}
          </div>
        </li>
      ))}
    </ol>
  );
}
