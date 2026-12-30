import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PRODUCT_NAME } from "./product";
import "./app.css";
import "./startup.css";
import { I18nProvider } from "@lingui/react";
import { applyStoredAppearance } from "./appearance/appearance";
import { i18n } from "./i18n/language";
import { startLanguage } from "./i18n/start";
import { createTransport } from "./transport";
import { hearKeysFirst } from "./ui/own-keys";

applyStoredAppearance();
hearKeysFirst();
document.title = PRODUCT_NAME;
const container = document.getElementById("root");
if (!container) throw new Error("missing #root");
const bridge = createTransport();
await startLanguage();
createRoot(container).render(
  <I18nProvider i18n={i18n}>
    <App bridge={bridge} />
  </I18nProvider>,
);
