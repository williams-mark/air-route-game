import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
import "./shell.css";
import "./ui/buttons.css";
import { installClickSound } from "./ui/clickSound";
import { useUi } from "./store";

installClickSound(() => { const s = useUi.getState(); return { on: s.soundOn, volume: s.soundVolume }; });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
