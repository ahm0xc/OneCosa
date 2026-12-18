import { useRef, useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import type { ColumnId, NewProjectInput, Project, ProjectColor, Task, TaskPatch } from "../types";
import { COLUMN_LABEL, classifyDate, formatShortDate } from "../lib/dates";
import { PROJECT_COLORS } from "../lib/state";
import { Modal } from "./Modal";
import { ProjectSelect } from "./ProjectSelect";
import { DateField } from "./DateField";
import { LogoUploader } from "./LogoUploader";
import { ColorSwatches } from "./ColorSwatches";

interface TaskDialogProps {
  task: Task;
  projects: Project[];
  today: string;
  onClose: () => void;
  onSave: (taskId: string, patch: TaskPatch) => void;
  onDelete: (taskId: string) => void;
}

export function TaskDialog({ task, projects, today, onClose, onSave, onDelete }: TaskDialogProps) {
  const [title, setTitle] = useState(task.title);
  const [projectId, setProjectId] = useState<string | null>(
    task.projectId && projects.some((project) => project.id === task.projectId) ? task.projectId : null,
  );
  const [dueDate, setDueDate] = useState<string | null>(task.dueDate);
  const [column, setColumn] = useState<ColumnId>(task.column);

  const handleDateChange = (next: string | null) => {
    setDueDate(next);
    setColumn(next ? classifyDate(next, today) : "later");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    onSave(task.id, { title: trimmed, projectId, dueDate, column });
  };

  const moveNote = dueDate
    ? column === task.column
      ? `Stays in ${COLUMN_LABEL[column]}.`
      : `Moves to ${COLUMN_LABEL[column]}.`
    : column === "later"
      ? "No date, so this task lives in Later."
      : `No date. It stays in ${COLUMN_LABEL[column]} until you give it one.`;

  return (
    <Modal onClose={onClose} labelledBy="task-dialog-title" width={480}>
      <form className="dialog-form" onSubmit={handleSubmit} noValidate>
        <header className="dialog-head">
          <div>
            <h2 id="task-dialog-title" className="dialog-title">
              Edit task
            </h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close" title="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="dialog-body">
          <div className="field-group">
            <label className="field-label" htmlFor="task-title-input">
              Title
            </label>
            <input
              id="task-title-input"
              data-autofocus
              className="text-input text-input-title"
              type="text"
              value={title}
              maxLength={180}
              placeholder="What needs doing?"
              autoComplete="off"
              spellCheck
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
          </div>

          <div className="field-grid">
            <div className="field-group">
              <span className="field-label">Project</span>
              <ProjectSelect
                value={projectId}
                projects={projects}
                onChange={setProjectId}
                placement="bottom"
                ariaLabel="Project"
              />
            </div>

            <div className="field-group">
              <span className="field-label">Due date</span>
              <DateField
                value={dueDate}
                onChange={handleDateChange}
                today={today}
                label={dueDate ? formatShortDate(dueDate, today) : "No date"}
                emptyLabel="No date"
                className="date-field-wide"
                ariaLabel="Due date"
              />
            </div>
          </div>

          <div className={`dialog-move-note ${column !== task.column ? "is-moved" : ""}`.trim()}>
            <span className={`landing-dot landing-dot-${column}`} aria-hidden="true" />
            <span>{moveNote}</span>
          </div>
        </div>

        <footer className="dialog-foot">
          <button type="button" className="danger-button" onClick={() => onDelete(task.id)}>
            <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>Delete task</span>
          </button>
          <div className="dialog-foot-right">
            <button type="button" className="button-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button-primary" disabled={!title.trim()}>
              Save changes
            </button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

interface ProjectDialogProps {
  project?: Project;
  taskCount?: number;
  projects: Project[];
  /** Opens directly on the delete confirmation step (for example, from the project context menu). */
  initialConfirmDelete?: boolean;
  onClose: () => void;
  onSave: (projectId: string | undefined, input: NewProjectInput) => void;
  onDelete?: (projectId: string) => void;
}

export function ProjectDialog({
  project,
  taskCount = 0,
  projects,
  initialConfirmDelete = false,
  onClose,
  onSave,
  onDelete,
}: ProjectDialogProps) {
  const [name, setName] = useState(project?.name ?? "");
  const [logo, setLogo] = useState<string | null>(project?.logo ?? null);
  const [color, setColor] = useState<ProjectColor>(
    project?.color ?? PROJECT_COLORS[projects.length % PROJECT_COLORS.length].id,
  );
  const [logoError, setLogoError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(initialConfirmDelete);

  const keepButtonRef = useRef<HTMLButtonElement>(null);
  const deleteProjectButtonRef = useRef<HTMLButtonElement>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    const duplicate = projects.some(
      (entry) => entry.id !== project?.id && entry.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      setNameError("You already have a project with that name.");
      return;
    }

    onSave(project?.id, { name: trimmed, logo, color });
  };

  const openConfirm = () => {
    setConfirmingDelete(true);
    window.requestAnimationFrame(() => keepButtonRef.current?.focus());
  };

  const cancelConfirm = () => {
    setConfirmingDelete(false);
    window.requestAnimationFrame(() => deleteProjectButtonRef.current?.focus());
  };

  if (confirmingDelete && project) {
    const taskCopy =
      taskCount === 0
        ? "This project has no tasks yet."
        : `Its ${taskCount === 1 ? "1 task" : `${taskCount} tasks`} will be kept and moved to No project. This can't be undone.`;

    return (
      <Modal onClose={onClose} labelledBy="project-delete-title" width={440}>
        <div className="dialog-form">
          <header className="dialog-head">
            <div>
              <h2 id="project-delete-title" className="dialog-title">
                Delete &ldquo;{project.name}&rdquo;?
              </h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close" title="Close" onClick={onClose}>
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </header>

          <div className="dialog-body">
            <p className="confirm-copy">{taskCopy}</p>
          </div>

          <footer className="dialog-foot dialog-foot-end">
            <button
              ref={keepButtonRef}
              type="button"
              className="button-secondary"
              onClick={cancelConfirm}
            >
              Keep project
            </button>
            <button type="button" className="button-danger" onClick={() => onDelete?.(project.id)}>
              <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>Delete project</span>
            </button>
          </footer>
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} labelledBy="project-dialog-title" width={480}>
      <form className="dialog-form" onSubmit={handleSubmit} noValidate>
        <header className="dialog-head">
          <div>
            <h2 id="project-dialog-title" className="dialog-title">
              {project ? "Edit project" : "New project"}
            </h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close" title="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="dialog-body">
          <div className="field-group">
            <label className="field-label" htmlFor="project-name-input">
              Name
            </label>
            <input
              id="project-name-input"
              data-autofocus
              className={`text-input ${nameError ? "has-error" : ""}`.trim()}
              type="text"
              value={name}
              maxLength={40}
              placeholder="Project name"
              autoComplete="off"
              spellCheck
              onChange={(event) => {
                setName(event.currentTarget.value);
                if (nameError) setNameError(null);
              }}
            />
            {nameError ? (
              <span className="field-error" role="alert">
                {nameError}
              </span>
            ) : null}
          </div>

          <div className="field-group">
            <span className="field-label">Logo</span>
            <LogoUploader
              value={logo}
              onChange={(nextLogo) => {
                setLogo(nextLogo);
                setLogoError(null);
              }}
              onError={setLogoError}
              color={color}
              error={logoError}
            />
          </div>

          <div className="field-group field-group-last">
            <span className="field-label">Color</span>
            <ColorSwatches value={color} onChange={setColor} />
          </div>
        </div>

        <footer className="dialog-foot">
          {project ? (
            <button
              ref={deleteProjectButtonRef}
              type="button"
              className="danger-button"
              onClick={openConfirm}
            >
              <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>Delete project</span>
            </button>
          ) : null}
          <div className="dialog-foot-right">
            <button type="button" className="button-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button-primary" disabled={!name.trim()}>
              {project ? "Save changes" : "Create project"}
            </button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
