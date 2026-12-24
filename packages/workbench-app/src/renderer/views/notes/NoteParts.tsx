import { useLingui } from "@lingui/react/macro";
import type { NoteUse } from "../../bridge/bridge";
import { mapHref, noteHref } from "../../route";
import { Icon } from "../../ui/Icon";
import { kindOf, type TagSuggestions } from "./note-tags";

/** The tags of a note: one of the project's keywords or themes is solid, with the tag icon; the person's own is plain. */
export function TagChips({
  tags,
  suggestions,
}: {
  tags: readonly string[];
  suggestions: TagSuggestions;
}) {
  const { t } = useLingui();
  return tags.map((label) =>
    kindOf(label, suggestions) === "vocabulary" ? (
      <span key={label} className="tag tag-solid" title={t`In your vocabulary`}>
        <Icon name="tag" />
        {label}
      </span>
    ) : (
      <span key={label} className="tag" title={t`Your own tag`}>
        {label}
      </span>
    ),
  );
}

/** The maps and the notes that use a note, each a link to it. */
export function UsedList({ uses }: { uses: readonly NoteUse[] }) {
  const { t } = useLingui();
  return (
    <ul className="np-used">
      {uses.map((use) => (
        <li key={`${use.kind} ${use.path}`}>
          <Icon name={use.kind === "map" ? "network" : "file-text"} />
          <a className="trunc" href={use.kind === "map" ? mapHref(use.path) : noteHref(use.path)}>
            {use.title}
          </a>
          <span className="kind">{use.kind === "map" ? t`map` : t`note`}</span>
        </li>
      ))}
    </ul>
  );
}

/** Says that the agent wrote it, with the agent's sign. */
export function ByAgent({ children }: { children: string }) {
  return (
    <span className="np-agent">
      <Icon name="sparkle" className="ico-agent" />
      {children}
    </span>
  );
}
