import type { ColumnId } from "../types";
import { COLUMN_LABEL } from "./dates";
import { showNativeMenu, type NativeMenuEntry } from "./native-menu";

interface NativeTaskMenuInput {
  moveTargets: ColumnId[];
  x: number;
  y: number;
  onMove: (column: ColumnId) => void;
  onEdit: () => void;
  onComplete: () => void;
  onDelete: () => void;
}

/**
 * Shows the task's three-dot / right-click menu with the native macOS NSMenu in Tauri.
 * Falls back to the built-in web menu in browser previews.
 */
export async function showNativeTaskMenu(input: NativeTaskMenuInput): Promise<boolean> {
  const entries: NativeMenuEntry[] = [];
  for (const column of input.moveTargets) {
    entries.push({ text: `Move to ${COLUMN_LABEL[column]}`, action: () => input.onMove(column) });
  }
  entries.push({ separator: true });
  entries.push({ text: "Edit details", action: input.onEdit });
  entries.push({ text: "Mark complete", action: input.onComplete });
  entries.push({ separator: true });
  entries.push({ text: "Delete task", action: input.onDelete });

  return showNativeMenu(input.x, input.y, entries);
}
