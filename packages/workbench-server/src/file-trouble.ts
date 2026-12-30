/** What the viewers that read a file by its bytes say alike of one that cannot be shown. */
import { refusal } from "./errors.js";

/** `short`: the file ends before its time. `not`: it is not what its name says. */
export const damaged = (reason: "short" | "not"): Error =>
  reason === "short"
    ? refusal(
        "rejected",
        "The file ends before what it says it has. It may be cut, or still being written.",
      )
    : refusal("rejected", "The file is not what its name says, or it is damaged.");
