import { lazy } from "react";
import { languageOf } from "../../languages";
import { TextBody } from "../shared/text/TextBody";
import type { ViewerProps } from "../types";
import { HelpedText } from "./HelpedText";

const LeanViewer = lazy(() => import("./lean/LeanViewer"));

/** A text file in the editor (files-text.html). One of proofs has its goals beside it (files-lean.html). */
export default function TextViewer(props: ViewerProps) {
  const { document, host } = props;
  const { id } = languageOf(document.path);
  if (document.text === undefined) return <TextBody {...props} />;
  if (id === "lean4") return <LeanViewer {...props} />;
  return host.help?.languages.includes(id) ? (
    <HelpedText {...props} help={host.help} />
  ) : (
    <TextBody {...props} />
  );
}
