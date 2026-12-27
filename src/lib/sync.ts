import { useEffect, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PersistedState, Project, Task } from "../types";
import { createEmptyState, loadPersisted, parsePersisted, savePersisted } from "./state";

/**
 * In the app, tasks and projects are saved to a file by the Rust side (src-tauri/src/store.rs)
 * so the MCP server can read and change them too. This module loads that file, saves every
 * change to it, and takes over changes someone else made. The browser preview has no Rust
 * side and keeps using local storage.
 */

/** The state file's contents: the board plus a counter that goes up on every write. */
type StoredState = PersistedState & { rev: number };

interface SaveOutcome {
  rev: number;
  /** Set when the file changed since we last read it; our save was dropped in favor of this. */
  conflict: StoredState | null;
}

type Adopt = (state: PersistedState) => void;

/** Marks that the tasks older versions kept in local storage were copied to the file. */
const MIGRATED_KEY = "onecosa.migrated.v1";
const STATE_CHANGED_EVENT = "state-changed";

/** The file's `rev` as of our last read or write. */
let rev = 0;
/** What the file holds, as far as we know. Saving is skipped when nothing differs. */
let lastSynced = "";
let queued: PersistedState | null = null;
let saving = false;

function serialize(state: PersistedState): string {
  return JSON.stringify(state);
}

function remember(stored: StoredState): PersistedState {
  const state = parsePersisted(stored) ?? createEmptyState();
  rev = stored.rev;
  lastSynced = serialize(state);
  return state;
}

function wasMigrated(): boolean {
  try {
    return window.localStorage.getItem(MIGRATED_KEY) !== null;
  } catch {
    return true;
  }
}

/** The board to start with. */
export async function loadInitialState(): Promise<PersistedState> {
  if (!isTauri()) return loadPersisted() ?? createEmptyState();

  try {
    let stored = await invoke<StoredState>("load_state");

    if (!wasMigrated()) {
      const legacy = loadPersisted();
      if (legacy && (legacy.tasks.length > 0 || legacy.projects.length > 0)) {
        stored = await invoke<StoredState>("import_state", { state: legacy });
      }
      // The old local storage entry is left alone as a backup.
      window.localStorage.setItem(MIGRATED_KEY, String(Date.now()));
    }

    return remember(stored);
  } catch (error) {
    console.error("Couldn't load saved tasks", error);
    return loadPersisted() ?? createEmptyState();
  }
}

async function flush(adopt: Adopt) {
  saving = true;
  try {
    while (queued) {
      const state = queued;
      queued = null;
      const json = serialize(state);
      if (json === lastSynced) continue;

      const outcome = await invoke<SaveOutcome>("save_state", { state, baseRev: rev });
      if (outcome.conflict) {
        // Something else wrote first. Its version wins, and so does anything queued after it.
        queued = null;
        adopt(remember(outcome.conflict));
      } else {
        rev = outcome.rev;
        lastSynced = json;
      }
    }
  } catch (error) {
    console.error("Couldn't save tasks", error);
  } finally {
    saving = false;
  }
}

/** Takes over a state read from the file, unless we already have that version or a newer one. */
function accept(stored: StoredState, adopt: Adopt) {
  if (stored.rev <= rev) return;
  adopt(remember(stored));
}

/**
 * Saves the board whenever it changes. `adopt` is called with the tasks and projects from
 * the file when they were changed outside this window.
 */
export function useStateSync(
  projects: Project[],
  tasks: Task[],
  activeProjectId: string,
  adopt: Adopt,
) {
  const adoptRef = useRef(adopt);
  adoptRef.current = adopt;

  useEffect(() => {
    const state: PersistedState = { version: 1, projects, tasks, activeProjectId };
    if (!isTauri()) {
      savePersisted(state);
      return;
    }
    queued = state;
    if (!saving) void flush((next) => adoptRef.current(next));
  }, [projects, tasks, activeProjectId]);

  useEffect(() => {
    if (!isTauri()) return;

    const takeOver: Adopt = (next) => adoptRef.current(next);
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void listen<StoredState>(STATE_CHANGED_EVENT, (event) => accept(event.payload, takeOver)).then(
      (stop) => {
        if (disposed) stop();
        else unlisten = stop;
      },
    );

    // A hidden window can miss the event, so look again when it comes back.
    const refresh = () => {
      if (saving) return;
      invoke<StoredState>("load_state")
        .then((stored) => {
          if (!saving) accept(stored, takeOver);
        })
        .catch((error) => console.warn("Couldn't refresh tasks", error));
    };
    window.addEventListener("focus", refresh);

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("focus", refresh);
    };
  }, []);
}
