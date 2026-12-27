import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ColumnId,
  DragTarget,
  NewProjectInput,
  PersistedState,
  Project,
  Task,
  TaskDragState,
  TaskPatch,
} from "./types";
import { isWindows, openSettingsWindow } from "./lib/platform";
import { COLUMN_IDS, classifyDate, dateKeyFromDate, relocateTask } from "./lib/dates";
import { makeId } from "./lib/state";
import { useStateSync } from "./lib/sync";
import {
  playTaskCreated,
  playTaskDeleted,
  playTaskEditOpened,
  playTaskMoved,
  playTaskSaved,
  warmTaskSounds,
} from "./lib/sounds";
import { Header } from "./components/header";
import { Board } from "./components/board";
import { Composer } from "./components/composer";
import { ProjectDialog } from "./components/dialogs";
import { UpdateDialog } from "./components/update-dialog";
import { useAppUpdate } from "./lib/updater";
import "./styles.css";

type ProjectDialogState =
  | { mode: "create"; assignTaskId?: string }
  | { mode: "edit"; projectId: string; confirmDelete?: boolean }
  | null;

/** Moves a task to the front of its column while leaving the order of every other task intact. */
function bringToFront(tasks: Task[], taskId: string, update: (task: Task) => Task): Task[] {
  const index = tasks.findIndex((task) => task.id === taskId);
  if (index === -1) return tasks;
  const updated = update(tasks[index]);
  return [updated, ...tasks.slice(0, index), ...tasks.slice(index + 1)];
}

/**
 * Drops a task at a visible position inside a column while keeping every other task in place.
 * `target.index` is the slot among the visible cards (dragged task excluded), matching the
 * placeholder that was shown under the pointer. Hidden tasks (other project or completed)
 * stay where they are in the full list.
 */
function placeTaskAtTarget(
  allTasks: Task[],
  visibleTasks: Task[],
  taskId: string,
  target: DragTarget,
  today: string,
): Task[] {
  const dragged = allTasks.find((task) => task.id === taskId && task.completedAt === null);
  if (!dragged) return allTasks;

  const visibleInColumn = visibleTasks.filter(
    (task) => task.column === target.columnId && task.id !== taskId,
  );
  const index = Math.max(0, Math.min(target.index, visibleInColumn.length));
  const beforeAnchor = index < visibleInColumn.length ? visibleInColumn[index] : null;
  const afterAnchor =
    index === visibleInColumn.length && visibleInColumn.length > 0
      ? visibleInColumn[visibleInColumn.length - 1]
      : null;

  const moved = relocateTask(dragged, target.columnId, today);
  const without = allTasks.filter((task) => task.id !== taskId);

  let insertAt: number;
  if (beforeAnchor) {
    const anchorIndex = without.findIndex((task) => task.id === beforeAnchor.id);
    insertAt = anchorIndex === -1 ? without.length : anchorIndex;
  } else if (afterAnchor) {
    const anchorIndex = without.findIndex((task) => task.id === afterAnchor.id);
    insertAt = anchorIndex === -1 ? without.length : anchorIndex + 1;
  } else {
    const firstOpenInColumn = without.findIndex(
      (task) => task.column === target.columnId && task.completedAt === null,
    );
    insertAt = firstOpenInColumn === -1 ? 0 : firstOpenInColumn;
  }

  return [...without.slice(0, insertAt), moved, ...without.slice(insertAt)];
}

function useTodayKey(): string {
  const [today, setToday] = useState(() => dateKeyFromDate(new Date()));

  useEffect(() => {
    let timer = 0;

    const sync = () => setToday(dateKeyFromDate(new Date()));

    const scheduleMidnight = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      timer = window.setTimeout(() => {
        sync();
        scheduleMidnight();
      }, Math.max(1000, next.getTime() - now.getTime()));
    };

    scheduleMidnight();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return today;
}

export default function App({ initial }: { initial: PersistedState }) {
  const today = useTodayKey();

  const [projects, setProjects] = useState<Project[]>(initial.projects);
  const [tasks, setTasks] = useState<Task[]>(initial.tasks);
  const [activeProjectId, setActiveProjectId] = useState<string>(initial.activeProjectId);

  const [composerFocusKey, setComposerFocusKey] = useState(0);
  const [drag, setDrag] = useState<TaskDragState | null>(null);

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editFocusKey, setEditFocusKey] = useState(0);
  const [projectDialog, setProjectDialog] = useState<ProjectDialogState>(null);
  const { update, install: installUpdate, skip: skipUpdate, dismiss: dismissUpdate } = useAppUpdate();

  const scrollColumnToTop = useCallback((column: ColumnId) => {
    window.requestAnimationFrame(() => {
      const list = document.querySelector<HTMLElement>(`.column-${column} .column-list`);
      if (!list) return;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      list.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    });
  }, []);

  // If the active project disappears, fall back to showing everything.
  useEffect(() => {
    if (activeProjectId !== "all" && !projects.some((project) => project.id === activeProjectId)) {
      setActiveProjectId("all");
    }
  }, [activeProjectId, projects]);

  // Saves every change, and takes over tasks and projects changed outside the window,
  // for example by an AI assistant through the MCP server.
  useStateSync(projects, tasks, activeProjectId, (saved) => {
    setProjects(saved.projects);
    setTasks(saved.tasks);
  });

  // Dropping an image outside a logo field should never navigate the webview to that file.
  useEffect(() => {
    const guardFileDrop = (event: DragEvent) => {
      if (!event.dataTransfer || !Array.from(event.dataTransfer.types).includes("Files")) return;
      event.preventDefault();
      if (event.type === "dragover") event.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", guardFileDrop);
    window.addEventListener("drop", guardFileDrop);
    return () => {
      window.removeEventListener("dragover", guardFileDrop);
      window.removeEventListener("drop", guardFileDrop);
    };
  }, []);

  // Unlock Web Audio on the first interaction so cues from native-menu callbacks can play.
  useEffect(() => {
    let warmed = false;
    const warm = () => {
      if (warmed) return;
      warmed = true;
      warmTaskSounds();
    };
    window.addEventListener("pointerdown", warm, true);
    window.addEventListener("keydown", warm, true);
    return () => {
      window.removeEventListener("pointerdown", warm, true);
      window.removeEventListener("keydown", warm, true);
    };
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      // Ctrl+, opens Settings on Windows; on macOS the native app menu owns Cmd+,.
      if (isWindows && event.key === ",") {
        event.preventDefault();
        openSettingsWindow();
        return;
      }
      if (event.key.toLowerCase() !== "k") return;
      if (document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      setComposerFocusKey((value) => value + 1);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const openTasks = useMemo(() => tasks.filter((task) => task.completedAt === null), [tasks]);

  const visibleTasks = useMemo(
    () =>
      activeProjectId === "all"
        ? openTasks
        : openTasks.filter((task) => task.projectId === activeProjectId),
    [openTasks, activeProjectId],
  );

  const activeProject =
    activeProjectId === "all"
      ? null
      : projects.find((project) => project.id === activeProjectId) ?? null;

  const editingTask = editingTaskId
    ? tasks.find((task) => task.id === editingTaskId && task.completedAt === null) ?? null
    : null;

  // If the task being edited is completed or removed, leave edit mode.
  useEffect(() => {
    if (editingTaskId && !editingTask) setEditingTaskId(null);
  }, [editingTaskId, editingTask]);

  const projectInDialog =
    projectDialog?.mode === "edit"
      ? projects.find((project) => project.id === projectDialog.projectId) ?? null
      : null;

  const openCreateProject = () => setProjectDialog({ mode: "create" });

  const openTaskEditor = (taskId: string) => {
    setProjectDialog(null);
    setEditingTaskId(taskId);
    setEditFocusKey((value) => value + 1);
    playTaskEditOpened();
  };

  const handleCreateTask = (input: {
    title: string;
    projectId: string | null;
    dueDate: string | null;
  }) => {
    const title = input.title.trim();
    if (!title) return;

    const projectId =
      input.projectId && projects.some((project) => project.id === input.projectId)
        ? input.projectId
        : null;
    const dueDate = input.dueDate;
    const column: ColumnId = dueDate ? classifyDate(dueDate, today) : "later";

    const task: Task = {
      id: makeId("task"),
      title,
      projectId,
      dueDate,
      column,
      createdAt: Date.now(),
      completedAt: null,
    };

    setTasks((previous) => [task, ...previous]);
    scrollColumnToTop(column);
    playTaskCreated();
  };

  const handleSetTaskProject = (taskId: string, projectId: string | null) => {
    if (projectId !== null && !projects.some((project) => project.id === projectId)) return;
    const task = tasks.find((entry) => entry.id === taskId);
    if (!task || task.completedAt !== null || task.projectId === projectId) return;

    setTasks((previous) =>
      previous.map((entry) => (entry.id === taskId ? { ...entry, projectId } : entry)),
    );
  };

  const handleSaveProject = (projectId: string | undefined, input: NewProjectInput) => {
    const name = input.name.trim();
    if (!name) return;

    if (projectId) {
      setProjects((previous) =>
        previous.map((project) =>
          project.id === projectId
            ? { ...project, name, logo: input.logo, color: input.color }
            : project,
        ),
      );
      setProjectDialog(null);
      return;
    }

    const project: Project = {
      id: makeId("project"),
      name,
      logo: input.logo,
      color: input.color,
      createdAt: Date.now(),
    };

    setProjects((previous) => [...previous, project]);
    const assignTaskId = projectDialog?.mode === "create" ? projectDialog.assignTaskId : undefined;
    if (assignTaskId) {
      setTasks((previous) =>
        previous.map((task) =>
          task.id === assignTaskId && task.completedAt === null
            ? { ...task, projectId: project.id }
            : task,
        ),
      );
    }
    setActiveProjectId(project.id);
    setProjectDialog(null);
  };

  const handleDeleteProject = (projectId: string) => {
    if (!projects.some((entry) => entry.id === projectId)) return;

    setProjects((previous) => previous.filter((entry) => entry.id !== projectId));
    setTasks((previous) =>
      previous.map((task) => (task.projectId === projectId ? { ...task, projectId: null } : task)),
    );
    if (activeProjectId === projectId) setActiveProjectId("all");
    setProjectDialog(null);
  };

  const handleSaveTask = (taskId: string, patch: TaskPatch) => {
    const task = tasks.find((entry) => entry.id === taskId);
    const title = patch.title.trim();
    if (!task || !title) return;

    const projectId =
      patch.projectId && projects.some((project) => project.id === patch.projectId)
        ? patch.projectId
        : null;

    const columnChanged = task.column !== patch.column;
    const applyPatch = (entry: Task): Task => ({
      ...entry,
      title,
      projectId,
      dueDate: patch.dueDate,
      column: patch.column,
    });

    setTasks((previous) =>
      columnChanged
        ? bringToFront(previous, taskId, applyPatch)
        : previous.map((entry) => (entry.id === taskId ? applyPatch(entry) : entry)),
    );
    setEditingTaskId(null);
    if (columnChanged) scrollColumnToTop(patch.column);
    playTaskSaved();
  };

  const handleMoveTask = (taskId: string, target: ColumnId) => {
    const task = tasks.find((entry) => entry.id === taskId);
    if (!task || task.completedAt !== null || task.column === target) return;

    setTasks((previous) =>
      bringToFront(previous, taskId, (entry) => relocateTask(entry, target, today)),
    );
    scrollColumnToTop(target);
    playTaskMoved(COLUMN_IDS.indexOf(target) > COLUMN_IDS.indexOf(task.column) ? "forward" : "back");
  };

  const handleDragStartTask = (taskId: string, sourceColumn: ColumnId, height: number) => {
    const columnTasks = visibleTasks.filter((task) => task.column === sourceColumn);
    const foundIndex = columnTasks.findIndex((task) => task.id === taskId);
    setDrag({
      taskId,
      sourceColumn,
      height,
      target: {
        columnId: sourceColumn,
        index: foundIndex === -1 ? 0 : foundIndex,
      },
    });
  };

  const handleDragTarget = useCallback((target: DragTarget | null) => {
    setDrag((previous) => {
      if (!previous) return previous;
      const current = previous.target;
      if (!target && !current) return previous;
      if (
        target &&
        current &&
        target.columnId === current.columnId &&
        target.index === current.index
      ) {
        return previous;
      }
      return { ...previous, target };
    });
  }, []);

  const handleDropTask = (taskId: string, target: DragTarget | null) => {
    setDrag(null);
    if (!target) return;

    const task = visibleTasks.find((entry) => entry.id === taskId);
    if (task) {
      const sourceIndex = visibleTasks
        .filter((entry) => entry.column === task.column)
        .findIndex((entry) => entry.id === taskId);
      const movedToOtherColumn = task.column !== target.columnId;
      const movedWithinColumn = target.index !== sourceIndex;
      if (movedToOtherColumn) {
        playTaskMoved(
          COLUMN_IDS.indexOf(target.columnId) > COLUMN_IDS.indexOf(task.column)
            ? "forward"
            : "back",
        );
      } else if (movedWithinColumn) {
        playTaskMoved(target.index > sourceIndex ? "forward" : "back");
      }
    }

    setTasks((previous) => placeTaskAtTarget(previous, visibleTasks, taskId, target, today));
  };

  const handleCompleteTask = (taskId: string) => {
    const task = tasks.find((entry) => entry.id === taskId);
    if (!task || task.completedAt !== null) return;

    const stamp = Date.now();
    setTasks((previous) =>
      previous.map((entry) =>
        entry.id === taskId && entry.completedAt === null
          ? { ...entry, completedAt: stamp }
          : entry,
      ),
    );
  };

  const handleDeleteTask = (taskId: string) => {
    if (!tasks.some((entry) => entry.id === taskId)) return;

    setTasks((previous) => previous.filter((entry) => entry.id !== taskId));
    if (editingTaskId === taskId) setEditingTaskId(null);
    playTaskDeleted();
  };

  return (
    <div className="app-shell">
      <Header
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={setActiveProjectId}
        onNewProject={openCreateProject}
        onEditProject={(projectId) => setProjectDialog({ mode: "edit", projectId })}
        onDeleteProject={(projectId) =>
          setProjectDialog({ mode: "edit", projectId, confirmDelete: true })
        }
      />

      <Board
        tasks={visibleTasks}
        projects={projects}
        today={today}
        activeProjectId={activeProjectId}
        activeProjectName={activeProject?.name ?? null}
        editingTaskId={editingTask?.id ?? null}
        drag={drag}
        onDragStartTask={handleDragStartTask}
        onDragTarget={handleDragTarget}
        onDropTask={handleDropTask}
        onEditTask={openTaskEditor}
        onCompleteTask={handleCompleteTask}
        onDeleteTask={handleDeleteTask}
        onMoveTask={handleMoveTask}
        onSetTaskProject={handleSetTaskProject}
        onNewProjectForTask={(taskId) => setProjectDialog({ mode: "create", assignTaskId: taskId })}
      />

      <Composer
        today={today}
        projects={projects}
        editingTask={editingTask}
        editFocusKey={editFocusKey}
        focusKey={composerFocusKey}
        defaultProjectId={activeProject?.id ?? null}
        onCreateTask={handleCreateTask}
        onSaveTask={handleSaveTask}
        onCancelEdit={() => setEditingTaskId(null)}
      />

      {projectDialog?.mode === "create" ? (
        <ProjectDialog
          key="create"
          projects={projects}
          onClose={() => setProjectDialog(null)}
          onSave={handleSaveProject}
        />
      ) : projectInDialog ? (
        <ProjectDialog
          key={`${projectInDialog.id}:${
            projectDialog?.mode === "edit" && projectDialog.confirmDelete ? "delete" : "edit"
          }`}
          project={projectInDialog}
          taskCount={tasks.filter((task) => task.projectId === projectInDialog.id).length}
          projects={projects}
          initialConfirmDelete={projectDialog?.mode === "edit" && Boolean(projectDialog.confirmDelete)}
          onClose={() => setProjectDialog(null)}
          onSave={handleSaveProject}
          onDelete={handleDeleteProject}
        />
      ) : null}

      {update ? (
        <UpdateDialog update={update} onInstall={installUpdate} onSkip={skipUpdate} onLater={dismissUpdate} />
      ) : null}
    </div>
  );
}
