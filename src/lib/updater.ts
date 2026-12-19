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

/** Downloads and installs an update, reporting 0–1 progress, then restarts the app. */
async function downloadAndRelaunch(update: Update, onProgress: (progress: number) => void) {
  let total = 0;
  let received = 0;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
    } else if (event.event === "Progress") {
      received += event.data.chunkLength;
      if (total > 0) onProgress(Math.min(received / total, 1));
    }
  });
  await relaunch();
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
      await downloadAndRelaunch(update, (progress) => {
        setState((current) => (current ? { ...current, progress } : current));
      });
    } catch (error) {
      console.error("Update failed", error);
      setState((current) => (current ? { ...current, status: "error", progress: null } : current));
    }
  }, []);

  return { update: state, install, skip, dismiss };
}

export type ManualUpdatePhase = "idle" | "checking" | "up-to-date" | "available" | "downloading" | "error";

export interface ManualUpdateState {
  phase: ManualUpdatePhase;
  /** The release that can be installed, once one has been found. */
  version: string | null;
  /** 0–1 while downloading, or null when the total size is unknown. */
  progress: number | null;
  message: string | null;
}

const IDLE_STATE: ManualUpdateState = { phase: "idle", version: null, progress: null, message: null };

/**
 * Update flow driven by a button (the Settings window): check on demand, then install the
 * release it found. Unlike `useAppUpdate` it ignores skipped versions and also runs in dev.
 */
export function useManualUpdate() {
  const [state, setState] = useState<ManualUpdateState>(IDLE_STATE);
  const updateRef = useRef<Update | null>(null);

  const checkForUpdate = useCallback(async () => {
    if (!("__TAURI_INTERNALS__" in window)) {
      setState({ ...IDLE_STATE, phase: "error", message: "Update checks only work in the desktop app." });
      return;
    }

    setState({ ...IDLE_STATE, phase: "checking" });
    try {
      const update = await check();
      if (!update) {
        updateRef.current = null;
        setState({ ...IDLE_STATE, phase: "up-to-date" });
        return;
      }
      updateRef.current = update;
      setState({ ...IDLE_STATE, phase: "available", version: update.version });
    } catch (error) {
      console.warn("Update check failed", error);
      setState({ ...IDLE_STATE, phase: "error", message: "Couldn't check for updates. Check your connection." });
    }
  }, []);

  const installUpdate = useCallback(async () => {
    const update = updateRef.current;
    if (!update) return;

    setState({ ...IDLE_STATE, phase: "downloading", version: update.version });
    try {
      await downloadAndRelaunch(update, (progress) => {
        setState((current) => (current.phase === "downloading" ? { ...current, progress } : current));
      });
    } catch (error) {
      console.error("Update failed", error);
      setState({
        ...IDLE_STATE,
        phase: "available",
        version: update.version,
        message: "The update couldn't be installed. Try again.",
      });
    }
  }, []);

  return { state, checkForUpdate, installUpdate };
}
