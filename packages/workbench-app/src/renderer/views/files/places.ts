import { useBridge, useRequest } from "../../bridge/bridge";
import type { Place } from "./menus";

/** The setting that holds the places Files goes to without asking (ADR-0060 §4b): the person's, never the project's. */
export const REMEMBERED = "files.openWithoutAsking";

/** The places in the value of the setting. */
export const placesIn = (value: unknown): readonly Place[] =>
  typeof value === "string" && value !== "" ? (value.split(",") as Place[]) : [];

/** The places the person asked to remember, and how one is added. */
export function useRememberedPlaces(): {
  has(place: Place | undefined): boolean;
  add(place: Place): void;
} {
  const bridge = useBridge();
  const settings = useRequest("settings.get", { scope: "user" });
  const places = placesIn(settings.data?.values[REMEMBERED]?.value);
  return {
    has: (place) => place !== undefined && places.includes(place),
    add: (place) =>
      // When it cannot be kept, the question is asked again the next time.
      void bridge
        .request("settings.set", {
          scope: "user",
          key: REMEMBERED,
          value: [...new Set([...places, place])].join(","),
        })
        .then(settings.reload, () => undefined),
  };
}
