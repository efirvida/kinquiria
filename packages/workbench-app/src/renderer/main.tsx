import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PRODUCT_NAME } from "./product";
import "./app.css";
import "./startup.css";
import { applyStoredAppearance } from "./appearance/appearance";
import { createTransport } from "./transport";

applyStoredAppearance();
document.title = PRODUCT_NAME;
const container = document.getElementById("root");
if (!container) throw new Error("missing #root");
createRoot(container).render(<App bridge={createTransport()} />);
