import settings from "../../../../../../docs/design/mockups/settings.css?inline";
import appearance from "../../../../../../docs/design/mockups/settings-appearance.css?inline";
import { useSheet } from "../../ui/useSheet";

/** The look of Settings (settings.css of the mockups), which Welcome uses too. */
export const useSettingsSheet = (): void => useSheet(settings);
/** What only Settings › Appearance has: the cards of the schemes and the preview. */
export const useAppearanceSheet = (): void => useSheet(appearance);
