import { useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

/** Mirrors `Settings` in src-tauri/src/lib.rs, which owns and persists these. */
export interface AppSettings {
  showMenuBarIcon: boolean;
  keepInDock: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  showMenuBarIcon: true,
  keepInDock: false,
};

/** Reads the app preferences and saves changes straight away, with no Save button. */
export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [loaded, setLoaded] = useState(!isTauri());

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    invoke<AppSettings>("get_settings")
      .then((value) => {
        if (!cancelled) setSettings(value);
      })
      .catch((error) => console.warn("Couldn't read settings", error))
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const update = useCallback(
    (patch: Partial<AppSettings>) => {
      const previous = settings;
      const next = { ...settings, ...patch };
      setSettings(next);
      if (!isTauri()) return;
      invoke<AppSettings>("update_settings", { settings: next }).catch((error) => {
        console.error("Couldn't save settings", error);
        setSettings(previous);
      });
    },
    [settings],
  );

  return { settings, loaded, update };
}
