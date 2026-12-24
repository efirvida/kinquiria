import settings from "../../../../../../docs/design/mockups/settings.css?inline";
import appearance from "../../../../../../docs/design/mockups/settings-appearance.css?inline";
import { useSheet } from "../../ui/useSheet";

/**
 * The look of Settings (settings.css of the mockups), which Welcome uses too. `cards` adds what only Settings › Appearance has,
 * the cards of the schemes and the preview: after the rest, as its mockup loads it.
 */
export const useSettingsSheet = (cards = false): void =>
  useSheet(cards ? `${settings}\n${appearance}` : settings);
