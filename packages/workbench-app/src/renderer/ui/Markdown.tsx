import { useLingui } from "@lingui/react/macro";
import { createContext, type ReactNode, useContext } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Equation } from "./Math";
import { prepareMarkdown, wikilinkTarget } from "./markdown-text";

/** A citation travels through Markdown as a link whose address starts with this. */
export const CITE_PREFIX = "#cite:";

/** Only these links are followed; anything else (javascript:, data:) is shown as plain text. */
const SAFE_LINK = /^(https?:\/\/|mailto:|#)/i;

/** How the caller draws what is its own. */
interface Drawn {
  readonly wikilinks: boolean;
  readonly cite: ((n: number | undefined) => ReactNode) | undefined;
  readonly wikilink: ((target: string) => ReactNode) | undefined;
  readonly image: ((src: string, alt: string) => ReactNode) | undefined;
  readonly link: ((address: string, words: ReactNode) => ReactNode) | undefined;
}
const Drawing = createContext<Drawn>({
  wikilinks: false,
  cite: undefined,
  wikilink: undefined,
  image: undefined,
  link: undefined,
});

/*
 * What draws each element is made once, and asks the caller's part of the context. Made in each render it would be another
 * component each time: every link, citation and picture would leave the page and come back, and the text a person has
 * selected would lose them.
 */

/** The box of a task: its state is its name, because the words after it are not its label. */
function TaskBox({ checked }: { checked?: boolean | undefined }) {
  const { t } = useLingui();
  return (
    <input
      type="checkbox"
      checked={checked === true}
      disabled
      aria-label={checked ? t`Done` : t`To do`}
    />
  );
}

function Anchor({ href, children }: { href?: string | undefined; children?: ReactNode }) {
  const { t } = useLingui();
  const { cite, wikilinks, wikilink, link } = useContext(Drawing);
  if (cite !== undefined && href?.startsWith(CITE_PREFIX)) {
    const n = Number(href.slice(CITE_PREFIX.length));
    return <>{cite(Number.isInteger(n) ? n : undefined)}</>;
  }
  const target = wikilinks || wikilink ? wikilinkTarget(href) : undefined;
  if (target !== undefined && wikilink) return <>{wikilink(target)}</>;
  if (target !== undefined)
    return (
      <span className="wikilink" title={t`Link to ${target}`}>
        [[{target}]]
      </span>
    );
  if (href !== undefined && SAFE_LINK.test(href))
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  return <span>{href && link ? link(href, children) : children}</span>;
}

const ALWAYS: Components = {
  input: ({ checked }) => <TaskBox checked={checked} />,
  a: ({ href, children }) => <Anchor href={href}>{children}</Anchor>,
};

const IMAGES: Components = {
  img: function Picture({ src, alt }) {
    const { image } = useContext(Drawing);
    return <>{image?.(typeof src === "string" ? src : "", alt ?? "")}</>;
  },
};

const PAGE: Components = {
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h6>{children}</h6>,
};

const mathOf = (displayed: boolean): Components => ({
  pre: ({ node, children }) => {
    const first = node?.children[0];
    const cls =
      first?.type === "element" ? (first.properties?.className as string[] | undefined) : undefined;
    return cls?.includes("math-display") ? <>{children}</> : <pre>{children}</pre>;
  },
  code: ({ className, children }) => {
    const cls = className ?? "";
    const src = String(children).replace(/\n$/, "");
    if (cls.includes("math-display")) return <Equation src={src} display />;
    if (cls.includes("math-inline")) return <Equation src={src} display={displayed} />;
    return <code className={className}>{children}</code>;
  },
});
const MATH = { any: mathOf(false), displayed: mathOf(true) };

/**
 * Renders what an agent wrote as Markdown: headings, emphasis, lists, tables, code, quotes and
 * links. Raw HTML in the text is never interpreted (react-markdown shows it as text), and a link
 * opens outside the app, never inside it.
 */
export function MarkdownText({
  text,
  wikilinks = false,
  cite,
  math = false,
  plain = false,
  wikilink,
  image,
  link,
  page = false,
}: {
  text: string /** Draw `[[Target]]` as the mockup's chip (a note's link to a claim or a note). */;
  wikilinks?: boolean;
  /** Draw a link `#cite:<n>` (or `#cite:?`) as the caller's citation: an answer's numbered passages. */
  cite?(n: number | undefined): ReactNode;
  /**
   * Draw `$…$` and `$$…$$` as equations (a notebook's Markdown), or only `$$…$$` (`displayed`: a note, where a dollar sign is
   * usually money); off, a dollar sign is only a dollar sign.
   */
  math?: boolean | "displayed";
  /** Draw no `.md` wrapper: the caller's own stylesheet styles the elements (a note's `.note-doc` in Maps and notes). */
  plain?: boolean;
  /** Draw a `[[Target]]` as the caller's element in place of the chip (implies `wikilinks`). */
  wikilink?(target: string): ReactNode;
  /** Draw an image of the text as the caller does (a file of the project is read through the bridge). */
  image?(src: string, alt: string): ReactNode;
  /** Draw a link to a file of the project as the caller does; without it, only its words are drawn. */
  link?(address: string, words: ReactNode): ReactNode;
  /** The text is a page under the page's own `h1`: its headings start one level lower. */
  page?: boolean;
}) {
  const drawing = { cite, wikilinks, wikilink, image, link };
  const body = (
    <Drawing value={drawing}>
      <Markdown
        remarkPlugins={
          math
            ? [remarkGfm, [remarkMath, { singleDollarTextMath: math !== "displayed" }]]
            : [remarkGfm]
        }
        components={{
          ...ALWAYS,
          ...(math ? MATH[math === "displayed" ? "displayed" : "any"] : {}),
          ...(image ? IMAGES : {}),
          ...(page ? PAGE : {}),
        }}
      >
        {prepareMarkdown(text, wikilinks || wikilink !== undefined)}
      </Markdown>
    </Drawing>
  );
  return plain ? body : <div className="md">{body}</div>;
}
