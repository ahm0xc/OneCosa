import type { ColumnId, Project } from "../types";
import { COLUMN_LABEL } from "./dates";
import { showNativeMenu, type NativeMenuEntry } from "./native-menu";

interface NativeTaskMenuInput {
  moveTargets: ColumnId[];
  projects: Project[];
  currentProjectId: string | null;
  x: number;
  y: number;
  onMove: (column: ColumnId) => void;
  onSetProject: (projectId: string | null) => void;
  onNewProject: () => void;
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
  entries.push({ text: "Project", submenu: buildProjectEntries(input) });
  entries.push({ text: "Edit details", action: input.onEdit });
  entries.push({ text: "Mark complete", action: input.onComplete });
  entries.push({ separator: true });
  entries.push({ text: "Delete task", action: input.onDelete });

  return showNativeMenu(input.x, input.y, entries);
}

function buildProjectEntries(input: NativeTaskMenuInput): NativeMenuEntry[] {
  const entries: NativeMenuEntry[] = [
    {
      text: "No project",
      checked: input.currentProjectId === null,
      action: () => input.onSetProject(null),
    },
  ];
  if (input.projects.length > 0) entries.push({ separator: true });
  for (const project of input.projects) {
    entries.push({
      text: project.name,
      checked: project.id === input.currentProjectId,
      action: () => input.onSetProject(project.id),
    });
  }
  entries.push({ separator: true });
  entries.push({ text: "New project…", action: input.onNewProject });
  return entries;
}
