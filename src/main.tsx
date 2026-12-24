import "@fontsource-variable/geist/wght.css";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app";
import { SettingsWindow } from "./components/settings-window";
import { applyPlatformAttribute, guardWebviewDefaults } from "./lib/platform";

applyPlatformAttribute();
guardWebviewDefaults();

// The Settings window loads this same bundle with `?view=settings`.
const isSettingsView = new URLSearchParams(window.location.search).get("view") === "settings";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isSettingsView ? <SettingsWindow /> : <App />}</React.StrictMode>,
);
