import type { ProjectColor } from "../types";
import { PROJECT_COLORS, projectColorValue } from "../lib/state";

interface ColorSwatchesProps {
  value: ProjectColor;
  onChange: (color: ProjectColor) => void;
}

export function ColorSwatches({ value, onChange }: ColorSwatchesProps) {
  return (
    <div className="color-swatches" role="group" aria-label="Project color">
      {PROJECT_COLORS.map((color) => {
        const active = color.id === value;
        return (
          <button
            key={color.id}
            type="button"
            className={`color-swatch ${active ? "is-selected" : ""}`.trim()}
            style={{ background: projectColorValue(color.id) }}
            aria-label={color.label}
            aria-pressed={active}
            title={color.label}
            onClick={() => onChange(color.id)}
          />
        );
      })}
    </div>
  );
}
