import type { ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { prepareMarkdown, wikilinkTarget } from "./markdown-text";

/** A citation travels through Markdown as a link whose address starts with this. */
export const CITE_PREFIX = "#cite:";

/** Only these links are followed; anything else (javascript:, data:) is shown as plain text. */
const SAFE_LINK = /^(https?:\/\/|mailto:|#)/i;

/**
 * Renders what an agent wrote as Markdown: headings, emphasis, lists, tables, code, quotes and
 * links. Raw HTML in the text is never interpreted (react-markdown shows it as text), and a link
 * opens outside the app, never inside it.
 */
export function MarkdownText({
  text,
  wikilinks = false,
  cite,
}: {
  text: string /** Draw `[[Target]]` as the mockup's chip (a note's link to a claim or a note). */;
  wikilinks?: boolean;
  /** Draw a link `#cite:<n>` (or `#cite:?`) as the caller's citation: an answer's numbered passages. */
  cite?(n: number | undefined): ReactNode;
}) {
  return (
    <div className="md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            if (cite !== undefined && href?.startsWith(CITE_PREFIX)) {
              const n = Number(href.slice(CITE_PREFIX.length));
              return <>{cite(Number.isInteger(n) ? n : undefined)}</>;
            }
            const target = wikilinks ? wikilinkTarget(href) : undefined;
            if (target !== undefined)
              return (
                <span className="wikilink" title={`Link to ${target}`}>
                  [[{target}]]
                </span>
              );
            return href !== undefined && SAFE_LINK.test(href) ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            );
          },
        }}
      >
        {prepareMarkdown(text, wikilinks)}
      </Markdown>
    </div>
  );
}
