import "@fontsource-variable/geist/wght.css";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app";
import { SettingsWindow } from "./components/settings-window";
import { loadInitialState } from "./lib/sync";
import { applyPlatformAttribute, guardWebviewDefaults } from "./lib/platform";

applyPlatformAttribute();
guardWebviewDefaults();

// The Settings window loads this same bundle with `?view=settings`.
const isSettingsView = new URLSearchParams(window.location.search).get("view") === "settings";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

if (isSettingsView) {
  root.render(
    <React.StrictMode>
      <SettingsWindow />
    </React.StrictMode>,
  );
} else {
  // The board is read from the app's state file first, which takes a moment.
  void loadInitialState().then((initial) => {
    root.render(
      <React.StrictMode>
        <App initial={initial} />
      </React.StrictMode>,
    );
  });
}
