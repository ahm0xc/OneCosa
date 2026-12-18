import type { ProjectColor } from "../types";
import { projectColorValue } from "../lib/state";

interface ProjectAvatarProps {
  name: string;
  color: ProjectColor;
  logo: string | null;
  size?: number;
  className?: string;
}

export function ProjectAvatar({ name, color, logo, size = 20, className = "" }: ProjectAvatarProps) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "P";
  const radius = Math.max(4, Math.round(size * 0.3));

  return (
    <span
      className={`project-avatar ${logo ? "has-logo" : ""} ${className}`.trim()}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: logo ? "var(--avatar-fallback)" : projectColorValue(color),
        fontSize: Math.max(9, Math.round(size * 0.46)),
      }}
      aria-hidden="true"
    >
      {logo ? <img src={logo} alt="" draggable={false} /> : initial}
    </span>
  );
}
