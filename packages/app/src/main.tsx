import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
import "./shell.css";
import "./ui/buttons.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/latin-800.css";
import "@fontsource/jetbrains-mono/latin-600.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "./skins/hall.css";
import { installClickSound } from "./ui/clickSound";
import { useUi } from "./store";

installClickSound(() => { const s = useUi.getState(); return { on: s.soundOn, volume: s.soundVolume }; });

// The map draws airport labels into a WebGL glyph atlas once, so Inter must be loaded before the map mounts or the labels
// keep the fallback font. Bundled faces load in milliseconds; the timeout only guards a browser that never settles.
const fontsReady = Promise.race([
  Promise.all(["600 14px Inter", "700 14px Inter", "700 14px 'JetBrains Mono'"].map((f) => document.fonts.load(f))),
  new Promise((r) => setTimeout(r, 1500)),
]).catch(() => undefined);

void fontsReady.then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
