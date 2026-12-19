import { useCallback, useEffect, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

const SKIPPED_VERSION_KEY = "onecosa:skipped-update-version";

export type UpdateStatus = "available" | "downloading" | "error";

export interface UpdateState {
  version: string;
  notes: string | null;
  status: UpdateStatus;
  /** 0–1 while downloading, or null when the total size is unknown. */
  progress: number | null;
}

function readSkippedVersion(): string | null {
  try {
    return window.localStorage.getItem(SKIPPED_VERSION_KEY);
  } catch {
    return null;
  }
}

/**
 * Checks for a new release once on launch. A version the user chose to skip stays quiet;
 * a newer one prompts again. Never runs in `tauri dev` or a plain browser.
 */
export function useAppUpdate() {
  const [state, setState] = useState<UpdateState | null>(null);
  const updateRef = useRef<Update | null>(null);

  useEffect(() => {
    if (import.meta.env.DEV || !("__TAURI_INTERNALS__" in window)) return;

    let cancelled = false;
    check()
      .then((update) => {
        if (cancelled || !update) return;
        if (readSkippedVersion() === update.version) return;
        updateRef.current = update;
        setState({
          version: update.version,
          notes: update.body?.trim() || null,
          status: "available",
          progress: null,
        });
      })
      .catch((error) => {
        // Offline or no release yet: stay silent, the next launch will try again.
        console.warn("Update check failed", error);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const dismiss = useCallback(() => {
    updateRef.current = null;
    setState(null);
  }, []);

  const skip = useCallback(() => {
    const version = updateRef.current?.version;
    if (version) {
      try {
        window.localStorage.setItem(SKIPPED_VERSION_KEY, version);
      } catch {
        /* storage unavailable: the prompt just returns next launch */
      }
    }
    dismiss();
  }, [dismiss]);

  const install = useCallback(async () => {
    const update = updateRef.current;
    if (!update) return;

    setState((current) => (current ? { ...current, status: "downloading", progress: null } : current));
    try {
      let total = 0;
      let received = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          received += event.data.chunkLength;
          if (total > 0) {
            const progress = Math.min(received / total, 1);
            setState((current) => (current ? { ...current, progress } : current));
          }
        }
      });
      await relaunch();
    } catch (error) {
      console.error("Update failed", error);
      setState((current) => (current ? { ...current, status: "error", progress: null } : current));
    }
  }, []);

  return { update: state, install, skip, dismiss };
}
