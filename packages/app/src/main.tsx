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
import "@fontsource/fredoka/latin-500.css";
import "@fontsource/fredoka/latin-600.css";
import "@fontsource/fredoka/latin-700.css";
import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-600.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-800.css";
import "./skins/budget.css";
import "./skins/hall.css";
import "./skins/model.css";
import { installClickSound } from "./ui/clickSound";
import { useUi } from "./store";

installClickSound(() => { const s = useUi.getState(); return { on: s.soundOn, volume: s.soundVolume }; });

// The map draws airport labels into a WebGL glyph atlas once, so Inter must be loaded before the map mounts or the labels
// keep the fallback font; the model-airport look's faces load too, so its first frame is not drawn in a fallback.
// Bundled faces load in milliseconds; the timeout only guards a browser that never settles.
const FACES = ["600 14px Inter", "700 14px Inter", "700 14px 'JetBrains Mono'", "600 14px Fredoka", "400 14px Nunito", "800 14px Nunito"];
const fontsReady = Promise.race([
  Promise.all(FACES.map((f) => document.fonts.load(f))),
  new Promise((r) => setTimeout(r, 1500)),
]).catch(() => undefined);

void fontsReady.then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
