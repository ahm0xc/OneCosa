import { useEffect, useRef, useState, type MouseEvent } from "react";
import { LayoutGrid, Pencil, Plus, Settings, Trash2 } from "lucide-react";
import type { Project } from "../types";
import { projectColorValue } from "../lib/state";
import { showNativeMenu, type NativeMenuEntry } from "../lib/native-menu";
import { isWindows, openSettingsWindow } from "../lib/platform";
import { ProjectAvatar } from "./brand";
import { FloatingMenu } from "./floating-menu";
import { Tooltip } from "./tooltip";
import { WindowControls } from "./window-controls";

interface HeaderProps {
  projects: Project[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onNewProject: () => void;
  onEditProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
}

interface ProjectMenuState {
  /** null targets the All tasks icon, which only offers New project. */
  projectId: string | null;
  x: number;
  y: number;
}

export function Header({
  projects,
  activeProjectId,
  onSelectProject,
  onNewProject,
  onEditProject,
  onDeleteProject,
}: HeaderProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [projectMenu, setProjectMenu] = useState<ProjectMenuState | null>(null);

  // Keep the selected icon in view when the project strip overflows.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || strip.scrollWidth <= strip.clientWidth) return;

    const activeButton = strip.querySelector<HTMLElement>(".titlebar-project-button.is-active");
    if (!activeButton) return;

    const stripRect = strip.getBoundingClientRect();
    const buttonRect = activeButton.getBoundingClientRect();
    const target =
      strip.scrollLeft +
      (buttonRect.left - stripRect.left) -
      (strip.clientWidth - buttonRect.width) / 2;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    strip.scrollTo({ left: Math.max(0, target), behavior: reduceMotion ? "auto" : "smooth" });
  }, [activeProjectId, projects.length]);

  const openProjectMenu = (
    event: MouseEvent<HTMLButtonElement>,
    projectId: string | null,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const x = event.clientX;
    const y = event.clientY;

    const entries: NativeMenuEntry[] = [];
    if (projectId) {
      entries.push({ text: "Edit project…", action: () => onEditProject(projectId) });
    }
    entries.push({ text: "New project…", action: onNewProject });
    if (projectId) {
      entries.push({ separator: true });
      entries.push({ text: "Delete project…", action: () => onDeleteProject(projectId) });
    }

    // Native OS menu inside Tauri; web previews fall back to FloatingMenu at the pointer.
    void showNativeMenu(x, y, entries).then((shown) => {
      if (!shown) setProjectMenu({ projectId, x, y });
    });
  };

  const menuProject = projectMenu?.projectId
    ? projects.find((project) => project.id === projectMenu.projectId) ?? null
    : null;

  return (
    <>
      <header className="topbar" data-tauri-drag-region>
        <span className="topbar-brand">OneCosa</span>

        <div className="topbar-drag-space" aria-hidden="true" />

        <div className="titlebar-projects" role="group" aria-label="Project filter" ref={stripRef}>
          <Tooltip label="All tasks">
            <button
              type="button"
              className={`titlebar-project-button ${activeProjectId === "all" ? "is-active" : ""}`.trim()}
              aria-label="All tasks"
              aria-pressed={activeProjectId === "all"}
              onClick={() => onSelectProject("all")}
              onContextMenu={(event) => openProjectMenu(event, null)}
            >
              <LayoutGrid size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </Tooltip>

          {projects.map((project) => {
            const active = activeProjectId === project.id;
            return (
              <Tooltip key={project.id} label={project.name}>
                <button
                  type="button"
                  className={`titlebar-project-button ${active ? "is-active" : ""}`.trim()}
                  aria-label={project.name}
                  aria-pressed={active}
                  onClick={() => onSelectProject(project.id)}
                  onContextMenu={(event) => openProjectMenu(event, project.id)}
                >
                  {project.logo ? (
                    <ProjectAvatar
                      name={project.name}
                      color={project.color}
                      logo={project.logo}
                      size={16}
                    />
                  ) : (
                    <span
                      className="project-filter-dot"
                      style={{ background: projectColorValue(project.color) }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </Tooltip>
            );
          })}
        </div>

        <span className="titlebar-separator" aria-hidden="true" />

        <Tooltip label="New project">
          <button
            type="button"
            className="titlebar-project-button titlebar-utility"
            aria-label="New project"
            onClick={onNewProject}
          >
            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </Tooltip>

        {/* Windows has no app menu, so Settings and the caption buttons live in the title bar. */}
        {isWindows ? (
          <>
            <Tooltip label="Settings">
              <button
                type="button"
                className="titlebar-project-button titlebar-utility"
                aria-label="Settings"
                onClick={openSettingsWindow}
              >
                <Settings size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tooltip>
            <WindowControls />
          </>
        ) : null}
      </header>

      <FloatingMenu
        open={projectMenu !== null}
        anchorEl={null}
        anchorPoint={projectMenu ? { x: projectMenu.x, y: projectMenu.y } : null}
        onClose={() => setProjectMenu(null)}
        width={208}
        ariaLabel={menuProject ? `Actions for ${menuProject.name}` : "Project actions"}
      >
        {menuProject ? (
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              const projectId = menuProject.id;
              setProjectMenu(null);
              onEditProject(projectId);
            }}
          >
            <span className="menu-leading" aria-hidden="true">
              <Pencil size={16} strokeWidth={1.5} />
            </span>
            <span className="menu-item-label">Edit project…</span>
          </button>
        ) : null}
        <button
          type="button"
          role="menuitem"
          className="menu-item"
          onClick={() => {
            setProjectMenu(null);
            onNewProject();
          }}
        >
          <span className="menu-leading" aria-hidden="true">
            <Plus size={16} strokeWidth={1.5} />
          </span>
          <span className="menu-item-label">New project…</span>
        </button>
        {menuProject ? (
          <>
            <div className="menu-separator" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="menu-item menu-item-danger"
              onClick={() => {
                const projectId = menuProject.id;
                setProjectMenu(null);
                onDeleteProject(projectId);
              }}
            >
              <span className="menu-leading" aria-hidden="true">
                <Trash2 size={16} strokeWidth={1.5} />
              </span>
              <span className="menu-item-label">Delete project…</span>
            </button>
          </>
        ) : null}
      </FloatingMenu>
    </>
  );
}
