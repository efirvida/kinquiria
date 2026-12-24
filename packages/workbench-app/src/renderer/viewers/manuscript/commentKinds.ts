import { msg } from "@lingui/core/macro";
import type { Comment } from "./types";

/** What a comment is for, as the person says it. */
export const KIND_NAMES = {
  comment: msg`Comment`,
  question: msg`Question`,
  suggestion: msg`Suggestion`,
  todo: msg`To do`,
} as const satisfies Record<Comment["kind"], unknown>;
export const KINDS = Object.keys(KIND_NAMES) as Comment["kind"][];
