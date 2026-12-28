import { useCallback, useEffect, useRef, useState } from "react";
import type { FarJob } from "../computers/types";
import { takeWantedJob } from "../computers/wanted-job";

/** The job of this file that the person sends again from the page of a computer: `open` shows the window that asks what changes. */
export function useSentAgain(
  path: string | undefined,
  open: (job: FarJob) => void,
): { readonly job: FarJob | undefined; clear(): void } {
  const [job, setJob] = useState<FarJob>();
  const show = useRef(open);
  show.current = open;
  useEffect(() => {
    const take = () => {
      const wanted = takeWantedJob(path);
      if (wanted === undefined) return;
      setJob(wanted);
      show.current(wanted);
    };
    take();
    window.addEventListener("kinquiria-job", take);
    return () => window.removeEventListener("kinquiria-job", take);
  }, [path]);
  return { job, clear: useCallback(() => setJob(undefined), []) };
}
