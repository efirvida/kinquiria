import settings from "../../../../../../docs/design/mockups/settings.css?inline";
import { useSheet } from "../../ui/useSheet";

/** The look of Settings (settings.css of the mockups), which Welcome uses too. */
export const useSettingsSheet = (): void => useSheet(settings);
