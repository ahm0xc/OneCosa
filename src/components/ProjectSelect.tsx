import { useRef, useState } from "react";
import { Check, ChevronDown, Folder, LayoutGrid, Plus } from "lucide-react";
import type { Project } from "../types";
import { FloatingMenu } from "./FloatingMenu";
import { ProjectAvatar } from "./Brand";

interface ProjectSelectProps {
  value: string | null;
  projects: Project[];
  onChange: (projectId: string | null) => void;
  onNewProject?: () => void;
  placement?: "top" | "bottom";
  ariaLabel?: string;
  aboveElementRef?: { current: HTMLElement | null };
  /** `chip` shows the label and chevron; `icon` shows only the folder or project image. */
  variant?: "chip" | "icon";
}

export function ProjectSelect({
  value,
  projects,
  onChange,
  onNewProject,
  placement = "bottom",
  ariaLabel = "Project",
  aboveElementRef,
  variant = "chip",
}: ProjectSelectProps) {
  const [open, setOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const selected = projects.find((project) => project.id === value) ?? null;
  const isIcon = variant === "icon";

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setAnchorEl(buttonRef.current);
    setOpen(true);
  };

  const choose = (projectId: string | null) => {
    setOpen(false);
    onChange(projectId);
    window.requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={
          isIcon
            ? "project-select-icon-trigger"
            : `chip-button project-select-button ${selected ? "has-project" : ""}`.trim()
        }
        aria-label={`${ariaLabel}: ${selected ? selected.name : "No project"}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={selected ? `Project: ${selected.name}` : "No project"}
        onClick={toggle}
      >
        {selected ? (
          <ProjectAvatar
            name={selected.name}
            color={selected.color}
            logo={selected.logo}
            size={isIcon ? 20 : 18}
          />
        ) : (
          <LayoutGrid size={16} strokeWidth={1.5} aria-hidden="true" />
        )}
        {isIcon ? null : (
          <>
            <span className="chip-button-label">{selected ? selected.name : "No project"}</span>
            <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className="chip-button-chevron" />
          </>
        )}
      </button>

      <FloatingMenu
        open={open}
        anchorEl={anchorEl}
        onClose={() => setOpen(false)}
        placement={placement}
        width={238}
        ariaLabel="Choose a project"
        aboveElement={aboveElementRef?.current ?? null}
      >
        <button
          type="button"
          role="menuitem"
          className={`menu-item ${!selected ? "is-selected" : ""}`.trim()}
          onClick={() => choose(null)}
        >
          <span className="menu-leading" aria-hidden="true">
            <Folder size={16} strokeWidth={1.5} />
          </span>
          <span className="menu-item-label">No project</span>
          {!selected ? <Check size={16} strokeWidth={1.5} className="menu-check" aria-hidden="true" /> : null}
        </button>

        {projects.length > 0 ? <div className="menu-separator" role="separator" /> : null}

        {projects.map((project) => {
          const active = project.id === selected?.id;
          return (
            <button
              key={project.id}
              type="button"
              role="menuitem"
              className={`menu-item ${active ? "is-selected" : ""}`.trim()}
              onClick={() => choose(project.id)}
            >
              <ProjectAvatar
                name={project.name}
                color={project.color}
                logo={project.logo}
                size={20}
              />
              <span className="menu-item-label">{project.name}</span>
              {active ? <Check size={16} strokeWidth={1.5} className="menu-check" aria-hidden="true" /> : null}
            </button>
          );
        })}

        {onNewProject ? (
          <>
            <div className="menu-separator" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="menu-item menu-item-new"
              onClick={() => {
                setOpen(false);
                onNewProject();
              }}
            >
              <span className="menu-leading" aria-hidden="true">
                <Plus size={16} strokeWidth={1.5} />
              </span>
              <span className="menu-item-label">New project</span>
            </button>
          </>
        ) : null}
      </FloatingMenu>
    </>
  );
}
