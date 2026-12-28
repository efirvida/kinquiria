import { goNotebook } from "../../route";
import type { FarJob } from "./types";

/** A job that the person sends again from another page: its script, or its notebook, takes it when it opens and asks what changes. */
let wanted: FarJob | undefined;
export const goSendAgain = (job: FarJob): void => {
  wanted = job;
  goNotebook(job.path);
  window.dispatchEvent(new Event("kinquiria-job"));
};
export const takeWantedJob = (path: string | undefined): FarJob | undefined => {
  if (wanted === undefined || wanted.path !== path) return undefined;
  const job = wanted;
  wanted = undefined;
  return job;
};
