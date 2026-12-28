import { lazy } from "react";
import { languageOf } from "../../languages";
import { TextBody } from "../shared/text/TextBody";
import type { ViewerProps } from "../types";

const LeanViewer = lazy(() => import("./lean/LeanViewer"));

/** A text file in the editor (files-text.html). One of proofs has its goals beside it (files-lean.html). */
export default function TextViewer(props: ViewerProps) {
  return languageOf(props.document.path).id === "lean4" && props.document.text !== undefined ? (
    <LeanViewer {...props} />
  ) : (
    <TextBody {...props} />
  );
}
