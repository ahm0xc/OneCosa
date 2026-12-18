import { play, unlock } from "cuelume";

export type TaskMoveDirection = "forward" | "back";

/** Run from the first user gesture so cues fired outside DOM events (native menus) can sound. */
export function warmTaskSounds(): void {
  void unlock();
}

/** Primary submit: creating and saving a task. */
export function playTaskCreated(): void {
  play("tap");
}

/** The composer enters edit mode for a task. */
export function playTaskEditOpened(): void {
  play("open", { emphasis: "subtle" });
}

export function playTaskSaved(): void {
  play("tap");
}

/** Ticking a task's completion circle. */
export function playTaskCompleted(): void {
  play("toggle");
}

/** Destructive task deletion. */
export function playTaskDeleted(): void {
  play("close", { emphasis: "strong" });
}

/** Reordering or moving a task to another column. */
export function playTaskMoved(direction: TaskMoveDirection): void {
  play("select", { direction });
}
