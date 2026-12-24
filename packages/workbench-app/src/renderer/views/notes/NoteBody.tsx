import { useLingui } from "@lingui/react/macro";
import { noteHref } from "../../route";
import { ClaimChip } from "../../ui/ClaimChip";
import { MarkdownText } from "../../ui/Markdown";
import { ProjectImage } from "../../ui/ProjectImage";
import type { ClaimRow } from "./useClaims";

const CLAIM = /^C-\d+$/i;

/**
 * The text of a note as it is read, in Details and on its page: its `[[links]]` go to the note they name, or offer to make
 * it; a claim's is its chip.
 */
export function NoteBody({
  path,
  text,
  links,
  claims,
  onMake,
  onClaim,
}: {
  /** The note's own file: an image is named from there. */
  path: string;
  text: string;
  /** Each `[[target]]` with the path of the note it names; null when there is none. */
  links: Readonly<Record<string, string | null>>;
  claims: ReadonlyMap<string, ClaimRow>;
  onMake(title: string): void;
  onClaim(id: string): void;
}) {
  const { t } = useLingui();
  return (
    <MarkdownText
      plain
      math="displayed"
      text={text}
      image={(src, alt) => <ProjectImage from={path} src={src} alt={alt} />}
      wikilink={(target) => {
        const claim = CLAIM.test(target) ? claims.get(target.toUpperCase()) : undefined;
        if (claim !== undefined)
          return (
            <ClaimChip id={claim.id} states={claim.states} onClick={() => onClaim(claim.id)} />
          );
        const found = links[target];
        const shown = target.replace(/^ref:/, "");
        if (typeof found === "string")
          return (
            <a className="wikilink-text" href={noteHref(found)}>
              {shown}
            </a>
          );
        if (CLAIM.test(target) || target.startsWith("ref:"))
          return <span className="wikilink">{shown}</span>;
        return (
          <a
            className="wikilink-text is-missing"
            href={window.location.hash}
            title={t`This note does not exist yet. Click to make it.`}
            onClick={(event) => {
              event.preventDefault();
              onMake(target);
            }}
          >
            {shown}
          </a>
        );
      }}
    />
  );
}
