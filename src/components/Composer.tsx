import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { ColumnId, Project, Task, TaskPatch } from "../types";
import { classifyDate, formatShortDate } from "../lib/dates";
import { DateField } from "./DateField";
import { ProjectSelect } from "./ProjectSelect";

interface ComposerProps {
  today: string;
  projects: Project[];
  /** When set, the composer switches into edit mode for this task. */
  editingTask: Task | null;
  /** Bumped on every edit request so clicking the same card again refocuses the composer. */
  editFocusKey: number;
  focusKey: number;
  onCreateTask: (input: { title: string; dueDate: string | null }) => void;
  onSaveTask: (taskId: string, patch: TaskPatch) => void;
  onCancelEdit: () => void;
}

export function Composer({
  today,
  projects,
  editingTask,
  editFocusKey,
  focusKey,
  onCreateTask,
  onSaveTask,
  onCancelEdit,
}: ComposerProps) {
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDate, setDraftDate] = useState<string | null>(null);

  const [editTitle, setEditTitle] = useState("");
  const [editDate, setEditDate] = useState<string | null>(null);
  const [editColumn, setEditColumn] = useState<ColumnId>("later");
  const [editProjectId, setEditProjectId] = useState<string | null>(null);
  const [loadedTaskId, setLoadedTaskId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const wasEditingRef = useRef(false);

  const isEditing = editingTask !== null;
  const editingTaskId = editingTask?.id ?? null;

  // Load the task's values once when its edit session starts.
  useEffect(() => {
    if (!editingTask) {
      setLoadedTaskId(null);
      return;
    }
    if (loadedTaskId === editingTask.id) return;

    setEditTitle(editingTask.title);
    setEditDate(editingTask.dueDate);
    setEditColumn(editingTask.column);
    setEditProjectId(
      editingTask.projectId && projects.some((project) => project.id === editingTask.projectId)
        ? editingTask.projectId
        : null,
    );
    setLoadedTaskId(editingTask.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingTask, loadedTaskId]);

  // Focus and select the title after the task's values are loaded, and on repeat edit requests.
  useEffect(() => {
    if (!editingTask || loadedTaskId !== editingTask.id) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingTaskId, editFocusKey, loadedTaskId]);

  // Leaving edit mode returns keyboard focus to the composer instead of letting it drop to the page.
  useEffect(() => {
    const wasEditing = wasEditingRef.current;
    wasEditingRef.current = isEditing;
    if (!wasEditing || isEditing) return;

    const frame = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [isEditing]);

  useEffect(() => {
    if (focusKey === 0) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [focusKey]);

  const editLoaded = editingTask !== null && loadedTaskId === editingTask.id;
  const title = isEditing ? (editLoaded ? editTitle : editingTask.title) : draftTitle;
  const dueDate = isEditing ? (editLoaded ? editDate : editingTask.dueDate) : draftDate;
  const projectId = isEditing ? (editLoaded ? editProjectId : editingTask.projectId) : null;
  const hasValue = title.trim().length > 0;

  const handleTitleChange = (next: string) => {
    if (isEditing) setEditTitle(next);
    else setDraftTitle(next);
  };

  const handleDateChange = (next: string | null) => {
    if (isEditing) {
      setEditDate(next);
      setEditColumn(next ? classifyDate(next, today) : "later");
    } else {
      setDraftDate(next);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    if (editingTask) {
      onSaveTask(editingTask.id, {
        title: trimmed,
        projectId: editProjectId,
        dueDate: editDate,
        column: editColumn,
      });
      return;
    }

    onCreateTask({ title: trimmed, dueDate: draftDate });
    setDraftTitle("");
    setDraftDate(null);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "Escape" || !editingTask) return;
    event.preventDefault();
    event.stopPropagation();
    onCancelEdit();
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && event.nativeEvent.isComposing) {
      event.preventDefault();
    }
  };

  return (
    <form
      className={`composer ${isEditing ? "is-editing" : ""}`.trim()}
      aria-label={isEditing ? "Edit task" : "Add a task"}
      onSubmit={handleSubmit}
      onKeyDown={handleFormKeyDown}
      noValidate
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          inputRef.current?.focus();
        }
      }}
    >
      <div className="composer-grid">
        <input
          ref={inputRef}
          className="composer-input"
          type="text"
          value={title}
          onChange={(event) => handleTitleChange(event.currentTarget.value)}
          onKeyDown={handleInputKeyDown}
          placeholder={isEditing ? "Task title" : "What needs doing?"}
          aria-label="Task title"
          maxLength={180}
          autoComplete="off"
          autoCapitalize="sentences"
          spellCheck
        />

        <div className="composer-options">
          {isEditing ? (
            <ProjectSelect
              value={projectId}
              projects={projects}
              onChange={setEditProjectId}
              placement="top"
              ariaLabel="Project"
            />
          ) : null}

          <DateField
            value={dueDate}
            onChange={handleDateChange}
            today={today}
            label={dueDate ? formatShortDate(dueDate, today) : "Any date"}
            emptyLabel="Any date"
            ariaLabel={isEditing ? "Due date" : "Due date for new task"}
            variant="icon"
          />
        </div>

        {isEditing ? (
          <button type="submit" className="composer-create composer-save" disabled={!hasValue}>
            Save
          </button>
        ) : (
          <button type="submit" className="composer-create" disabled={!hasValue}>
            Create
          </button>
        )}
      </div>
    </form>
  );
}
