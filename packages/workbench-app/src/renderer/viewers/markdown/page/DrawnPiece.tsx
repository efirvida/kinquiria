import { useLingui } from "@lingui/react/macro";
import { memo, useMemo } from "react";
import { MarkdownText } from "../../../ui/Markdown";
import { Equation } from "../../../ui/Math";
import { ProjectImage } from "../../../ui/ProjectImage";
import { ProjectLink } from "../../../ui/ProjectLink";
import { drawnBlock, drawnInset } from "./drawn";

/** What the page shows of a piece that is written in its own way. Its text is all that it depends on: a letter elsewhere is not its own. */
export const DrawnPiece = memo(function DrawnPiece({
  source,
  inline,
  path,
  onOpen,
}: {
  source: string;
  inline: boolean;
  path: string;
  onOpen(address: string): void;
}) {
  const { t } = useLingui();
  const drawn = useMemo(() => (inline ? drawnInset(source) : drawnBlock(source)), [inline, source]);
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
});
