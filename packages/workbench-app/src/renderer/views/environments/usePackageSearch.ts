import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";

/** The pause after the last key before conda-forge is asked. */
const DEBOUNCE_MS = 350;
/** What the server accepts as a search; anything else is only looked for among what is installed. */
const SEARCHABLE = /^[A-Za-z0-9*][A-Za-z0-9._*-]{0,59}$/;

export type Found = Methods["environments.search"]["result"];

/** What conda-forge has for a text, asked after a pause; without the packages `environment` has already. `again` asks once more. */
export function usePackageSearch(
  text: string,
  environment: string | undefined,
  again = 0,
): { found: Found | undefined; asking: boolean; failure: string | undefined } {
  const bridge = useBridge();
  const [state, setState] = useState<{ query: string; found?: Found; failure?: string }>();
  const query = text.trim();
  const asks = SEARCHABLE.test(query);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` asks again after a package was added
  useEffect(() => {
    if (!asks) return;
    let current = true;
    const timer = setTimeout(() => {
      bridge
        .request("environments.search", {
          ...(environment === undefined ? {} : { name: environment }),
          query,
        })
        .then(
          (found) => current && setState({ query, found }),
          (error: unknown) => current && setState({ query, failure: messageOf(error) }),
        );
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [bridge, query, asks, environment, again]);
  return {
    found: asks ? state?.found : undefined,
    asking: asks && state?.query !== query,
    failure: asks && state?.query === query ? state.failure : undefined,
  };
}
