export type ColumnId = "later" | "week" | "today";

export interface DragTarget {
  columnId: ColumnId;
  index: number;
}

export interface TaskDragState {
  taskId: string;
  sourceColumn: ColumnId;
  height: number;
  target: DragTarget | null;
}

export type ProjectColor = "ink" | "charcoal" | "graphite" | "pewter" | "ash" | "silver";

export interface Project {
  id: string;
  name: string;
  logo: string | null;
  color: ProjectColor;
  createdAt: number;
}

export interface Task {
  id: string;
  title: string;
  projectId: string | null;
  dueDate: string | null;
  column: ColumnId;
  createdAt: number;
  completedAt: number | null;
}

export interface PersistedState {
  version: 1;
  projects: Project[];
  tasks: Task[];
  activeProjectId: string;
}

export interface NewProjectInput {
  name: string;
  logo: string | null;
  color: ProjectColor;
}

export interface TaskPatch {
  title: string;
  projectId: string | null;
  dueDate: string | null;
  column: ColumnId;
}
