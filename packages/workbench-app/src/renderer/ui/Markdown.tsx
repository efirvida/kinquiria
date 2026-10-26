import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Only these links are followed; anything else (javascript:, data:) is shown as plain text. */
const SAFE_LINK = /^(https?:\/\/|mailto:|#)/i;

/**
 * Renders what an agent wrote as Markdown: headings, emphasis, lists, tables, code, quotes and
 * links. Raw HTML in the text is never interpreted (react-markdown shows it as text), and a link
 * opens outside the app, never inside it.
 */
export function MarkdownText({ text }: { text: string }) {
  return (
    <div className="md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) =>
            href !== undefined && SAFE_LINK.test(href) ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
