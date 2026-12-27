import type { ColumnId, PersistedState, Project, ProjectColor, Task } from "../types";

export const STORAGE_KEY = "onecosa.state.v1";
const LEGACY_STORAGE_KEYS = ["morrow.state.v1"];

export const PROJECT_COLORS: { id: ProjectColor; label: string; value: string }[] = [
  { id: "ink", label: "Ink", value: "#0a0a0a" },
  { id: "charcoal", label: "Charcoal", value: "#2f2f2f" },
  { id: "graphite", label: "Graphite", value: "#4a4a4a" },
  { id: "pewter", label: "Pewter", value: "#666666" },
  { id: "ash", label: "Ash", value: "#808080" },
  { id: "silver", label: "Silver", value: "#9c9c9c" },
];

const LEGACY_PROJECT_COLORS: Record<string, ProjectColor> = {
  persimmon: "ink",
  ochre: "charcoal",
  sage: "graphite",
  sky: "pewter",
  plum: "ash",
  slate: "silver",
};

function normalizeProjectColor(value: unknown): ProjectColor {
  if (isProjectColor(value)) return value;
  if (typeof value === "string" && value in LEGACY_PROJECT_COLORS) {
    return LEGACY_PROJECT_COLORS[value];
  }
  return "ink";
}

export const MAX_LOGO_BYTES = 8 * 1024 * 1024;
export const MAX_SVG_BYTES = 512 * 1024;

export function isProjectColor(value: unknown): value is ProjectColor {
  return PROJECT_COLORS.some((color) => color.id === value);
}

export function projectColorValue(color: ProjectColor): string {
  return PROJECT_COLORS.find((entry) => entry.id === color)?.value ?? PROJECT_COLORS[0].value;
}

export function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyState(): PersistedState {
  return { version: 1, projects: [], tasks: [], activeProjectId: "all" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidColumn(value: unknown): value is ColumnId {
  return value === "later" || value === "week" || value === "today";
}

function readStoredProject(value: unknown): Project | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.name !== "string") return null;
  const rawLogo = typeof value.logo === "string" && value.logo.length > 0 ? value.logo : null;
  return {
    id: value.id,
    name: value.name.trim() || "Untitled project",
    logo: rawLogo,
    color: normalizeProjectColor(value.color),
    createdAt: typeof value.createdAt === "number" ? value.createdAt : Date.now(),
  };
}

function readStoredTask(value: unknown, projectIds: Set<string>): Task | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.title !== "string") return null;
  if (!isValidColumn(value.column)) return null;

  const dueDate = typeof value.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.dueDate)
    ? value.dueDate
    : null;
  const projectId =
    typeof value.projectId === "string" && projectIds.has(value.projectId) ? value.projectId : null;

  return {
    id: value.id,
    title: value.title,
    projectId,
    dueDate,
    column: value.column,
    createdAt: typeof value.createdAt === "number" ? value.createdAt : Date.now(),
    completedAt: typeof value.completedAt === "number" ? value.completedAt : null,
  };
}

/** Checks saved data, from local storage or the app's state file, and drops anything malformed. */
export function parsePersisted(parsed: unknown): PersistedState | null {
  if (!isRecord(parsed) || parsed.version !== 1) return null;
  if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.tasks)) return null;

  const projects = parsed.projects
    .map(readStoredProject)
    .filter((project): project is Project => project !== null);
  const projectIds = new Set(projects.map((project) => project.id));
  const tasks = parsed.tasks
    .map((task) => readStoredTask(task, projectIds))
    .filter((task): task is Task => task !== null);

  let activeProjectId =
    typeof parsed.activeProjectId === "string" ? parsed.activeProjectId : "all";
  if (activeProjectId !== "all" && !projectIds.has(activeProjectId)) {
    activeProjectId = "all";
  }

  return { version: 1, projects, tasks, activeProjectId };
}

/** Reads the board from local storage: the browser preview's store, and where versions before 0.1.8 kept it. */
export function loadPersisted(): PersistedState | null {
  try {
    let raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      for (const legacyKey of LEGACY_STORAGE_KEYS) {
        const legacyValue = window.localStorage.getItem(legacyKey);
        if (legacyValue) {
          raw = legacyValue;
          break;
        }
      }
    }
    if (!raw) return null;

    return parsePersisted(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function savePersisted(state: PersistedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable or full; the app still works for this session.
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("We couldn't read that image. Try a PNG or JPG."));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("We couldn't read that image. Try a PNG or JPG."));
    image.src = src;
  });
}

/**
 * Project logos are normalized to a 256px square so they stay crisp in chips and cards
 * without filling up local storage. SVG files are kept as vectors.
 */
export async function processLogoFile(file: File): Promise<string> {
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error("Choose an image file, like PNG, JPG, SVG or WebP.");
  }
  if (file.size > MAX_LOGO_BYTES) {
    throw new Error("That image is larger than 8 MB. Try a smaller one.");
  }

  const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  if (isSvg) {
    if (file.size > MAX_SVG_BYTES) {
      throw new Error("SVG logos need to be under 512 KB.");
    }
    return readFileAsDataUrl(file);
  }

  const source = await readFileAsDataUrl(file);
  const image = await loadImageElement(source);

  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("We couldn't read that image. Try a PNG or JPG.");
  }

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return source;

  const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);

  const webp = canvas.toDataURL("image/webp", 0.9);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
}

export function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const value = parseInt(clean, 16);
  if (Number.isNaN(value) || clean.length !== 6) return hex;
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
