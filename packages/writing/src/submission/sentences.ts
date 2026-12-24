/** Sentences that read like a claim and rest on nothing the project keeps (ADR-0023 decision 6): a proposal, by its words. */
import { argumentsOf, bodyOf, type LatexDocument, proseOf, type Span } from "@kinquiria/formats";
import { tight } from "./finding.js";
import { blankOut, HEADINGS } from "./requirements.js";

const CLAIMS =
  /\b(?:shows?|demonstrates?|confirms?|proves?|reveals?|indicates?|suggests?) that\b|\b(?:significantly|markedly|substantially)\b|\b(?:higher|lower|longer|shorter|greater|better|worse|larger|smaller|faster|slower) than\b|\bis (?:robust|caused|due)\b|\b(?:muestran?|demuestran?|confirman?|indican?|sugieren?|revelan?) que\b|\bsignificativamente\b|\b(?:mayor|menor|mejor|peor) que\b/i;
const RESTS = /\\(?:[A-Za-z]*cite[a-z]*|kq[a-z]+|(?:eq|auto|c|C)?ref)\b/;

/** At most `most` of them, in the order of the text. Sentences with a citation, a value or a figure are left out. */
export function claimLikeSentences(document: LatexDocument, most: number): Span[] {
  const { visible } = document;
  const prose = proseOf(blankOut(visible, argumentsOf(visible, HEADINGS)));
  const { from, to } = bodyOf(visible);
  const found: Span[] = [];
  for (const match of prose
    .slice(from, to)
    .matchAll(/\S(?:(?!\n\s*\n)[\s\S])*?(?:[.?!](?=\s|$)|(?=\n\s*\n)|$)/g)) {
    const span = tight(document.text, {
      from: from + match.index,
      to: from + match.index + match[0].length,
    });
    if (!CLAIMS.test(match[0]) || RESTS.test(visible.slice(span.from, span.to))) continue;
    found.push(span);
    if (found.length === most) break;
  }
  return found;
}
