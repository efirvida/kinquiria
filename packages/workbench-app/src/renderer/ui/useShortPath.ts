import { useRequest } from "../bridge/bridge";
import { isDesktop } from "../bridge/native";
import { shortPath } from "./paths";

/** Says a folder of this computer as a person reads it (`~/Documents`). In a browser it is said whole: the home is of another. */
export function useShortPath(): (path: string | undefined) => string {
  const { data } = useRequest("project.session", isDesktop() ? {} : null);
  return (path = "") => shortPath(path, data?.home);
}
