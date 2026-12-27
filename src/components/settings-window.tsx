import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getName, getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, CircleCheck, Copy, Download, LoaderCircle, RefreshCw } from "lucide-react";
import { useAppSettings } from "../lib/app-settings";
import { isWindows } from "../lib/platform";
import { useManualUpdate } from "../lib/updater";

const GITHUB_URL = "https://github.com/ahm0xc/OneCosa";

function openExternal(url: string) {
  if (isTauri()) {
    void openUrl(url).catch((error) => console.error("Couldn't open link", error));
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** lucide-react ships no brand icons, so the GitHub mark is inlined. */
function GithubMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

function useAppInfo() {
  const [info, setInfo] = useState({ name: "OneCosa", version: "" });

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    Promise.all([getName(), getVersion()])
      .then(([name, version]) => {
        if (!cancelled) setInfo({ name, version });
      })
      .catch((error) => console.warn("Couldn't read app info", error));
    return () => {
      cancelled = true;
    };
  }, []);

  return info;
}

/**
 * Copies the entry an AI assistant needs in its MCP settings to start OneCosa's MCP server,
 * which is this same app run with `--mcp`.
 */
function useMcpConfigCopy() {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = window.setTimeout(() => setStatus("idle"), 4000);
    return () => window.clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    try {
      const server = isTauri()
        ? await invoke<{ command: string; args: string[] }>("mcp_command")
        : { command: "/Applications/OneCosa.app/Contents/MacOS/onecosa", args: ["--mcp"] };
      const config = { mcpServers: { onecosa: server } };
      await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
      setStatus("copied");
    } catch (error) {
      console.error("Couldn't copy the MCP config", error);
      setStatus("failed");
    }
  };

  return { status, copy };
}

function SettingsSwitch({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`settings-row settings-row-switch ${disabled ? "is-disabled" : ""}`.trim()}>
      <span className="settings-update-copy">
        <span className="settings-label">{label}</span>
        <span className="settings-status">{description}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export function SettingsWindow() {
  const { name, version } = useAppInfo();
  const { settings, loaded, update } = useAppSettings();
  const { state, checkForUpdate, installUpdate } = useManualUpdate();
  const mcp = useMcpConfigCopy();

  useEffect(() => {
    document.title = "Settings";
    // Cmd+W (Ctrl+W on Windows) / Escape close the window like any native settings window.
    const handleKeyDown = (event: KeyboardEvent) => {
      const closeChord = event.key.toLowerCase() === "w" && (isWindows ? event.ctrlKey : event.metaKey);
      if (event.key === "Escape" || closeChord) {
        event.preventDefault();
        if (isTauri()) {
          void getCurrentWindow().close();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const busy = state.phase === "checking" || state.phase === "downloading";
  const canInstall = state.phase === "available";

  let statusLine: string;
  let statusTone: "" | "is-positive" | "is-error" = "";
  switch (state.phase) {
    case "checking":
      statusLine = "Checking for updates…";
      break;
    case "up-to-date":
      statusLine = "You're on the latest version.";
      statusTone = "is-positive";
      break;
    case "available":
      statusLine = state.message ?? `Version ${state.version} is ready to install.`;
      statusTone = state.message ? "is-error" : "is-positive";
      break;
    case "downloading":
      statusLine =
        state.progress === null ? "Downloading the update…" : `Downloading the update… ${Math.round(state.progress * 100)}%`;
      break;
    case "error":
      statusLine = state.message ?? "Couldn't check for updates.";
      statusTone = "is-error";
      break;
    default:
      statusLine = "See if a newer release is available.";
  }

  return (
    <main className="settings">
      <header className="settings-hero">
        <img className="settings-icon" src="/favicon.svg" alt="" draggable={false} />
        <h1 className="settings-name">{name}</h1>
        <p className="settings-tagline">A calm three-column task board for Later, This Week, and Today.</p>
      </header>

      <section className="settings-group" aria-label="About">
        <div className="settings-row">
          <span className="settings-label">Version</span>
          <span className="settings-value">{version || "—"}</span>
        </div>
      </section>

      <section
        className="settings-group"
        aria-label={isWindows ? "System tray" : "Menu bar and Dock"}
        aria-busy={!loaded}
      >
        <SettingsSwitch
          label={isWindows ? "Keep in system tray" : "Show in menu bar"}
          description={
            isWindows
              ? settings.showMenuBarIcon
                ? "Closing the window keeps OneCosa running in the tray."
                : "Closing the window quits OneCosa."
              : "Show the OneCosa icon in the menu bar."
          }
          checked={settings.showMenuBarIcon}
          disabled={!loaded}
          onChange={(showMenuBarIcon) => update({ showMenuBarIcon })}
        />
        {/* Windows has no Dock: with the tray icon off, closing the window quits. */}
        {isWindows ? null : <SettingsSwitch
          label="Keep in Dock"
          description={
            settings.showMenuBarIcon
              ? "Keep the Dock icon after you close the window."
              : "Always on while the menu bar icon is hidden, so you can reopen the app."
          }
          checked={settings.keepInDock || !settings.showMenuBarIcon}
          disabled={!loaded || !settings.showMenuBarIcon}
          onChange={(keepInDock) => update({ keepInDock })}
        />}
      </section>

      <section className="settings-group" aria-label="AI assistants">
        <div className="settings-row settings-row-update">
          <div className="settings-update-copy">
            <span className="settings-label">AI assistants</span>
            <span
              className={`settings-status ${mcp.status === "failed" ? "is-error" : ""}`.trim()}
              role="status"
              aria-live="polite"
            >
              {mcp.status === "copied"
                ? "Copied. Paste it into your MCP settings."
                : mcp.status === "failed"
                  ? "Couldn't copy the config."
                  : "Connect Claude and other MCP clients."}
            </span>
          </div>
          <button type="button" className="button-secondary" onClick={() => void mcp.copy()}>
            {mcp.status === "copied" ? (
              <Check size={16} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>Copy config</span>
          </button>
        </div>
      </section>

      <section className="settings-group" aria-label="Updates">
        <div className="settings-row settings-row-update">
          <div className="settings-update-copy">
            <span className="settings-label">Software update</span>
            <span className={`settings-status ${statusTone}`.trim()} role="status" aria-live="polite">
              {state.phase === "up-to-date" ? (
                <CircleCheck size={13} strokeWidth={1.5} aria-hidden="true" />
              ) : null}
              {statusLine}
            </span>
          </div>

          {canInstall ? (
            <button type="button" className="button-primary" onClick={() => void installUpdate()}>
              <Download size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>Update now</span>
            </button>
          ) : (
            <button type="button" className="button-secondary" disabled={busy} onClick={() => void checkForUpdate()}>
              {busy ? (
                <LoaderCircle className="settings-spinner" size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{busy ? (state.phase === "downloading" ? "Updating…" : "Checking…") : "Check for updates"}</span>
            </button>
          )}
        </div>

        {state.phase === "downloading" ? (
          <div
            className="update-progress settings-progress"
            role="progressbar"
            aria-label="Downloading update"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={state.progress === null ? undefined : Math.round(state.progress * 100)}
          >
            <div
              className={`update-progress-bar ${state.progress === null ? "is-indeterminate" : ""}`.trim()}
              style={state.progress === null ? undefined : { width: `${state.progress * 100}%` }}
            />
          </div>
        ) : null}
      </section>

      <footer className="settings-foot">
        <div className="settings-actions">
          <button type="button" className="button-secondary" onClick={() => openExternal(GITHUB_URL)}>
            <GithubMark />
            <span>GitHub</span>
          </button>
        </div>
        <p className="settings-copy">Copyright © 2026 OneCosa</p>
      </footer>
    </main>
  );
}
