import { useEffect } from "react";
import { useRequest } from "../bridge/bridge";
import { PRODUCT_VERSION } from "../product";

const AGAIN_MS = 6 * 60 * 60 * 1000;

/** The newest version an installed application found by itself. The server asks once a day, however often this does. */
export function useNewestVersion() {
  const found = useRequest("app.versions.newest", { have: PRODUCT_VERSION });
  const { reload } = found;
  useEffect(() => {
    const timer = setInterval(reload, AGAIN_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return found;
}
