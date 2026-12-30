import { useLingui } from "@lingui/react/macro";
import { MarkdownText } from "../../../ui/Markdown";
import { Equation } from "../../../ui/Math";
import { ProjectImage } from "../../../ui/ProjectImage";
import { ProjectLink } from "../../../ui/ProjectLink";
import type { Drawn } from "./drawn";

/** What the page shows of a piece that is written in its own way. */
export function DrawnPiece({
  drawn,
  source,
  inline,
  path,
  onOpen,
}: {
  drawn: Drawn;
  source: string;
  inline: boolean;
  path: string;
  onOpen(address: string): void;
}) {
  const { t } = useLingui();
  if (drawn.kind === "break") return <br />;
  const Box = inline ? "span" : "div";
  const own = inline ? "md-inset" : "md-piece";
  if (drawn.kind === "math")
    return (
      <Box className={own} role="button" aria-label={t`Formula`}>
        <Equation src={drawn.latex} display={!inline} />
      </Box>
    );
  if (drawn.kind === "image")
    return (
      <Box className={own}>
        <ProjectImage from={path} src={drawn.src} alt={drawn.alt} />
      </Box>
    );
  if (drawn.kind === "page")
    return (
      <Box className={own}>
        <MarkdownText
          plain
          page
          math
          text={source}
          link={(address, words) => (
            <ProjectLink from={path} address={address} open={() => onOpen(address)}>
              {words}
            </ProjectLink>
          )}
          image={(src, alt) => <ProjectImage from={path} src={src} alt={alt} />}
        />
      </Box>
    );
  return <Box className={`${own} is-source`}>{source}</Box>;
}
