import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { autoScrollForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/utils/combine";
import {
  CalendarDays,
  CalendarRange,
  Check,
  ChevronRight,
  CircleCheck,
  FolderPlus,
  LayoutGrid,
  MoonStar,
  MoreHorizontal,
  Pencil,
  Sun,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import type { ColumnId, DragTarget, Project, Task, TaskDragState } from "../types";
import { COLUMN_IDS, COLUMN_LABEL, formatLongDate, formatShortDate } from "../lib/dates";
import { showNativeTaskMenu } from "../lib/native-task-menu";
import { playTaskCompleted } from "../lib/sounds";
import { FloatingMenu } from "./floating-menu";
import { ProjectAvatar } from "./brand";

interface ColumnMeta {
  label: string;
  icon: LucideIcon;
  emptyTitle: string;
  emptyCopy: string;
  filteredEmptyCopy: string;
}

const COLUMN_META: Record<ColumnId, ColumnMeta> = {
  later: {
    label: COLUMN_LABEL.later,
    icon: MoonStar,
    emptyTitle: "Nothing parked here",
    emptyCopy: "New tasks land here first — drag one out when you're ready",
    filteredEmptyCopy: "New tasks for this project land here first",
  },
  week: {
    label: COLUMN_LABEL.week,
    icon: CalendarRange,
    emptyTitle: "Nothing planned this week",
    emptyCopy: "Drag a task here, or give it a date before Sunday",
    filteredEmptyCopy: "Drag a task in, or pick a date before Sunday",
  },
  today: {
    label: COLUMN_LABEL.today,
    icon: Sun,
    emptyTitle: "Today is wide open",
    emptyCopy: "Drag a task here to make it today's focus",
    filteredEmptyCopy: "Drag a task here to make it today's focus",
  },
};

function isColumnId(value: unknown): value is ColumnId {
  return value === "later" || value === "week" || value === "today";
}

interface DragLocationLike {
  input: { clientY: number };
  dropTargets: Array<{ element: Element; data: Record<string | symbol, unknown> }>;
}

/**
 * Finds the column under the pointer and turns the pointer's Y position into an insertion
 * index among that column's cards (the dragged card is not rendered while dragging).
 */
function getDropTargetAtLocation(location: DragLocationLike, draggingTaskId: string): DragTarget | null {
  const columnRecord = location.dropTargets.find((target) => target.data.type === "column");
  if (!columnRecord) return null;

  const columnId = columnRecord.data.columnId;
  if (!isColumnId(columnId)) return null;

  const columnElement = columnRecord.element;
  const cards = Array.from(
    columnElement.querySelectorAll<HTMLElement>(".column-list .card[data-task-id]"),
  ).filter((card) => card.dataset.taskId !== draggingTaskId);
  const pointerY = location.input.clientY;

  let index = cards.length;
  for (let position = 0; position < cards.length; position += 1) {
    const rect = cards[position].getBoundingClientRect();
    if (pointerY < rect.top + rect.height / 2) {
      index = position;
      break;
    }
  }

  return { columnId, index };
}

interface BoardProps {
  tasks: Task[];
  projects: Project[];
  today: string;
  activeProjectId: string;
  activeProjectName: string | null;
  editingTaskId: string | null;
  drag: TaskDragState | null;
  onDragStartTask: (taskId: string, sourceColumn: ColumnId, height: number) => void;
  onDragTarget: (target: DragTarget | null) => void;
  onDropTask: (taskId: string, target: DragTarget | null) => void;
  onEditTask: (taskId: string) => void;
  onCompleteTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveTask: (taskId: string, column: ColumnId) => void;
  onSetTaskProject: (taskId: string, projectId: string | null) => void;
  onNewProjectForTask: (taskId: string) => void;
}

export function Board({
  tasks,
  projects,
  today,
  activeProjectId,
  activeProjectName,
  editingTaskId,
  drag,
  onDragStartTask,
  onDragTarget,
  onDropTask,
  onEditTask,
  onCompleteTask,
  onDeleteTask,
  onMoveTask,
  onSetTaskProject,
  onNewProjectForTask,
}: BoardProps) {
  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const showProject = activeProjectId === "all";
  const isFiltered = activeProjectId !== "all";

  // Pragmatic drag-and-drop monitor: one place that follows the drag from start to finish.
  const handlersRef = useRef({ onDragStartTask, onDragTarget, onDropTask });
  handlersRef.current = { onDragStartTask, onDragTarget, onDropTask };

  useEffect(() => {
    return monitorForElements({
      onDragStart: ({ source }) => {
        if (source.data.type !== "task") return;
        const taskId = source.data.taskId;
        const sourceColumn = source.data.columnId;
        if (typeof taskId !== "string" || !isColumnId(sourceColumn)) return;
        const height = Math.round(source.element.getBoundingClientRect().height);
        handlersRef.current.onDragStartTask(taskId, sourceColumn, height);
      },
      onDrag: ({ source, location }) => {
        if (source.data.type !== "task") return;
        const taskId = source.data.taskId;
        if (typeof taskId !== "string") return;
        handlersRef.current.onDragTarget(getDropTargetAtLocation(location.current, taskId));
      },
      onDropTargetChange: ({ source, location }) => {
        if (source.data.type !== "task") return;
        const taskId = source.data.taskId;
        if (typeof taskId !== "string") return;
        handlersRef.current.onDragTarget(getDropTargetAtLocation(location.current, taskId));
      },
      onDrop: ({ source, location }) => {
        if (source.data.type !== "task") return;
        const taskId = source.data.taskId;
        if (typeof taskId !== "string") return;
        handlersRef.current.onDropTask(taskId, getDropTargetAtLocation(location.current, taskId));
      },
    });
  }, []);

  const tasksByColumn: Record<ColumnId, Task[]> = {
    later: [],
    week: [],
    today: [],
  };

  for (const task of tasks) {
    tasksByColumn[task.column].push(task);
  }

  const placeholderHeight = drag?.height ?? null;
  const anchorActive = drag !== null && drag.target !== null;

  return (
    <main className="board" aria-label="Task board">
      {COLUMN_IDS.map((column) => {
        const columnTasks = tasksByColumn[column];
        const placeholderIndex = drag?.target?.columnId === column ? drag.target.index : null;

        return (
          <Column
            key={column}
            id={column}
            tasks={columnTasks}
            draggingTaskId={drag?.taskId ?? null}
            editingTaskId={editingTaskId}
            projects={projects}
            projectsById={projectsById}
            today={today}
            showProject={showProject}
            isFiltered={isFiltered}
            filterName={activeProjectName ?? "this project"}
            filterKey={activeProjectId}
            placeholderIndex={placeholderIndex}
            placeholderHeight={placeholderHeight}
            onEditTask={onEditTask}
            onCompleteTask={onCompleteTask}
            onDeleteTask={onDeleteTask}
            onMoveTask={onMoveTask}
            onSetTaskProject={onSetTaskProject}
            onNewProjectForTask={onNewProjectForTask}
          />
        );
      })}
      <DragAnchor active={anchorActive} />
    </main>
  );
}

interface AnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function lerpRect(from: AnchorRect, to: AnchorRect, progress: number): AnchorRect {
  return {
    left: from.left + (to.left - from.left) * progress,
    top: from.top + (to.top - from.top) * progress,
    width: from.width + (to.width - from.width) * progress,
    height: from.height + (to.height - from.height) * progress,
  };
}

const ANCHOR_TWEEN_MS = 220;
const easeOutCubic = (progress: number) => 1 - Math.pow(1 - progress, 3);

/**
 * The visible landing anchor. It sits in a fixed overlay and follows the invisible layout
 * spacer every frame, so it glides between slots and columns instead of jumping. Scroll
 * movement is tracked directly; only a change of target slot starts a short tween.
 */
function DragAnchor({ active }: { active: boolean }) {
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = anchorRef.current;
    if (!element) return;

    if (!active) {
      element.style.display = "none";
      return;
    }

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let initialized = false;
    let lastKey = "";
    let visual: AnchorRect | null = null;
    let tweenFrom: AnchorRect | null = null;
    let tweenStart = 0;

    const applyClip = (slot: HTMLElement, rect: AnchorRect) => {
      const list = slot.closest<HTMLElement>(".column-list");
      if (!list) {
        element.style.clipPath = "";
        return;
      }
      const bounds = list.getBoundingClientRect();
      const top = Math.max(0, bounds.top - rect.top);
      const right = Math.max(0, rect.left + rect.width - bounds.right);
      const bottom = Math.max(0, rect.top + rect.height - bounds.bottom);
      const left = Math.max(0, bounds.left - rect.left);
      if (top + bottom >= rect.height || left + right >= rect.width) {
        element.style.visibility = "hidden";
      } else {
        element.style.visibility = "visible";
        element.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px)`;
      }
    };

    const tick = (now: number) => {
      const slot = document.querySelector<HTMLElement>(".drop-slot");
      if (!slot) {
        initialized = false;
        visual = null;
        tweenFrom = null;
        tweenStart = 0;
        element.style.display = "none";
        frame = requestAnimationFrame(tick);
        return;
      }

      const slotRect = slot.getBoundingClientRect();
      const target: AnchorRect = {
        left: slotRect.left,
        top: slotRect.top,
        width: slotRect.width,
        height: slotRect.height,
      };
      const key = slot.dataset.slotKey ?? "";

      if (!initialized) {
        initialized = true;
        lastKey = key;
        visual = target;
        tweenFrom = null;
        tweenStart = 0;
      } else if (key !== lastKey) {
        lastKey = key;
        if (!reduceMotion && visual) {
          tweenFrom = visual;
          tweenStart = now;
        } else {
          tweenFrom = null;
          tweenStart = 0;
        }
      }

      let drawn = target;
      if (tweenFrom) {
        const progress = Math.min(1, (now - tweenStart) / ANCHOR_TWEEN_MS);
        if (progress >= 1) {
          tweenFrom = null;
          tweenStart = 0;
        } else {
          drawn = lerpRect(tweenFrom, target, easeOutCubic(progress));
        }
      }
      visual = drawn;

      element.style.display = "block";
      element.style.transform = `translate3d(${drawn.left}px, ${drawn.top}px, 0)`;
      element.style.width = `${drawn.width}px`;
      element.style.height = `${drawn.height}px`;
      if (tweenFrom) {
        element.style.clipPath = "";
        element.style.visibility = "visible";
      } else {
        applyClip(slot, drawn);
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      element.style.display = "none";
    };
  }, [active]);

  return <div ref={anchorRef} className="drop-anchor" style={{ display: "none" }} aria-hidden="true" />;
}

interface ColumnProps {
  id: ColumnId;
  tasks: Task[];
  draggingTaskId: string | null;
  editingTaskId: string | null;
  projects: Project[];
  projectsById: Map<string, Project>;
  today: string;
  showProject: boolean;
  isFiltered: boolean;
  filterName: string;
  filterKey: string;
  placeholderIndex: number | null;
  placeholderHeight: number | null;
  onEditTask: (taskId: string) => void;
  onCompleteTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveTask: (taskId: string, column: ColumnId) => void;
  onSetTaskProject: (taskId: string, projectId: string | null) => void;
  onNewProjectForTask: (taskId: string) => void;
}

function Column({
  id,
  tasks,
  draggingTaskId,
  editingTaskId,
  projects,
  projectsById,
  today,
  showProject,
  isFiltered,
  filterName,
  filterKey,
  placeholderIndex,
  placeholderHeight,
  onEditTask,
  onCompleteTask,
  onDeleteTask,
  onMoveTask,
  onSetTaskProject,
  onNewProjectForTask,
}: ColumnProps) {
  const meta = COLUMN_META[id];
  const Icon = meta.icon;
  const headingId = `column-heading-${id}`;
  const listRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLElement>(null);

  // A new project filter starts each column at the top of its list.
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [filterKey]);

  // The whole column is a drop target; the pointer position decides the landing index.
  // The list also scrolls automatically when a drag nears its top or bottom edge.
  useEffect(() => {
    const element = columnRef.current;
    const list = listRef.current;
    if (!element || !list) return;

    return combine(
      dropTargetForElements({
        element,
        getData: () => ({ type: "column", columnId: id }),
        canDrop: ({ source }) => source.data.type === "task",
      }),
      autoScrollForElements({
        element: list,
        canScroll: ({ source }) => source.data.type === "task",
      }),
    );
  }, [id]);

  const visibleCount = draggingTaskId
    ? tasks.filter((task) => task.id !== draggingTaskId).length
    : tasks.length;
  const showPlaceholder = placeholderIndex !== null && placeholderHeight !== null;
  const safePlaceholderIndex = showPlaceholder
    ? Math.max(0, Math.min(placeholderIndex, visibleCount))
    : -1;

  const rows: ReactNode[] = [];
  let visibleIndex = 0;

  for (const task of tasks) {
    const isDragOrigin = task.id === draggingTaskId;

    if (!isDragOrigin && showPlaceholder && visibleIndex === safePlaceholderIndex) {
      rows.push(
        <li
          key="__drop-slot__"
          className="drop-slot"
          data-slot-key={`${id}:${safePlaceholderIndex}`}
          style={{ height: placeholderHeight ?? undefined }}
          aria-hidden="true"
        />,
      );
    }

    rows.push(
      <li
        key={task.id}
        className={[
          "card-slot",
          isDragOrigin ? "is-drag-origin" : "",
          !isDragOrigin && visibleIndex > 0 ? "has-separator" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-hidden={isDragOrigin || undefined}
      >
        <TaskCard
          task={task}
          project={task.projectId ? projectsById.get(task.projectId) : undefined}
          projects={projects}
          today={today}
          showProject={showProject}
          isEditing={task.id === editingTaskId}
          onEditTask={onEditTask}
          onCompleteTask={onCompleteTask}
          onDeleteTask={onDeleteTask}
          onMoveTask={onMoveTask}
          onSetTaskProject={onSetTaskProject}
          onNewProjectForTask={onNewProjectForTask}
        />
      </li>,
    );

    if (!isDragOrigin) visibleIndex += 1;
  }

  if (showPlaceholder && safePlaceholderIndex === visibleIndex) {
    rows.push(
      <li
        key="__drop-slot__"
        className="drop-slot"
        data-slot-key={`${id}:${safePlaceholderIndex}`}
        style={{ height: placeholderHeight ?? undefined }}
        aria-hidden="true"
      />,
    );
  }

  const showEmpty = visibleCount === 0 && !showPlaceholder;

  return (
    <section ref={columnRef} className={`column column-${id}`} aria-labelledby={headingId}>
      <header className="column-head">
        <div className="column-title-row">
          <h2 id={headingId}>{meta.label}</h2>
          <span
            className="column-count"
            aria-label={`${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`}
          >
            {tasks.length}
          </span>
        </div>
      </header>

      <div className="column-list" ref={listRef}>
        {showEmpty ? (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">
              <Icon size={20} strokeWidth={1.5} />
            </span>
            <p className="empty-title">
              {isFiltered ? `Nothing here for ${filterName} yet` : meta.emptyTitle}
            </p>
            <p className="empty-copy">
              {isFiltered ? meta.filteredEmptyCopy : meta.emptyCopy}
            </p>
          </div>
        ) : null}
        {rows.length > 0 ? <ul className="card-list">{rows}</ul> : null}
      </div>
    </section>
  );
}

interface TaskCardProps {
  task: Task;
  project: Project | undefined;
  projects: Project[];
  today: string;
  showProject: boolean;
  isEditing: boolean;
  onEditTask: (taskId: string) => void;
  onCompleteTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveTask: (taskId: string, column: ColumnId) => void;
  onSetTaskProject: (taskId: string, projectId: string | null) => void;
  onNewProjectForTask: (taskId: string) => void;
}

function TaskCard({
  task,
  project,
  projects,
  today,
  showProject,
  isEditing,
  onEditTask,
  onCompleteTask,
  onDeleteTask,
  onMoveTask,
  onSetTaskProject,
  onNewProjectForTask,
}: TaskCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [projectsExpanded, setProjectsExpanded] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [completing, setCompleting] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const draggedRef = useRef(false);
  const completionTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (completionTimer.current !== null) window.clearTimeout(completionTimer.current);
    };
  }, []);

  // Let the strike-through draw and the card animate out before actually completing it.
  const beginComplete = () => {
    if (completing) return;
    playTaskCompleted();
    setMenuOpen(false);
    // Freeze the row's current height so CSS can animate it to zero, padding included.
    const slot = cardRef.current?.parentElement;
    slot?.style.setProperty("--slot-height", `${slot.offsetHeight}px`);
    setCompleting(true);
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 680;
    completionTimer.current = window.setTimeout(() => {
      completionTimer.current = null;
      onCompleteTask(task.id);
    }, delay);
  };

  // Register the card with Pragmatic drag-and-drop. Callbacks only touch refs/setters,
  // so the registration can stay stable while a drag is in progress.
  useEffect(() => {
    const element = cardRef.current;
    if (!element) return;

    const cleanup = draggable({
      element,
      getInitialData: () => ({ type: "task", taskId: task.id, columnId: task.column }),
      onGenerateDragPreview: () => {
        // Only the browser's drag image gets a card background; resting cards stay flat.
        element.classList.add("is-dragging");
      },
      onDragStart: () => {
        draggedRef.current = true;
        setMenuOpen(false);
      },
      onDrop: () => {
        element.classList.remove("is-dragging");
        window.setTimeout(() => {
          draggedRef.current = false;
        }, 0);
      },
    });

    return () => {
      cleanup();
      element.classList.remove("is-dragging");
    };
  }, [task.id, task.column]);

  const overdue = task.dueDate !== null && task.dueDate < today;
  const dueToday = task.dueDate === today;
  const projectLabel = project ? project.name : "";
  const showMeta = (showProject && project !== undefined) || task.dueDate !== null;
  const moveTargets = COLUMN_IDS.filter((column) => column !== task.column);

  const closeMenu = () => {
    setMenuOpen(false);
    setMenuPoint(null);
    setProjectsExpanded(false);
  };

  const openTaskMenu = (
    x: number,
    y: number,
    fallbackAnchor: HTMLElement | null,
    fallbackPoint: { x: number; y: number },
  ) => {
    // Native macOS menu inside Tauri; web previews fall back to FloatingMenu.
    void showNativeTaskMenu({
      moveTargets,
      projects,
      currentProjectId: project?.id ?? null,
      x,
      y,
      onMove: (column) => onMoveTask(task.id, column),
      onSetProject: (projectId) => onSetTaskProject(task.id, projectId),
      onNewProject: () => onNewProjectForTask(task.id),
      onEdit: () => onEditTask(task.id),
      onComplete: beginComplete,
      onDelete: () => onDeleteTask(task.id),
    }).then((shown) => {
      if (!shown) {
        setMenuAnchor(fallbackAnchor);
        setMenuPoint(fallbackAnchor ? null : fallbackPoint);
        setMenuOpen(true);
      }
    });
  };

  const handleMenuButtonClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const button = event.currentTarget;

    if (menuOpen) {
      closeMenu();
      return;
    }

    const rect = button.getBoundingClientRect();
    const fromPointer = event.detail > 0;
    const x = fromPointer ? event.clientX : rect.left;
    const y = fromPointer ? event.clientY : rect.bottom + 4;

    openTaskMenu(x, y, button, { x, y });
  };

  const handleContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (completing) return;

    const point = { x: event.clientX, y: event.clientY };
    closeMenu();
    openTaskMenu(point.x, point.y, null, point);
  };

  const handleDoubleClick = (event: MouseEvent<HTMLElement>) => {
    if (completing) return;
    const target = event.target as Element;
    // Ignore the card's own buttons, and the floating menu, whose events bubble here via its portal.
    if (!event.currentTarget.contains(target) || target.closest("button")) return;
    closeMenu();
    onEditTask(task.id);
  };

  return (
    <article
      ref={cardRef}
      className={`card ${completing ? "is-completing" : ""} ${
        isEditing && !completing ? "is-editing" : ""
      }`.trim()}
      data-task-id={task.id}
      tabIndex={0}
      aria-label={`${task.title}. Double-click to edit, use the More actions button or right-click for actions, or drag to move.`}
      onContextMenu={handleContextMenu}
      onDoubleClick={handleDoubleClick}
    >
      <div className="card-main">
        <button
          type="button"
          className="card-check"
          aria-label={`Mark "${task.title}" complete`}
          title="Mark complete"
          onClick={(event) => {
            event.stopPropagation();
            beginComplete();
          }}
        >
          <Check size={12} strokeWidth={2.2} aria-hidden="true" />
        </button>

        <div className="card-body">
          <p className="card-title">
            <span className="card-title-text">{task.title}</span>
          </p>

          {showMeta ? (
            <div className="card-meta">
              {showProject && project ? (
                <span className="meta-project" title={`Project: ${projectLabel}`}>
                  <ProjectAvatar
                    name={project.name}
                    color={project.color}
                    logo={project.logo}
                    size={16}
                  />
                  <span className="meta-project-name">{project.name}</span>
                </span>
              ) : null}

              {task.dueDate ? (
                <span
                  className={`meta-date ${overdue ? "is-overdue" : dueToday ? "is-today" : ""}`.trim()}
                  title={`${overdue ? "Overdue" : "Due"} ${formatLongDate(task.dueDate)}`}
                >
                  <CalendarDays size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>{formatShortDate(task.dueDate, today)}</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="card-menu-button"
          aria-label={`More actions for "${task.title}"`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="More actions"
          onClick={handleMenuButtonClick}
        >
          <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <FloatingMenu
        open={menuOpen}
        anchorEl={menuAnchor}
        anchorPoint={menuPoint}
        onClose={closeMenu}
        align={menuAnchor ? "end" : "start"}
        width={216}
        ariaLabel={`Actions for ${task.title}`}
      >
        <div className="menu-label">Move to</div>
        {moveTargets.map((column) => {
          const TargetIcon = COLUMN_META[column].icon;
          return (
            <button
              key={column}
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                closeMenu();
                onMoveTask(task.id, column);
              }}
            >
              <span className="menu-leading" aria-hidden="true">
                <TargetIcon size={16} strokeWidth={1.5} />
              </span>
              <span className="menu-item-label">Move to {COLUMN_LABEL[column]}</span>
            </button>
          );
        })}

        <div className="menu-separator" role="separator" />

        <button
          type="button"
          role="menuitem"
          className="menu-item"
          aria-haspopup="menu"
          aria-expanded={projectsExpanded}
          onClick={() => setProjectsExpanded((value) => !value)}
        >
          <span className="menu-leading" aria-hidden="true">
            <LayoutGrid size={16} strokeWidth={1.5} />
          </span>
          <span className="menu-item-label">Project</span>
          <ChevronRight
            size={16}
            strokeWidth={1.5}
            className={`menu-chevron ${projectsExpanded ? "is-open" : ""}`.trim()}
            aria-hidden="true"
          />
        </button>

        {projectsExpanded ? (
          <div className="menu-submenu" role="group" aria-label="Project">
            <button
              type="button"
              role="menuitem"
              className={`menu-item ${!project ? "is-selected" : ""}`.trim()}
              onClick={() => {
                closeMenu();
                onSetTaskProject(task.id, null);
              }}
            >
              <span className="menu-item-label">No project</span>
              {!project ? (
                <Check size={16} strokeWidth={1.5} className="menu-check" aria-hidden="true" />
              ) : null}
            </button>
            {projects.map((entry) => {
              const selected = entry.id === project?.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  className={`menu-item ${selected ? "is-selected" : ""}`.trim()}
                  onClick={() => {
                    closeMenu();
                    onSetTaskProject(task.id, entry.id);
                  }}
                >
                  <ProjectAvatar name={entry.name} color={entry.color} logo={entry.logo} size={18} />
                  <span className="menu-item-label">{entry.name}</span>
                  {selected ? (
                    <Check size={16} strokeWidth={1.5} className="menu-check" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                closeMenu();
                onNewProjectForTask(task.id);
              }}
            >
              <span className="menu-leading" aria-hidden="true">
                <FolderPlus size={16} strokeWidth={1.5} />
              </span>
              <span className="menu-item-label">New project…</span>
            </button>
          </div>
        ) : null}

        <button
          type="button"
          role="menuitem"
          className="menu-item"
          onClick={() => {
            closeMenu();
            onEditTask(task.id);
          }}
        >
          <span className="menu-leading" aria-hidden="true">
            <Pencil size={16} strokeWidth={1.5} />
          </span>
          <span className="menu-item-label">Edit details</span>
        </button>

        <button
          type="button"
          role="menuitem"
          className="menu-item"
          onClick={() => {
            closeMenu();
            beginComplete();
          }}
        >
          <span className="menu-leading" aria-hidden="true">
            <CircleCheck size={16} strokeWidth={1.5} />
          </span>
          <span className="menu-item-label">Mark complete</span>
        </button>

        <div className="menu-separator" role="separator" />

        <button
          type="button"
          role="menuitem"
          className="menu-item menu-item-danger"
          onClick={() => {
            closeMenu();
            onDeleteTask(task.id);
          }}
        >
          <span className="menu-leading" aria-hidden="true">
            <Trash2 size={16} strokeWidth={1.5} />
          </span>
          <span className="menu-item-label">Delete task</span>
        </button>
      </FloatingMenu>
    </article>
  );
}
