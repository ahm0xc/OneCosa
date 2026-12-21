import { isTauri } from "@tauri-apps/api/core";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import {
  Menu,
  type CheckMenuItemOptions,
  type MenuItemOptions,
  type PredefinedMenuItemOptions,
  type SubmenuOptions,
} from "@tauri-apps/api/menu";

type NativeMenuItemOptions =
  | MenuItemOptions
  | CheckMenuItemOptions
  | PredefinedMenuItemOptions
  | (Omit<SubmenuOptions, "items"> & { items: NativeMenuItemOptions[] });

export type NativeMenuEntry =
  | { separator: true }
  | { text: string; submenu: NativeMenuEntry[] }
  | { text: string; checked: boolean; action: () => void }
  | { text: string; action: () => void };

let openNativeMenu: Menu | null = null;

/**
 * Shows a native macOS NSMenu at a webview-relative point inside Tauri.
 * Returns false outside Tauri (or if native menus are unavailable), letting the
 * caller fall back to the built-in web menu for browser previews.
 */
export async function showNativeMenu(
  x: number,
  y: number,
  entries: NativeMenuEntry[],
): Promise<boolean> {
  if (!isTauri()) return false;

  try {
    const previous = openNativeMenu;
    openNativeMenu = null;
    if (previous) await previous.close().catch(() => undefined);

    let menu: Menu | null = null;
    const run = (action: () => void) => () => {
      action();
      if (menu) {
        if (openNativeMenu === menu) openNativeMenu = null;
        void menu.close().catch(() => undefined);
      }
    };

    const toOptions = (entry: NativeMenuEntry): NativeMenuItemOptions => {
      if ("separator" in entry) return { item: "Separator" };
      if ("submenu" in entry) return { text: entry.text, items: entry.submenu.map(toOptions) };
      if ("checked" in entry) {
        return { text: entry.text, checked: entry.checked, action: run(entry.action) };
      }
      return { text: entry.text, action: run(entry.action) };
    };

    const items = entries.map(toOptions);

    menu = await Menu.new({ items });
    openNativeMenu = menu;
    await menu.popup(new LogicalPosition(x, y));
    return true;
  } catch (error) {
    console.error("Failed to open the native menu", error);
    return false;
  }
}
