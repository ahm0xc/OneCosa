import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * OneCosa runs on macOS and Windows. macOS keeps its native traffic lights, app menu and
 * Dock; Windows has none of those, so the frontend draws its own title-bar controls and a
 * Settings button there.
 */
export const isWindows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

/** Marks <html> so styles.css can adapt the title bar: `:root[data-platform="windows"]`. */
export function applyPlatformAttribute() {
  document.documentElement.dataset.platform = isWindows ? "windows" : "macos";
}

/** Opens the Settings window. On macOS the native app menu (Cmd+,) does this instead. */
export function openSettingsWindow() {
  if (!isTauri()) return;
  void invoke("open_settings_window").catch((error) =>
    console.error("Couldn't open settings", error),
  );
}

/** Browser shortcuts WebView2 would otherwise act on: reload, print, find, downloads, view source, caret browsing. */
const BROWSER_CTRL_KEYS = new Set(["r", "p", "f", "g", "j", "u"]);
const BROWSER_PLAIN_KEYS = new Set(["F3", "F5", "F7"]);

/**
 * WebView2 behaves like a browser tab unless told otherwise: right-click offers
 * Back / Refresh / Print, and Ctrl+R reloads the board. Release builds on Windows switch
 * that off so the window acts like an app. Text fields keep their cut/copy/paste menu, and
 * dev builds keep everything for debugging.
 */
export function guardWebviewDefaults() {
  if (!isWindows || !isTauri() || !import.meta.env.PROD) return;

  window.addEventListener("contextmenu", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    event.preventDefault();
  });

  window.addEventListener(
    "keydown",
    (event) => {
      const browserChord =
        BROWSER_PLAIN_KEYS.has(event.key) ||
        (event.ctrlKey && !event.altKey && BROWSER_CTRL_KEYS.has(event.key.toLowerCase()));
      if (browserChord) event.preventDefault();
    },
    true,
  );
}
