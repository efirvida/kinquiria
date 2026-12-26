import { useLingui } from "@lingui/react/macro";
import type { NoteUse } from "../../bridge/bridge";
import { goClaim, goFile, HREF, mapHref, noteHref } from "../../route";
import { chooseSession } from "../../shell/useForYou";
import { Icon } from "../../ui/Icon";
import { standingOf, type TagSuggestions } from "./note-tags";

/** The tags of a note: one of the project's keywords or themes is solid, with the tag icon; the person's own is plain. */
export function TagChips({
  tags,
  suggestions,
}: {
  tags: readonly string[];
  suggestions: TagSuggestions;
}) {
  const { t } = useLingui();
  return tags.map((label) => {
    const { kind } = standingOf(label, suggestions);
    return kind === "vocabulary" ? (
      <span key={label} className="tag tag-solid" title={t`In your vocabulary`}>
        <Icon name="tag" />
        {label}
      </span>
    ) : (
      <span
        key={label}
        className="tag"
        title={
          kind === "gone" ? t`No longer in your vocabulary; kept as a plain tag` : t`Your own tag`
        }
      >
        {label}
      </span>
    );
  });
}

/** The maps, the notes, the manuscripts, the claims and the conversations that use a note, each a link to it. */
export function UsedList({ uses }: { uses: readonly NoteUse[] }) {
  const { t } = useLingui();
  const KIND = {
    map: { icon: "network", word: t`map`, href: mapHref },
    note: { icon: "file-text", word: t`note`, href: noteHref },
    manuscript: { icon: "file-code", word: t`manuscript`, href: () => "#/files" },
    claim: { icon: "target", word: t`claim`, href: () => "#/ledger" },
    conversation: { icon: "sparkle", word: t`conversation`, href: () => HREF.agent },
  } as const;
  return (
    <ul className="np-used">
      {uses.map(({ kind, path, title }) => (
        <li key={`${kind} ${path}`}>
          <Icon
            name={KIND[kind].icon}
            {...(kind === "conversation" ? { className: "ico-agent" } : {})}
          />
          <a
            className="trunc"
            href={KIND[kind].href(path)}
            onClick={() => {
              if (kind === "claim") goClaim(path);
              if (kind === "manuscript") goFile(path);
              if (kind === "conversation") chooseSession(path);
            }}
          >
            {kind === "claim" ? `${path} · ${title}` : title}
          </a>
          <span className="kind">{KIND[kind].word}</span>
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
